import { createGateway } from "@ai-sdk/gateway";
import { embedMany, generateText, NoObjectGeneratedError, NoOutputGeneratedError, Output } from "ai";
import { DEEP_LIMITS, EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, JUDGE_MODEL } from "../deep/contracts.ts";
import { SYSTEM_PROMPT } from "../deep/judge.ts";
import { normalizedVectors } from "../deep/retrieval.ts";
import type { DeepUsage } from "../engine/types.ts";

export function gatewayConfigured() {
  const key = process.env.AI_GATEWAY_API_KEY?.trim();
  return !!key && key !== "your_api_key_here" &&
    (!process.env.PINOCCHIO_JUDGE_MODEL || process.env.PINOCCHIO_JUDGE_MODEL === JUDGE_MODEL) &&
    (!process.env.PINOCCHIO_EMBEDDING_MODEL || process.env.PINOCCHIO_EMBEDDING_MODEL === EMBEDDING_MODEL);
}

export class GatewayFailure extends Error {
  constructor(readonly status: number, readonly usage: DeepUsage, readonly operation: "embed" | "judge", cause?: unknown) {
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
    model: actual, operation, providerRequests: calls, durationMs: performance.now() - started,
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

export async function embedDeep(values: string[], abortSignal: AbortSignal) {
  const meter = measuredGateway(EMBEDDING_MODEL, "embed");
  try {
    const result = await embedMany({
      model: meter.gateway.embeddingModel(EMBEDDING_MODEL),
      values, dimensions: EMBEDDING_DIMENSIONS, abortSignal, maxRetries: 0,
      maxParallelCalls: 1, providerOptions: { gateway: { only: ["vertex"] } },
    });
    normalizedVectors(result.embeddings, values.length);
    return { embeddings: result.embeddings, usage: meter.usage(result.usage.tokens, undefined, result.providerMetadata?.gateway?.cost) };
  } catch (error) {
    return meter.fail(error);
  }
}

export async function judgeDeep(prompt: string, abortSignal: AbortSignal) {
  const meter = measuredGateway(JUDGE_MODEL, "judge");
  try {
    const result = await generateText({
      model: meter.gateway(JUDGE_MODEL), system: SYSTEM_PROMPT,
      prompt,
      // Gemini constrains the JSON envelope. Validate each statement separately locally.
      output: Output.json(), abortSignal, maxRetries: 0,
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
