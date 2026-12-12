import type { DeepResult, DeepUsage, EvaluationInput, Evidence, SourceText } from "../engine/types";
import { INPUT_LIMITS } from "../engine/evaluate";
import { passages } from "../engine/text";
import {
  byteLength, DEEP_LIMITS, EMBEDDING_DIMENSIONS, INDEX_VERSION, passageId, validEvidence, type DeepRequest,
} from "./contracts";
import {
  embeddingText, isPreparedIndex, normalizedVectors, provisionalQueries, type Chunk, type PreparedIndex,
} from "./retrieval";
import type { DeepWork } from "./deep.worker";

export type DeepStage = "Preparing sections…" | "Building search index…" | "Finding relevant evidence…" |
  "Checking claims…" | "Investigating conflicting or incomplete evidence…" | "Validating results…";

export class DeepRequestError extends Error {
  constructor(message: string, readonly status: number, readonly usage?: DeepUsage) { super(message); }
}

export async function deepAvailability(signal: AbortSignal) {
  const response = await fetch("/api/deep", { cache: "no-store", signal });
  if (!response.ok) return "disabled";
  const data = await response.json();
  if (data.available === true) return "ready";
  if (data.state === "configuration" || data.state === "local-disabled" || data.state === "local-address") return data.state;
  return "disabled";
}

async function post<T>(request: DeepRequest, signal: AbortSignal): Promise<T> {
  const response = await fetch("/api/deep", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request), signal, cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) throw new DeepRequestError(data.error ?? "Deep failed. Try again.", response.status, data.usage);
  return data as T;
}

