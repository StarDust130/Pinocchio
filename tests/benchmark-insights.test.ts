import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  accuracyInterval,
  outcomeCounts,
  isReport,
} from "../src/benchmark/insights";
import type { BenchmarkReport } from "../src/benchmark/runner";

const baseline: BenchmarkReport = JSON.parse(
  readFileSync("public/benchmark-wooden-notebook-v1.json", "utf8"),
);

it("reads v1 but rejects malformed and mismatched session rows", () => {
  expect(isReport(baseline)).toBe(true);
  const broken = structuredClone(baseline);
  broken.runs[0].cases.pop();
  expect(isReport(broken)).toBe(false);
  expect(isReport({ ...baseline, runs: [] })).toBe(false);
  expect(isReport(null)).toBe(false);
});

it("keeps correct uncertainty in correct, and missing work in the outcome distribution", () => {
  for (const { metrics } of baseline.runs) {
    const counts = outcomeCounts(metrics);
    expect(counts.Correct).toBe(metrics.correct);
    expect(counts.Abstained).toBe(metrics.unnecessaryAbstention);
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(
      metrics.total,
    );
  }
});

it("resamples entire scenarios reproducibly and declines a single cluster", () => {
  const rows = baseline.runs[0].cases;
  expect(accuracyInterval(rows)).toEqual(accuracyInterval(rows));
  expect(accuracyInterval(rows.slice(0, 1))).toBeNull();
  const [low, high] = accuracyInterval(rows)!;
  expect(low).toBeLessThan(baseline.runs[0].metrics.accuracy!);
  expect(high).toBeGreaterThan(baseline.runs[0].metrics.accuracy!);
});

it("checks the published comparison against its original case rows, including failed attempts", async () => {
  const { summarize } = await import("../src/benchmark/runner");
  const { cases, fingerprint } = await import("../src/benchmark/data");
  for (const name of ["held-out-all", "deep-sample"]) {
    const report: BenchmarkReport = JSON.parse(
      readFileSync("public/benchmark-" + name + ".json", "utf8"),
    );
    expect(isReport(report)).toBe(true);
    const selected = cases.filter((c) => report.dataset.caseIds.includes(c.id));
    expect(await fingerprint(selected)).toBe(report.dataset.fingerprint);
    for (const run of report.runs) {
      expect(summarize(run.cases, run.track)).toEqual(run.metrics);
      expect(run.cases.flatMap((c) => c.claims.map((row) => row.gold))).toEqual(
        selected.flatMap((c) => c.claims),
      );
    }
  }
});
