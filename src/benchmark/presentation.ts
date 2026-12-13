import type { ClaimRow } from "./runner.ts";

export const engines = {
  quick: "⚡ Quick",
  semantic: "🧠 Semantic",
  deep: "🔬 Deep",
};
export const engineName = (id: string) =>
  engines[id as keyof typeof engines] ?? id;
export const percent = (value: number | null) =>
  value === null ? "N/A" : `${(value * 100).toFixed(1).replace(/\.0$/u, "")}%`;
export const milliseconds = (value: number | null) => {
  if (value === null) return "N/A";
  if (value >= 1000) return `${(value / 1000).toFixed(2)} s`;
  return `${value.toFixed(value < 10 ? 2 : 1)} ms`;
};

export const outcomes = {
  all: "All tests",
  passed: "Passed",
  incorrect: "Incorrect verdict",
  abstention: "Unnecessary uncertainty",
  approval: "False approval",
  contradiction: "False contradiction",
  missed: "Missed claim",
  error: "Engine error",
};
export type OutcomeFilter = keyof typeof outcomes;

export function matchesOutcome(row: ClaimRow, filter: OutcomeFilter) {
  const actual = row.actual?.verdict;
  const expected = row.gold.verdict;
  switch (filter) {
    case "all":
      return true;
    case "passed":
      return actual === expected;
    case "incorrect":
      return !!actual && actual !== expected;
    case "abstention":
      return actual === "uncertain" && expected !== "uncertain";
    case "approval":
      return actual === "supported" && expected !== "supported";
    case "contradiction":
      return actual === "contradicted" && expected !== "contradicted";
    case "missed":
      return row.outcome === "missing";
    case "error":
      return row.outcome === "error";
  }
}
