import type { DeepResult, DeepUsage, EvaluationInput, Evidence, SourceText } from "../engine/types";
import { INPUT_LIMITS } from "../engine/evaluate";
import { fitRetrievedEvidence, fullReferenceFits, statements, summarizeClaims } from "./judge";
import {
  DEEP_LIMITS, EMBEDDING_DIMENSIONS, INDEX_VERSION, passageId, validEvidence, type DeepRequest,
} from "./contracts";
import {
  embeddingQuery, embeddingText, isPreparedIndex, normalizedVectors, prepareChunks, provisionalQueries, rankEvidence, validVectors, type Chunk, type PreparedIndex,
} from "./retrieval";
import type { SavedIndex } from "./cache";
import type { DeepWork } from "./deep.worker";

export type DeepStage = "Preparing sections…" | `Preparing search index · page chunks ${number}/${number}` |
  "Finding evidence…" | "Checking claims…" | "Double-checking findings…" | "Expanding evidence search…" | "Validating results…";

export class DeepRequestError extends Error {
  constructor(message: string, readonly status: number, readonly usage?: DeepUsage,
    readonly code?: string, readonly retryAfter?: string | null) { super(message); }

  get keywordFallback() {
    return ["cloudflare-configuration", "cloudflare-authentication", "cloudflare-quota", "cloudflare-rate",
      "cloudflare-temporary", "cloudflare-timeout", "cloudflare-malformed"].includes(this.code ?? "");
  }
}

type BenchmarkContext = {id:string; observed:DeepUsage[]};
async function post<T>(endpoint: string, request: DeepRequest, signal: AbortSignal, context?:BenchmarkContext): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (context) {
    headers["X-Benchmark-Run"] = context.id;
    headers["X-Benchmark-Operation"] = crypto.randomUUID();
  }
  if (typeof window === "undefined") headers.Origin = new URL(endpoint).origin;
  const response = await fetch(endpoint, {
    method: "POST", headers, redirect: "error",
    body: JSON.stringify(request), signal, cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (context && data?.usage) context.observed.push(...(Array.isArray(data.usage) ? data.usage : [data.usage]));
  signal.throwIfAborted();
  if (!response.ok || !data) throw new DeepRequestError(data?.error ?? "Deep could not read the server response. Try again.",
    response.status, data?.usage, data?.code, response.headers.get("Retry-After"));
  return data as T;
}

function work<T>(task: DeepWork, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  if (typeof Worker === "undefined") {
    const result = task.type === "prepare" ? prepareChunks(task.sources) :
      rankEvidence(task.indexes, task.queries, task.vectors, task.expanded, task.lexicalQueries);
    return Promise.resolve(result as T);
  }
  const worker = new Worker(new URL("./deep.worker.ts", import.meta.url), { type: "module", name: "pinocchio-deep" });
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      worker.terminate();
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }) => {
      cleanup();
      if (data.error) reject(new Error(data.error));
      else resolve(data.result as T);
    };
    worker.onerror = () => {
      cleanup();
      reject(new Error("The document search worker failed. Try again."));
    };
    try { worker.postMessage(task); } catch (error) { cleanup(); reject(error); }
  });
}

const sameSources = (a: readonly SourceText[], b: readonly SourceText[]) =>
  a.length === b.length && a.every((source, i) =>
    source.sourceId === b[i].sourceId && source.page === b[i].page && source.text === b[i].text);

function readdress(index: SavedIndex, sourceId: string): SavedIndex {
  return { ...index, chunks: index.chunks.map((chunk) => {
    const evidence = { ...chunk.evidence, sourceId };
    evidence.passageId = passageId(evidence, evidence.start, evidence.end);
    return { ...chunk, evidence };
  }) };
}

async function fingerprint(sources: readonly SourceText[]) {
  const bytes = new TextEncoder().encode(JSON.stringify(sources.map(({ page, text }) => [page, text])));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return INDEX_VERSION + ":" + [...new Uint8Array(hash)].map((v) => v.toString(16).padStart(2, "0")).join("");
}

async function embeddings(endpoint: string, values: string[], signal: AbortSignal, context?: BenchmarkContext) {
  const { embeddings, usage } = await post<{ embeddings: number[][]; usage: DeepUsage }>(
    endpoint, { operation: "embed", values, consent: true }, signal, context,
  );
  return { vectors: normalizedVectors(embeddings, values.length), usage };
}

