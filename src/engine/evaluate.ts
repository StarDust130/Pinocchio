import { parsePassage, preparePassage, verify } from "./rules.ts";
import { isNonFactual, passages } from "./text.ts";
import type {
  ClaimResult,
  EvaluationInput,
  EvaluationResult,
} from "./types.ts";

export const INPUT_LIMITS = { reference: 50_000, answer: 5_000 } as const;

export function evaluate(input: EvaluationInput): EvaluationResult {
  if (
    !input ||
    typeof input.reference !== "string" ||
    typeof input.answer !== "string"
  ) {
    throw new Error("Reference and answer must be text strings.");
  }
  if (input.mode !== undefined && input.mode !== "quick") {
    throw new Error("Only Quick mode is available.");
  }
  for (const field of ["reference", "answer"] as const) {
    if (input[field].length > INPUT_LIMITS[field]) {
      throw new Error(
        `The ${field} exceeds the ${INPUT_LIMITS[field]} character limit.`,
      );
    }
    if (!input[field].trim()) {
      throw new Error(
        field === "reference"
          ? "Enter a reference document."
          : "Enter an AI answer.",
      );
    }
  }

  const reference = passages(input.reference)
    .flatMap(parsePassage)
    .map(preparePassage);
  if (reference.length === 0)
    throw new Error("The reference has no text passages.");
  const claims: ClaimResult[] = [];
  for (const span of passages(input.answer)) {
    if (isNonFactual(span.text)) continue;
    for (const { span: part, fact } of parsePassage(span)) {
      claims.push({
        ...part,
        ...verify(part.text, fact, reference),
        verifiedBy: "rules",
      });
    }
  }

  const counts = {
    supported: 0,
    contradicted: 0,
    unsupported: 0,
    uncertain: 0,
  };
  for (const claim of claims) counts[claim.verdict]++;
  const warnings = [
    "Quick uses bounded rules. Paraphrases, implicit context and complex conditions may be unresolved.",
  ];
  if (claims.some((claim) => claim.ruleId === "compound-claim")) {
    warnings.push(
      "Unresolved compound statements are included as single uncertain claims.",
    );
  }
  if (!claims.length) warnings.push("No factual claims were extracted.");

  return {
    mode: "quick",
    claims,
    counts,
    groundedness: claims.length ? counts.supported / claims.length : null,
    warnings,
  };
}
