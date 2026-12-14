import { byteLength, DEEP_LIMITS, EMBEDDING_BINARY_TYPE, deepRequestSchema, passageId } from "../deep/contracts.ts";
import { judgmentFits, judgmentRequest, statements, summarizeJudgment } from "../deep/judge.ts";
import { normalizedVectors, prepareChunks } from "../deep/retrieval.ts";
import { GatewayFailure, gatewayConfigured, judgeDeep } from "./deep-gateway.ts";
import { CloudflareFailure, cloudflareConfigured, embedCloudflare } from "./deep-cloudflare.ts";

import { createHash } from "node:crypto";
import type { DeepUsage } from "../engine/types";
import { z } from "zod";
import { deepBudget } from "../benchmark/budget";
import { cases, fingerprint } from "../benchmark/data";
import { benchmarkLedger, BudgetError } from "./benchmark-ledger";

let active = 0;
let owner: string | null = null;
const ledger = benchmarkLedger();
const cooldown = { cloudflare: 0, gateway: 0 };
const budgets = {
  cloudflare: { recent: [] as number[], total: 0, cap: 112, perMinute: 32 },
  gateway: { recent: [] as number[], total: 0, cap: 48, perMinute: 16 },
};

function localPort() {
  if (process.env.NODE_ENV !== "development" || process.env.VERCEL) return;
  const localOptIn = process.env.PINOCCHIO_LOCAL_DEEP;
  if (localOptIn !== "1" && !(localOptIn === "from-env" && process.env.PINOCCHIO_HOSTED_ENABLED === "true")) return;
  const port = process.env.PINOCCHIO_LOCAL_DEEP_PORT ?? "3000";
  if (/^[1-9]\d{0,4}$/u.test(port) && Number(port) <= 65535) return port;
}

function isLocalHost(host: string | null, port: string) {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

function response(body: unknown, status = 200, retryAfter?: number) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...(retryAfter !== undefined ? { "Retry-After": String(retryAfter) } : {}) },
  });
}

export function deepStatus(request: Request) {
  const port = localPort();
  if (!port) {
    const hosted = process.env.NODE_ENV === "production" && process.env.PINOCCHIO_HOSTED_ENABLED === "true";
    const available = hosted && gatewayConfigured();
    return response({ available, hosted, state: hosted ? (available ? "ready" : "configuration") : process.env.NODE_ENV === "development" && !process.env.VERCEL ? "local-disabled" : "disabled", embeddingsAvailable: hosted && cloudflareConfigured() });
  }
  if (!isLocalHost(request.headers.get("host"), port)) return response({ available: false, state: "local-address", localUrl: `http://127.0.0.1:${port}` });
  const available = gatewayConfigured();
  return response({ available, state: available ? "ready" : "configuration", embeddingsAvailable: cloudflareConfigured() });
}

