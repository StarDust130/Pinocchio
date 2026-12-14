import type { Evidence, SourceText } from "../engine/types.ts";
import { passages } from "../engine/text.ts";
import { byteLength, DEEP_LIMITS, EMBEDDING_DIMENSIONS, evidenceRange, validEvidence } from "./contracts.ts";

export type Chunk = {
  evidence: Evidence;
  heading: string;
  terms: Map<string, number>;
  length: number;
};
export type PreparedIndex = { chunks: Chunk[]; vectors?: Float32Array };

const word = /[\p{L}\p{N}]+(?:[.-][\p{N}]+)*/gu;
const stop = new Set(["a", "an", "the", "of", "and", "or", "is", "are", "to", "by", "for", "in", "on", "it", "as", "at", "be"]);
const dotLeader = /(?:\.\s*){4,}/u;
const counterTerms = new Set([
  "except", "exception", "exceptions", "excluded", "exclusion", "exclusions", "suspended", "revoked", "excludes", "exempt", "unless", "override", "supersedes", "revised",
  "prohibited", "forbidden", "only", "before", "after", "never", "not", "without",
  "requires", "prerequisite", "condition", "definition", "means", "defined", "instead", "despite",
]);
const applicability = new Set(["effective", "revision", "cutoff", "supersedes", "superseded", "revised", "superseding", "grandfathered", "replaces", "overrides", "amended", "updated"]);
function words(text: string) {
  return (text.toLowerCase().match(word) ?? []).filter((term) => !stop.has(term));
}
function headingOf(text: string) {
  const line = text.trim();
  return line.length <= 100 && !dotLeader.test(line) &&
    /^(?:#{1,6}\s|(?:chapter\s+\d+|\d+(?:\.\d+)*[.)]?)\s+\p{Lu}|[A-Z][A-Z\d &/-]{4,}$)/u.test(line)
    ? line : "";
}

function units(text: string, cap: number, structure = false): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  const breaks: number[] = [];
  if (structure) {
    let offset = 0;
    let previous = "";
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (offset && (!previous || headingOf(line) || /^[-*•]\s/u.test(trimmed) ||
          trimmed.startsWith("|") !== previous.startsWith("|"))) breaks.push(offset);
      previous = trimmed;
      offset += line.length + 1;
    }
  }
  let start = 0;
  for (const end of [...new Set([...breaks, text.length])]) {
    if (end <= start) continue;
    const section = text.slice(start, end);
    if (byteLength(section) <= cap) {
      ranges.push({ start, end });
    } else {
      let offset = start;
      // Physical PDF lines can wrap in the middle of a sentence. The search
      // representation may join wraps, while these same-length replacements
      // keep offsets in the immutable source.
      const edges = passages(section.replace(/[\r\n]/gu, " ")).map((span) => start + span.end);
      for (const edge of [...new Set([...edges, end])]) {
        if (edge <= offset) continue;
        let cursor = offset;
        let size = 0;
        for (const character of text.slice(offset, edge)) {
          const bytes = byteLength(character);
          if (size + bytes > cap) {
            ranges.push({ start: offset, end: cursor });
            offset = cursor;
            size = 0;
          }
          size += bytes;
          cursor += character.length;
        }
        if (cursor > offset) ranges.push({ start: offset, end: cursor });
        offset = cursor;
      }
    }
    start = end;
  }
  return ranges;
}

export function chunkTerms(evidence: Evidence, heading: string): Chunk {
  const terms = new Map<string, number>();
  const tokens = words(heading + "\n" + searchableText(evidence));
  for (const term of tokens) terms.set(term, (terms.get(term) ?? 0) + 1);
  return { evidence, heading, terms, length: tokens.length };
}

function searchableText(evidence: Evidence) {
  return evidence.quote.split("\n").filter((line) => !dotLeader.test(line)).join("\n").trim() || evidence.quote;
}

export function embeddingText({ evidence, heading }: Pick<Chunk, "evidence" | "heading">) {
  return `title: ${heading || "none"} | text: ${searchableText(evidence)}`;
}

export const embeddingQuery = (query: string) => `task: search result | query: ${query}`;