type Prepared = { key: string; sources: SourceText[]; index: PreparedIndex; example: boolean;
  pending?: { vectors: Float32Array; completed: number } };
export class DeepSession {
  private prepared = new Map<string, Prepared>();
  private busy = false;
  private lastPreparation?: { sources: readonly SourceText[]; usage: DeepUsage[]; durationMs: number };

  constructor(readonly endpoint = "/api/deep", private readonly benchmark?:BenchmarkContext) {}

  // Independent busy flags and usage buffers, immutable completed vectors shared.
  // Benchmark preparation is serialized by the adapter.
  benchmarkWorker(id:string, observed:DeepUsage[]) {
    const worker = new DeepSession(this.endpoint, {id, observed});
    worker.prepared = this.prepared;
    return worker;
  }

  documentStatus(id: string) {
    const entry = this.prepared.get(id);
    if (entry?.index.vectors) return "Hybrid ready";
    if (entry?.example) return "Keyword index";
    if (entry?.pending?.completed) return "Index paused";
    return "Text ready";
  }

  retain(ids: string[]) {
    for (const id of this.prepared.keys()) if (!ids.includes(id)) this.prepared.delete(id);
    if (this.lastPreparation?.sources.some(({ sourceId }) => !ids.includes(sourceId))) this.lastPreparation = undefined;
  }

  reset() {
    this.prepared.clear();
    this.lastPreparation = undefined;
  }

  useExample(sources: SourceText[], index: PreparedIndex) {
    if (!isPreparedIndex(index, sources)) throw new Error("The example search index is invalid.");
    this.prepared.set(sources[0].sourceId, { key: "", sources, index, example: true });
  }

  async prepare(sources: SourceText[], signal: AbortSignal, persistent: boolean) {
    const id = sources[0].sourceId;
    const existing = this.prepared.get(id);
    if (existing && sameSources(existing.sources, sources)) return existing;
    const key = await fingerprint(sources);
    let index: PreparedIndex | undefined;
    let pending: Prepared["pending"];
    const reusable = [...this.prepared.values()].find((entry) => entry.key === key && entry.index.vectors);
    if (reusable) index = readdress(reusable.index, id);
    if (!index && persistent) {
      const cached = await import("./cache").then(({ readIndex }) => readIndex(key)).catch(() => undefined);
      if (cached) {
        const addressed = readdress(cached, id);
        if (addressed.completed === undefined) {
          if (isPreparedIndex(addressed, sources) && addressed.vectors) index = addressed;
        } else {
          const { completed, vectors, chunks } = addressed;
          if (Number.isInteger(completed) && completed > 0 && completed < chunks.length &&
              completed % DEEP_LIMITS.batch === 0 && validVectors(vectors, completed) && isPreparedIndex({ chunks }, sources)) {
            index = { chunks };
            const buffer = new Float32Array(chunks.length * EMBEDDING_DIMENSIONS);
            buffer.set(vectors);
            pending = { vectors: buffer, completed };
          }
        }
      }
    }
    if (!index) {
      index = { chunks: await work<Chunk[]>({ type: "prepare", sources }, signal) };
    }
    signal.throwIfAborted();
    const entry: Prepared = { key, sources, index, example: false, pending };
    this.prepared.set(id, entry);
    return entry;
  }

  needsPreparation(sources: readonly SourceText[], answer = "", atomic?: true) {
    if (fullReferenceFits(sources, answer, atomic)) return false;
    const groups = new Map<string, SourceText[]>();
    for (const source of sources) {
      const group = groups.get(source.sourceId) ?? [];
      group.push(source);
      groups.set(source.sourceId, group);
    }
    return [...groups.entries()].some(([id, group]) => {
      const entry = this.prepared.get(id);
      return !entry || !sameSources(entry.sources, group) || (!entry.example && !entry.index.vectors);
    });
  }

