import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  DEEP_LIMITS,
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  EMBEDDING_PROVIDER,
  INDEX_VERSION,
} from "../src/deep/contracts.ts";
import { deepExamples, type Challenge } from "../src/deep/examples.ts";
import { embeddingText, indexInput, prepareChunks } from "../src/deep/retrieval.ts";
import { extractPdfPages } from "../src/lib/read-pdf.ts";
import { embedCloudflare, CloudflareFailure } from "../src/server/deep-cloudflare.ts";
import type { Verdict } from "../src/engine/types.ts";

const includeEmbeddings = process.argv.includes("--embed");
const documentOnly = process.argv.find((arg) => arg.startsWith("--document="))?.slice("--document=".length);
if (documentOnly && (!process.argv.includes("--indexes-only") || !deepExamples.some(({ id }) => id === documentOnly)))
  throw new Error("Use --document with a valid example ID and --indexes-only.");
const indexesOnly = process.argv.includes("--indexes-only");
const hash = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const verdicts = new Set<Verdict>([
  "supported",
  "contradicted",
  "unsupported",
  "uncertain",
]);
type Label = {
  text: string;
  verdict: Verdict;
  reasoning: string;
  evidence: string[];
};
type Entry = { challenge: Challenge; labels: Label[] };
type Pages = { number: number; text: string }[];

const entries = new Map<string, Entry>();
let current: Entry | undefined;
const records = (await readFile("datasets/deep/challenges.txt", "utf8"))
  .trim()
  .split("\n");
for (const line of records) {
  const [first, second, third, fourth] = line.split("|");
  if (verdicts.has(first as Verdict)) {
    if (!current || !third || !fourth)
      throw new Error(`Invalid challenge claim: ${line}`);
    current.labels.push({
      text: third,
      verdict: first as Verdict,
      reasoning: fourth,
      evidence: second ? second.split(";") : [],
    });
    current.challenge.answer += (current.challenge.answer ? " " : "") + third;
  } else {
    const [documents, id] = first.split(" ");
    const documentIds = documents.split(",");
    const key = `${documentIds[0]}-${id}`;
    if (
      !id ||
      entries.has(key) ||
      !second ||
      !third ||
      !fourth ||
      documentIds.some(
        (document) => !deepExamples.some((example) => example.id === document),
      )
    ) {
      throw new Error(`Invalid challenge header: ${line}`);
    }
    current = {
      challenge: {
        id: key,
        title: third,
        difficulty: second,
        description: fourth,
        documentIds,
        answer: "",
      },
      labels: [],
    };
    entries.set(key, current);
  }
}

const pagesByDocument = new Map<string, Pages>();
const files = [];
for (const example of deepExamples) {
  const base = `public/deep/${example.file}`;
  const bytes = await readFile(base + ".pdf");
  const fingerprint = hash(bytes);
  const pageData = await extractPdfPages(
    getDocument({
      data: new Uint8Array(bytes),
      stopAtErrors: true,
      disableFontFace: true,
      standardFontDataUrl: fileURLToPath(
        new URL("../node_modules/pdfjs-dist/standard_fonts/", import.meta.url),
      ),
    }),
    DEEP_LIMITS.characters,
    example.pages,
    AbortSignal.timeout(30_000),
    () => {},
    {
      referenceLimit: DEEP_LIMITS.characters,
      pageLimit: example.pages,
      filePageLimit: DEEP_LIMITS.pdfPages,
    },
  );
  if (pageData.length !== example.pages)
    throw new Error(`Unexpected page count for ${example.file}`);
  pagesByDocument.set(example.id, pageData);
  const sources = pageData.map((page) => ({
    sourceId: example.id,
    page: page.number,
    text: page.text,
  }));
  files.push({
    example,
    base,
    fingerprint,
    pageData,
    chunks: prepareChunks(sources),
  });
}

const errors: string[] = [];
function findProof(challenge: Challenge, proof: string) {
  const separator = proof.indexOf("@");
  const sourceId =
    separator < 0 ? challenge.documentIds[0] : proof.slice(0, separator);
  const snippet = proof.slice(separator + 1);
  const pages = pagesByDocument.get(sourceId);
  if (!pages || !challenge.documentIds.includes(sourceId) || !snippet)
    throw new Error(`Invalid source for ${challenge.id}: ${proof}`);
  // Match flexible wrapping, then record exact offsets into the original extraction.
  const pattern = snippet
    .trim()
    .split(/\s+/u)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"))
    .join("\\s+");
  const matches = pages.flatMap(({ number, text }) =>
    [...text.matchAll(new RegExp(pattern, "gu"))].map((hit) => ({
      sourceId,
      page: number,
      start: hit.index,
      end: hit.index + hit[0].length,
      quote: hit[0],
    })),
  );
  if (matches.length !== 1)
    errors.push(
      `Expected one evidence span for ${challenge.id}, found ${matches.length}: ${proof}`,
    );
  return matches[0];
}

