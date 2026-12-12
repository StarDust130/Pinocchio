export type Verdict = "supported" | "contradicted" | "unsupported" | "uncertain";
export type Mode = "quick" | "semantic" | "deep";
export interface EvaluationInput {
  reference: string;
  answer: string;
  mode?: Mode;
}
export interface Evidence {
  quote: string;
  start: number;
  end: number;
}
export interface ClaimResult {
  text: string;
  verdict: Verdict;
  evidence: Evidence[];
  reason: string;
  verifiedBy: "rules";
}
export interface EvaluationResult {
  mode: "quick";
  claims: ClaimResult[];
  groundedness: number | null;
  warnings: string[];
}
