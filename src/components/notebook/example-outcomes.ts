import type { Verdict } from "@/engine";

export type Outcome = "Correct" | "Mixed" | "Wrong" | "No proof" | "Uncertain";
export type ExpectedOutcome = {
  outcome: Outcome;
  includesUncertainty: boolean;
  includesUnsupported: boolean;
};

export function summarizeExample(
  verdicts: readonly Verdict[],
): ExpectedOutcome {
  const labels = new Set(verdicts);
  const includesUncertainty = labels.has("uncertain");
  const outcome =
    labels.size !== 1
      ? "Mixed"
      : labels.has("supported")
        ? "Correct"
        : labels.has("contradicted")
          ? "Wrong"
          : labels.has("unsupported")
            ? "No proof"
            : "Uncertain";
  return {
    outcome,
    includesUncertainty,
    includesUnsupported: labels.has("unsupported"),
  };
}
