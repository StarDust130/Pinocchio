import type { DeepResult, DeepUsage, EvaluationInput, Evidence, SourceText } from "../engine/types";
import { INPUT_LIMITS } from "../engine/evaluate";
import { statements, summarizeClaims } from "./judge";
import {
  byteLength, DEEP_LIMITS, EMBEDDING_DIMENSIONS, INDEX_VERSION, passageId, validEvidence, type DeepRequest,
} from "./contracts";
import {
  embeddingText, isPreparedIndex, normalizedVectors, prepareChunks, provisionalQueries, rankEvidence, type Chunk, type PreparedIndex,
} from "./retrieval";
import type { DeepWork } from "./deep.worker";

export type DeepStage = "Preparing sections…" | `Preparing search index · page chunks ${number}/${number}` |
  "Finding evidence…" | "Checking claims…" | "Repairing incomplete judgments…" | "Expanding evidence search…" | "Validating results…";

export class DeepRequestError extends Error {
  constructor(message: string, readonly status: number, readonly usage?: DeepUsage) { super(message); }
}

async function post<T>(endpoint: string, request: DeepRequest, signal: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (typeof window === "undefined") headers.Origin = new URL(endpoint).origin;
  const response = await fetch(endpoint, {
    method: "POST", headers, redirect: "error",
    body: JSON.stringify(request), signal, cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) throw new DeepRequestError(data.error ?? "Deep failed. Try again.", response.status, data.usage);
  return data as T;
}

function work<T>(task: DeepWork, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  if (typeof Worker === "undefined") {
    const result = task.type === "prepare" ? prepareChunks(task.sources) :
      rankEvidence(task.indexes, task.queries, task.vectors, task.expanded);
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

function readdress(index: PreparedIndex, sourceId: string): PreparedIndex {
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

async function embeddings(endpoint: string, values: string[], signal: AbortSignal) {
  const { embeddings, usage } = await post<{ embeddings: number[][]; usage: DeepUsage }>(
    endpoint, { operation: "embed", values, consent: true }, signal,
  );
  return { vectors: normalizedVectors(embeddings, values.length), usage };
}

type Prepared = { key: string; sources: SourceText[]; index: PreparedIndex; example: boolean;
  pending?: { vectors: Float32Array; completed: number } };
export class DeepSession {
  private prepared = new Map<string, Prepared>();
  private busy = false;

  constructor(private readonly endpoint = "/api/deep") {}

  documentStatus(id: string) {
    const entry = this.prepared.get(id);
    if (entry?.index.vectors) return "Hybrid ready";
    if (entry?.example) return "Keyword index";
    if (entry?.pending?.completed) return "Index paused";
    return "Text ready";
  }

  retain(ids: string[]) {
    for (const id of this.prepared.keys()) if (!ids.includes(id)) this.prepared.delete(id);
  }

  reset() {
    this.prepared.clear();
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
    let index;
    if (persistent) {
      const cached = await import("./cache").then(({ readIndex }) => readIndex(key)).catch(() => undefined);
      if (cached) {
        const addressed = readdress(cached, id);
        if (isPreparedIndex(addressed, sources)) index = addressed;
      }
    }
    if (!index) {
      index = { chunks: await work<Chunk[]>({ type: "prepare", sources }, signal) };
    }
    signal.throwIfAborted();
    const entry = { key, sources, index, example: false };
    this.prepared.set(id, entry);
    return entry;
  }

  needsPreparation(sources: readonly SourceText[]) {
    if (sources.reduce((sum, { text }) => sum + byteLength(text), 0) <= DEEP_LIMITS.fullBytes) return false;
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
    signal: AbortSignal; persistent?: boolean; prepareOnly?: boolean;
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
      return navigator.locks.request("pinocchio-deep-evaluate", { ifAvailable: true }, (lock) => {
        if (!lock) throw new Error("Another Deep check is already running.");
        return execute();
      });
    }
    return execute();
  }

  private async evaluate(input: EvaluationInput, { signal, persistent = false, prepareOnly = false, stage, onPreparationUsage }: {
    signal: AbortSignal; persistent?: boolean; prepareOnly?: boolean;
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
    const full = sources.reduce((sum, { text }) => sum + byteLength(text), 0) <= DEEP_LIMITS.fullBytes;
    const sparsePages = sources.filter(({ extraction }) => extraction === "sparse").length;
    if (full && prepareOnly) return null;
    if (!prepareOnly && this.needsPreparation(sources)) throw new Error("Prepare the search index before checking claims.");
    const preparationUsage: DeepUsage[] = [];
    const usage: DeepUsage[] = [];
    let preparationMs = 0;
    let offer: Evidence[] = [];
    let expanded = false;
    let queries: string[] = [];
    let strategy: DeepResult["retrieval"]["strategy"] = "full";
    const warnings: string[] = [];
    if (sparsePages) warnings.push(`${sparsePages} PDF page(s) contain very little extractable text. Check the original for scans, diagrams or missing content.`);
    const indexes: PreparedIndex[] = [];
    let vectors: Float32Array | undefined;
    const base = { answer, atomic, consent: true as const };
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
        if (!entry.index.vectors && !entry.example) {
          const chunks = entry.index.chunks;
          const pending = (entry.pending ??= { vectors: new Float32Array(chunks.length * EMBEDDING_DIMENSIONS), completed: 0 });
          for (let i = pending.completed; i < chunks.length; i += DEEP_LIMITS.batch) {
            stage?.(`Preparing search index · page chunks ${pending.completed}/${chunks.length}`);
            const batch = chunks.slice(i, i + DEEP_LIMITS.batch);
            const result = await embeddings(this.endpoint, batch.map(embeddingText), signal);
            preparationUsage.push(result.usage);
            onPreparationUsage?.(result.usage);
            pending.vectors.set(result.vectors, i * EMBEDDING_DIMENSIONS);
            pending.completed += batch.length;
          }
          signal.throwIfAborted();
          entry.index = { chunks, vectors: pending.vectors };
          entry.pending = undefined;
          if (generation !== undefined) {
            await import("./cache").then(({ saveIndex }) =>
              saveIndex(entry.key, entry.index, new Set([...this.prepared.values()].map(({ key }) => key)), generation, signal),
            ).catch(() => warnings.push("The prepared index could only be kept in this session."));
          }
        }
        indexes.push(entry.index);
      }
      preparationMs = performance.now() - started;
      if (prepareOnly) return null;
      stage?.("Finding evidence…");
      queries = provisionalQueries(answer);
      if (queries.length > DEEP_LIMITS.queryCount) throw new Error("This answer requires too many search queries.");
      if (indexes.some((item) => item.vectors)) {
        const result = await embeddings(this.endpoint, queries, signal);
        usage.push(result.usage);
        vectors = result.vectors;
        strategy = "hybrid";
      } else {
        strategy = "lexical";
      }
      if (indexes.some((item) => !item.vectors))
        warnings.push("At least one example has a keyword index only.");
      offer = await work<Evidence[]>({ type: "search", indexes, queries, vectors, expanded: false }, signal);
    }

    const check = async (request: DeepRequest) => {
      const checked = await post<DeepResult>(this.endpoint, request, signal);
      usage.push(...checked.usage);
      return checked;
    };
    stage?.("Checking claims…");
    const request: DeepRequest = full ? { ...base, operation: "full",
      partialReference: sparsePages ? true : undefined,
      sources: sources.map(({ sourceId, page, text }) => ({ sourceId, page, text })),
    } :
      { ...base, operation: "retrieved", evidence: offer };
    let result = await check(request);
    const attempted = result.usage.some(({ providerRequests }) => providerRequests > 0);
    const statementIds = statements(answer, atomic);
    const insufficient = !full ? result.claims.flatMap((claim) => {
      if (claim.verdict !== "uncertain" || (claim.unresolved && claim.status !== "insufficient-coverage")) return [];
      const span = statementIds.find(({ start, end }) => start === claim.start && end === claim.end);
      return span ? [span.id] : [];
    }) : [];
    const repair = attempted ? result.validation.affected : [];
    if (repair.length || insufficient.length) {
      try {
        let followUp = request;
        let targets = repair;
        if (insufficient.length && request.operation === "retrieved") {
          stage?.("Expanding evidence search…");
          const wider = await work<Evidence[]>({ type: "search", indexes, queries, vectors, expanded: true }, signal);
          if (wider.some((item) => !offer.some((previous) => previous.passageId === item.passageId))) {
            offer = wider;
            expanded = true;
            followUp = { ...request, evidence: offer };
            targets = [...new Set([...repair, ...insufficient])];
          }
        }
        if (targets.length) {
          if (!expanded) stage?.("Repairing incomplete judgments…");
          const second = await check({ ...followUp, targets });
          const repaired = new Map(second.claims.filter(({ unresolved }) => !unresolved).map((claim) => [claim.id, claim]));
          const claims = result.claims.map((claim) => claim.verdict === "uncertain" ? repaired.get(claim.id) ?? claim : claim);
          const complete = second.validation.complete && !claims.some(({ unresolved, status }) => unresolved && status !== "insufficient-coverage")
            && !result.validation.issues.some((issue) => issue === "unknown-statement" || issue === "row-limit");
          const validation = {
            complete,
            issues: complete ? [] : [...new Set([...result.validation.issues, ...second.validation.issues])],
            affected: second.validation.affected,
          };
          result = {
            ...result, claims, validation, retrieval: expanded ? second.retrieval : result.retrieval,
            attempts: [...(result.attempts ?? []), ...(second.attempts ?? [])],
            ...summarizeClaims(claims, result.coverage, complete),
          };
        }
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof DeepRequestError && error.usage) usage.push(error.usage);
        warnings.push("The targeted follow-up failed. The initial findings are still shown.");
      }
    }
    stage?.("Validating results…");
    signal.throwIfAborted();
    const ids = new Set<string>();
    if (result.mode !== "deep" || result.coverage !== (full && !sparsePages ? "full" : "retrieved") ||
      result.claims.some((claim) => {
        if (ids.has(claim.id)) return true;
        ids.add(claim.id);
        return claim.start < 0 || claim.end > answer.length || claim.end <= claim.start ||
          claim.id !== `claim:${claim.start}:${claim.end}` ||
          answer.slice(claim.start, claim.end) !== claim.text ||
          [...claim.evidence, ...(claim.context ?? [])].some((item) => !validEvidence(sources, item) ||
            (!full && !offer.some((parent) => parent.sourceId === item.sourceId && parent.page === item.page &&
              parent.start <= item.start && parent.end >= item.end)));
      })) throw new Error("Deep’s evidence did not match the original local sources. Run the check again.");
    return {
      ...result, usage, warnings: [...result.warnings, ...warnings],
      retrieval: { ...result.retrieval, strategy, preparationMs, preparationUsage, expanded },
    };
  }
}
