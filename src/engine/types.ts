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
  | "event-not-confirmed"
  | "insufficient-evidence";

export type EvaluationInput = (
  | { reference: string; sources?: never }
  | { sources: readonly SourceText[]; reference?: never }
) & {
  answer: string;
  mode?: Mode;
  /** The caller already supplied one independently prepared factual claim. */
  atomic?: true;
};

/** Page text is kept separate so segmentation cannot cross source boundaries. */
export interface SourceText {
  sourceId: string;
  page?: number;
  text: string;
  extraction?: "sparse" | "image";
}

/** Half-open UTF-16 offsets into the original input, as used by String.slice. */
export interface Span {
  start: number;
  end: number;
}

export interface Evidence extends Span {
  sourceId: string;
  page?: number;
  passageId: string;
  quote: string;
}

interface ClaimFinding extends Span {
  text: string;
  /** Standalone wording for a claim that shares a predicate with an earlier span. */
  hypothesis?: string;
  verdict: Verdict;
  evidence: Evidence[];
  reason: string;
}

export interface RuleClaimResult extends ClaimFinding {
  ruleId: RuleId;
  verifiedBy: "rules";
}

export type NliScores = Record<
  "entailment" | "contradiction" | "neutral",
  number
>;

export type ClaimResult =
  | RuleClaimResult
  | DeepClaimResult
  | (ClaimFinding & {
      verifiedBy: "nli";
      ruleId?: never;
      assessments: { evidence: Evidence[]; scores: NliScores }[];
    });

interface ResultSummary {
  claims: ClaimResult[];
  counts: Record<Verdict, number>;
  groundedness: number | null;
  warnings: string[];
}

export interface QuickResult extends ResultSummary {
  mode: "quick";
  claims: RuleClaimResult[];
}

export interface SemanticResult extends ResultSummary {
  mode: "semantic";
  model: { id: string; revision: string; dtype: "q8"; device: "wasm" };
}

export interface DeepClaimResult extends ClaimFinding {
  id: string;
  verifiedBy: "judge";
  ruleId?: never;
  unresolved?: true;
  status?: "invalid-output" | "missing-judgment" | "invalid-citation" | "insufficient-coverage";
  context?: Evidence[];
}

export interface DeepUsage {
  model: string;
  provider?: "cloudflare" | "gateway";
  neurons?: number | null;
  providerRequests: number;
  retryMs?: number;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  durationMs: number;
  operation?: "embed" | "judge";
  finishReason?: string;
  outputPresent?: boolean;
  errorType?: string;
}

export interface DeepResult extends ResultSummary {
  mode: "deep";
  claims: DeepClaimResult[];
  decision: "accept" | "reject" | "review";
  decisionExplanation?: string;
  followUpIssue?: string;
  coverage: "full" | "retrieved";
  extraction?: { sparsePages: number; imagePages: number };
  promptVersion: string;
  validation: { complete: boolean; issues: string[]; affected: string[]; feedback?: Record<string, string> };
  attempts?: { stage: "judgment" | "repair"; issues: string[]; affected: string[]; requested: number; received: number }[];
  usage: DeepUsage[];
  retrieval: {
    ranges: Omit<Evidence, "quote">[];
    strategy: "full" | "lexical" | "hybrid";
    preparationMs: number;
    preparationUsage: DeepUsage[];
    expanded: boolean;
  };
}

export type EvaluationResult = QuickResult | SemanticResult | DeepResult;
