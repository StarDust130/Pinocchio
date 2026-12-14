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

it("expands insufficient evidence once, preserves the initial offer, and rechecks findings against the wider offer", async () => {
  const sources = Array.from({ length: 45 }, (_, index) => ({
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
    const claims = requests.length > 1 ? [
      { id: "s1", verdict: "supported", evidenceIds: [citation("Passes require approval.")], reason: "Original approval rule." },
      { id: "s2", verdict: "supported", evidenceIds: [citation("Lockers require a ticket.")], reason: "Ticket rule." },
    ] : [
      { id: "s1", verdict: "supported", evidenceIds: [citation("Passes require approval.")], reason: "Original approval rule." },
      { id: "s2", verdict: "unsupported", evidenceIds: [], reason: "No match yet." },
    ];
    return Response.json(summarizeJudgment(judge, { claims }, [usage]));
  }));
  const result = await session.run({ sources, answer: "Passes require approval. Lockers require a ticket." }, { signal });
  expect(requests).toHaveLength(2);
  expect(requests[1].targets).toBeUndefined();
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
      operations.push(data.values[0] === "task: search result | query: " + input.answer ? "query embedding" : "document embedding");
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
  expect(operations.slice(batches)).toEqual(["query embedding", "judge", "judge"]);
});

it("repairs only missing IDs and retains initial findings", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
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
  const result = await session.run({ reference: text, answer: text }, { signal }).finally(() => {
    const deadlines = timeout.mock.calls.map(([ms]) => ms);
    timeout.mockRestore();
    expect(deadlines).toEqual([40_000]);
  });
  expect(requests).toEqual([[], ["s2"]]);
  expect(result?.claims.map(({ reason }) => reason)).toEqual(["Annual price verified.", "Senior price verified."]);
  expect(result?.decision).toBe("accept");
  expect(result?.attempts?.map(({ stage }) => stage)).toEqual(["judgment", "repair"]);
});

it("reconsiders a supported finding when broader evidence reveals an exception", async () => {
  const sources = Array.from({ length: 25 }, (_, index) => ({
    sourceId: "guide", page: index + 1,
    text: index === 24 ? "Trial staff are excluded from locker access." :
      `Locker access is available to staff. ${`Policy background paragraph ${index}. `.repeat(45)}`,
  }));
  const session = new DeepSession("http://127.0.0.1:3000/api/deep");
  session.useExample(sources, { chunks: prepareChunks(sources) });
  const operations: string[] = [];
  const answer = "All staff can access lockers. A locker ticket is required.";
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
    const data = JSON.parse(String(init.body)) as DeepRequest;
    if (data.operation === "embed") throw new Error("Expected keyword fixture");
    operations.push(data.operation);
    const coverage = data.operation === "full" ? "full" : "retrieved";
    const evidence = data.operation === "full" ? prepareChunks(data.sources, false).map((item) => item.evidence) : data.evidence;
    const input: JudgeInput = { answer, coverage, evidence, targets: data.targets };
    const cite = (text: string) => [...judgmentRequest(input).excerpts].find(([, item]) => item.evidence.quote === text)?.[0];
    return Response.json(summarizeJudgment(input, { claims: [
      coverage === "full"
        ? { id: "s1", verdict: "contradicted", evidenceIds: [cite("Trial staff are excluded from locker access.")], reason: "Trial staff cannot access lockers." }
        : { id: "s1", verdict: "supported", evidenceIds: [cite("Locker access is available to staff.")], reason: "Staff have locker access." },
      { id: "s2", verdict: "unsupported", evidenceIds: [], reason: "The ticket requirement is absent." },
    ] }, [usage]));
  }));
  const result = await session.run({ sources, answer }, { signal });
  expect(operations).toEqual(["retrieved", "full"]);
  expect(result).toMatchObject({
    coverage: "full", decision: "reject",
    decisionExplanation: "0 of 2 claims supported. Trial staff cannot access lockers. The ticket requirement is absent.",
  });
  expect(result?.claims.map(({ verdict }) => verdict)).toEqual(["contradicted", "unsupported"]);
});

