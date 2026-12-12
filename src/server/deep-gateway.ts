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
  constructor(readonly status: number, readonly usage: DeepUsage, readonly operation: "judge", cause?: unknown) {
    super("Gateway request failed.", { cause });
  }
}

function amount(value: unknown): number | null {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) && number >= 0 ? number : null;
}

function measuredGateway(model: string, operation: GatewayFailure["operation"]) {
  const started = performance.now();
  let calls = 0;
  const apiKey = process.env.AI_GATEWAY_API_KEY?.trim();
  if (!apiKey || !gatewayConfigured()) throw new Error("Deep Gateway is not configured.");
  const gateway = createGateway({
    apiKey,
    fetch: (...args) => {
      calls++;
      return fetch(...args);
    },
  });
  const usage = (input?: number, output?: number, cost?: unknown, actual = model): DeepUsage => ({
    model: actual, provider: "gateway", operation, providerRequests: calls, durationMs: performance.now() - started,
    inputTokens: amount(input), outputTokens: amount(output), costUsd: amount(cost),
  });
  return {
    gateway, usage,
    fail(cause: unknown): never {
      const status = cause && typeof cause === "object" && "statusCode" in cause ? cause.statusCode : undefined;
      throw new GatewayFailure(typeof status === "number" ? status : 502, usage(), operation, cause);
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
        verdict: { type: "string" },
        evidenceIds: { type: "array", items: { type: "string" } },
        reason: { type: "string" },
      },
      required: ["id", "verdict", "evidenceIds", "reason"],
    } },
    explanation: { type: "string" },
  },
  required: ["claims", "explanation"],
}) });

export async function judgeDeep(prompt: string, abortSignal: AbortSignal) {
  const meter = measuredGateway(JUDGE_MODEL, "judge");
  try {
    const result = await generateText({
      model: meter.gateway(JUDGE_MODEL), system: SYSTEM_PROMPT,
      prompt,
      output: judgmentOutput, abortSignal, maxRetries: 0,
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
      return { output: result.output, usage: { ...usage, outputPresent: true } };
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
