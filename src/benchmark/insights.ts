import type { BenchmarkReport, CaseRun } from "./runner";
import { verdicts } from "./data";

type Metrics = BenchmarkReport["runs"][number]["metrics"];

export function outcomeCounts(m: Metrics) {
  const unavailable = m.missing + m.errors + m.unrun;
  return {
    Correct: m.correct,
    Incorrect: m.total - m.correct - unavailable - m.unnecessaryAbstention,
    Abstained: m.unnecessaryAbstention,
    "No verdict": unavailable,
  };
}

// Resample independent scenarios, retaining each cluster's denominator.
export function accuracyInterval(
  items: readonly CaseRun[],
): [number, number] | null {
  if (items.length < 2) return null;
  const clusters = items.map(({ claims }) => ({
    n: claims.length,
    correct: claims.filter(
      ({ gold, actual }) => gold.verdict === actual?.verdict,
    ).length,
  }));
  if (clusters.some(({ n }) => !n)) return null;
  let seed = 1729;
  const samples = Array.from({ length: 2000 }, () => {
    let correct = 0,
      total = 0;
    for (let i = 0; i < clusters.length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const item = clusters[Math.floor((seed / 2 ** 32) * clusters.length)];
      correct += item.correct;
      total += item.n;
    }
    return correct / total;
  }).sort((a, b) => a - b);
  return [samples[49], samples[1949]];
}

// Check the renderable report envelope separately from resume compatibility.
export function isReport(value: unknown): value is BenchmarkReport {
  try {
    const r = value as BenchmarkReport;
    const ids = r.dataset.caseIds;
    return (
      [1, 2].includes(r.schemaVersion) &&
      Array.isArray(ids) &&
      ids.length > 0 &&
      new Set(ids).size === ids.length &&
      ids.every((id) => typeof id === "string") &&
      typeof r.dataset.fingerprint === "string" &&
      typeof r.dataset.version === "string" &&
      typeof r.environment.engineVersion === "string" &&
      typeof r.environment.runtime === "string" &&
      typeof r.startedAt === "string" &&
      Number.isFinite(Date.parse(r.startedAt)) &&
      ["completed", "cancelled", "failed"].includes(r.status) &&
      Array.isArray(r.runs) &&
      r.runs.length > 0 &&
      r.runs.every(
        ({ engine, track, cases, metrics, categories }) =>
          ["quick", "semantic", "deep"].includes(engine) &&
          ["atomic", "end-to-end"].includes(track) &&
          !!categories &&
          cases.length === ids.length &&
          cases.every(
            (item, i) =>
              item.id === ids[i] &&
              Array.isArray(item.extra) &&
              Array.isArray(item.errors) &&
              item.claims.length > 0 &&
              item.claims.every(
                ({ gold, actual }) =>
                  verdicts.includes(gold.verdict) &&
                  (!actual ||
                    (verdicts.includes(actual.verdict) &&
                      Array.isArray(actual.evidence))),
              ),
          ) &&
          metrics.total ===
            cases.reduce((n, item) => n + item.claims.length, 0) &&
          Object.values(outcomeCounts(metrics)).every(
            (n) => Number.isInteger(n) && n >= 0,
          ) &&
          verdicts.every((label) =>
            Number.isInteger(metrics.confusion[label][label]),
          ),
      )
    );
  } catch {
    return false;
  }
}
