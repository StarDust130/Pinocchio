import type {
  ClaimResult,
  DeepResult,
  EvaluationInput,
  Evidence,
  Span,
} from "../engine/types.ts";
import {
  datasetVersion,
  fingerprint,
  validEvidence,
  validSlice,
  validateCases,
  verdicts,
  type BenchmarkCase,
  type GoldClaim,
} from "./data.ts";

export const tracks = ["end-to-end", "atomic"] as const;
export type Track = (typeof tracks)[number];
export type Engine = {
  id: string;
  model?: { id: string; revision: string; dtype: string; device: string };
  setup?: (signal: AbortSignal) => Promise<void>;
  check: (
    input: EvaluationInput,
    signal: AbortSignal,
  ) => ClaimResult[] | DeepResult | Promise<ClaimResult[] | DeepResult>;
  close?: () => void | Promise<void>;
};
type Outcome = "missing" | "error" | "not-run";
export type ClaimRow = {
  gold: GoldClaim;
  actual?: ClaimResult;
  outcome: Outcome | "predicted";
  retrieved?: boolean;
  finalEvidence?: boolean;
};
export type CaseRun = {
  id: string;
  categories: BenchmarkCase["categories"];
  claims: ClaimRow[];
  extra: ClaimResult[];
  unresolved: number;
  samplesMs: number[];
  errors: string[];
  deepChecks?: Omit<DeepResult, "claims">[];
};
type EngineRun = {
  engine: string;
  track: Track;
  model?: Engine["model"];
  setupMs: number | null;
  cases: CaseRun[];
  metrics: ReturnType<typeof summarize>;
  categories: Record<string, ReturnType<typeof summarize>>;
};
export type BenchmarkReport = {
  schemaVersion: 1;
  dataset: { version: string; fingerprint: string; caseIds: string[] };
  environment: { engineVersion: string; runtime: string; hardware?: string };
  startedAt: string;
  status: "completed" | "cancelled" | "failed";
  runs: EngineRun[];
};
export type Progress = {
  engine: string;
  track: Track;
  phase: "setup" | "case";
  completed: number;
  total: number;
  title?: string;
};

function key(answer: string, span: Span) {
  const raw = answer.slice(span.start, span.end);
  const left = raw.length - raw.trimStart().length;
  const core = raw
    .trim()
    .replace(/[.!?]+$/u, "")
    .trimEnd();
  return `${span.start + left}:${span.start + left + core.length}`;
}

export function matchClaims(
  answer: string,
  gold: readonly GoldClaim[],
  predictions: readonly ClaimResult[],
) {
  const bySpan = new Map(gold.map((item) => [key(answer, item), item.id]));
  const matched = new Map<string, ClaimResult>();
  const extra: ClaimResult[] = [];
  for (const prediction of predictions) {
    const id = bySpan.get(key(answer, prediction));
    if (id && !matched.has(id)) matched.set(id, prediction);
    else extra.push(prediction);
  }
  return { matched, extra };
}

function covers(items: readonly Omit<Evidence, "quote">[], gold: Evidence) {
  return items.some(
    (item) =>
      item.sourceId === gold.sourceId &&
      item.page === gold.page &&
      item.start <= gold.start &&
      item.end >= gold.end,
  );
}

export function claimRow(
  gold: GoldClaim,
  actual?: ClaimResult,
  absent: Outcome = "missing",
  retrieved?: DeepResult["retrieval"]["ranges"],
): ClaimRow {
  const technicalFailure = actual?.verifiedBy === "judge" && actual.status && actual.status !== "insufficient-coverage";
  if (technicalFailure) {
    absent = "error";
    actual = undefined;
  }
  const assessed =
    actual?.verifiedBy === "nli" ? actual.assessments : undefined;
  return {
    gold,
    actual,
    outcome: actual ? "predicted" : absent,
    retrieved:
      retrieved && gold.evidence.length
        ? gold.evidence.every((entry) => covers(retrieved, entry))
        : gold.evidence.length && assessed?.length
        ? gold.evidence.every((entry) =>
            covers(
              assessed.flatMap(({ evidence }) => evidence),
              entry,
            ),
          )
        : undefined,
    finalEvidence: gold.evidence.length
      ? actual?.verdict === gold.verdict &&
        gold.evidence.every((entry) => covers(actual.evidence, entry)) &&
        actual.evidence.every((item) =>
          gold.evidence.some((entry) => covers([item], entry)),
        )
      : undefined,
  };
}

