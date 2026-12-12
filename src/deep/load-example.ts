import { z } from "zod";
import type { ReferenceDocument } from "../lib/documents";
import {
  DEEP_LIMITS,
  EMBEDDING_DIMENSIONS,
  evidenceRange,
  INDEX_VERSION,
  validEvidence,
} from "./contracts";
import type { DeepExample } from "./examples";
import { chunkTerms, isPreparedIndex } from "./retrieval";

const artifact = z.object({
  version: z.literal(INDEX_VERSION),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
  pageData: z
    .array(z.object({ number: z.number().int(), text: z.string().min(1) }))
    .min(1)
    .max(DEEP_LIMITS.pdfPages),
  vectorBytes: z.number().int().positive().optional(),
  chunks: z
    .array(
      z.object({
        sourceId: z.string(),
        page: z.number().int(),
        passageId: z.string(),
        start: z.number().int(),
        end: z.number().int(),
        heading: z.string().max(100),
      }),
    )
    .min(1)
    .max(DEEP_LIMITS.chunks),
});
const challengeList = z
  .array(
    z.object({
      id: z.string(),
      title: z.string(),
      difficulty: z.string(),
      description: z.string(),
      documentIds: z.array(z.string()).min(1),
      answer: z.string().min(1).max(5_000),
    }),
  )
  .min(1)
  .max(12);

export async function loadChallenges(
  example: DeepExample,
  signal: AbortSignal,
) {
  const response = await fetch(`/deep/${example.file}.challenges.json`, {
    signal,
  });
  if (!response.ok)
    throw new Error("The challenges couldn’t be loaded. Try again.");
  return challengeList.parse(await response.json());
}

export async function loadExample(example: DeepExample, signal: AbortSignal) {
  const base = `/deep/${example.file}`;
  const response = await fetch(base + ".index.json", { signal });
  if (!response.ok)
    throw new Error("The example couldn’t be loaded. Try again.");
  const data = artifact.parse(await response.json());
  if (
    data.pageData.length !== example.pages ||
    data.pageData.some(({ number }, i) => number !== i + 1)
  )
    throw new Error("The example index is missing pages.");
  const document: ReferenceDocument = {
    id: example.id,
    name: example.file + ".pdf",
    kind: "pdf",
    pages: data.pageData,
    fingerprint: data.fingerprint,
    pdf: base + ".pdf",
  };
  const sources = data.pageData.map(({ number, text }) => ({
    sourceId: example.id,
    page: number,
    text,
  }));
  const chunks = data.chunks.map(({ heading, ...range }) => {
    const source = sources[range.page - 1];
    if (!source)
      throw new Error("The example index refers to an invalid page.");
    const evidence = evidenceRange(source, range.start, range.end);
    if (
      evidence.passageId !== range.passageId ||
      evidence.sourceId !== range.sourceId ||
      !validEvidence(sources, evidence)
    )
      throw new Error("The example index contains an invalid range.");
    return chunkTerms(evidence, heading);
  });
  let vectors: Float32Array | undefined;
  if (data.vectorBytes) {
    if (data.vectorBytes !== chunks.length * EMBEDDING_DIMENSIONS * 4)
      throw new Error("The example embeddings have an invalid size.");
    const response = await fetch(base + ".f32", { signal });
    if (!response.ok)
      throw new Error("The example embeddings could not be loaded.");
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== data.vectorBytes)
      throw new Error("The example embeddings are incomplete.");
    const view = new DataView(bytes);
    vectors = new Float32Array(bytes.byteLength / 4);
    for (let i = 0; i < vectors.length; i++)
      vectors[i] = view.getFloat32(i * 4, true);
  }
  const index = { chunks, vectors };
  if (!isPreparedIndex(index, sources))
    throw new Error("The example index could not be validated.");
  return { document, sources, index };
}