const gold = [...entries.values()].map(({ challenge, labels }) => {
  let offset = 0;
  if (labels.length < 2)
    throw new Error(`Expected multiple claims for ${challenge.id}`);
  return {
    id: challenge.id,
    labelProvenance: "AI-authored; pending human review",
    claims: labels.map(({ text, verdict, reasoning, evidence }) => {
      const start = offset;
      const end = start + text.length;
      offset = end + 1;
      if (verdict !== "unsupported" && !evidence.length)
        throw new Error(`Missing evidence for ${challenge.id}`);
      return {
        start,
        end,
        text,
        verdict,
        reasoning,
        evidence: evidence.map((proof) => findProof(challenge, proof)),
      };
    }),
  };
});
if (errors.length) throw new Error(errors.join("\n"));
const selectedFiles = documentOnly ? files.filter(({ example }) => example.id === documentOnly) : files;
if (includeEmbeddings) {
  const payloadBytes = selectedFiles.reduce((total, { chunks }) =>
    total + chunks.reduce((bytes, chunk) => bytes + Buffer.byteLength(embeddingText(chunk)), 0), 0);
  const batches = selectedFiles.reduce((total, { chunks }) => total + Math.ceil(chunks.length / DEEP_LIMITS.batch), 0);
  // Estimate conservatively at one token per UTF-8 byte and the published
  // $0.0017/M input-token price for the pinned Cloudflare model.
  const estimatedCeilingUsd = payloadBytes * 0.0017 / 1_000_000;
  if (batches > 24 || estimatedCeilingUsd > 0.03)
    throw new Error("Example indexing exceeds this script’s 24-batch / $0.03 estimated budget.");
  console.log(JSON.stringify({ operation: "index-plan", batches, payloadBytes, estimatedCeilingUsd }));
}
if (!indexesOnly) await writeFile(
  "datasets/deep/challenge-labels.json",
  JSON.stringify(gold, null, 2) + "\n",
);

let providerRequests = 0;
for (const { example, base, fingerprint, pageData, chunks } of selectedFiles) {
  const inputSha256 = hash(Buffer.from(indexInput(chunks)));
  const expectedSize =
    chunks.length * EMBEDDING_DIMENSIONS * Float32Array.BYTES_PER_ELEMENT;
  const previous = await readFile(base + ".index.json", "utf8")
    .then(JSON.parse)
    .catch(() => undefined);
  let vectorSha256: string | undefined;
  if (
    previous?.version === INDEX_VERSION &&
    previous?.fingerprint === fingerprint &&
    previous?.inputSha256 === inputSha256 &&
    previous?.vectorBytes === expectedSize
  ) {
    const previousVectors = await readFile(base + ".f32").catch(() => null);
    if (
      previousVectors?.byteLength === expectedSize &&
      hash(previousVectors) === previous.vectorSha256 &&
      hash(Buffer.from(inputSha256 + ":" + previous.vectorSha256)) === previous.vectorIndexSha256
    )
      vectorSha256 = previous.vectorSha256;
  }
  if (includeEmbeddings && !vectorSha256) {
    const vectors = Buffer.alloc(expectedSize);
    let offset = 0;
    let calls = 0;
    let tokens: number | null = 0;
    let neurons: number | null = 0;
    const start = performance.now();
    for (let i = 0; i < chunks.length; i += DEEP_LIMITS.batch) {
      const { embeddings, usage } = await embedCloudflare(
        chunks.slice(i, i + DEEP_LIMITS.batch).map(embeddingText),
        AbortSignal.timeout(DEEP_LIMITS.timeoutMs),
        () => {
          if (providerRequests >= 30) throw new Error("Example indexing reached its 30-request ceiling.");
          providerRequests++;
        },
      ).catch((error) => {
        throw new Error(
          `Cloudflare embedding preparation failed for ${example.file}: ${error instanceof CloudflareFailure ? error.kind + " (HTTP " + error.status + ")" : error.message}.`,
        );
      });
      calls += usage.providerRequests;
      tokens =
        tokens === null || usage.inputTokens === null
          ? null
          : tokens + usage.inputTokens;
      neurons = neurons === null || usage.neurons == null ? null : neurons + usage.neurons;
      for (const vector of embeddings) {
        const norm = Math.hypot(...vector);
        for (const value of vector) {
          vectors.writeFloatLE(value / norm, offset);
          offset += 4;
        }
      }
    }
    await writeFile(base + ".f32", vectors);
    vectorSha256 = hash(vectors);
    console.log(
      JSON.stringify({
        example: example.id,
        calls,
        tokens,
        neurons,
        costUsd: null,
        preparationMs: Math.round(performance.now() - start),
      }),
    );
  }
  const index = {
    version: INDEX_VERSION,
    embedding: { provider: EMBEDDING_PROVIDER, model: EMBEDDING_MODEL, dimensions: EMBEDDING_DIMENSIONS },
    fingerprint,
    pageData,
    inputSha256,
    vectorBytes: vectorSha256 ? expectedSize : undefined,
    vectorSha256,
    vectorIndexSha256: vectorSha256 ? hash(Buffer.from(inputSha256 + ":" + vectorSha256)) : undefined,
    chunks: chunks.map(
      ({ evidence: { sourceId, page, start, end, passageId }, heading }) => ({
        sourceId,
        page,
        start,
        end,
        passageId,
        heading,
      }),
    ),
  };
  const challenges = [...entries.values()].flatMap(({ challenge }) =>
    challenge.documentIds.includes(example.id) ? [challenge] : [],
  );
  await writeFile(base + ".index.json", JSON.stringify(index) + "\n");
  if (!indexesOnly) await writeFile(base + ".challenges.json", JSON.stringify(challenges) + "\n");
  console.log(
    `${example.id} · ${pageData.length} selectable pages · ${chunks.length} chunks · ${vectorSha256 ? "Cloudflare vectors" : "keyword index"}`,
  );
}