const ratio = (n: number, d: number) => (d ? n / d : null);

export function summarize(cases: readonly CaseRun[], track: Track) {
  const rows = cases.flatMap(({ claims }) => claims);
  const columns = [...verdicts, "missing", "error", "not-run"] as const;
  const confusion = Object.fromEntries(
    verdicts.map((verdict) => [
      verdict,
      Object.fromEntries(columns.map((column) => [column, 0])),
    ]),
  ) as Record<
    (typeof verdicts)[number],
    Record<(typeof columns)[number], number>
  >;
  for (const row of rows) {
    const column =
      row.actual?.verdict ??
      (row.outcome === "predicted" ? "missing" : row.outcome);
    confusion[row.gold.verdict][column]++;
  }
  const total = rows.length;
  const count = (predicate: (row: ClaimRow) => boolean) =>
    rows.filter(predicate).length;
  const correct = count(({ actual, gold }) => actual?.verdict === gold.verdict);
  const extra = cases.reduce((sum, item) => sum + item.extra.length, 0);
  const matched = count(({ actual }) => !!actual);
  const supported = count(({ gold }) => gold.verdict === "supported");
  const contradicted = count(({ gold }) => gold.verdict === "contradicted");
  const uncertain = count(({ gold }) => gold.verdict === "uncertain");
  const falseApprovals = count(
    ({ actual, gold }) =>
      actual?.verdict === "supported" && gold.verdict !== "supported",
  );
  const falseContradictions = count(
    ({ actual, gold }) =>
      actual?.verdict === "contradicted" && gold.verdict !== "contradicted",
  );
  const extraApprovals = cases
    .flatMap(({ extra }) => extra)
    .filter(({ verdict }) => verdict === "supported").length;
  const abstentions = count(({ actual }) => actual?.verdict === "uncertain");
  const times = cases
    .flatMap(({ samplesMs }) => samplesMs)
    .sort((a, b) => a - b);
  const percentile = (p: number) =>
    times[Math.ceil(p * times.length) - 1] ?? null;
  const retrievalTotal = count(({ retrieved }) => retrieved !== undefined);
  const evidenceTotal = count(
    ({ finalEvidence }) => finalEvidence !== undefined,
  );
  const deepChecks = cases.flatMap(({ deepChecks }) => deepChecks ?? []);
  const deepUsage = deepChecks.flatMap(({ usage, retrieval }) => [...usage, ...retrieval.preparationUsage]);
  const deep = deepChecks.length ? {
    checks: deepChecks.length,
    gatewayRequests: deepUsage.reduce((n, { providerRequests }) => n + providerRequests, 0),
    knownCostUsd: deepUsage.reduce((n, { costUsd }) => n + (costUsd ?? 0), 0),
    unknownCostOperations: deepUsage.filter(({ costUsd }) => costUsd === null).length,
    knownInputTokens: deepUsage.reduce((n, { inputTokens }) => n + (inputTokens ?? 0), 0),
    knownOutputTokens: deepUsage.reduce((n, { outputTokens }) => n + (outputTokens ?? 0), 0),
    preparationSamplesMs: deepChecks.map(({ retrieval }) => retrieval.preparationMs).filter((value) => value > 0),
    decisions: {
      accept: deepChecks.filter(({ decision }) => decision === "accept").length,
      reject: deepChecks.filter(({ decision }) => decision === "reject").length,
      review: deepChecks.filter(({ decision }) => decision === "review").length,
    },
    extraApprovals,
  } : undefined;
  return {
    total,
    correct,
    accuracy: ratio(correct, total),
    falseApprovals,
    falseApprovalRate: ratio(falseApprovals, total - supported),
    falseContradictions,
    falseContradictionRate: ratio(falseContradictions, total - contradicted),
    supportedPrecision: ratio(
      confusion.supported.supported,
      confusion.supported.supported + falseApprovals + extraApprovals,
    ),
    contradictionRecall: ratio(
      confusion.contradicted.contradicted,
      contradicted,
    ),
    missedContradictions: contradicted - confusion.contradicted.contradicted,
    coverage: ratio(matched - abstentions, total),
    abstention: ratio(abstentions, total),
    correctUncertainty: confusion.uncertain.uncertain,
    unnecessaryAbstention: abstentions - confusion.uncertain.uncertain,
    unnecessaryAbstentionRate: ratio(
      abstentions - confusion.uncertain.uncertain,
      total - uncertain,
    ),
    missing: count(({ outcome }) => outcome === "missing"),
    errors: count(({ outcome }) => outcome === "error"),
    unrun: count(({ outcome }) => outcome === "not-run"),
    extraction:
      track === "end-to-end"
        ? {
            matched,
            extra,
            unresolved: cases.reduce((sum, item) => sum + item.unresolved, 0),
            precision: ratio(matched, matched + extra),
            recall: ratio(matched, total),
            f1: ratio(2 * matched, matched + extra + total),
          }
        : null,
    retrievalTotal,
    retrievalRecall: ratio(
      count(({ retrieved }) => retrieved === true),
      retrievalTotal,
    ),
    evidenceTotal,
    evidenceCorrectness: ratio(
      count(({ finalEvidence }) => finalEvidence === true),
      evidenceTotal,
    ),
    latencySamples: times.length,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    confusion,
    ...(deep ? { deep } : {}),
  };
}

