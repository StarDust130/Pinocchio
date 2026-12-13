import { describe, expect, it } from "vitest";
import freeze from "../datasets/benchmark-freeze-v1.json";
import {
  cases,
  datasetVersion,
  fingerprint,
  validateCases,
} from "../src/benchmark/data";
import {
  claimRow,
  matchClaims,
  runBenchmark,
  summarize,
} from "../src/benchmark/runner";
import { evaluate } from "../src/engine";
import { deepBudget, deepBenchmarkOperations } from "../src/benchmark/deep";
import type { ClaimResult } from "../src/engine";

const item = cases[0];
const environment = { runtime: "Test", engineVersion: "Test" };
const makeClaim = (
  gold: (typeof item.claims)[number],
  verdict = gold.verdict,
): ClaimResult => ({
  start: gold.start,
  end: gold.end,
  text: gold.text,
  verdict,
  evidence: gold.evidence,
  reason: "test",
  verifiedBy: "rules",
  ruleId: "exact-fact",
});

describe("benchmark integrity", () => {
  it("bounds Deep sample requests before consent and separates output failures from evidence ambiguity", () => {
    expect(deepBenchmarkOperations([item], ["end-to-end", "atomic"])).toBe(10);
    expect(deepBudget(cases.filter(c=>c.suite==="held-out"),["end-to-end"])).toMatchObject({
      checks:18, gateway:48, cloudflare:0, sample:false, maxUsd:0.96,
    });
    expect(()=>deepBudget(cases,["atomic"],{gateway:49})).toThrow(/Invalid Deep budget/);
    const gold = item.claims[0];
    expect(claimRow(gold, {
      id: "s1", text: gold.text, start: gold.start, end: gold.end,
      verdict: "uncertain", reason: "Missing structured row.", evidence: [],
      verifiedBy: "judge", status: "missing-judgment",
    }).outcome).toBe("error");
  });

  it("validates all 120 labels and preserves frozen content", async () => {
    validateCases(cases);
    expect(datasetVersion).toBe(freeze.version);
    expect(cases).toHaveLength(30);
    expect(cases.flatMap(({ claims }) => claims)).toHaveLength(120);
    expect(await fingerprint(cases)).toBe(freeze.all);
    expect(
      await fingerprint(cases.filter(({ suite }) => suite === "held-out")),
    ).toBe(freeze["held-out"]);
  });

  it("rejects invalid labels, spans, evidence and IDs", () => {
    for (const mutate of [
      (copy: typeof item) => {
        copy.claims[0].verdict = "bad" as never;
      },
      (copy: typeof item) => {
        copy.claims[0].start++;
      },
      (copy: typeof item) => {
        copy.claims[0].evidence[0].end--;
      },
      (copy: typeof item) => {
        copy.claims[0].id = copy.claims[1].id;
      },
    ]) {
      const copy = structuredClone(item);
      mutate(copy);
      expect(() => validateCases([copy])).toThrow();
    }
    expect(() =>
      validateCases([
        item,
        {
          ...item,
          id: "other",
          suite: "held-out",
          sources: item.sources.map((source) => ({
            ...source,
            sourceId: "other-doc",
          })),
        },
      ]),
    ).toThrow(/cross-suite/u);
  });

  it("matches spans one to one and reports duplicates and compound predictions as extras", () => {
    const [a, b] = item.claims;
    const prediction = makeClaim(a);
    const compound = {
      ...prediction,
      end: b.end,
      text: item.answer.slice(a.start, b.end),
    };
    const result = matchClaims(item.answer, item.claims, [
      prediction,
      prediction,
      compound,
    ]);
    expect([...result.matched.keys()]).toEqual([a.id]);
    expect(result.extra).toEqual([prediction, compound]);
  });

  it("scores missing, abnormal and uncertain results against the full denominator", () => {
    const [a, b, c, d] = item.claims;
    const uncertain = { ...d, verdict: "uncertain" as const };
    const metrics = summarize(
      [
        {
          id: item.id,
          categories: item.categories,
          unresolved: 1,
          samplesMs: [1, 20, 3, 4],
          errors: [],
          extra: [makeClaim(c, "supported")],
          claims: [
            claimRow(a, makeClaim(a, "uncertain")),
            claimRow(b),
            claimRow(c, makeClaim(c, "supported")),
            claimRow(uncertain, makeClaim(uncertain)),
          ],
        },
      ],
      "end-to-end",
    );
    expect(metrics).toMatchObject({
      accuracy: 0.25,
      correct: 1,
      falseApprovals: 1,
      falseApprovalRate: 1 / 3,
      contradictionRecall: 0,
      missedContradictions: 1,
      supportedPrecision: 0,
      abstention: 0.5,
      coverage: 0.25,
      correctUncertainty: 1,
      unnecessaryAbstention: 1,
      extraction: {
        precision: 0.75,
        recall: 0.75,
        f1: 0.75,
        extra: 1,
        unresolved: 1,
      },
      confusion: {
        supported: { uncertain: 1 },
        uncertain: { uncertain: 1 },
        contradicted: { missing: 1 },
      },
      p50Ms: 3,
      p95Ms: 20,
    });
    expect(summarize([], "atomic")).toMatchObject({
      accuracy: null,
      supportedPrecision: null,
      p95Ms: null,
      extraction: null,
      retrievalRecall: null,
    });
  });

  it("distinguishes retrieved quotes and correct final evidence, including duplicate text in another document", () => {
    const gold = item.claims[0];
    const actual: ClaimResult = {
      ...makeClaim(gold),
      verifiedBy: "nli",
      ruleId: undefined,
      assessments: [
        {
          evidence: gold.evidence,
          scores: { entailment: 0.97, contradiction: 0.02, neutral: 0.01 },
        },
      ],
      evidence: [{ ...gold.evidence[0], sourceId: "different-document" }],
    };
    expect(claimRow(gold, actual)).toMatchObject({
      retrieved: true,
      finalEvidence: false,
    });
    expect(
      claimRow(gold, { ...actual, evidence: gold.evidence }).finalEvidence,
    ).toBe(true);
  });

  it("accepts an explicitly adjudicated alternative proof set", () => {
    const gold = item.claims[0];
    const alternative = [{ ...gold.evidence[0], start: gold.evidence[0].start + 1, end: gold.evidence[0].end }];
    const actual = { ...makeClaim(gold), evidence: alternative };
    expect(claimRow(gold, actual, "missing", undefined, [gold.evidence, alternative])).toMatchObject({
      finalEvidence: true,
      evidenceIntegrity: "alternative",
    });
  });

  it("checks directly supplied atomic claims without answer splitting and serializes a versioned report", async () => {
    expect(
      evaluate({
        answer: "The room is quiet and the hall is dark.",
        reference: "The room is quiet. The hall is dark.",
      }).claims,
    ).toHaveLength(2);
    expect(
      evaluate({
        answer: "The room is quiet and the hall is dark.",
        atomic: true,
        reference: "The room is quiet. The hall is dark.",
      }).claims,
    ).toHaveLength(1);
    const report = await runBenchmark({
      cases: [item],
      tracks: ["atomic"],
      environment,
      engines: [{ id: "quick", check: (input) => evaluate(input).claims }],
    });
    expect(JSON.parse(JSON.stringify(report))).toMatchObject({
      schemaVersion: 2,
      status: "completed",
      runs: [{ metrics: { total: 4, extraction: null, latencySamples: 4 } }],
    });
  });

  it("records per-case errors and continues, while cancellation leaves remaining gold visible", async () => {
    let visits = 0;
    const controller = new AbortController();
    const input = {
      cases: cases.slice(0, 3),
      tracks: ["end-to-end"] as const,
      environment,
    };
    const failure = await runBenchmark({
      ...input,
      engines: [
        {
          id: "quick",
          check: (value) => {
            if (visits++ === 0) throw Error("fake failure");
            return evaluate(value).claims;
          },
        },
      ],
    });
    expect(failure).toMatchObject({
      status: "failed",
      runs: [{ metrics: { errors: 4, unrun: 0, total: 12 } }],
    });
    const cancelled = await runBenchmark({
      ...input,
      signal: controller.signal,
      engines: [
        {
          id: "quick",
          check: (value) => evaluate(value).claims,
        },
      ],
      progress: ({ completed }) => {
        if (completed === 1) controller.abort();
      },
    });
    expect(cancelled).toMatchObject({
      status: "cancelled",
      runs: [{ metrics: { errors: 0, unrun: 8, total: 12 } }],
    });
  });
});

