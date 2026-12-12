import type {
  ClaimResult,
  EvaluationResult,
  Evidence,
  SourceText,
  Verdict,
} from "../../engine/types.ts";

export function evidenceKind(claim: ClaimResult) {
  if (claim.verifiedBy === "judge" && claim.unresolved && claim.status !== "insufficient-coverage") return undefined;
  if (claim.verdict === "supported" || claim.verdict === "contradicted") return "proof";
  if (claim.verdict === "uncertain") return "context";
}

export function exactExcerpt(sources: readonly SourceText[], evidence: Evidence) {
  const source = sources.find(({ sourceId, page }) => sourceId === evidence.sourceId && page === evidence.page);
  return !!source && Number.isInteger(evidence.start) && Number.isInteger(evidence.end) &&
    evidence.start >= 0 && evidence.start < evidence.end && evidence.end <= source.text.length &&
    !!evidence.quote.trim() && source.text.slice(evidence.start, evidence.end) === evidence.quote;
}

export function claimExcerpts(claim: ClaimResult, sources: readonly SourceText[]) {
  const kind = evidenceKind(claim);
  if (!kind) return [];
  const excerpts = kind === "context" && claim.verifiedBy === "judge" ? (claim.context ?? claim.evidence) : claim.evidence;
  return excerpts.filter((item) => exactExcerpt(sources, item));
}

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

export function resultSummary(result: EvaluationResult) {
  const { claims, counts } = result;
  const total = claims.length;
  if (!total)
    return {
      emoji: "",
      heading: "No factual claims found.",
      detail:
        "Add an answer with checkable facts to get a verified match score.",
    };
  if (counts.supported === total && result.mode === "deep" && result.decision === "review")
    return { emoji: "🤔", heading: "The checked claims need review.", detail: "The selected evidence supports the claims. Review the rest of the reference for exceptions." };
  if (counts.supported === total)
    return { emoji: "✅", heading: "Everything matches." };
  if (counts.contradicted === total)
    return { emoji: "❌", heading: "This answer conflicts with the source." };
  if (counts.uncertain && !counts.contradicted && !counts.unsupported)
    return {
      emoji: "🤔",
      heading: "More checking is needed.",
      detail:
        counts.supported === 0
          ? "The checker could not verify these claims. Review the source context."
          : undefined,
    };
  if (counts.unsupported === total)
    return { emoji: "🔍", heading: "Couldn’t find supporting evidence." };
  return { emoji: "🧐", heading: "Not everything matches." };
}
