export type Verdict =
  "supported" | "contradicted" | "unsupported" | "uncertain";
export type Mode = "quick" | "semantic" | "deep";
export type RuleId =
  | "exact-fact"
  | "comparable-quantity"
  | "quantity-conflict"
  | "explicit-opposite"
  | "conflicting-evidence"
  | "scope-unresolved"
  | "compound-claim"
  | "absent-topic"
  | "insufficient-evidence";

export interface EvaluationInput {
  reference: string;
  answer: string;
  mode?: Mode;
}

/** Half-open UTF-16 offsets into the original input, as used by String.slice. */
export interface Span {
  start: number;
  end: number;
}

export interface Evidence extends Span {
  sourceId: "reference";
  passageId: string;
  quote: string;
}

export interface ClaimResult extends Span {
  text: string;
  verdict: Verdict;
  ruleId: RuleId;
  evidence: Evidence[];
  reason: string;
  verifiedBy: "rules";
}

export interface EvaluationResult {
  mode: "quick";
  claims: ClaimResult[];
  counts: Record<Verdict, number>;
  groundedness: number | null;
  warnings: string[];
}
