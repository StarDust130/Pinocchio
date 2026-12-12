import {
  isScopeMarker,
  parsePassage,
  preparePassage,
  verify,
} from "./rules.ts";
import { isNonFactual, passages } from "./text.ts";
import type {
  ClaimResult,
  EvaluationInput,
  EvaluationResult,
  SourceText,
} from "./types.ts";

export const INPUT_LIMITS = { reference: 50_000, answer: 5_000 } as const;

export function evaluate(input: EvaluationInput): EvaluationResult {
  if (
    !input ||
    typeof input.answer !== "string" ||
    (typeof input.reference !== "string" && !Array.isArray(input.sources))
  ) {
    throw new Error("Reference and answer must be text strings.");
  }
  if (input.mode !== undefined && input.mode !== "quick") {
    throw new Error("Only Quick mode is available.");
  }
  const sources: readonly SourceText[] = input.sources ?? [
    { sourceId: "reference", text: input.reference },
  ];
  const keys = new Set<string>();
  for (const source of sources) {
    if (
      !source ||
      typeof source.sourceId !== "string" ||
      !source.sourceId.trim() ||
      typeof source.text !== "string" ||
      (source.page !== undefined &&
        (!Number.isSafeInteger(source.page) || source.page < 1))
    ) {
      throw new Error("Invalid reference document or page.");
    }
    const key = JSON.stringify([source.sourceId, source.page ?? null]);
    if (keys.has(key)) throw new Error("Duplicate reference document or page.");
    keys.add(key);
  }
  if (
    sources.reduce((length, source) => length + source.text.length, 0) >
    INPUT_LIMITS.reference
  ) {
    throw new Error(
      `The reference exceeds the ${INPUT_LIMITS.reference} character limit.`,
    );
  }
  if (!sources.some((source) => source.text.trim()))
    throw new Error("Enter a reference document.");
  if (input.answer.length > INPUT_LIMITS.answer) {
    throw new Error(
      `The answer exceeds the ${INPUT_LIMITS.answer} character limit.`,
    );
  }
  if (!input.answer.trim()) throw new Error("Enter an AI answer.");

  const reference = sources.flatMap((source) => {
    const spans = passages(source.text);
    const continues =
      source.page !== undefined &&
      keys.has(JSON.stringify([source.sourceId, source.page + 1])) &&
      !/[.!?]["”']?$/u.test(source.text.trimEnd());
    return spans.flatMap((span, index) =>
      parsePassage(span).map((part) =>
        preparePassage(part, source, continues && index === spans.length - 1),
      ),
    );
  });
  if (reference.length === 0)
    throw new Error("The reference has no text passages.");
  const claims: ClaimResult[] = [];
  const answer = passages(input.answer);
  // A detached qualifier may apply to text on either side.
  let unresolvedAnswerScope = answer.some(
    ({ text }) => !text.endsWith(":") && isScopeMarker(text),
  );
  for (const span of answer) {
    if (isNonFactual(span.text)) continue;
    if (span.text.endsWith(":") && isScopeMarker(span.text)) {
      unresolvedAnswerScope = true;
      continue;
    }
    for (const { span: part, fact } of parsePassage(span)) {
      const finding = unresolvedAnswerScope
        ? {
            verdict: "uncertain" as const,
            ruleId: "scope-unresolved" as const,
            reason:
              "A separate scope heading or qualifier in the answer may affect this claim.",
            evidence: [],
          }
        : verify(part.text, fact, reference);
      claims.push({
        ...part,
        ...finding,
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
  else if (counts.supported === 0) {
    warnings.push(
      "0% means Quick verified no claims as supported. Read the individual verdicts for contradictions, missing support and uncertainty.",
    );
  }

  return {
    mode: "quick",
    claims,
    counts,
    groundedness: claims.length ? counts.supported / claims.length : null,
    warnings,
  };
}