it("keeps span recall independent from judgment errors and enforces scoring versions", async () => {
  const example = structuredClone(item);
  const [first, second] = example.claims;
  const alternative = second.evidence;
  first.proofSets = [first.evidence, alternative];
  const options = {
    cases: [example],
    environment,
    tracks: ["end-to-end"] as const,
    engines: [
      {
        id: "test",
        check: (): ClaimResult[] => [
          { ...makeClaim(first), evidence: alternative },
          {
            id: "s2",
            start: second.start,
            end: second.end,
            text: second.text,
            verifiedBy: "judge",
            status: "invalid-citation",
            verdict: "uncertain",
            reason: "bad citation",
            evidence: [],
          },
        ],
      },
    ],
  };
  const strict = await runBenchmark(options);
  const reviewed = await runBenchmark({
    ...options,
    scoringVersion: "adjudicated-v2",
  });
  expect(strict.runs[0].cases[0].claims[0].finalEvidence).toBe(false);
  expect(reviewed.runs[0].cases[0].claims[0].evidenceIntegrity).toBe(
    "alternative",
  );
  expect(strict.runs[0].metrics).toMatchObject({
    errors: 1,
    missing: 2,
    extraction: { matched: 2 },
  });
  await expect(
    runBenchmark({
      ...options,
      resume: strict,
      scoringVersion: "adjudicated-v2",
    }),
  ).rejects.toThrow(/checkpoint/iu);
});

it("scores uncertainty context separately and queues unfamiliar proof for review", () => {
  const [first, second] = item.claims;
  const gold = { ...first, verdict: "uncertain" as const };
  const actual: ClaimResult = {
    id: "s1",
    start: gold.start,
    end: gold.end,
    text: gold.text,
    verifiedBy: "judge",
    verdict: "uncertain",
    reason: "Conflicting sources",
    evidence: [],
    context: gold.evidence,
  };
  expect(claimRow(gold, actual, "missing", undefined, [])).toMatchObject({
    contextCorrect: true,
    finalEvidence: undefined,
  });
  expect(
    claimRow(
      first,
      { ...makeClaim(first), evidence: second.evidence },
      "missing",
      undefined,
      [],
    ),
  ).toMatchObject({
    evidenceIntegrity: "unadjudicated",
    finalEvidence: undefined,
  });
  const bad = structuredClone(item);
  bad.claims[0].proofSets = [
    [{ ...first.evidence[0], quote: "not an original quote" }],
  ];
  expect(() => validateCases([bad])).toThrow(/invalid gold claim/iu);
});
