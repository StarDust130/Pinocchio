import type {
  ClaimResult,
  DeepResult,
  DeepUsage,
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
type Context = {
  runId: string;
  resume: boolean;
  cases: readonly BenchmarkCase[];
  tracks: readonly Track[];
  fingerprint: string;
  environment: BenchmarkReport["environment"];
};
export type Engine = {
  id: string;
  model?: { id: string; revision: string; dtype: string; device: string };
  concurrency?: 1 | 2;
  policy?: (
    cases: readonly BenchmarkCase[],
    tracks: readonly Track[],
  ) => Record<string, string | number | boolean>;
  setup?: (signal: AbortSignal, context: Context) => Promise<void>;
  check: (
    input: EvaluationInput,
    signal: AbortSignal,
    onFailureUsage?: (usage: DeepUsage[]) => void,
  ) => ClaimResult[] | DeepResult | Promise<ClaimResult[] | DeepResult>;
  close?: () => void | Promise<void>;
};
type Outcome = "missing" | "error" | "not-run";
export type ClaimRow = {
  gold: GoldClaim;
  actual?: ClaimResult;
  outcome: Outcome | "predicted";
  extracted?: boolean;
  retrievalPath?: "full" | "retrieved" | "nli";
  contextCorrect?: boolean;
  retrieved?: boolean;
  finalEvidence?: boolean;
  evidenceIntegrity?: "exact" | "alternative" | "invalid" | "unadjudicated";
};
export type CaseRun = {
  id: string;
  categories: BenchmarkCase["categories"];
  claims: ClaimRow[];
  extra: ClaimResult[];
  unresolved: number;
  samplesMs: number[];
  errors: string[];
  failedUsage?: DeepUsage[];
  queueMs?: number;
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
  schemaVersion: 1 | 2;
  runId?: string;
  checkpointHash?: string;
  scoringVersion?: string;
  wallMs?: number;
  pauseUntil?: number;
  attempts?: number;
  policies?: Record<string, ReturnType<NonNullable<Engine["policy"]>>>;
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
  claimsCompleted?: number;
  claimsTotal?: number;
  gatewayRequests?: number;
  cloudflareRequests?: number;
  retryAt?: number;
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
  alternatives?: readonly (readonly Evidence[])[],
  coverage?: DeepResult["coverage"],
): ClaimRow {
  const technicalFailure =
    actual?.verifiedBy === "judge" &&
    actual.status &&
    actual.status !== "insufficient-coverage";
  if (technicalFailure) {
    absent = "error";
    actual = undefined;
  }
  const proofSets = alternatives
    ? [gold.evidence, ...alternatives.filter((set) => set.length)]
    : [gold.evidence];
  const assessed =
    actual?.verifiedBy === "nli"
      ? actual.assessments.flatMap((item) => item.evidence)
      : undefined;
  const ranges = retrieved ?? assessed;
  const quotes =
    actual?.verifiedBy === "judge" && actual.verdict === "uncertain"
      ? (actual.context ?? [])
      : (actual?.evidence ?? []);
  const matches = (item: Evidence, entry: Evidence) =>
    covers([item], entry) &&
    (!alternatives || (item.start === entry.start && item.end === entry.end));
  const index = proofSets.findIndex(
    (set) =>
      set.length > 0 &&
      set.every((entry) => quotes.some((item) => matches(item, entry))) &&
      quotes.every((item) => set.some((entry) => matches(item, entry))),
  );
  const unfamiliar = quotes.some(
    (item) =>
      !proofSets.some((set) => set.some((entry) => matches(item, entry))),
  );
  const correct = actual?.verdict === gold.verdict && index >= 0;
  const hasProof = gold.evidence.length > 0;
  return {
    gold,
    actual,
    extracted: !!actual || !!technicalFailure,
    outcome: actual ? "predicted" : absent,
    retrievalPath: coverage ?? (assessed ? "nli" : undefined),
    retrieved:
      ranges && hasProof
        ? proofSets.some(
            (set) =>
              set.length > 0 && set.every((entry) => covers(ranges, entry)),
          )
        : undefined,
    contextCorrect:
      gold.verdict === "uncertain" && hasProof ? correct : undefined,
    finalEvidence:
      !hasProof ||
      (alternatives && (gold.verdict === "uncertain" || unfamiliar))
        ? undefined
        : correct,
    evidenceIntegrity:
      !actual || !hasProof
        ? undefined
        : unfamiliar
          ? "unadjudicated"
          : index === 0
            ? "exact"
            : index > 0
              ? "alternative"
              : "invalid",
  };
}

const ratio = (n: number, d: number) => (d ? n / d : null);

function answerAcceptance(cases: readonly CaseRun[]) {
  // Local engines expose claim verdicts only. Use all-supported as a proxy.
  const accepted = cases.filter((item) => {
    const last = item.deepChecks?.at(-1);
    if (last) return last.decision === "accept";
    const predictions = [
      ...item.claims.flatMap((row) => row.actual ?? []),
      ...item.extra,
    ];
    return (
      predictions.length &&
      predictions.every((claim) => claim.verdict === "supported")
    );
  });
  return {
    accepted: accepted.length,
    falseAccepts: accepted.filter((item) =>
      item.claims.some((row) => row.gold.verdict !== "supported"),
    ).length,
    incompleteAccepts: accepted.filter((item) =>
      item.claims.some((row) => !row.actual),
    ).length,
  };
}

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
  const matched = count(({ actual, extracted }) => extracted ?? !!actual);
  const verified = count(({ actual }) => !!actual);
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
  const deepUsage = [
    ...deepChecks.flatMap(({ usage, retrieval }) => [
      ...usage,
      ...retrieval.preparationUsage,
    ]),
    ...cases.flatMap((item) => item.failedUsage ?? []),
  ];
  const cloudflare = deepUsage.filter(
    (item) => item.provider === "cloudflare" || item.operation === "embed",
  );
  const gateway = deepUsage.filter((item) => !cloudflare.includes(item));
  const requests = (items: DeepUsage[]) =>
    items.reduce((n, item) => n + item.providerRequests, 0);
  const deep =
    deepChecks.length || deepUsage.length
      ? {
          checks: deepChecks.length,
          gatewayRequests: requests(gateway),
          cloudflareRequests: requests(cloudflare),
          knownNeurons: cloudflare.reduce(
            (n, item) => n + (item.neurons ?? 0),
            0,
          ),
          retryMs: deepUsage.reduce((n, item) => n + (item.retryMs ?? 0), 0),
          unknownAttempts: deepUsage.reduce(
            (n, item) =>
              n +
              Math.max(
                0,
                item.providerRequests - (item.costUsd === null ? 0 : 1),
              ),
            0,
          ),
          knownCostUsd: deepUsage.reduce(
            (n, { costUsd }) => n + (costUsd ?? 0),
            0,
          ),
          unknownCostOperations: deepUsage.filter(
            ({ costUsd }) => costUsd === null,
          ).length,
          knownInputTokens: deepUsage.reduce(
            (n, { inputTokens }) => n + (inputTokens ?? 0),
            0,
          ),
          knownOutputTokens: deepUsage.reduce(
            (n, { outputTokens }) => n + (outputTokens ?? 0),
            0,
          ),
          preparationSamplesMs: deepChecks
            .map(({ retrieval }) => retrieval.preparationMs)
            .filter((value) => value > 0),
          decisions: {
            accept: deepChecks.filter(({ decision }) => decision === "accept")
              .length,
            reject: deepChecks.filter(({ decision }) => decision === "reject")
              .length,
            review: deepChecks.filter(({ decision }) => decision === "review")
              .length,
          },
          extraApprovals,
        }
      : undefined;
  return {
    total,
    correct,
    accuracy: ratio(correct, total),
    falseApprovals,
    extraApprovals,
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
    coverage: ratio(verified - abstentions, total),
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
    // Preserve the exact metric shape when replaying pre-instrumentation reports.
    ...(rows.some((row) => row.extracted !== undefined)
      ? {
          assessedPairs: [
            ...rows.map((row) => row.actual),
            ...cases.flatMap((item) => item.extra),
          ].reduce(
            (sum, actual) =>
              sum +
              (actual?.verifiedBy === "nli" ? actual.assessments.length : 0),
            0,
          ),
          answerAcceptance:
            track === "end-to-end" ? answerAcceptance(cases) : undefined,
          perClass: Object.fromEntries(
            verdicts.map((label) => {
              const hits = confusion[label][label];
              const predicted =
                count((row) => row.actual?.verdict === label) +
                cases
                  .flatMap((item) => item.extra)
                  .filter((claim) => claim.verdict === label).length;
              return [
                label,
                {
                  precision: ratio(hits, predicted),
                  recall: ratio(
                    hits,
                    count((row) => row.gold.verdict === label),
                  ),
                },
              ];
            }),
          ),
          unadjudicated: count(
            (row) => row.evidenceIntegrity === "unadjudicated",
          ),
          uncertaintyContextRecall: ratio(
            count((row) => row.contextCorrect === true),
            count((row) => row.contextCorrect !== undefined),
          ),
          retrievalByPath: Object.fromEntries(
            ["full", "retrieved", "nli"].map((path) => {
              const observed = rows.filter(
                (row) =>
                  row.retrievalPath === path && row.retrieved !== undefined,
              );
              return [
                path,
                {
                  total: observed.length,
                  recall: ratio(
                    observed.filter((row) => row.retrieved).length,
                    observed.length,
                  ),
                },
              ];
            }),
          ),
        }
      : {}),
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
    claims: item.claims.map((gold) =>
      claimRow(gold, undefined, outcome, undefined, gold.proofSets),
    ),
    extra: [],
    unresolved: 0,
    samplesMs: [],
    errors: [],
  };
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

function aggregate(results: CaseRun[], track: Track) {
  const tags = new Set(results.flatMap(({ categories }) => categories));
  return {
    metrics: summarize(results, track),
    categories: Object.fromEntries(
      Array.from(tags, (tag) => [
        tag,
        summarize(
          results.filter((item) => item.categories.includes(tag)),
          track,
        ),
      ]),
    ),
  };
}

async function digest(report: BenchmarkReport) {
  const bytes = new TextEncoder().encode(
    JSON.stringify({ ...report, checkpointHash: undefined }),
  );
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

function validatePrediction(
  item: BenchmarkCase,
  answer: string,
  claim: ClaimResult,
) {
  const evidence =
    claim.verifiedBy === "nli"
      ? [
          ...claim.evidence,
          ...claim.assessments.flatMap((item) => item.evidence),
        ]
      : claim.verifiedBy === "judge"
        ? [...claim.evidence, ...(claim.context ?? [])]
        : claim.evidence;
  if (
    !verdicts.includes(claim.verdict) ||
    !validSlice(answer, claim, claim.text) ||
    evidence.some((entry) => !validEvidence(item.sources, entry))
  )
    throw new Error("Engine returned an invalid verdict or span.");
}

async function validateResume(
  previous: BenchmarkReport,
  expected: BenchmarkReport,
) {
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  const invalid = new Error(
    "Incompatible or damaged benchmark checkpoint. Start a fresh run.",
  );
  if (
    previous.schemaVersion !== 2 ||
    previous.status === "completed" ||
    !previous.runId ||
    previous.checkpointHash !== (await digest(previous)) ||
    !same(previous.dataset, expected.dataset) ||
    !same(previous.environment, expected.environment) ||
    !same(previous.policies, expected.policies) ||
    previous.scoringVersion !== expected.scoringVersion ||
    previous.runs.length !== expected.runs.length
  )
    throw invalid;
  if (previous.pauseUntil && previous.pauseUntil > Date.now())
    throw new Error(
      "Deep is cooling down. Resume after " +
        new Date(previous.pauseUntil).toLocaleTimeString() +
        ".",
    );
  for (const [i, run] of previous.runs.entries()) {
    const spec = expected.runs[i];
    if (
      run.engine !== spec.engine ||
      run.track !== spec.track ||
      !same(run.model, spec.model) ||
      run.cases.length !== spec.cases.length
    )
      throw invalid;
    for (const [j, item] of run.cases.entries()) {
      const original = spec.cases[j];
      if (
        item.id !== original.id ||
        !same(item.categories, original.categories) ||
        !same(
          item.claims.map((row) => row.gold),
          original.claims.map((row) => row.gold),
        ) ||
        !Array.isArray(item.samplesMs) ||
        !item.samplesMs.every((n) => Number.isFinite(n) && n >= 0) ||
        !Array.isArray(item.errors) ||
        !Array.isArray(item.extra) ||
        !item.claims.every(
          (row) =>
            ["not-run", "error", "missing", "predicted"].includes(
              row.outcome,
            ) && !!row.actual === (row.outcome === "predicted"),
        )
      )
        throw invalid;
    }
  }
}

const pending = (row: ClaimRow) =>
  row.outcome === "not-run" || row.outcome === "error";

export async function runBenchmark(options: {
  cases: readonly BenchmarkCase[];
  engines: readonly Engine[];
  tracks: readonly Track[];
  environment: BenchmarkReport["environment"];
  signal?: AbortSignal;
  progress?: (value: Progress) => void;
  yieldControl?: () => Promise<void>;
  resume?: BenchmarkReport;
  checkpoint?: (report: BenchmarkReport) => void | Promise<void>;
  scoringVersion?: "strict-v1" | "adjudicated-v2";
}): Promise<BenchmarkReport> {
  const { cases, engines, tracks, environment, progress, resume } = options;
  validateCases(cases);
  const proofs = (gold: GoldClaim) =>
    options.scoringVersion === "adjudicated-v2"
      ? (gold.proofSets ?? [])
      : undefined;
  if (
    !cases.length ||
    !engines.length ||
    !tracks.length ||
    new Set(engines.map(({ id }) => id)).size !== engines.length ||
    new Set(tracks).size !== tracks.length
  )
    throw new Error("Select distinct engines and evaluation tracks.");
  const start = performance.now();
  const deadline = AbortSignal.timeout(15 * 60_000);
  const signal = options.signal
    ? AbortSignal.any([deadline, options.signal])
    : deadline;
  const runId = resume?.runId ?? crypto.randomUUID();
  const hash = await fingerprint(cases);
  const report: BenchmarkReport = {
    schemaVersion: 2,
    scoringVersion: options.scoringVersion ?? "strict-v1",
    runId,
    dataset: {
      version: datasetVersion,
      fingerprint: hash,
      caseIds: cases.map((item) => item.id),
    },
    environment,
    startedAt: resume?.startedAt ?? new Date().toISOString(),
    policies: Object.fromEntries(
      engines.map((engine) => [
        engine.id,
        engine.policy?.(cases, tracks) ?? { concurrency: 1 },
      ]),
    ),
    attempts: (resume?.attempts ?? 0) + 1,
    status: "cancelled",
    runs: engines.flatMap((engine) =>
      tracks.map((track) => {
        const results = cases.map((item) => emptyCase(item));
        return {
          engine: engine.id,
          track,
          model: engine.model,
          setupMs: null,
          cases: results,
          ...aggregate(results, track),
        };
      }),
    ),
  };
  if (resume) {
    await validateResume(resume, report);
    report.runs = structuredClone(resume.runs);
  }
  let stopped = false;
  let failure = false;
  const total = report.runs.length * cases.length;
  let completed = report.runs
    .flatMap((run) => run.cases)
    .filter((item) => !item.claims.some(pending)).length;
  function emit(run: EngineRun, title?: string) {
    const rows = run.cases.flatMap((item) => item.claims);
    progress?.({
      engine: run.engine,
      track: run.track,
      completed,
      total,
      title,
      phase: title ? "case" : "setup",
      claimsCompleted: rows.filter((row) => !pending(row)).length,
      claimsTotal: rows.length,
      gatewayRequests: run.metrics.deep?.gatewayRequests,
      cloudflareRequests: run.metrics.deep?.cloudflareRequests,
      retryAt: report.pauseUntil,
    });
  }
  function refresh(run: EngineRun) {
    Object.assign(run, aggregate(run.cases, run.track));
    report.wallMs = (resume?.wallMs ?? 0) + performance.now() - start;
  }
  // Serialize writes so a slow digest or disk write cannot replace a newer checkpoint.
  let writes = Promise.resolve();
  function save(run: EngineRun) {
    refresh(run);
    if (!options.checkpoint) return;
    const copy = structuredClone(report);
    writes = writes.then(async () => {
      copy.checkpointHash = await digest(copy);
      await options.checkpoint?.(copy);
    });
    return writes;
  }
  function stopOnCloudFailure(error: unknown) {
    stopped = true;
    if (error && typeof error === "object" && "code" in error &&
        ["cloudflare-quota", "budget"].includes(String(error.code))) return;
    const seconds =
      error && typeof error === "object" && "retryAfter" in error
        ? Number(error.retryAfter)
        : 0;
    if (Number.isFinite(seconds) && seconds > 0)
      report.pauseUntil = Math.max(
        report.pauseUntil ?? 0,
        Date.now() + seconds * 1000,
      );
  }
  for (const engine of engines) {
    const runs = report.runs.filter((run) => run.engine === engine.id);
    if (
      signal.aborted ||
      stopped ||
      !runs.some((run) => run.cases.some((item) => item.claims.some(pending)))
    )
      continue;
    try {
      if (engine.setup) {
        emit(runs[0]);
        const setupStart = performance.now();
        try {
          await engine.setup(signal, {
            runId,
            resume: !!resume && runs[0].setupMs !== null,
            cases,
            tracks,
            fingerprint: hash,
            environment,
          });
          for (const run of runs)
            run.setupMs = (run.setupMs ?? 0) + performance.now() - setupStart;
        } catch (error) {
          if (signal.aborted) continue;
          failure = true;
          if (engine.id === "deep") stopOnCloudFailure(error);
          for (const run of runs) {
            const first = run.cases.find((item) => item.claims.some(pending));
            first?.errors.push(errorMessage(error));
            refresh(run);
          }
          continue;
        }
      }
      for (const run of runs) {
        const { track } = run;
        await save(run);
        const queued = performance.now();
        let next = 0;
        async function worker() {
          while (!signal.aborted && !stopped && next < cases.length) {
            const i = next++;
            const item = cases[i],
              result = run.cases[i];
            if (!result.claims.some(pending)) continue;
            result.queueMs = (result.queueMs ?? 0) + performance.now() - queued;
            emit(run, item.title);
            await options.yieldControl?.();
            const units = track === "atomic" ? item.claims.length : 1;
            for (let j = 0; j < units; j++) {
              if (signal.aborted || stopped) break;
              const atomic = track === "atomic" ? true : undefined;
              if (atomic && !pending(result.claims[j])) continue;
              const answer = atomic ? item.claims[j].standalone : item.answer;
              const started = performance.now();
              try {
                const output = await engine.check(
                  { sources: item.sources, answer, atomic },
                  signal,
                  (usage) => {
                    if (usage.length)
                      (result.failedUsage ??= []).push(...usage);
                  },
                );
                const deep = Array.isArray(output) ? undefined : output;
                const claims = Array.isArray(output) ? output : output.claims;
                if (signal.aborted) {
                  if (deep)
                    (result.failedUsage ??= []).push(
                      ...deep.usage,
                      ...deep.retrieval.preparationUsage,
                    );
                  break;
                }
                for (const claim of claims)
                  validatePrediction(item, answer, claim);
                const retrieved = deep?.retrieval.ranges;
                if (atomic) {
                  const [actual] = claims;
                  if (
                    claims.length > 1 ||
                    (actual &&
                      (actual.start !== 0 || actual.end !== answer.length))
                  )
                    throw new Error(
                      "Atomic prediction does not cover the standalone claim.",
                    );
                  result.claims[j] = claimRow(
                    item.claims[j],
                    actual,
                    "missing",
                    retrieved,
                    proofs(item.claims[j]),
                    deep?.coverage,
                  );
                } else {
                  const { matched, extra } = matchClaims(
                    answer,
                    item.claims,
                    claims,
                  );
                  result.claims = item.claims.map((gold) =>
                    claimRow(
                      gold,
                      matched.get(gold.id),
                      "missing",
                      retrieved,
                      proofs(gold),
                      deep?.coverage,
                    ),
                  );
                  result.extra = extra;
                  result.unresolved = claims.filter(
                    (claim) =>
                      claim.ruleId === "compound-claim" ||
                      (claim.verifiedBy === "judge" && claim.unresolved),
                  ).length;
                }
                if (deep) {
                  const { claims: unused, ...details } = deep;
                  void unused;
                  (result.deepChecks ??= []).push(details);
                }
                const elapsed =
                  performance.now() -
                  started -
                  (deep?.retrieval.preparationMs ?? 0);
                result.samplesMs.push(Math.max(0, elapsed));
              } catch (error) {
                if (signal.aborted) break;
                failure = true;
                result.errors.push(errorMessage(error));
                if (engine.id === "deep") stopOnCloudFailure(error);
                if (atomic)
                  result.claims[j] = claimRow(
                    item.claims[j],
                    undefined,
                    "error",
                  );
                else result.claims = emptyCase(item, "error").claims;
              }
              await save(run);
              if (track === "atomic") emit(run, item.title);
            }
            if (!result.claims.some((row) => row.outcome === "not-run"))
              completed++;
          }
        }
        await Promise.all(
          Array.from(
            {
              length:
                engine.concurrency === 2 &&
                !(engine.id === "deep" && resume?.pauseUntil)
                  ? 2
                  : 1,
            },
            worker,
          ),
        );
        refresh(run);
      }
    } finally {
      await engine.close?.();
    }
  }
  if (deadline.aborted)
    report.runs[0].cases[0].errors.push(
      "Run deadline reached. Resume unfinished work.",
    );
  report.status = signal.aborted
    ? "cancelled"
    : failure ||
        report.runs.some((run) => run.metrics.errors || run.metrics.unrun)
      ? "failed"
      : "completed";
  report.wallMs = (resume?.wallMs ?? 0) + performance.now() - start;
  report.checkpointHash = await digest(report);
  return report;
}