it("resumes only unfinished document batches and keeps fallback explicit", async () => {
  const sources = Array.from({ length: 50 }, (_, index) => ({
    sourceId: "guide", page: index + 1,
    text: `Rule ${index + 1}. ${"Permits require a signature. ".repeat(45)}`,
  }));
  const answer = "Permits require a signature.";
  const input = { sources, answer };
  const session = new DeepSession("http://127.0.0.1:3000/api/deep");
  const requests: string[] = [];
  let interrupt = true;
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
    const request = JSON.parse(String(init.body)) as DeepRequest;
    if (request.operation === "embed") {
      requests.push(request.values[0]);
      if (requests.length === 2 && interrupt)
        return Response.json({ error: "Workers AI is rate limited.", code: "cloudflare-rate" }, { status: 429 });
      return Response.json({ embeddings: request.values.map(() => [1, ...Array(EMBEDDING_DIMENSIONS - 1).fill(0)]), usage });
    }
    if (request.operation === "full") throw new Error("Expected keyword fallback");
    const judge: JudgeInput = { answer, coverage: "retrieved", evidence: request.evidence };
    const id = [...judgmentRequest(judge).excerpts].find(([, { evidence }]) => evidence.quote === answer)?.[0];
    return Response.json(summarizeJudgment(judge, { claims: [{ id: "s1", verdict: "supported", evidenceIds: [id], reason: "A signature is required." }] }, [usage]));
  }));
  await expect(session.run(input, { signal, prepareOnly: true })).rejects.toThrow("rate limited");
  expect(session.documentStatus("guide")).toBe("Index paused");
  await expect(session.run(input, { signal })).rejects.toThrow("Prepare the search index");
  expect(await session.run(input, { signal, keywordOnly: true })).toMatchObject({ retrieval: { strategy: "lexical" }, decision: "review" });
  expect(requests).toHaveLength(2);
  interrupt = false;
  await session.run(input, { signal, prepareOnly: true });
  expect(requests[2]).toBe(requests[1]);
  expect(requests.slice(2)).not.toContain(requests[0]);
  expect(session.documentStatus("guide")).toBe("Hybrid ready");
});

it("keeps the first validated findings when optional repair runs out of time", async () => {
  const text = "Annual passes cost 50 dollars. Senior passes cost 30 dollars.";
  const requests: string[][] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
    const data = JSON.parse(String(init.body)) as DeepRequest;
    if (data.operation !== "full") throw new Error("Expected full reference");
    requests.push(data.targets ?? []);
    if (data.targets) {
      const signal = init.signal as AbortSignal;
      return new Promise<Response>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    }
    const judge: JudgeInput = {
      answer: data.answer, coverage: "full",
      evidence: [evidenceRange(data.sources[0], 0, text.length)],
    };
    return Response.json(summarizeJudgment(judge, {
      claims: [{ id: "s1", verdict: "supported", evidenceIds: ["e1"], reason: "Annual price verified." }],
    }, [usage]));
  }));
  const timeout = AbortSignal.timeout;
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => timeout(ms >= 40_000 ? 500 : 40));
  try {
    const session = new DeepSession("http://127.0.0.1:3000/api/deep");
    const result = await session.run({ reference: text, answer: text }, { signal });
    expect(requests).toEqual([[], ["s2"]]);
    expect(result).toMatchObject({
      decision: "review", validation: { complete: false },
      claims: [{ verdict: "supported" }, { verdict: "uncertain" }],
    });
    expect(result?.warnings.join(" ")).toMatch(/follow-up.*time/i);
  } finally {
    vi.restoreAllMocks();
  }
});

it("embeds identical page text once while preserving every original page", async () => {
  const sources = Array.from({ length: 49 }, (_, i) => ({
    sourceId: "guide", page: i + 1,
    text: "Permits require a signature. ".repeat(28),
  }));
  const uploaded: string[][] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
    const data = JSON.parse(String(init.body)) as DeepRequest;
    if (data.operation !== "embed") throw new Error("Expected index preparation");
    uploaded.push(data.values);
    return Response.json({ embeddings: data.values.map(() => [1, ...Array(EMBEDDING_DIMENSIONS - 1).fill(0)]), usage });
  }));
  const session = new DeepSession("http://127.0.0.1:3000/api/deep");
  await session.run({ sources, answer: "" }, { signal, prepareOnly: true });
  expect(uploaded.map((batch) => batch.length)).toEqual([1]);
  const prepared = await session.prepare(sources, signal, false);
  expect(prepared.index.chunks.map(({ evidence }) => evidence.page)).toEqual(sources.map(({ page }) => page));
  expect(prepared.index.vectors?.length).toBe(sources.length * EMBEDDING_DIMENSIONS);
});
