import { byteLength, DEEP_LIMITS, deepRequestSchema, passageId } from "../deep/contracts.ts";
import { judgmentFits, judgmentRequest, serializeJudgment, statements, summarizeJudgment } from "../deep/judge.ts";
import { prepareChunks } from "../deep/retrieval.ts";
import { GatewayFailure, gatewayConfigured, judgeDeep } from "./deep-gateway.ts";
import { CloudflareFailure, cloudflareConfigured, embedCloudflare } from "./deep-cloudflare.ts";

let active = false;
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
  if (!port) return response({ available: false, state: process.env.NODE_ENV === "development" && !process.env.VERCEL ? "local-disabled" : "disabled" });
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
  if (total >= cap) return { error: `The local Deep spending guard reached its ${name} request limit. Check provider usage before restarting.` };
  const now = Date.now();
  while (recent.length && now - recent[0] >= 60_000) recent.shift();
  if (recent.length >= perMinute) return {
    error: `Deep reached its local ${name} request limit. Wait and retry.`,
    retryAfter: Math.ceil((60_000 - (now - recent[0])) / 1000),
  };
}

class LocalLimit extends Error {
  constructor(readonly limit: NonNullable<ReturnType<typeof providerLimit>>) { super(limit.error); }
}

export async function deepPost(request: Request) {
  const port = localPort();
  if (!port) return response({ error: "Deep cloud inference is disabled. Use the restricted local setup to test it." }, 403);
  const host = request.headers.get("host");
  if (!isLocalHost(host, port) || request.headers.get("origin") !== `http://${host}`) {
    return response({ error: "Deep accepts requests from the local Playground only." }, 403);
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return response({ error: "Send JSON." }, 415);
  if (Number(request.headers.get("content-length")) > DEEP_LIMITS.bodyBytes)
    return response({ error: "Request exceeds the size limit." }, 413);
  if (active) return response({ error: "Deep is busy. Wait for the current request to finish.", code: "local-busy" }, 429, 2);
  const timeout = AbortSignal.timeout(DEEP_LIMITS.timeoutMs);
  const signal = AbortSignal.any([request.signal, timeout]);
  active = true;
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
    function reserve(provider: keyof typeof budgets) {
      signal.throwIfAborted();
      const limit = providerLimit(provider);
      if (limit) throw new LocalLimit(limit);
      budgets[provider].total++;
      budgets[provider].recent.push(Date.now());
    }
    if (data.operation === "embed") {
      if (data.values.some((value) => !value.trim() || byteLength(value) > DEEP_LIMITS.embeddingBytes))
        return response({ error: "One or more embedding inputs exceed the supported size." }, 400);
      return response(await embedCloudflare(data.values, signal, () => reserve("cloudflare")));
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
      answer: data.answer, atomic: data.atomic, evidence, targets: data.targets,
      coverage: data.operation === "full" && !data.partialReference ? "full" as const : "retrieved" as const,
    };
    if (!requested.length || !evidence.length) {
      const claims = judgmentRequest(judgeInput).requested.map(({ id }) =>
        ({ id, verdict: "unsupported", evidenceIds: [], reason: "The search found no evidence for this statement." }));
      return response(summarizeJudgment(judgeInput, { claims }, []));
    }
    const prompt = serializeJudgment(judgeInput);
    if (!judgmentFits(prompt))
      return response({ error: "The serialized evidence exceeds Deep’s prompt budget. Shorten the reference." }, 400);
    const { output, usage } = await judgeDeep(prompt, signal, () => reserve("gateway"));
    return response(summarizeJudgment(judgeInput, output, [usage]));
  } catch (error) {
    if (signal.aborted) return response({ error: timeout.aborted ? "Deep timed out. Try a smaller evaluation." : "Deep was cancelled." }, timeout.aborted ? 504 : 499);
    if (error instanceof LocalLimit) return response({ error: error.message, code: "local-throttle" }, 429, error.limit.retryAfter);
    if (error instanceof CloudflareFailure) {
      const status = error.kind === "quota" || error.kind === "rate" ? 429 :
        error.kind === "configuration" || error.kind === "authentication" ? 503 :
        error.kind === "timeout" ? 504 : error.status === 400 ? 400 : 502;
      return response({ error: error.message, code: `cloudflare-${error.kind}`, provider: "cloudflare",
        upstreamStatus: error.status, usage: error.usage }, status, error.retryAfter);
    }
    if (error instanceof GatewayFailure) {
      const message = error.status === 429 ? "Gateway rate limit reached. Try again later."
        : error.status === 402 ? "The Gateway spending limit or credit balance blocked this request."
        : error.status === 401 ? "Vercel AI Gateway rejected the API key (401). Check the key in .env.local and restart the server."
        : error.status === 403 ? `Vercel AI Gateway refused access to ${error.usage.model} (403). Check your Gateway team’s model access and available credits.`
        : "Gateway could not complete the request. Try again later.";
      return response({ error: message, usage: error.usage, gatewayStatus: error.status, provider: "gateway", ...(process.env.NODE_ENV === "development" ? { diagnostic: developmentDiagnostic(error) } : {}) }, error.status === 429 ? 429 : 502, error.retryAfter);
    }
    return response({ error: "Deep could not validate the evaluation. Try a shorter answer." }, 422);
  } finally {
    active = false;
  }
}
