import { afterEach, expect, it, vi } from "vitest";
import { DeepSession } from "../src/deep/client";
import { EMBEDDING_DIMENSIONS, evidenceRange, type DeepRequest } from "../src/deep/contracts";
import { judgmentRequest, summarizeJudgment, type JudgeInput } from "../src/deep/judge";
import { prepareChunks } from "../src/deep/retrieval";
import type { DeepUsage } from "../src/engine/types";

const usage: DeepUsage = {
  model: "offline mock", providerRequests: 1, inputTokens: null,
  outputTokens: null, durationMs: 0, costUsd: null,
};
const signal = new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());

it("expands insufficient evidence once, preserves the initial offer, and targets only the unresolved statement", async () => {
  const sources = Array.from({ length: 25 }, (_, index) => ({
    sourceId: "guide", page: index + 1,
    text: `Passes require approval. Lockers require a ticket. ${`Reference example ${index}. `.repeat(68)}`,
  }));
  const session = new DeepSession("http://127.0.0.1:3000/api/deep");
  session.useExample(sources, { chunks: prepareChunks(sources) });
  const requests: Extract<DeepRequest, { operation: "retrieved" }>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
    const data = JSON.parse(String(init.body)) as DeepRequest;
    if (data.operation !== "retrieved") throw new Error("Expected retrieval without embedding");
    requests.push(data);
    const judge: JudgeInput = { answer: data.answer, coverage: "retrieved", evidence: data.evidence, targets: data.targets };
    const { excerpts } = judgmentRequest(judge);
    const citation = (text: string) => [...excerpts].find(([, { evidence }]) => evidence.quote === text)?.[0];
    const claims = data.targets ? [
      { id: "s2", verdict: "supported", evidenceIds: [citation("Lockers require a ticket.")], reason: "Ticket rule." },
    ] : [
      { id: "s1", verdict: "supported", evidenceIds: [citation("Passes require approval.")], reason: "Original approval rule." },
      { id: "s2", verdict: "unsupported", evidenceIds: [], reason: "No match yet." },
    ];
    return Response.json(summarizeJudgment(judge, { claims }, [usage]));
  }));
  const result = await session.run({ sources, answer: "Passes require approval. Lockers require a ticket." }, { signal });
  expect(requests).toHaveLength(2);
  expect(requests[1].targets).toEqual(["s2"]);
  expect(requests[1].evidence).toEqual(expect.arrayContaining(requests[0].evidence));
  expect(result?.claims.map(({ reason }) => reason)).toEqual(["Original approval rule.", "Ticket rule."]);
  expect(result?.retrieval.expanded).toBe(true);
});

it("prepares custom references separately and reuses their document vectors on warm checks", async () => {
  const reference = ("Annual passes cost 50 dollars. The discount does not apply to memberships. ").repeat(410);
  const input = { reference, answer: "Annual passes cost 50 dollars." };
  const operations: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
    const data = JSON.parse(String(init.body)) as DeepRequest;
    if (data.operation === "embed") {
      operations.push(data.values[0] === input.answer ? "query embedding" : "document embedding");
      return Response.json({
        embeddings: data.values.map(() => [1, ...Array(EMBEDDING_DIMENSIONS - 1).fill(0)]),
        usage,
      });
    }
    if (data.operation !== "retrieved") throw new Error("Expected retrieved evidence");
    operations.push("judge");
    const judge: JudgeInput = { answer: data.answer, coverage: "retrieved", evidence: data.evidence };
    const id = [...judgmentRequest(judge).excerpts].find(([, { evidence }]) => evidence.quote === input.answer)?.[0];
    return Response.json(summarizeJudgment(judge, {
      claims: [{ id: "s1", verdict: "supported", evidenceIds: [id], reason: "The price matches." }],
    }, [usage]));
  }));
  const session = new DeepSession("http://127.0.0.1:3000/api/deep");
  expect(await session.run(input, { signal, prepareOnly: true })).toBe(null);
  expect(operations.length).toBeGreaterThan(0);
  expect(operations.every((item) => item === "document embedding")).toBe(true);
  const batches = operations.length;
  for (let i = 0; i < 2; i++) {
    const result = await session.run(input, { signal });
    expect(result?.claims[0].verdict).toBe("supported");
    expect(result?.decision).toBe("review");
  }
  expect(operations.slice(batches)).toEqual(["query embedding", "judge", "query embedding", "judge"]);
});

it("repairs only missing IDs and retains initial findings", async () => {
  const text = "Annual passes cost 50 dollars. Senior passes cost 30 dollars.";
  const requests: string[][] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
    const data = JSON.parse(String(init.body)) as DeepRequest;
    if (data.operation !== "full") throw new Error("Expected full reference");
    requests.push(data.targets ?? []);
    const judge: JudgeInput = {
      answer: data.answer, coverage: "full", targets: data.targets,
      evidence: [evidenceRange(data.sources[0], 0, text.length)],
    };
    const claims = data.targets ? [{ id: "s2", verdict: "supported", evidenceIds: ["e2"], reason: "Senior price verified." }] :
      [{ id: "s1", verdict: "supported", evidenceIds: ["e1"], reason: "Annual price verified." }];
    return Response.json(summarizeJudgment(judge, { claims }, [usage]));
  }));
  const session = new DeepSession("http://127.0.0.1:3000/api/deep");
  const result = await session.run({ reference: text, answer: text }, { signal });
  expect(requests).toEqual([[], ["s2"]]);
  expect(result?.claims.map(({ reason }) => reason)).toEqual(["Annual price verified.", "Senior price verified."]);
  expect(result?.decision).toBe("accept");
  expect(result?.attempts?.map(({ stage }) => stage)).toEqual(["judgment", "repair"]);
});
