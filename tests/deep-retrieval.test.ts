import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import academy from "../public/deep/software-training-manual.index.json";
import challenges from "../public/deep/software-training-manual.challenges.json";
import { EMBEDDING_DIMENSIONS, evidenceRange } from "../src/deep/contracts";
import { deepExamples } from "../src/deep/examples";
import { loadExample } from "../src/deep/load-example";
import { isPreparedIndex, prepareChunks, provisionalQueries, rankEvidence } from "../src/deep/retrieval";

afterEach(() => vi.unstubAllGlobals());

describe("Deep document retrieval", () => {
  it("retrieves both Coastal requirements and the explicit approval order", () => {
    const sources = academy.pageData.map(({ number, text }) => ({ sourceId: "academy", page: number, text }));
    const answer = challenges.find(({ id }) => id === "academy-regulated")!.answer;
    const evidence = rankEvidence([{ chunks: prepareChunks(sources) }], provisionalQueries(answer));
    const offered = evidence.map(({ quote }) => quote.replace(/\s+/gu, " ")).join(" ");
    expect(offered).toContain("The Coastal district field is mandatory before activation.");
    expect(offered).toContain("After an approved review, a separate Administrator opens Activation Sign-off");
  });
  it("follows the actual Academy invitation section and preserves exact page citations", () => {
    const sources = academy.pageData.map(({ number, text }) => ({ sourceId: "academy", page: number, text }));
    const index = { chunks: prepareChunks(sources) };
    const answer = challenges.find(({ id }) => id === "academy-invited")!.answer;
    const evidence = rankEvidence([index], provisionalQueries(answer));
    const proof = index.chunks.find(({ evidence }) => /A resent invitation starts a new interval/u.test(evidence.quote));
    expect(proof?.heading).toMatch(/^03(?:\.2)?\s/u);
    expect(proof?.evidence.quote).toMatch(/previous link even if that older link had hours left\./u);
    expect(proof?.evidence.quote).not.toContain("Publish a live workflow");
    expect(evidence.some(({ page, quote }) => page === 5 && quote.includes("An invitation expires after 72 hours."))).toBe(true);
    expect(evidence.some(({ page, quote }) => page === 5 && quote.includes("previous link even if that older link had hours left."))).toBe(true);
  });

  it("keeps qualifiers in queries and retrieves applicable exceptions before expansion", () => {
    const answer = "Staff must not export documents and records unless the owner agrees.";
    expect(provisionalQueries(answer)).toEqual([answer]);
    const sources = [
      { sourceId: "policy", page: 1, text: answer },
      ...Array.from({ length: 20 }, (_, n) => ({ sourceId: "policy", page: n + 2, text: `Staff export documents and records under rule ${n}.` })),
      { sourceId: "policy", page: 22, text: "Exception: staff may export records during a legal hold without consent." },
    ];
    const index = { chunks: prepareChunks(sources) };
    const initial = rankEvidence([index], [answer]);
    const expanded = rankEvidence([index], [answer], undefined, true);
    expect(initial.some(({ page }) => page === 22)).toBe(true);
    expect(expanded).toEqual(expect.arrayContaining(initial));
    expect(rankEvidence([index], ["xyzzynothing"])).toEqual([]);
  });

  it("rejects incomplete, duplicate, and zero-vector indexes", () => {
    const source = { sourceId: "manual", text: "Retain the receipt.\n\n## Exceptions\n\nTrial staff are excluded." };
    const chunks = prepareChunks([source]);
    expect(isPreparedIndex({ chunks }, [source])).toBe(true);
    expect(isPreparedIndex({ chunks: [chunks[0], chunks[0]] }, [source])).toBe(false);
    expect(isPreparedIndex({ chunks: chunks.slice(0, 1) }, [source])).toBe(false);
    expect(isPreparedIndex({ chunks: [...chunks].reverse() }, [source])).toBe(false);
    expect(isPreparedIndex({ chunks, vectors: new Float32Array(chunks.length * EMBEDDING_DIMENSIONS) }, [source])).toBe(false);
    expect(chunks.map(({ evidence }) => evidenceRange(source, evidence.start, evidence.end))).toEqual(chunks.map(({ evidence }) => evidence));
  });

  it("preserves cross-page qualifiers and supports a modest 300-page source set", () => {
    const sources = Array.from({ length: 300 }, (_, i) => ({
      sourceId: `document-${Math.floor(i / 100)}`,
      page: i % 100 + 1,
      text: i % 100 === 99
        ? "unless the operator discloses a conflict and obtains approval."
        : `The operator may proceed under schedule ${i} if documented,`,
    }));
    const chunks = prepareChunks(sources);
    expect(chunks).toHaveLength(300);
    expect(isPreparedIndex({ chunks }, sources)).toBe(true);
    const evidence = rankEvidence([{ chunks }], ["The operator may proceed under schedule 98."]);
    expect(evidence.some(({ sourceId, page }) => sourceId === "document-0" && page === 100)).toBe(true);
  });

  it("bounds dense heading-only full-context source text without dropping bytes", () => {
    const source = { sourceId: "notes", text: "# Heading\n".repeat(1_201) };
    const chunks = prepareChunks([source], false);
    expect(chunks.map(({ evidence }) => evidence.quote).join("")).toBe(source.text);
    expect(isPreparedIndex({ chunks }, [source])).toBe(true);
  });

  it("rejects tampered example index text or unbound vector bytes before reuse", async () => {
    const example = deepExamples.find(({ id }) => id === "academy")!;
    const manifest = structuredClone(academy);
    manifest.pageData[0].text = manifest.pageData[0].text.replace("MERIDIAN", "REDWOOD!");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(manifest)));
    await expect(loadExample(example, AbortSignal.timeout(1_000))).rejects.toThrow(/fingerprint/u);

    const vectorBytes = academy.chunks.length * EMBEDDING_DIMENSIONS * 4;
    const buffer = new ArrayBuffer(vectorBytes);
    const view = new DataView(buffer);
    for (let i = 0; i < vectorBytes; i += EMBEDDING_DIMENSIONS * 4) view.setFloat32(i, 1, true);
    const vectorSha256 = createHash("sha256").update(Buffer.from(buffer)).digest("hex");
    const vectorIndexSha256 = createHash("sha256").update(academy.inputSha256 + ":" + vectorSha256).digest("hex");
    const artifact = { ...academy, vectorBytes, vectorSha256, vectorIndexSha256 };
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url.endsWith(".f32") ? new Response(buffer) : Response.json(artifact)));
    const loaded = await loadExample(example, AbortSignal.timeout(1_000));
    expect(loaded.index.vectors?.length).toBe(academy.chunks.length * EMBEDDING_DIMENSIONS);
    view.setFloat32(4, 1, true);
    await expect(loadExample(example, AbortSignal.timeout(1_000))).rejects.toThrow(/do not match/u);
  });
});

it("reserves a distant amendment with only one shared topic term", () => {
  const sources = Array.from({ length: 100 }, (_, i) => ({
    sourceId: "studio",
    page: i + 1,
    text: i === 99
      ? "Trainees are excluded. This amendment supersedes every earlier facility access rule."
      : "Trainees may enter the studio. " + "General building guidance applies. ".repeat(25),
  }));
  const indexes = [{ chunks: prepareChunks(sources) }];
  expect(rankEvidence(indexes, ["Trainees may enter the studio."]).some(({ page }) => page === 100)).toBe(true);
});