/** Canonical ordered input: vector n must correspond to exactly this chunk n. */
export function indexInput(chunks: readonly Chunk[]) {
  return JSON.stringify(chunks.map((chunk) => [chunk.evidence.passageId, chunk.heading, embeddingText(chunk)]));
}

export function prepareChunks(sources: readonly SourceText[], overlap = true): Chunk[] {
  const chunks: Chunk[] = [];
  let heading = "";
  let previousId: string | undefined;
  const cap = overlap ? DEEP_LIMITS.chunkBytes - 120 : DEEP_LIMITS.chunkBytes;
  for (const source of sources) {
    if (previousId !== source.sourceId) heading = "";
    previousId = source.sourceId;
    const blocks = units(source.text, cap, overlap);
    let index = 0;
    while (index < blocks.length) {
      const start = blocks[index].start;
      let next = index + 1;
      const firstBlock = source.text.slice(start, blocks[index].end);
      const firstHeading = headingOf(firstBlock.split("\n", 1)[0]);
      if (firstHeading) heading = firstHeading;
      while (next < blocks.length) {
        const nextText = source.text.slice(blocks[next].start, blocks[next].end);
        const nextHeading = headingOf(nextText.split("\n", 1)[0]);
        if (byteLength(source.text.slice(start, blocks[next].end)) > cap) break;
        if (overlap && nextHeading) {
          // A section label immediately followed by its numbered subsection
          // belongs with that subsection, rather than forming an empty chunk.
          const prefix = firstHeading.match(/^\d+(?:\.\d+)*(?=\s)/u)?.[0];
          if (next !== index + 1 || firstBlock.trim() !== firstHeading || !prefix ||
              !nextHeading.startsWith(prefix + ".")) break;
          heading = nextHeading;
        }
        next++;
      }
      const end = blocks[next - 1].end;
      const evidence = evidenceRange(source, start, end);
      if (evidence.quote.trim()) chunks.push(chunkTerms(evidence, heading));
      if (chunks.length > DEEP_LIMITS.chunks) throw new Error("Deep’s search index exceeds the chunk limit. Remove or shorten a source.");
      const tail = blocks[next - 1];
      index = overlap && next < blocks.length && next > index + 1 &&
        byteLength(source.text.slice(tail.start, tail.end)) <= DEEP_LIMITS.overlapBytes
        ? next - 1 : next;
    }
  }
  return chunks;
}

export function isPreparedIndex(index: PreparedIndex, sources: readonly SourceText[]) {
  if (!Array.isArray(index?.chunks) || index.chunks.length === 0 || index.chunks.length > DEEP_LIMITS.chunks) return false;
  const address = ({ sourceId, page }: Pick<SourceText, "sourceId" | "page">) => JSON.stringify([sourceId, page ?? null]);
  const positions = new Map(sources.map((source, position) => [address(source), position]));
  const seen = new Set<string>();
  const covered = new Map<number, number>();
  let previousPosition = -1;
  let previousStart = -1;
  for (const chunk of index.chunks) {
    const { evidence, heading, terms, length } = chunk ?? {};
    if (!evidence || !Number.isInteger(evidence.start) || !Number.isInteger(evidence.end) ||
        !validEvidence(sources, evidence) || !evidence.quote.trim() || byteLength(evidence.quote) > DEEP_LIMITS.chunkBytes ||
        seen.has(evidence.passageId) || typeof heading !== "string" || heading.length > 100 || !(terms instanceof Map)) return false;
    const position = positions.get(address(evidence));
    if (position === undefined || position < previousPosition || (position === previousPosition && evidence.start <= previousStart)) return false;
    const end = covered.get(position) ?? 0;
    if (evidence.start > end && sources[position].text.slice(end, evidence.start).trim()) return false;
    const expected = chunkTerms(evidence, heading);
    if (length !== expected.length || terms.size !== expected.terms.size ||
        [...expected.terms].some(([term, count]) => terms.get(term) !== count)) return false;
    covered.set(position, Math.max(end, evidence.end));
    seen.add(evidence.passageId);
    previousPosition = position;
    previousStart = evidence.start;
  }
  if (sources.some(({ text }, i) => text.slice(covered.get(i) ?? 0).trim())) return false;
  const vectors = index.vectors;
  if (vectors === undefined) return true;
  return validVectors(vectors, index.chunks.length);
}

