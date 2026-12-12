import type {
  ClaimResult,
  EvaluationResult,
  Verdict,
} from "../../engine/types.ts";

export const verdicts = {
  supported: { label: "Matches", emoji: "✅" },
  contradicted: { label: "Doesn’t match", emoji: "❌" },
  unsupported: { label: "No proof found", emoji: "🔍" },
  uncertain: { label: "Not sure", emoji: "🤔" },
} satisfies Record<Verdict, { label: string; emoji: string }>;

export const verdictOrder: readonly Verdict[] = [
  "contradicted",
  "unsupported",
  "uncertain",
  "supported",
];

/** Keep the original array index and offsets when prioritizing attention. */
export function orderClaims(claims: ClaimResult[]) {
  const indexed = claims.map((claim, index) => ({ claim, index }));
  return verdictOrder.flatMap((verdict) =>
    indexed.filter(({ claim }) => claim.verdict === verdict),
  );
}

export function resultSummary({ counts, claims, mode }: EvaluationResult) {
  const total = claims.length;
  const name = mode === "quick" ? "Quick" : "Semantic";
  if (!total)
    return {
      heading: "No factual claims found.",
      detail:
        "Add an answer with checkable facts to get a verified match score.",
    };
  if (counts.supported === total)
    return {
      heading: "Everything matches!",
      detail: `${name} found support for every extracted claim.`,
    };
  if (counts.contradicted)
    return {
      heading: "Some claims need attention.",
      detail:
        counts.contradicted === total
          ? "Every extracted claim conflicts with the source."
          : "Start with the claims that conflict with the source.",
    };
  if (counts.unsupported)
    return {
      heading: "We couldn’t find enough proof.",
      detail: "Review the claims that need more source evidence.",
    };
  return {
    heading: "More checking is needed.",
    detail:
      counts.uncertain === total
        ? `${name} could not verify any of these claims. Review the source context.`
        : `${name} could not decide whether some claims match the source.`,
  };
}
