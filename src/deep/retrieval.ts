import type { Evidence, SourceText } from "../engine/types.ts";
import { clauses, passages } from "../engine/text.ts";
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
function words(text: string) {
  return (text.toLowerCase().match(word) ?? []).filter((term) => !stop.has(term));
}
function headingOf(text: string) {
  const line = text.trim();
  return line.length <= 100 && /^(?:#{1,6}\s|\d+(?:\.\d+)*[.)]?\s+[A-Z]|[A-Z\d &/-]{5,}$)/u.test(line)
    ? line : "";
}

function units(text: string, cap: number): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  const breaks = [...text.matchAll(/\n\s*\n|\n(?=\s*(?:#{1,6}\s|[-*•]\s|\d+[.)]\s))|\n(?=[A-Z][A-Z &-]{4,}\n)/gu)]
    .map((match) => match.index + match[0].length);
  let start = 0;
  for (const end of [...new Set([...breaks, text.length])]) {
    if (end <= start) continue;
    const section = text.slice(start, end);
    if (byteLength(section) <= cap) {
      ranges.push({ start, end });
    } else {
      let offset = start;
      const edges = passages(section).map((span) => start + span.end);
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
  const tokens = words(embeddingText({ evidence, heading }));
  for (const term of tokens) terms.set(term, (terms.get(term) ?? 0) + 1);
  return { evidence, heading, terms, length: tokens.length };
}

export function embeddingText({ evidence, heading }: Pick<Chunk, "evidence" | "heading">) {
  return heading && !evidence.quote.includes(heading) && byteLength(heading + "\n" + evidence.quote) <= DEEP_LIMITS.chunkBytes
    ? heading + "\n" + evidence.quote
    : evidence.quote;
}

export function prepareChunks(sources: readonly SourceText[], overlap = true): Chunk[] {
  const chunks: Chunk[] = [];
  let heading = "";
  let previousId: string | undefined;
  const cap = overlap ? DEEP_LIMITS.chunkBytes - 120 : DEEP_LIMITS.chunkBytes;
  for (const source of sources) {
    if (previousId !== source.sourceId) heading = "";
    previousId = source.sourceId;
    const blocks = units(source.text, cap);
    let index = 0;
    while (index < blocks.length) {
      const start = blocks[index].start;
      let next = index + 1;
      const firstHeading = headingOf(source.text.slice(start, blocks[index].end).split("\n", 1)[0]);
      if (firstHeading) heading = firstHeading;
      while (next < blocks.length) {
        const nextText = source.text.slice(blocks[next].start, blocks[next].end);
        if (headingOf(nextText.split("\n", 1)[0]) ||
          byteLength(source.text.slice(start, blocks[next].end)) > cap) break;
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
  return index.chunks.length > 0 && index.chunks.length <= DEEP_LIMITS.chunks &&
    index.chunks.every(({ evidence }) => validEvidence(sources, evidence)) &&
    (!index.vectors || (index.vectors.length === index.chunks.length * EMBEDDING_DIMENSIONS &&
      index.vectors.every(Number.isFinite)));
}

export function provisionalQueries(answer: string) {
  const parts = passages(answer).flatMap((span) => clauses(span)).map(({ text }) => text).filter(Boolean);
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
  if (vectors.length !== expected) throw new Error("Gateway returned an unexpected embedding count.");
  const array = new Float32Array(expected * EMBEDDING_DIMENSIONS);
  for (const [i, vector] of vectors.entries()) {
    const norm = Math.hypot(...vector);
    if (vector.length !== EMBEDDING_DIMENSIONS || !Number.isFinite(norm) || norm === 0)
      throw new Error("Gateway returned an invalid embedding.");
    for (let j = 0; j < vector.length; j++) array[i * EMBEDDING_DIMENSIONS + j] = vector[j] / norm;
  }
  return array;
}

export function rankEvidence(indexes: PreparedIndex[], queries: string[], vectors?: Float32Array, expanded = false): Evidence[] {
  const entries = indexes.flatMap(({ chunks, vectors }) => chunks.map((chunk, i) => ({
    ...chunk, vector: vectors?.subarray(i * EMBEDDING_DIMENSIONS, (i + 1) * EMBEDDING_DIMENSIONS),
  })));
  const frequencies = new Map<string, number>();
  for (const { terms } of entries) {
    for (const term of terms.keys()) frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
  }
  const average = entries.reduce((sum, { length }) => sum + length, 0) / (entries.length || 1) || 1;
  const depth = expanded ? 18 : 10;
  const lists = queries.map((query, q) => {
    const queryTerms = [...new Set(words(query))];
    const lexical: [number, number][] = [];
    const semantic: [number, number][] = [];
    const queryVector = vectors?.subarray(q * EMBEDDING_DIMENSIONS, (q + 1) * EMBEDDING_DIMENSIONS);
    for (const [i, { terms, length, vector }] of entries.entries()) {
      let score = 0;
      for (const term of queryTerms) {
        const tf = terms.get(term) ?? 0;
        if (!tf) continue;
        const df = frequencies.get(term) ?? 0;
        const idf = Math.log(1 + (entries.length - df + 0.5) / (df + 0.5));
        score += idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * length / average));
      }
      if (score > 0) lexical.push([i, score]);
      if (vector && queryVector) {
        let cosine = 0;
        for (let d = 0; d < vector.length; d++) cosine += vector[d] * queryVector[d];
        semantic.push([i, cosine]);
      }
    }
    const fused = new Map<number, number>();
    for (const rankings of [lexical, semantic]) {
      rankings.sort((a, b) => b[1] - a[1]).slice(0, depth).forEach(([i], rank) => {
        fused.set(i, (fused.get(i) ?? 0) + 1 / (60 + rank));
      });
    }
    return [...fused].sort((a, b) => b[1] - a[1]).slice(0, depth).map(([i]) => i);
  });

  const selected = new Map<string, Evidence>();
  const budget = expanded ? DEEP_LIMITS.evidenceBytes : Math.floor(DEEP_LIMITS.evidenceBytes * 0.64);
  let bytes = 0;
  function add(index: number, sourceId?: string) {
    const evidence = entries[index]?.evidence;
    if (!evidence || (sourceId && evidence.sourceId !== sourceId) ||
      selected.has(evidence.passageId) || selected.size >= 64 ||
      selected.values().some((item) => item.sourceId === evidence.sourceId &&
        item.page === evidence.page && item.start <= evidence.start && item.end >= evidence.end)) return;
    const size = byteLength(evidence.quote);
    if (bytes + size > budget) return;
    selected.set(evidence.passageId, evidence);
    bytes += size;
  }
  for (let rank = 0; rank < depth; rank++) {
    for (const list of lists) {
      const index = list[rank];
      if (index !== undefined) add(index);
    }
    if (rank === (expanded ? 2 : 0)) {
      for (const list of lists) {
        for (const index of list.slice(0, rank + 1)) {
          const { sourceId } = entries[index].evidence;
          add(index - 1, sourceId);
          add(index + 1, sourceId);
        }
      }
    }
  }
  return [...selected.values()];
}