export function validVectors(vectors: unknown, count: number): vectors is Float32Array {
  if (!(vectors instanceof Float32Array) || vectors.length !== count * EMBEDDING_DIMENSIONS) return false;
  for (let i = 0; i < vectors.length; i += EMBEDDING_DIMENSIONS) {
    let squareNorm = 0;
    for (let j = i; j < i + EMBEDDING_DIMENSIONS; j++) squareNorm += vectors[j] ** 2;
    if (!Number.isFinite(squareNorm) || Math.abs(squareNorm - 1) > 0.001) return false;
  }
  return true;
}

export function provisionalQueries(answer: string, statements?: readonly { text: string; hypothesis?: string }[]) {
  const parts = statements
    ? statements.map(({ text, hypothesis }) => hypothesis ?? text).filter(Boolean)
    : passages(answer).map(({ text }) => text);
  const groups: string[] = [];
  for (const part of parts) {
    const last = groups.at(-1);
    if (last && parts.length > DEEP_LIMITS.queryCount &&
      byteLength(last + " " + part) <= Math.floor(DEEP_LIMITS.chunkBytes / 2)) {
      groups[groups.length - 1] += " " + part;
    } else {
      groups.push(...units(part, DEEP_LIMITS.chunkBytes).map(({ start, end }) => part.slice(start, end)));
    }
  }
  if (groups.length > DEEP_LIMITS.queryCount) {
    // Keep the entire answer represented when it contains many short clauses.
    return units(answer, DEEP_LIMITS.chunkBytes).reduce<string[]>((packed, { start, end }) => {
      const part = answer.slice(start, end);
      const last = packed.at(-1);
      if (last && byteLength(last + part) <= DEEP_LIMITS.chunkBytes) packed[packed.length - 1] += part;
      else packed.push(part);
      return packed;
    }, []);
  }
  return groups.length ? groups : [answer];
}

export function normalizedVectors(vectors: number[][], expected: number) {
  if (vectors.length !== expected) throw new Error("The embedding provider returned an unexpected embedding count.");
  const array = new Float32Array(expected * EMBEDDING_DIMENSIONS);
  for (const [i, vector] of vectors.entries()) {
    const norm = Math.hypot(...vector);
    if (vector.length !== EMBEDDING_DIMENSIONS || !Number.isFinite(norm) || norm === 0)
      throw new Error("The embedding provider returned an invalid embedding.");
    for (let j = 0; j < vector.length; j++) array[i * EMBEDDING_DIMENSIONS + j] = vector[j] / norm;
  }
  return array;
}

export function rankEvidence(indexes: PreparedIndex[], queries: string[], vectors?: Float32Array, expanded = false, lexicalQueries: string[] = []): Evidence[] {
  const offers = rankEvidenceOffers(indexes, queries, vectors, lexicalQueries);
  return expanded ? offers.expanded : offers.initial;
}

