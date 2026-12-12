import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEEP_LIMITS,
  INDEX_VERSION,
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  EMBEDDING_PROVIDER,
  evidenceRange,
} from "../src/deep/contracts";
import { deepExamples, type Challenge } from "../src/deep/examples";
import { chunkTerms, indexInput, validVectors } from "../src/deep/retrieval";
import labels from "../datasets/deep/challenge-labels.json";

type Page = { number: number; text: string };
type Artifact = {
  version: string;
  fingerprint: string;
  inputSha256: string;
  vectorIndexSha256: string;
  embedding: { provider: string; model: string; dimensions: number };
  pageData: Page[];
  chunks: {
    sourceId: string;
    page: number;
    passageId: string;
    start: number;
    end: number;
    heading: string;
  }[];
  vectorBytes?: number;
  vectorSha256?: string;
};
function read(example: string, suffix: string) {
  return readFileSync(
    new URL(`../public/deep/${example}.${suffix}`, import.meta.url),
  );
}

const library = new Map<
  string,
  { pdf: Buffer; index: Artifact; challenges: Challenge[] }
>(
  deepExamples.map(({ id, file }) => [
    id,
    {
      pdf: read(file, "pdf"),
      index: JSON.parse(read(file, "index.json").toString()),
      challenges: JSON.parse(read(file, "challenges.json").toString()),
    },
  ]),
);

describe("Deep example artifacts", () => {
  it("match PDF fingerprints, page counts, and immutable search ranges", () => {
    for (const example of deepExamples) {
      const { pdf, index } = library.get(example.id)!;
      expect(index.version).toBe(INDEX_VERSION);
      expect(index.fingerprint).toBe(
        createHash("sha256").update(pdf).digest("hex"),
      );
      expect(index.pageData.map(({ number }) => number)).toEqual(
        Array.from({ length: example.pages }, (_, i) => i + 1),
      );
      const firstBody = index.pageData.findIndex(({ text }) =>
        text.includes("Requirements and boundaries"),
      );
      expect(firstBody).toBeGreaterThan(0);
      const sizes = index.pageData
        .slice(firstBody)
        .map(({ text }) => text.trim().split(/\s+/u).length)
        .sort((a, b) => a - b);
      expect(sizes[Math.floor(sizes.length / 2)]).toBeGreaterThanOrEqual(300);
      expect(sizes[Math.floor(sizes.length / 2)]).toBeLessThanOrEqual(500);
      for (const { sourceId, page, start, end, passageId } of index.chunks) {
        expect(sourceId).toBe(example.id);
        const source = { sourceId, page, text: index.pageData[page - 1].text };
        expect(start).toBeGreaterThanOrEqual(0);
        expect(end).toBeLessThanOrEqual(source.text.length);
        const evidence = evidenceRange(source, start, end);
        expect(evidence.passageId).toBe(passageId);
        expect(Buffer.byteLength(evidence.quote)).toBeLessThanOrEqual(
          DEEP_LIMITS.chunkBytes,
        );
      }
      expect(index.embedding).toEqual({ provider: EMBEDDING_PROVIDER, model: EMBEDDING_MODEL, dimensions: EMBEDDING_DIMENSIONS });
      const chunks = index.chunks.map(({ page, start, end, sourceId, heading }) => {
        const source = { sourceId, page, text: index.pageData[page - 1].text };
        return chunkTerms(evidenceRange(source, start, end), heading);
      });
      const vectors = read(example.file, "f32");
      expect(index.vectorBytes).toBe(chunks.length * EMBEDDING_DIMENSIONS * 4);
      expect(vectors.byteLength).toBe(index.vectorBytes);
      expect(createHash("sha256").update(vectors).digest("hex")).toBe(index.vectorSha256);
      const inputSha256 = createHash("sha256").update(indexInput(chunks)).digest("hex");
      expect(inputSha256).toBe(index.inputSha256);
      expect(createHash("sha256").update(inputSha256 + ":" + index.vectorSha256).digest("hex")).toBe(index.vectorIndexSha256);
      const decoded = Float32Array.from({ length: vectors.length / 4 }, (_, i) => vectors.readFloatLE(i * 4));
      expect(validVectors(decoded, chunks.length)).toBe(true);
    }
  });

  it("keeps every gold span in its exact answer or source, with no labels in the public challenges", () => {
    const challenges = new Map<string, Challenge>();
    for (const [id, entry] of library) {
      expect(entry.challenges.length).toBeGreaterThanOrEqual(8);
      for (const challenge of entry.challenges) {
        expect(Object.keys(challenge).sort()).toEqual([
          "answer",
          "description",
          "difficulty",
          "documentIds",
          "id",
          "title",
        ]);
        expect(challenge.documentIds).toContain(id);
        if (challenges.has(challenge.id))
          expect(challenge).toEqual(challenges.get(challenge.id));
        challenges.set(challenge.id, challenge);
      }
    }
    expect(labels.map(({ id }) => id).sort()).toEqual(
      [...challenges.keys()].sort(),
    );
    let crossDocument = false;
    let distantPages = false;
    for (const label of labels) {
      const challenge = challenges.get(label.id)!;
      expect(label.claims.length).toBeGreaterThanOrEqual(2);
      for (const claim of label.claims) {
        expect(challenge.answer.slice(claim.start, claim.end)).toBe(claim.text);
        const documents = new Set(
          claim.evidence.map(({ sourceId }) => sourceId),
        );
        crossDocument ||= documents.size > 1;
        if (documents.size === 1) {
          const pages = claim.evidence.map(({ page }) => page);
          distantPages ||= Math.max(...pages) - Math.min(...pages) >= 12;
        }
        for (const item of claim.evidence) {
          expect(challenge.documentIds).toContain(item.sourceId);
          expect(
            library
              .get(item.sourceId)!
              .index.pageData[item.page - 1].text.slice(item.start, item.end),
          ).toBe(item.quote);
        }
      }
    }
    expect(crossDocument).toBe(true);
    expect(distantPages).toBe(true);
  });
});
