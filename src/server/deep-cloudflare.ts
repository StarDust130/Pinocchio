import { setTimeout as delay } from "node:timers/promises";
import { byteLength, DEEP_LIMITS, EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, EMBEDDING_PROVIDER } from "../deep/contracts.ts";
import type { DeepUsage } from "../engine/types.ts";

function configuration() {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
  if (account && /^[a-f\d]{32}$/iu.test(account) && token && token !== "your_api_token" &&
      (process.env.PINOCCHIO_EMBEDDING_PROVIDER ?? EMBEDDING_PROVIDER) === EMBEDDING_PROVIDER &&
      (process.env.PINOCCHIO_EMBEDDING_MODEL ?? EMBEDDING_MODEL) === EMBEDDING_MODEL) return { account, token };
}

export const cloudflareConfigured = () => !!configuration();

const messages = {
  configuration: "Configure the server-side Cloudflare account and Workers AI token to prepare a hybrid index.",
  authentication: "Cloudflare refused access to Workers AI. Check the account and token permissions.",
  quota: "Cloudflare Workers AI reached its account allowance. You can resume preparation after the allowance resets.",
  rate: "Cloudflare Workers AI is rate limited. Wait and retry to resume preparation.",
  temporary: "Cloudflare Workers AI is temporarily unavailable. You can retry and resume preparation.",
  timeout: "Cloudflare Workers AI timed out. You can retry and resume preparation.",
  malformed: "Cloudflare Workers AI returned invalid embeddings.",
  rejected: "Cloudflare Workers AI rejected the embedding request.",
} as const;

export class CloudflareFailure extends Error {
  constructor(readonly kind: keyof typeof messages, readonly status: number, readonly usage: DeepUsage, readonly retryAfter?: number, readonly providerId?: string | null) {
    super(messages[kind]);
  }
}

function retrySeconds(header: string | null) {
  if (!header) return;
  const seconds = /^\d+$/u.test(header) ? Number(header) : Math.ceil((Date.parse(header) - Date.now()) / 1000);
  return Number.isFinite(seconds) ? Math.max(0, seconds) : undefined;
}

type Envelope = {
  success?: boolean;
  errors?: { code: number }[];
  result?: { model?: string; data?: { index: number; embedding: number[] }[];
    usage?: { prompt_tokens?: number; neurons?: number } };
};

function nonnegative(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

export async function embedCloudflare(values: string[], signal: AbortSignal, reserve?: () => void, hosted = false) {
  const started = performance.now();
  let calls = 0;
  let retryMs = 0;
  const usage = (reported?: NonNullable<Envelope["result"]>["usage"]): DeepUsage => ({
    model: EMBEDDING_MODEL, provider: EMBEDDING_PROVIDER, operation: "embed", providerRequests: calls, retryMs,
    durationMs: performance.now() - started, inputTokens: nonnegative(reported?.prompt_tokens),
    outputTokens: null, costUsd: null, neurons: nonnegative(reported?.neurons),
  });
  signal.throwIfAborted();
  const setup = configuration();
  if (!setup) throw new CloudflareFailure("configuration", 503, usage());
  if (!values.length || values.length > DEEP_LIMITS.batch ||
      values.some((value) => !value.trim() || byteLength(value) > DEEP_LIMITS.embeddingBytes))
    throw new CloudflareFailure("rejected", 400, usage());
  const url = `https://api.cloudflare.com/client/v4/accounts/${setup.account}/ai/run/${EMBEDDING_MODEL}`;
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    reserve?.();
    calls++;
    let failure: CloudflareFailure;
    const timeout = AbortSignal.timeout(6_000);
    const attemptSignal = AbortSignal.any([signal, timeout]);
    try {
      const response = await fetch(url, {
        method: "POST", redirect: "error", signal: attemptSignal,
        headers: { Authorization: `Bearer ${setup.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ input: values, dimensions: EMBEDDING_DIMENSIONS }),
      });
      const body = await response.json().catch(() => null) as Envelope | null;
      attemptSignal.throwIfAborted();
      if (response.ok && body?.success === true) {
        const result = body.result;
        const data = result?.data;
        if (result?.model !== EMBEDDING_MODEL || !Array.isArray(data) || data.length !== values.length ||
            data.some((row, index) => {
              const vector = row?.embedding;
              return row?.index !== index || !Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSIONS ||
                !vector.every((value) => typeof value === "number" && Number.isFinite(value)) ||
                Math.abs(Math.hypot(...vector) - 1) > 0.001;
            })) throw new CloudflareFailure("malformed", 502, usage(result?.usage));
        return { embeddings: data.map(({ embedding }) => embedding), usage: usage(result.usage), providerId: response.headers.get("cf-ray") };
      }
      const status = response.status;
      const codes = Array.isArray(body?.errors) ? body.errors.map((error) => error?.code) : [];
      const kind = codes.includes(3036) || codes.includes(5035) || status === 402 ? "quota"
        : status === 401 || status === 403 ? "authentication"
        : status === 429 ? "rate"
        : status === 408 || status === 504 ? "timeout"
        : status >= 500 ? "temporary"
        : response.ok ? "malformed" : "rejected";
      failure = new CloudflareFailure(kind, response.ok ? 502 : status, usage(), retrySeconds(response.headers.get("Retry-After")), response.headers.get("cf-ray"));
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof CloudflareFailure) throw error;
      failure = new CloudflareFailure(timeout.aborted ? "timeout" : "temporary", timeout.aborted ? 504 : 502, usage());
    }
    if ((hosted && (attempt >= 1 || failure.kind !== "temporary")) || attempt >= 2 || (failure.kind === "rate" && failure.retryAfter === undefined) ||
        !["rate", "temporary", "timeout"].includes(failure.kind) || (failure.retryAfter ?? 0) > 4) throw failure;
    const waitMs = Math.max((failure.retryAfter ?? 0) * 1_000, 300 * 2 ** attempt + Math.random() * 200);
    retryMs += waitMs;
    await delay(waitMs, undefined, { signal });
  }
}
