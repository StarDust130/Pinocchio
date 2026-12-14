import { setTimeout as sleep } from "node:timers/promises";
import { createGateway } from "@ai-sdk/gateway";
import { generateText, jsonSchema, NoObjectGeneratedError, NoOutputGeneratedError, Output } from "ai";
import { DEEP_LIMITS, JUDGE_MODEL } from "../deep/contracts.ts";
import { SYSTEM_PROMPT } from "../deep/judge.ts";
import type { DeepUsage } from "../engine/types.ts";

export function gatewayConfigured() {
  const key = process.env.AI_GATEWAY_API_KEY?.trim();
  return !!key && key !== "your_api_key_here" &&
    (!process.env.PINOCCHIO_JUDGE_MODEL || process.env.PINOCCHIO_JUDGE_MODEL === JUDGE_MODEL);
}

export class GatewayFailure extends Error {
  constructor(readonly status: number, readonly usage: DeepUsage, readonly operation: "judge", cause?: unknown, readonly retryAfter?: number, readonly providerId?: unknown) {
    super("Gateway request failed.", { cause });
  }
}

function amount(value: unknown): number | null {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) && number >= 0 ? number : null;
}

function retrySeconds(value: string | null) {
  if (!value) return undefined;
  if (/^\d{1,9}$/u.test(value)) return Number(value);
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, Math.ceil((timestamp - Date.now()) / 1000)) : undefined;
}

function measuredGateway(model: string, operation: GatewayFailure["operation"], signal: AbortSignal, reserve?: () => void, hosted = false) {
  const started = performance.now();
  let calls = 0;
  let retryMs = 0;
  let retryAfter: number | undefined;
  let budgetError: unknown;
  let quota = false;
  const apiKey = process.env.AI_GATEWAY_API_KEY?.trim();
  if (!apiKey || !gatewayConfigured()) throw new Error("Deep Gateway is not configured.");
  const gateway = createGateway({
    apiKey,
    fetch: async (...args) => {
      for (let attempt = 0; ; attempt++) {
        signal.throwIfAborted();
        try { reserve?.(); } catch (error) { budgetError = error; throw error; }
        calls++;
        const reply = await fetch(...args);
        retryAfter = retrySeconds(reply.headers.get("Retry-After"));
        const backoff = Math.max((retryAfter ?? 0) * 1000, 300 * 2 ** attempt + Math.random() * 150);
        if (![429, 502, 503, 504].includes(reply.status)) return reply;
        if (hosted && reply.status !== 429 && reply.status !== 503) return reply;
        // A gateway can wrap a permanent provider error in a temporary status.
        const detail = await reply.clone().text().catch(() => "");
        quota = /quota.*exhausted|exhausted.*quota|insufficient credits|billing|spending limit|payment required/iu.test(detail);
        if (quota || /invalid api key|unauthorized|authentication/iu.test(detail) ||
            (reply.status === 429 && (hosted || !detail || retryAfter === undefined)) ||
            attempt >= (hosted ? 1 : 2) || backoff > 2000 ||
            performance.now() - started + backoff + 1500 >= DEEP_LIMITS.timeoutMs) return reply;
        await reply.body?.cancel();
        retryMs += backoff;
        await sleep(backoff, undefined, { signal });
      }
    },
  });
  const usage = (input?: number, output?: number, cost?: unknown, actual = model): DeepUsage => ({
    model: actual, provider: "gateway", operation, providerRequests: calls, retryMs, durationMs: performance.now() - started,
    inputTokens: amount(input), outputTokens: amount(output), costUsd: amount(cost),
  });
  return {
    gateway, usage,
    fail(cause: unknown): never {
      if (budgetError) throw budgetError;
      const status = cause && typeof cause === "object" && "statusCode" in cause ? cause.statusCode : undefined;
      const providerId = cause && typeof cause === "object" && "generationId" in cause ? cause.generationId : undefined;
      throw new GatewayFailure(hosted && quota ? 402 : typeof status === "number" ? status : 502, usage(), operation, cause, retryAfter, providerId);
    },
  };
}

// Keep the provider schema small. String lengths, allowed IDs, provenance,
// row repair, and partial validation are enforced separately in TypeScript.
const judgmentOutput = Output.object({ schema: jsonSchema({
  type: "object",
  properties: {
    claims: { type: "array", items: {
      type: "object",
      properties: {
        id: { type: "string" },
        evidenceIds: { type: "array", items: { type: "string" } },
        reason: { type: "string" },
        verdict: { type: "string", enum: ["supported", "contradicted", "unsupported", "uncertain"] },
      },
      required: ["id", "evidenceIds", "reason", "verdict"],
    } },
  },
  required: ["claims"],
}) });

export async function judgeDeep(prompt: string, abortSignal: AbortSignal, reserve?: () => void, hosted = false) {
  const meter = measuredGateway(JUDGE_MODEL, "judge", abortSignal, reserve, hosted);
  try {
    const result = await generateText({
      model: meter.gateway(JUDGE_MODEL), system: SYSTEM_PROMPT,
      prompt,
      output: judgmentOutput, abortSignal, maxRetries: 0,
      temperature: 0,
      maxOutputTokens: DEEP_LIMITS.outputTokens,
      providerOptions: {
        google: { thinkingConfig: { thinkingBudget: 0 } },
      },
    });
    const usage = {
      ...meter.usage(result.totalUsage.inputTokens, result.totalUsage.outputTokens,
        result.providerMetadata?.gateway?.cost, result.response.modelId),
      finishReason: result.finishReason, outputPresent: false,
    };
    try {
      return { output: result.output, usage: { ...usage, outputPresent: true }, providerId: result.providerMetadata?.gateway?.generationId };
    } catch (error) {
      if (NoOutputGeneratedError.isInstance(error)) return { output: null, usage: { ...usage, errorType: error.name } };
      throw error;
    }
  } catch (error) {
    if (NoObjectGeneratedError.isInstance(error)) return { output: null, usage: {
      ...meter.usage(error.usage?.inputTokens, error.usage?.outputTokens),
      finishReason: error.finishReason, errorType: error.name, outputPresent: !!error.text,
    } };
    if (NoOutputGeneratedError.isInstance(error)) return { output: null, usage: {
      ...meter.usage(), errorType: error.name, outputPresent: false,
    } };
    return meter.fail(error);
  }
}