async function readBody(request: Request, signal: AbortSignal): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing body");
  const chunks: Uint8Array<ArrayBufferLike>[] = [];
  let size = 0;
  let complete = false;
  const abort = () => void reader.cancel().catch(() => {});
  signal.addEventListener("abort", abort, { once: true });
  try {
    for (;;) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > DEEP_LIMITS.bodyBytes) throw new RangeError("Request exceeds the size limit.");
      chunks.push(value);
    }
    signal.throwIfAborted();
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    complete = true;
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } finally {
    signal.removeEventListener("abort", abort);
    if (!complete) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// Provider messages can echo prompts or credentials. Emit only recognized,
// source-independent message text and known error names.
function developmentDiagnostic(error: GatewayFailure) {
  const cause = error.cause;
  const name = cause instanceof Error ? cause.name : "";
  const knownName = /^(?:Gateway[A-Za-z]+Error|AI_[A-Za-z]+Error|AbortError|TimeoutError|TypeError|Error)$/u;
  const schemaMessage = "The specified schema produces a constraint that has too many states for serving.";
  return {
    type: knownName.test(name) ? name : "UnknownError",
    message: cause instanceof Error && cause.message.startsWith(schemaMessage)
      ? schemaMessage : "Upstream detail withheld because it may include request data.",
    upstreamStatus: error.status,
    operation: error.operation,
    model: error.usage.model,
    providerRequests: error.usage.providerRequests,
  };
}

function providerLimit(provider: keyof typeof budgets) {
  const { total, cap, recent, perMinute } = budgets[provider];
  const name = provider === "gateway" ? "Gateway" : "Cloudflare";
  if (total >= cap) return { error: `Deep’s per-process spending guard reached its ${name} request limit. Check provider usage before restarting.` };
  const now = Date.now();
  if (cooldown[provider] > now) return {
    error: `${name} asked Deep to wait before sending more requests.`,
    upstream: true,
    retryAfter: Math.ceil((cooldown[provider] - now) / 1000),
  };
  while (recent.length && now - recent[0] >= 60_000) recent.shift();
  if (recent.length >= perMinute) return {
    error: `Deep reached its per-process ${name} request limit. Wait and retry.`,
    retryAfter: Math.ceil((60_000 - (now - recent[0])) / 1000),
  };
}

class LocalLimit extends Error {
  constructor(readonly limit: NonNullable<ReturnType<typeof providerLimit>>) { super(limit.error); }
}

const enrollment = z.strictObject({
  id:z.uuid(), consent:z.literal(true), resume:z.boolean(), fingerprint:z.string().length(64),
  caseIds:z.array(z.string().max(96)).min(1).max(30),
  tracks:z.array(z.enum(["atomic","end-to-end"])).min(1).max(2),
  engineVersion:z.string().max(128), runtime:z.string().max(256),
  gateway:z.number().int().min(1).max(48), cloudflare:z.number().int().min(0).max(112),
  maxUsd:z.number().min(0.02).max(2.08), concurrency:z.union([z.literal(1),z.literal(2)]),
});
async function enroll(request:Request, signal:AbortSignal) {
  const result = enrollment.safeParse(await readBody(request,signal));
  if (!result.success) return response({error:"Invalid Deep authorization."},400);
  const {id,resume,...config} = result.data;
  const selected = config.caseIds.flatMap(key => cases.filter(item => item.id === key));
  if (new Set(selected).size !== config.caseIds.length || new Set(config.tracks).size !== config.tracks.length ||
      await fingerprint(selected) !== config.fingerprint)
    return response({error:"Unknown or mismatched benchmark selection."},400);
  if (!gatewayConfigured()) return response({error:"Configure Gateway before starting Deep."},503);
  const plan = deepBudget(selected,config.tracks);
  if (plan.cloudflare && !cloudflareConfigured()) return response({error:"Configure Cloudflare before indexing."},503);
  if (config.gateway > plan.gateway || config.cloudflare > plan.cloudflare)
    return response({error:"Selected requests exceed this selection’s budget."},400);
  const signature = createHash("sha256").update(JSON.stringify(config)).digest("hex");
  signal.throwIfAborted();
  ledger.start(id,{signature,sample:plan.sample,gateway:config.gateway,cloudflare:config.cloudflare,
    concurrency:config.concurrency,remainingCents:Math.floor(config.maxUsd*100 + 1e-8),
    caseIds:config.caseIds,tracks:config.tracks},resume);
  return response({authorized:true});
}

function denied(error:unknown, usage?:unknown) {
  return error instanceof BudgetError
    ? response({error:error.message,code:error.retryAfter ? "local-throttle" : "budget",usage},429,error.retryAfter)
    : response({error:"The local benchmark ledger is unavailable. Check the development server.",code:"budget",usage},503);
}

export async function deepPost(request: Request) {
  const port = localPort();
  const hosted = !port && process.env.NODE_ENV === "production" && process.env.PINOCCHIO_HOSTED_ENABLED === "true";
  if (!port && !hosted) return response({ error: "Deep cloud inference is disabled." }, 403);
  const host = request.headers.get("host");
  const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwardedProtocol === "http" || forwardedProtocol === "https"
    ? forwardedProtocol
    : new URL(request.url).protocol.replace(":", "");
  const publicHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || host;
  const expectedOrigin = port ? `http://${host}` : publicHost ? `${protocol}://${publicHost}` : new URL(request.url).origin;
  if ((port && !isLocalHost(host, port)) || request.headers.get("origin") !== expectedOrigin) {
    return response({ error: "Deep accepts same-origin requests only." }, 403);
  }
  if (hosted && (request.method !== "POST" || request.headers.has("x-benchmark-run") || request.headers.has("x-benchmark-operation")))
    return response({ error: "Live Deep benchmarks are available only in local development." }, 403);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return response({ error: "Send JSON." }, 415);
  if (Number(request.headers.get("content-length")) > DEEP_LIMITS.bodyBytes)
    return response({ error: "Request exceeds the size limit." }, 413);

  const started = performance.now();
  const timeout = AbortSignal.timeout(hosted ? 14_000 : DEEP_LIMITS.timeoutMs);
  const signal = AbortSignal.any([request.signal, timeout]);
  if (request.method === "PUT") {
    try { return await enroll(request,signal); } catch (error) { return denied(error); }
  }
  const id = request.headers.get("x-benchmark-run");
  const operationId = request.headers.get("x-benchmark-operation");
  let concurrency = 1;
  if (id !== null) {
    if (!z.uuid().safeParse(operationId).success) return response({error:"Invalid benchmark request."},400);
    try { concurrency = ledger.concurrency(id); } catch (error) { return denied(error); }
  }
  if (active && (owner !== id || active >= concurrency))
    return response({ error: "Deep is busy. Wait for the current request to finish.", code: "local-busy" }, 429, 2);
  owner = id;
  active++;
  let attempts = 0;
  let service: keyof typeof budgets = "gateway";
  let operation: "index" | "query" | "full" | "retrieved" | "request" = "request";
  function finish(body: unknown, status: number, usage?: DeepUsage, retryAfter?: number, code?: string, providerId?: unknown) {
    const result = body instanceof Response ? body : response(body, status, retryAfter);
    if (!hosted) return result;
    const durationMs = Math.round(performance.now() - started);
    result.headers.set("Server-Timing", `deep;dur=${durationMs}${usage ? `, ${service};dur=${Math.round(usage.durationMs)}` : ""}`);
    console.info("deep.request", {
      operation, status, durationMs, code, attempts, retryAfter,
      provider: attempts ? service : undefined, providerMs: usage?.durationMs, retryMs: usage?.retryMs,
      requestId: request.headers.get("x-vercel-id") ?? undefined,
      providerId: typeof providerId === "string" && /^[a-zA-Z0-9_-]{1,128}$/u.test(providerId) ? providerId : undefined,
    });
    return result;
  }
  const attemptedUsage = () => attempts ? {provider:service,providerRequests:attempts,model:"unknown",costUsd:null,inputTokens:null,outputTokens:null,durationMs:performance.now() - started} : undefined;
  try {
    let input;
    try {
      input = deepRequestSchema.safeParse(await readBody(request, signal));
    } catch (error) {
      if (signal.aborted) throw error;
      if (error instanceof RangeError) return response({ error: "Request exceeds the size limit." }, 413);
      return response({ error: "Invalid JSON request." }, 400);
    }
    if (!input.success) return response({ error: "Invalid Deep input or missing cloud consent." }, 400);
    const data = input.data;
    operation = data.operation === "embed" ?
      data.values.every((value) => value.startsWith("task: search result | query: ")) ? "query" : "index" :
      data.operation;
    if (id) {
      const allowed = ledger.selection(id);
      const selected = cases.filter(item => allowed.caseIds.includes(item.id));
      if (data.operation === "embed" ? !allowed.cloudflare :
        !allowed.tracks.includes(data.atomic ? "atomic":"end-to-end") ||
        !selected.some(item => (data.atomic ? item.claims.some(claim=>claim.standalone === data.answer) : item.answer === data.answer) &&
          (data.operation === "full" ? JSON.stringify(data.sources) === JSON.stringify(item.sources) :
           data.evidence.every(entry => item.sources.some(source => source.sourceId === entry.sourceId &&
             source.page === entry.page && source.text.slice(entry.start,entry.end) === entry.quote)))))
        return response({error:"Input is outside the authorized benchmark selection."},403);
    }
    function reserve(provider: keyof typeof budgets) {
      signal.throwIfAborted();
      const limit = hosted ? providerLimit(provider) : undefined;
      if (limit) throw new LocalLimit(limit);
      if (!hosted && !id) ledger.checkCooldown();
      if (id && operationId) {
        try { ledger.reserve(id,operationId,provider,attempts === 0); }
        catch (error) { throw error instanceof BudgetError ? error : new BudgetError("Deep could not reserve the local quota."); }
      }
      service = provider;
      attempts++;
      if (hosted) {
        budgets[provider].total++;
        budgets[provider].recent.push(Date.now());
      }
    }
    if (data.operation === "embed") {
      if (data.values.some((value) => !value.trim() || byteLength(value) > DEEP_LIMITS.embeddingBytes))
        return response({ error: "One or more embedding inputs exceed the supported size." }, 400);
      const { providerId, ...result } = await embedCloudflare(data.values, signal, () => reserve("cloudflare"), hosted);
      if (request.headers.get("accept") === EMBEDDING_BINARY_TYPE) {
        const vectors = normalizedVectors(result.embeddings, data.values.length);
        const bytes = new ArrayBuffer(vectors.length * 4);
        const view = new DataView(bytes);
        vectors.forEach((value, i) => view.setFloat32(i * 4, value, true));
        const packed = new Response(bytes, { headers: {
          "Content-Type": EMBEDDING_BINARY_TYPE, "Cache-Control": "no-store",
          "X-Deep-Usage": JSON.stringify(result.usage),
        } });
        return finish(packed, 200, result.usage, undefined, undefined, providerId);
      }
      return finish(result, 200, result.usage, undefined, undefined, providerId);
    }
    if (!gatewayConfigured()) return response({ error: "Set the server-side Gateway key and allowlisted judge model." }, 503);
    const requested = statements(data.answer, data.atomic);
    if (requested.length > DEEP_LIMITS.claims)
      return response({ error: "This answer exceeds Deep’s 32-statement limit. Split it into smaller answers." }, 400);
    if (data.targets?.some((id) => !requested.some((span) => span.id === id)))
      return response({ error: "An unknown statement was requested for repair." }, 400);
    const addresses = new Set<string>();
    if (data.operation === "full") {
      if (!data.sources.some(({ text }) => text.trim()) ||
        data.sources.reduce((sum, { text }) => sum + byteLength(text), 0) > DEEP_LIMITS.expandedFullBytes)
        return response({ error: "This reference requires indexed retrieval." }, 400);
      for (const source of data.sources) {
        const address = JSON.stringify([source.sourceId, source.page ?? null]);
        if (addresses.has(address)) return response({ error: "Duplicate source or page." }, 400);
        addresses.add(address);
      }
    } else {
      if (data.evidence.reduce((sum, { quote }) => sum + byteLength(quote), 0) > DEEP_LIMITS.evidenceBytes)
        return response({ error: "The retrieved evidence exceeds the context limit." }, 400);
      for (const item of data.evidence) {
        if (addresses.has(item.passageId) || item.end - item.start !== item.quote.length ||
          !item.quote.trim() || passageId(item, item.start, item.end) !== item.passageId) {
          return response({ error: "Invalid or duplicate evidence range." }, 400);
        }
        addresses.add(item.passageId);
      }
    }
    const documents = new Set((data.operation === "full" ? data.sources : data.evidence).map(({ sourceId }) => sourceId));
    if (documents.size > DEEP_LIMITS.documents + 1) return response({ error: "Too many reference sources." }, 400);

    const evidence = data.operation === "full"
      ? prepareChunks(data.sources, false).map((chunk) => chunk.evidence)
      : data.evidence;
    const judgeInput = {
      answer: data.answer, atomic: data.atomic, evidence, targets: data.targets, feedback: data.feedback,
      coverage: data.operation === "full" && !data.partialReference ? "full" as const : "retrieved" as const,
    };
    const prepared = judgmentRequest(judgeInput);
    if (!requested.length || !evidence.length) {
      const claims = prepared.requested.map(({ id }) =>
        ({ id, verdict: "unsupported", evidenceIds: [], reason: "The search found no evidence for this statement." }));
      return response(summarizeJudgment(judgeInput, { claims }, [], prepared));
    }
    const prompt = JSON.stringify(prepared.prompt);
    if (!judgmentFits(prompt))
      return response({ error: "The serialized evidence exceeds Deep’s prompt budget. Shorten the reference." }, 400);
    const { output, usage, providerId } = await judgeDeep(prompt, signal, () => reserve("gateway"), hosted);
    return finish(summarizeJudgment(judgeInput, output, [usage], prepared), 200, usage, undefined, undefined, providerId);
  } catch (error) {
    if (error instanceof BudgetError) return denied(error,attemptedUsage());
    if (!hosted && (error instanceof CloudflareFailure || error instanceof GatewayFailure) && error.retryAfter) {
      try { ledger.defer(error.retryAfter); } catch { return denied(undefined,attemptedUsage()); }
    }
    if (signal.aborted) {
      const failure = error instanceof GatewayFailure || error instanceof CloudflareFailure ? error : undefined;
      const usage = failure?.usage ?? attemptedUsage();
      const cancelled = request.signal.aborted;
      const code = cancelled ? "cancelled" : operation === "index" || operation === "query" ? "cloudflare-timeout" : operation === "request" ? "request-timeout" : "gateway-timeout";
      const message = cancelled ? "Deep was cancelled."
        : operation === "index" ? "Cloudflare took too long to prepare this batch. Retry to resume the index."
        : operation === "query" ? "Cloudflare took too long to find evidence. Retry or choose keyword search."
        : operation === "request" ? "The Deep request did not arrive in time. Check your connection and retry."
        : "Vercel AI Gateway took too long to check the claims. Retry the evaluation.";
      return finish({ usage, error: message, code }, cancelled ? 499 : 504, usage, undefined, code, failure?.providerId);
    }
    if (error instanceof LocalLimit) {
      const usage = attemptedUsage();
      const code = "upstream" in error.limit && (operation === "index" || operation === "query") ? "cloudflare-rate" : "local-throttle";
      return finish({ error: error.message, code, usage }, 429, usage, error.limit.retryAfter, code);
    }
    const retryAfter = error instanceof CloudflareFailure || error instanceof GatewayFailure
      ? error.retryAfter ?? (hosted && (error instanceof CloudflareFailure ? error.kind === "rate" : error.status === 429) ? 10 : undefined)
      : undefined;
    if (hosted && retryAfter && (error instanceof CloudflareFailure || error instanceof GatewayFailure)) {
      const provider = error instanceof CloudflareFailure ? "cloudflare" : "gateway";
      cooldown[provider] = Math.max(cooldown[provider], Date.now() + retryAfter * 1000);
    }
    if (error instanceof CloudflareFailure) {
      const status = error.kind === "quota" || error.kind === "rate" ? 429 :
        error.kind === "configuration" || error.kind === "authentication" ? 503 :
        error.kind === "timeout" ? 504 : error.status === 400 ? 400 : 502;
      const code = `cloudflare-${error.kind}`;
      const message = operation === "query" && error.kind === "timeout"
        ? "Cloudflare took too long to find evidence. Retry or choose keyword search." : error.message;
      return finish({ error: message, code, provider: "cloudflare", upstreamStatus: error.status, usage: error.usage },
        status, error.usage, retryAfter, code, error.providerId);
    }
    if (error instanceof GatewayFailure) {
      const timedOut = error.status === 408 || error.status === 504;
      const message = timedOut ? "Vercel AI Gateway timed out while checking claims. Retry the evaluation."
        : error.status === 429 ? "Gateway is rate limited. Wait and try again."
        : error.status === 402 ? "The Gateway spending limit or credit balance blocked this request."
        : error.status === 401 ? hosted
          ? "Vercel AI Gateway rejected the server credentials. Try again later or switch to Quick or Semantic."
          : "Vercel AI Gateway rejected the API key (401). Check the key in .env.local and restart the server."
        : error.status === 403 ? `Vercel AI Gateway refused access to ${error.usage.model} (403). Check your Gateway team’s model access and available credits.`
        : "Gateway could not complete the request. Try again later.";
      const code = timedOut ? "gateway-timeout" : "gateway-" + error.status;
      return finish({ error: message, code, usage: error.usage, gatewayStatus: error.status, provider: "gateway",
        ...(process.env.NODE_ENV === "development" ? { diagnostic: developmentDiagnostic(error) } : {}) },
        timedOut ? 504 : error.status === 429 ? 429 : 502, error.usage, retryAfter, code, error.providerId);
    }
    return response({ error: "Deep could not validate the evaluation. Try a shorter answer." }, 422);
  } finally {
    active--;
    if (!active) owner = null;
  }
}
