import type { ClaimResult, EvaluationInput, EvaluationResult, Evidence } from "./types.ts";

// Conservative starting point. This is not general natural-language inference.
function normalize(text: string): string {
  return text.toLowerCase().replace(/[.!?]+$/u, "").replace(/\s+/gu, " ").trim();
}
function sentences(text: string): Evidence[] {
  const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
  return Array.from(segmenter.segment(text)).flatMap(({ segment, index }) => {
    const quote = segment.trim();
    if (!quote) return [];
    const start = index + segment.indexOf(quote);
    return [{ quote, start, end: start + quote.length }];
  });
}
function check(text: string, passages: Evidence[]): ClaimResult {
  const claim = normalize(text);
  const base = { text, verifiedBy: "rules" as const };
  const exact = passages.filter((p) => normalize(p.quote) === claim);
  // Detect an explicit allowed/not allowed opposition only when the rest matches.
  const opposite = claim.includes(" are not allowed")
    ? claim.replace(" are not allowed", " are allowed")
    : claim.includes(" are allowed")
      ? claim.replace(" are allowed", " are not allowed")
      : null;
  const conflicting = opposite ? passages.filter((p) => normalize(p.quote) === opposite) : [];
  if (exact.length && conflicting.length) return { ...base, verdict: "uncertain", evidence: [...exact, ...conflicting], reason: "Reference contains opposing statements." };
  if (conflicting.length) return { ...base, verdict: "contradicted", evidence: conflicting, reason: "An explicit opposite statement matches the claim." };
  // Exact matching is provisional: another passage may add an exception.
  if (exact.length) return { ...base, verdict: "supported", evidence: exact, reason: "Exact normalized sentence match; other exceptions may be missed." };
  return { ...base, verdict: "uncertain", evidence: [], reason: "The baseline cannot establish support or contradiction. No semantic inference was performed." };
}
export function evaluate(input: EvaluationInput): EvaluationResult {
  if (input.mode && input.mode !== "quick") throw new Error("Only Quick mode is implemented in this starter.");
  if (!input.reference.trim() || !input.answer.trim()) throw new Error("Reference and answer are required.");
  if (input.reference.length > 50_000 || input.answer.length > 5_000) throw new Error("Input exceeds the starter limits (50,000 reference / 5,000 answer characters).");
  const passages = sentences(input.reference);
  const claims = sentences(input.answer).map((p) => check(p.quote, passages));
  return {
    mode: "quick", claims,
    groundedness: claims.length ? claims.filter((c) => c.verdict === "supported").length / claims.length : null,
    warnings: ["Starter only: sentence-level matching, not atomic claim extraction. Missing support is uncertain, not proof of a false claim. Exceptions, questions, paraphrases and unrelated topics are not reliably handled."],
  };
}