function emptyCase(item: BenchmarkCase, outcome: Outcome = "not-run"): CaseRun {
  return {
    id: item.id,
    categories: item.categories,
    claims: item.claims.map((gold) => claimRow(gold, undefined, outcome)),
    extra: [],
    unresolved: 0,
    samplesMs: [],
    errors: [],
  };
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export async function runBenchmark(options: {
  cases: readonly BenchmarkCase[];
  engines: readonly Engine[];
  tracks: readonly Track[];
  environment: BenchmarkReport["environment"];
  signal?: AbortSignal;
  progress?: (value: Progress) => void;
  yieldControl?: () => Promise<void>;
}): Promise<BenchmarkReport> {
  const { cases, engines, tracks, environment, progress, yieldControl } =
    options;
  validateCases(cases);
  if (
    !engines.length ||
    !tracks.length ||
    new Set(engines.map(({ id }) => id)).size !== engines.length ||
    new Set(tracks).size !== tracks.length
  )
    throw new Error("Select distinct engines and evaluation tracks.");
  const signal = options.signal ?? new AbortController().signal;
  const startedAt = new Date().toISOString();
  const hash = await fingerprint(cases);
  const runs: EngineRun[] = [];
  let failed = false;
  let completed = 0;
  const total = engines.length * tracks.length * cases.length;
  for (const engine of engines) {
    let setupMs: number | null = null;
    let setupError: string | undefined;
    try {
      if (!signal.aborted && engine.setup && cases.length) {
        progress?.({
          engine: engine.id,
          track: tracks[0],
          phase: "setup",
          completed,
          total,
        });
        const start = performance.now();
        await engine.setup(signal);
        setupMs = performance.now() - start;
      }
    } catch (error) {
      setupError = errorMessage(error);
    }
    try {
      for (const track of tracks) {
        const results: CaseRun[] = [];
        for (const item of cases) {
          const result = emptyCase(item);
          results.push(result);
          if (signal.aborted) continue;
          if (setupError !== undefined) {
            result.errors.push(setupError);
            result.claims = emptyCase(item, "error").claims;
            failed = true;
            continue;
          }
          progress?.({
            engine: engine.id,
            track,
            phase: "case",
            completed,
            total,
            title: item.title,
          });
          await yieldControl?.();
          async function check(answer: string, atomic?: true) {
            signal.throwIfAborted();
            const start = performance.now();
            const output = await engine.check(
              { sources: item.sources, answer, atomic },
              signal,
            );
            const elapsed = performance.now() - start;
            signal.throwIfAborted();
            const deep = Array.isArray(output) ? undefined : output;
            const claims = Array.isArray(output) ? output : output.claims;
            for (const claim of claims) {
              const evidence =
                claim.verifiedBy === "nli"
                  ? [
                      ...claim.evidence,
                      ...claim.assessments.flatMap((item) => item.evidence),
                    ]
                  : claim.evidence;
              if (
                !verdicts.includes(claim.verdict) ||
                !validSlice(answer, claim, claim.text) ||
                evidence.some((entry) => !validEvidence(item.sources, entry))
              )
                throw new Error("Engine returned an invalid verdict or span.");
            }
            if (atomic && claims.length > 1)
              throw new Error("Atomic check returned multiple claims.");
            if (deep) {
              const { claims: _claims, ...details } = deep;
              void _claims;
              (result.deepChecks ??= []).push(details);
            }
            result.samplesMs.push(Math.max(0, elapsed - (deep?.retrieval.preparationMs ?? 0)));
            return { claims, retrieved: deep?.retrieval.ranges };
          }
          function recordError(error: unknown) {
            if (signal.aborted) return;
            failed = true;
            result.errors.push(errorMessage(error));
          }
          if (track === "atomic") {
            for (const [index, gold] of item.claims.entries()) {
              if (signal.aborted) break;
              try {
                const { claims: [actual], retrieved } = await check(gold.standalone, true);
                if (
                  actual &&
                  (actual.start !== 0 || actual.end !== gold.standalone.length)
                )
                  throw new Error(
                    "Atomic prediction does not cover the standalone claim.",
                  );
                result.claims[index] = claimRow(gold, actual, "missing", retrieved);
              } catch (error) {
                recordError(error);
                if (!signal.aborted)
                  result.claims[index] = claimRow(gold, undefined, "error");
              }
            }
          } else {
            try {
              const { claims: predictions, retrieved } = await check(item.answer);
              const { matched, extra } = matchClaims(
                item.answer,
                item.claims,
                predictions,
              );
              result.claims = item.claims.map((gold) =>
                claimRow(gold, matched.get(gold.id), "missing", retrieved),
              );
              result.extra = extra;
              result.unresolved = predictions.filter(
                (claim) => claim.ruleId === "compound-claim" ||
                  (claim.verifiedBy === "judge" && claim.unresolved),
              ).length;
            } catch (error) {
              recordError(error);
              if (!signal.aborted)
                result.claims = emptyCase(item, "error").claims;
            }
          }
          if (!signal.aborted) completed++;
        }
        const categories = [
          ...new Set(cases.flatMap(({ categories }) => categories)),
        ];
        runs.push({
          engine: engine.id,
          track,
          model: engine.model,
          setupMs,
          cases: results,
          metrics: summarize(results, track),
          categories: Object.fromEntries(
            categories.map((tag) => [
              tag,
              summarize(
                results.filter((item) => item.categories.includes(tag)),
                track,
              ),
            ]),
          ),
        });
      }
    } finally {
      await engine.close?.();
    }
  }
  return {
    schemaVersion: 1,
    dataset: {
      version: datasetVersion,
      fingerprint: hash,
      caseIds: cases.map(({ id }) => id),
    },
    environment,
    startedAt,
    status: signal.aborted ? "cancelled" : failed ? "failed" : "completed",
    runs,
  };
}