function work<T>(task: DeepWork, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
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

async function embeddings(values: string[], signal: AbortSignal) {
  const { embeddings, usage } = await post<{ embeddings: number[][]; usage: DeepUsage }>(
    { operation: "embed", values, consent: true }, signal,
  );
  return { vectors: normalizedVectors(embeddings, values.length), usage };
}

type Prepared = { key: string; sources: SourceText[]; index: PreparedIndex; example: boolean;
  pending?: { vectors: Float32Array; completed: number } };
export class DeepSession {
  private prepared = new Map<string, Prepared>();
  private busy = false;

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
      if (persistent) {
        const prepared = index;
        await import("./cache").then(({ saveIndex }) => {
          signal.throwIfAborted();
          return saveIndex(key, prepared, new Set([...this.prepared.values()].map((entry) => entry.key)));
        }).catch(() => {});
      }
    }
    signal.throwIfAborted();
    const entry = { key, sources, index, example: false };
    this.prepared.set(id, entry);
    return entry;
  }

  async run(input: EvaluationInput, options: { signal: AbortSignal; persistent?: boolean; stage?: (stage: DeepStage) => void }): Promise<DeepResult> {
    if (this.busy) {
      throw new Error("Another Deep check is already running.");
    }
    const execute = async () => {
      this.busy = true;
      try { return await this.evaluate(input, options); } finally { this.busy = false; }
    };
    if (typeof navigator !== "undefined" && navigator.locks) {
      return navigator.locks.request("pinocchio-deep-evaluate", { ifAvailable: true }, (lock) => {
        if (!lock) throw new Error("Another Deep check is already running.");
        return execute();
      });
    }
    return execute();
  }

  private async evaluate(input: EvaluationInput, { signal, persistent = false, stage }: {
    signal: AbortSignal; persistent?: boolean; stage?: (stage: DeepStage) => void;
  }) {
    const sources = input.sources ?? [{ sourceId: "reference", text: input.reference }];
    const { answer, atomic } = input;
    if (!sources.some(({ text }) => text.trim()) || !answer.trim())
      throw new Error("Enter a reference and AI answer.");
    if (answer.length > INPUT_LIMITS.answer || (!atomic && passages(answer).length > DEEP_LIMITS.claims))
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
    const preparationUsage: DeepUsage[] = [];
    const usage: DeepUsage[] = [];
    let preparationMs = 0;
    let offer: Evidence[] = [];
    let expanded = false;
    let strategy: DeepResult["retrieval"]["strategy"] = "full";
    const warnings: string[] = [];
    let queries: string[] = [];
    const indexes: PreparedIndex[] = [];
    let vectors: Float32Array | undefined;
    const base = { answer, atomic, consent: true as const };
    if (!full) {
      const started = performance.now();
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
          stage?.("Building search index…");
          const chunks = entry.index.chunks;
          const pending = (entry.pending ??= { vectors: new Float32Array(chunks.length * EMBEDDING_DIMENSIONS), completed: 0 });
          for (let i = pending.completed; i < chunks.length; i += DEEP_LIMITS.batch) {
            const batch = chunks.slice(i, i + DEEP_LIMITS.batch);
            const result = await embeddings(batch.map(embeddingText), signal);
            preparationUsage.push(result.usage);
            pending.vectors.set(result.vectors, i * EMBEDDING_DIMENSIONS);
            pending.completed += batch.length;
          }
          signal.throwIfAborted();
          entry.index = { chunks, vectors: pending.vectors };
          entry.pending = undefined;
          if (persistent) {
            await import("./cache").then(({ saveIndex }) =>
              saveIndex(entry.key, entry.index, new Set([...this.prepared.values()].map(({ key }) => key))),
            ).catch(() => warnings.push("The prepared index could only be kept in this session."));
          }
        }
        indexes.push(entry.index);
      }
      preparationMs = performance.now() - started;
      stage?.("Finding relevant evidence…");
      queries = provisionalQueries(answer);
      if (queries.length > DEEP_LIMITS.queryCount) throw new Error("This answer requires too many search queries.");
      if (indexes.some((item) => item.vectors)) {
        const result = await embeddings(queries, signal);
        usage.push(result.usage);
        vectors = result.vectors;
        strategy = "hybrid";
      } else {
        strategy = "lexical";
      }
      if (indexes.some((item) => !item.vectors))
        warnings.push("At least one example has a keyword index only.");
      offer = await work<Evidence[]>({ type: "search", indexes, queries, vectors, expanded }, signal);
      if (!offer.length) offer = indexes.flatMap(({ chunks }) => chunks[0]?.evidence ?? []);
    }

    async function check(request: DeepRequest) {
      const checked = await post<DeepResult>(request, signal);
      usage.push(...checked.usage);
      return checked;
    }
    stage?.("Checking claims…");
    let result = await check(full ? { ...base, operation: "full", sources: [...sources] } :
      { ...base, operation: "retrieved", evidence: offer });
    const needsRepair = result.claims.some(({ unresolved }) => unresolved);
    const needsMore = !full && result.claims.some(({ verdict }) => verdict === "uncertain" || verdict === "contradicted");
    if (needsRepair || needsMore) {
      stage?.("Investigating conflicting or incomplete evidence…");
      const more = full ? offer : await work<Evidence[]>({ type: "search", indexes, queries, vectors, expanded: true }, signal);
      const novel = more.some(({ passageId }) => !offer.some((item) => item.passageId === passageId));
      if (novel || needsRepair) {
        try {
          const second = await check(full ? { ...base, operation: "full", sources: [...sources] } :
            { ...base, operation: "retrieved", evidence: novel ? more : offer });
          result = second;
          if (novel) { offer = more; expanded = true; }
        } catch (error) {
          signal.throwIfAborted();
          if (error instanceof DeepRequestError && error.usage) usage.push(error.usage);
          warnings.push("A follow-up check failed. Review the initial findings.");
          result = { ...result, decision: "review" };
        }
      }
    }
    stage?.("Validating results…");
    signal.throwIfAborted();
    const ids = new Set<string>();
    const sent = new Set(offer.map(({ passageId }) => passageId));
    if (result.mode !== "deep" || result.coverage !== (full ? "full" : "retrieved") ||
      result.claims.some((claim) => {
        if (ids.has(claim.id)) return true;
        ids.add(claim.id);
        return claim.start < 0 || claim.end > answer.length || claim.end <= claim.start ||
          claim.id !== `claim:${claim.start}:${claim.end}` ||
          answer.slice(claim.start, claim.end) !== claim.text ||
          claim.evidence.some((item) => !validEvidence(sources, item) || (!full && !sent.has(item.passageId)));
      })) throw new Error("Deep’s evidence did not match the original local sources. Run the check again.");
    return {
      ...result, usage, warnings: [...result.warnings, ...warnings],
      retrieval: { ...result.retrieval, strategy, preparationMs, preparationUsage, expanded },
    };
  }
}