export function rankEvidenceOffers(indexes: PreparedIndex[], queries: string[], vectors?: Float32Array, lexicalQueries: string[] = []) {
  const entries = indexes.flatMap(({ chunks, vectors }) => chunks.map((chunk, i) => ({
    ...chunk, vector: vectors?.subarray(i * EMBEDDING_DIMENSIONS, (i + 1) * EMBEDDING_DIMENSIONS),
  })));
  const frequencies = new Map<string, number>();
  for (const { terms } of entries) {
    for (const term of terms.keys()) frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
  }
  const average = entries.reduce((sum, { length }) => sum + length, 0) / (entries.length || 1) || 1;
  const rankings = [...queries, ...lexicalQueries].map((query, q) => {
    const queryTerms = [...new Set(words(query))];
    const lexical: [number, number][] = [];
    const semantic: [number, number][] = [];
    const revisions: [number, number][] = [];
    const exceptions: [number, number][] = [];
    const lexicalOnly: [number, number][] = [];
    const queryVector = q < queries.length ? vectors?.subarray(q * EMBEDDING_DIMENSIONS, (q + 1) * EMBEDDING_DIMENSIONS) : undefined;
    for (const [i, { terms, length, vector }] of entries.entries()) {
      let score = 0;
      let topicMatches = 0;
      for (const term of queryTerms) {
        const tf = terms.get(term) ?? 0;
        if (!tf) continue;
        if (!counterTerms.has(term)) topicMatches++;
        const df = frequencies.get(term) ?? 0;
        const idf = Math.log(1 + (entries.length - df + 0.5) / (df + 0.5));
        score += idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * length / average));
      }
      if (score > 0) {
        lexical.push([i, score]);
        if (topicMatches >= 1 && [...applicability].some((term) => terms.has(term)))
          revisions.push([i, score]);
        if (queryVector && !vector) lexicalOnly.push([i, score]);
        if (topicMatches >= Math.min(2, queryTerms.length) &&
            [...counterTerms].some((term) => terms.has(term) && !queryTerms.includes(term))) {
          exceptions.push([i, score]);
        }
      }
      if (vector && queryVector) {
        let cosine = 0;
        for (let d = 0; d < vector.length; d++) cosine += vector[d] * queryVector[d];
        if (cosine > 0) semantic.push([i, cosine]);
      }
    }
    for (const ranking of [lexical, semantic, exceptions, revisions, lexicalOnly]) ranking.sort((a, b) => b[1] - a[1]);
    return { lexical, semantic, exceptions, revisions, lexicalOnly };
  });

  const selected = new Set<number>();
  const seen = new Map<string, Evidence>();
  // Allow one primary chunk per query before spending the shared budget on
  // neighbors and exceptions. Large claim lists leave less room for expansion.
  let budget = Math.max(Math.floor(DEEP_LIMITS.evidenceBytes * 0.64),
    Math.min(DEEP_LIMITS.evidenceBytes, rankings.length * (DEEP_LIMITS.chunkBytes - 120)));
  let bytes = 0;
  function add(index: number, sourceId?: string) {
    const evidence = entries[index]?.evidence;
    if (!evidence || (sourceId && evidence.sourceId !== sourceId) ||
      seen.has(evidence.passageId) || seen.size >= 64 ||
      seen.values().some((item) => item.sourceId === evidence.sourceId &&
        item.page === evidence.page && item.start <= evidence.start && item.end >= evidence.end)) return;
    const size = byteLength(evidence.quote);
    if (bytes + size > budget) return;
    selected.add(index);
    seen.set(evidence.passageId, evidence);
    bytes += size;
  }
  function select(depth: number, exceptionRank: number) {
    const lists = rankings.map(({ lexical, semantic }) => {
      const fused = new Map<number, number>();
      for (const ranking of [lexical, semantic]) {
        ranking.slice(0, depth).forEach(([i], rank) => {
          fused.set(i, (fused.get(i) ?? 0) + 1 / (60 + rank));
        });
      }
      return [...fused].sort((a, b) => b[1] - a[1]).slice(0, depth).map(([i]) => i);
    });
    function addNeighbors(index: number) {
      if (!selected.has(index)) return;
      const { sourceId } = entries[index].evidence;
      add(index - 1, sourceId);
      add(index + 1, sourceId);
    }
    for (let rank = 0; rank < depth; rank++) {
      for (const list of lists) {
        const index = list[rank];
        if (index !== undefined) add(index);
      }
      if (rank === 0) {
        for (const { exceptions, revisions } of rankings) {
          const counter = exceptions[exceptionRank]?.[0];
          const revision = revisions[exceptionRank]?.[0];
          if (revision !== undefined) add(revision);
          if (counter !== undefined) add(counter);
        }
        for (const { lexicalOnly } of rankings) {
          const lexical = lexicalOnly[0]?.[0];
          if (lexical !== undefined) add(lexical);
        }
      }
      // Give every query a chance at primary proof before adding neighbors.
      if (rank === 1) for (const list of lists) for (const index of list.slice(0, 1)) addNeighbors(index);
    }
  }
  select(10, 0);
  const initial = [...seen.values()];
  budget = DEEP_LIMITS.evidenceBytes;
  select(18, 1);
  return { initial, expanded: [...seen.values()] };
}
