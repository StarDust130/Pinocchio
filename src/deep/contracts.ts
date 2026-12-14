import { z } from "zod";
import { INPUT_LIMITS } from "../engine/evaluate.ts";
import type { Evidence, SourceText } from "../engine/types.ts";

export const DEEP_LIMITS = {
  documents: 5,
  pdfPages: 100,
  combinedPages: 300,
  characters: 600_000,
  fullBytes: 26_000,
  expandedFullBytes: 48_000,
  promptBytes: 96_000,
  evidenceBytes: 28_000,
  bodyBytes: 160_000,
  chunks: 1_200,
  chunkBytes: 1_800,
  overlapBytes: 340,
  claims: 32,
  // Verified against the pinned provider in a live 24-item request.
  batch: 24,
  embeddingBytes: 2_048,
  queryCount: 16,
  outputTokens: 4_096,
  timeoutMs: 25_000,
} as const;

export const EMBEDDING_BINARY_TYPE = "application/vnd.pinocchio.embeddings+f32";
export const EMBEDDING_PROVIDER = "cloudflare";
export const EMBEDDING_MODEL = "@cf/google/embeddinggemma-2";
export const EMBEDDING_DIMENSIONS = 768;
export const JUDGE_MODEL = "google/gemini-2.5-flash-lite";
export const DEEP_STORAGE_PREFERENCE = "pinocchio-deep-remember";
export const INDEX_VERSION = `deep-v3:pdfjs-6.5.438:sections-1800-340:retrieval-prefix-v1:${EMBEDDING_PROVIDER}:${EMBEDDING_MODEL}:${EMBEDDING_DIMENSIONS}:f32le`;
export const byteLength = (text: string) => new TextEncoder().encode(text).length;

const sourceAddress = {
  sourceId: z.string().min(1).max(96),
  page: z.number().int().min(1).max(DEEP_LIMITS.pdfPages).optional(),
};
export const sourceSchema = z.strictObject({
  ...sourceAddress,
  text: z.string().min(1).max(DEEP_LIMITS.expandedFullBytes),
});
export const evidenceSchema = z.strictObject({
  ...sourceAddress,
  passageId: z.string().min(1).max(160),
  start: z.number().int().min(0).max(DEEP_LIMITS.characters),
  end: z.number().int().min(1).max(DEEP_LIMITS.characters),
  quote: z.string().min(1).max(DEEP_LIMITS.chunkBytes),
});

export function passageId({ sourceId, page }: Pick<SourceText, "sourceId" | "page">, start: number, end: number) {
  return `${encodeURIComponent(sourceId)}:${page ?? 0}:${start}:${end}`;
}

export function evidenceRange(source: SourceText, start: number, end: number): Evidence {
  return {
    sourceId: source.sourceId, page: source.page, start, end,
    passageId: passageId(source, start, end), quote: source.text.slice(start, end),
  };
}

export function validEvidence(sources: readonly SourceText[], item: Evidence) {
  const source = sources.find(({ sourceId, page }) => sourceId === item.sourceId && page === item.page);
  return !!source && item.start >= 0 && item.end <= source.text.length &&
    item.end > item.start && item.passageId === passageId(source, item.start, item.end) &&
    source.text.slice(item.start, item.end) === item.quote;
}

const base = {
  consent: z.literal(true),
  answer: z.string().min(1).max(INPUT_LIMITS.answer).refine((value) => !!value.trim()),
  atomic: z.literal(true).optional(),
  feedback: z.record(z.string().regex(/^s[1-9]\d?(?:\.[1-9]\d?)?$/u), z.string().max(180)).refine(value => Object.keys(value).length <= DEEP_LIMITS.claims).optional(),
  targets: z.array(z.string().regex(/^s[1-9]\d?(?:\.[1-9]\d?)?$/u)).min(1).max(DEEP_LIMITS.claims).optional(),
};
export const deepRequestSchema = z.discriminatedUnion("operation", [
  z.strictObject({
    ...base, operation: z.literal("full"),
    partialReference: z.literal(true).optional(),
    sources: z.array(sourceSchema).min(1).max(DEEP_LIMITS.combinedPages + DEEP_LIMITS.documents + 1),
  }),
  z.strictObject({
    ...base, operation: z.literal("retrieved"),
    evidence: z.array(evidenceSchema).max(64),
  }),
  z.strictObject({
    operation: z.literal("embed"), consent: z.literal(true),
    values: z.array(z.string().min(1).max(DEEP_LIMITS.embeddingBytes)).min(1).max(DEEP_LIMITS.batch),
  }),
]);
export type DeepRequest = z.infer<typeof deepRequestSchema>;