  async run(input: EvaluationInput, options: {
    signal: AbortSignal; persistent?: boolean; prepareOnly?: boolean; keywordOnly?: boolean;
    stage?: (stage: DeepStage) => void; onPreparationUsage?: (usage: DeepUsage) => void;
  }): Promise<DeepResult | null> {
    if (this.busy) {
      throw new Error("Another Deep check is already running.");
    }
    const execute = async () => {
      this.busy = true;
      const deadline = AbortSignal.timeout(options.prepareOnly ? 90_000 : 40_000);
      try {
        return await this.evaluate(input, { ...options, signal: AbortSignal.any([options.signal, deadline]) });
      } catch (error) {
        if (deadline.aborted && !options.signal.aborted) throw new Error(options.prepareOnly ?
          "Index preparation reached its time limit. Retry to resume completed batches." :
          "Deep reached its evaluation time limit.");
        throw error;
      } finally { this.busy = false; }
    };
    if (typeof navigator !== "undefined" && navigator.locks) {
      return navigator.locks.request("pinocchio-deep-evaluate", { ifAvailable: true, mode: this.benchmark ? "shared" : "exclusive" }, (lock) => {
        if (!lock) throw new Error("Another Deep check is already running.");
        return execute();
      });
    }
    return execute();
  }

  private async evaluate(input: EvaluationInput, { signal, persistent = false, prepareOnly = false, keywordOnly = false, stage, onPreparationUsage }: {
    signal: AbortSignal; persistent?: boolean; prepareOnly?: boolean; keywordOnly?: boolean;
    stage?: (stage: DeepStage) => void; onPreparationUsage?: (usage: DeepUsage) => void;
  }) {
    const sources = input.sources ?? [{ sourceId: "reference", text: input.reference }];
    const { answer, atomic } = input;
    if (!sources.some(({ text }) => text.trim()) || (!prepareOnly && !answer.trim()))
      throw new Error("Enter a reference and AI answer.");
    if (!prepareOnly && (answer.length > INPUT_LIMITS.answer || statements(answer, atomic).length > DEEP_LIMITS.claims))
      throw new Error("Deep supports up to 5,000 answer characters and 32 statements.");
    if (sources.reduce((sum, { text }) => sum + text.length, 0) > DEEP_LIMITS.characters)
      throw new Error("Combined text exceeds Deep’s 600,000-character limit.");
    const groups = new Map<string, SourceText[]>();
    const pages = new Set<string>();
    for (const source of sources) {
      const key = JSON.stringify([source.sourceId, source.page ?? null]);
      if (pages.has(key)) throw new Error("Duplicate reference page.");
      pages.add(key);
      const group = groups.get(source.sourceId) ?? [];
      group.push(source);
      groups.set(source.sourceId, group);
    }
    if (groups.size > DEEP_LIMITS.documents + 1 || sources.filter(({ page }) => page !== undefined).length > DEEP_LIMITS.combinedPages)
      throw new Error("Deep supports five active documents and 300 combined PDF pages.");
    const full = fullReferenceFits(sources, answer, atomic);
    const sparsePages = sources.filter(({ extraction }) => extraction === "sparse").length;
    const imagePages = sources.filter(({ extraction }) => extraction === "image").length;
    const partialPdf = sparsePages + imagePages > 0;
    if (full && prepareOnly) return null;
    if (!prepareOnly && !keywordOnly && this.needsPreparation(sources, answer, atomic)) throw new Error("Prepare the search index before checking claims.");
    const preparationUsage: DeepUsage[] = [];
    const usage: DeepUsage[] = [];
    const prior = this.lastPreparation && sameSources(this.lastPreparation.sources, sources) ? this.lastPreparation : undefined;
    let offer: Evidence[] = [];
    let expanded = false;
    let queries: string[] = [];
    let lexicalQueries: string[] = [];
    let strategy: DeepResult["retrieval"]["strategy"] = "full";
    const warnings: string[] = [];
    if (imagePages) warnings.push(`${imagePages} PDF page(s) contain images. Deep checks the extracted text. Review the images in the original PDF.`);
    if (sources.some(({ page }) => page !== undefined)) warnings.push("PDF checks use extracted text. Verify visual details, complex tables, and column reading order in the original.");
    if (sparsePages) warnings.push(`${sparsePages} PDF page(s) contain very little extractable text. Check the original for scans, diagrams or missing content.`);
    const indexes: PreparedIndex[] = [];
    let vectors: Float32Array | undefined;
    const base = { answer, atomic, consent: true as const };
    const fullRequest: DeepRequest = { ...base, operation: "full", partialReference: partialPdf ? true : undefined,
      sources: sources.filter(({ text }) => text.trim()).map(({ sourceId, page, text }) => ({ sourceId, page, text })) };
    if (!full) {
      const started = performance.now();
      const generation = persistent && prepareOnly ? await import("./cache").then(({ cacheGeneration }) =>
        cacheGeneration()).catch(() => undefined) : undefined;
      const entries: Prepared[] = [];
      for (const group of groups.values()) {
        const existing = this.prepared.get(group[0].sourceId);
        if (!existing || !sameSources(existing.sources, group)) stage?.("Preparing sections…");
        entries.push(await this.prepare(group, signal, persistent));
      }
      if (entries.reduce((count, { index }) => count + index.chunks.length, 0) > DEEP_LIMITS.chunks)
        throw new Error("The combined reference exceeds Deep’s search index limit.");
      for (const entry of entries) {
        if (!entry.index.vectors && !entry.example && prepareOnly) {
          const chunks = entry.index.chunks;
          const pending = (entry.pending ??= { vectors: new Float32Array(chunks.length * EMBEDDING_DIMENSIONS), completed: 0 });
          async function checkpoint(key: string, index: SavedIndex, protectedKeys: Set<string>) {
            if (generation === undefined) return;
            await import("./cache").then(({ saveIndex }) =>
              saveIndex(key, index, protectedKeys, generation)).catch(() => undefined);
          }
          const protectedKeys = new Set([...this.prepared.values()].map(({ key }) => key));
          for (let i = pending.completed; i < chunks.length; i += DEEP_LIMITS.batch) {
            stage?.(`Preparing search index · page chunks ${pending.completed}/${chunks.length}`);
            const batch = chunks.slice(i, i + DEEP_LIMITS.batch);
            const result = await embeddings(this.endpoint, batch.map(embeddingText), signal, this.benchmark);
            pending.vectors.set(result.vectors, i * EMBEDDING_DIMENSIONS);
            pending.completed += batch.length;
            const complete = pending.completed === chunks.length;
            const snapshot = complete ? { chunks, vectors: pending.vectors } : generation === undefined ? undefined :
              { chunks, vectors: pending.vectors.slice(0, pending.completed * EMBEDDING_DIMENSIONS), completed: pending.completed };
            if (complete && snapshot) {
              entry.index = snapshot;
              entry.pending = undefined;
            }
            preparationUsage.push(result.usage);
            onPreparationUsage?.(result.usage);
            if (snapshot) await checkpoint(entry.key, snapshot, protectedKeys);
            signal.throwIfAborted();
          }
        }
        indexes.push(entry.index);
      }
      if (prepareOnly) {
        this.lastPreparation = { sources, usage: preparationUsage, durationMs: performance.now() - started };
        return null;
      }
      stage?.("Finding evidence…");
      queries = [...new Set(provisionalQueries(answer, statements(answer, atomic)))];
      if (queries.length > DEEP_LIMITS.queryCount) throw new Error("This answer requires too many search queries.");
      if (!keywordOnly && indexes.some((item) => item.vectors)) {
        const result = await embeddings(this.endpoint, queries.map(embeddingQuery), signal, this.benchmark);
        usage.push(result.usage);
        vectors = result.vectors;
        strategy = "hybrid";
      } else {
        strategy = "lexical";
      }
      if (keywordOnly || indexes.some((item) => !item.vectors))
        warnings.push("At least one reference was searched by keywords only. Relevant passages with different wording may be missed.");
      lexicalQueries = [...new Set(statements(answer, atomic).map(({ hypothesis, text }) => hypothesis ?? text))]
        .filter(query => !queries.includes(query));
      offer = await work<Evidence[]>({ type: "search", indexes, queries, lexicalQueries, vectors, expanded: false }, signal);
    }

    const statementIds = statements(answer, atomic);
    const check = async (request: Extract<DeepRequest, { operation: "full" | "retrieved" }>) => {
      const checked = await post<DeepResult>(this.endpoint, request, signal, this.benchmark);
      usage.push(...checked.usage);
      const coverage = request.operation === "full" && !request.partialReference ? "full" : "retrieved";
      const expected = statementIds.filter(({ id }) => !request.targets || request.targets.includes(id));
      if (checked.mode !== "deep" || checked.coverage !== coverage || checked.claims.length !== expected.length ||
          checked.claims.some((claim, i) => {
            const span = expected[i];
            return claim.start !== span.start || claim.end !== span.end || claim.text !== span.text ||
              claim.id !== `claim:${span.start}:${span.end}` ||
              [...claim.evidence, ...(claim.context ?? [])].some((item) => !validEvidence(sources, item) ||
                (request.operation === "retrieved" && !request.evidence.some((parent) => parent.sourceId === item.sourceId &&
                  parent.page === item.page && parent.start <= item.start && parent.end >= item.end)));
          })) throw new Error("Deep’s findings did not match the original local sources. Run the check again.");
      return checked;
    };
    const fit = (evidence: Evidence[]) => fitRetrievedEvidence({ answer, atomic, coverage: "retrieved", evidence }, sources);
    stage?.("Checking claims…");
    const request = full ? fullRequest : { ...base, operation: "retrieved" as const, evidence: fit(offer) };
    let result = await check(request);
    const repair = result.usage.some(({ providerRequests }) => providerRequests > 0) ? result.validation.affected : [];
    const needsMoreEvidence = !full && result.claims.some((claim) =>
      claim.verdict === "uncertain" && (!claim.unresolved || claim.status === "insufficient-coverage"));
    if (repair.length || needsMoreEvidence) {
      try {
        let followUp: Parameters<typeof check>[0] | undefined = repair.length ? { ...request, targets: repair, feedback: result.validation.feedback } : undefined;
        let widerEvidence = false;
        if (needsMoreEvidence && request.operation === "retrieved") {
          stage?.("Expanding evidence search…");
          const expandedOffer = await work<Evidence[]>({ type: "search", indexes, queries, lexicalQueries, vectors, expanded: true }, signal);
          const wider = fit([...new Map([...request.evidence, ...expandedOffer].map(item => [item.passageId, item])).values()]);
          const previous = new Set(request.evidence.map(({ passageId }) => passageId));
          const addsEvidence = wider.some(({ passageId }) => !previous.has(passageId));
          if (!partialPdf && fullReferenceFits(sources, answer, atomic, true)) {
            followUp = fullRequest;
            widerEvidence = true;
          } else if (addsEvidence) {
            followUp = { ...request, evidence: wider };
            widerEvidence = true;
          }
        }
        if (followUp) {
          stage?.("Double-checking findings…");
          const second = await check(followUp);
          const attempts = [...(result.attempts ?? []), ...(second.attempts ?? [])];
          if (widerEvidence) {
            // A new source can overturn any initial finding. Use the complete
            // reassessment, including rows that now warrant review.
            result = { ...second, attempts };
            expanded = true;
            if (result.coverage === "full") strategy = "full";
          } else {
            const repaired = new Map(second.claims.map((claim) => [claim.id, claim]));
            const claims = result.claims.map((claim) => repaired.get(claim.id) ?? claim);
            const affected = second.validation.affected;
            const unrepaired = result.validation.issues.filter((issue) => issue === "unknown-statement" || issue === "row-limit");
            const issues = [...new Set([...unrepaired, ...second.validation.issues])];
            const complete = !issues.length && !claims.some(({ unresolved, status }) => unresolved && status !== "insufficient-coverage");
            result = { ...result, claims, validation: { complete, issues, affected, feedback: second.validation.feedback }, attempts,
              ...summarizeClaims(claims, result.coverage, complete) };
          }
        }
      } catch (error) {
        signal.throwIfAborted();
        if (this.benchmark) throw error;
        if (error instanceof DeepRequestError && error.usage) usage.push(error.usage);
        warnings.push("The follow-up could not complete. Review the initial findings with their coverage limits.");
      }
    }
    stage?.("Validating results…");
    signal.throwIfAborted();
    return {
      ...result, usage, warnings: [...result.warnings, ...warnings],
      extraction: { sparsePages, imagePages },
      retrieval: { ...result.retrieval, strategy, preparationMs: prior?.durationMs ?? 0, preparationUsage: prior?.usage ?? [], expanded },
    };
  }
}
