import { useEffect, useState, type ReactNode } from "react";
import { Tabs } from "@base-ui/react/tabs";
import { Dialog } from "@base-ui/react/dialog";
import { Popover } from "@base-ui/react/popover";
import Link from "next/link";
import {
  ArrowUpRight,
  ChartColumn,
  Grid2X2,
  Files,
  CodeXml,
  ChevronDown,
  Search,
  SlidersHorizontal,
  X,
  ArrowRight,
  Copy,
} from "lucide-react";
import {
  cases,
  fingerprint,
  datasetVersion,
  verdicts,
  type BenchmarkCase,
} from "@/benchmark/data";
import { categories } from "../../../datasets/benchmark-cases";
import {
  engineName,
  matchesOutcome,
  milliseconds,
  outcomes,
  percent,
  type OutcomeFilter,
} from "@/benchmark/presentation";
import type {
  BenchmarkReport,
  CaseRun,
  ClaimRow,
  Track,
} from "@/benchmark/runner";
import type { ClaimResult, Verdict } from "@/engine";
import { verdicts as verdictStyle } from "@/components/notebook/result-view";

import { Overview } from "./overview";
import { accuracyInterval } from "@/benchmark/insights";
import { usePreference } from "./session";

type Run = BenchmarkReport["runs"][number];
type Metrics = Run["metrics"];
type Measurement = [
  name: string,
  description: string,
  value: (metrics: Metrics) => ReactNode,
];

const measurements: Measurement[] = [
  [
    "Verdict accuracy",
    "Correct verdicts ÷ all gold claims, including missing and failed checks.",
    (m) => percent(m.accuracy),
  ],
  [
    "Correct verdicts",
    "Predicted verdict matches the gold verdict.",
    (m) => `${m.correct} / ${m.total}`,
  ],
  [
    "Supported precision",
    "Correct approvals ÷ all supported predictions, including extra approvals.",
    (m) => percent(m.supportedPrecision),
  ],
  [
    "Contradiction recall",
    "Correct contradictions ÷ all gold contradictions.",
    (m) => percent(m.contradictionRecall),
  ],
  [
    "False approval rate",
    "Wrongly supported gold claims ÷ gold claims that aren’t supported.",
    (m) => `${percent(m.falseApprovalRate)} · ${m.falseApprovals}`,
  ],
  [
    "False contradiction rate",
    "Wrongly contradicted gold claims ÷ gold claims that aren’t contradicted.",
    (m) => `${percent(m.falseContradictionRate)} · ${m.falseContradictions}`,
  ],
  [
    "Missed contradictions",
    "Gold contradictions with any other verdict, or no verdict.",
    (m) => m.missedContradictions,
  ],
  [
    "Decision coverage",
    "Matched, non-uncertain verdicts ÷ all gold claims.",
    (m) => percent(m.coverage),
  ],
  [
    "Abstention",
    "Uncertain verdicts ÷ all gold claims.",
    (m) => percent(m.abstention),
  ],
  [
    "Unnecessary uncertainty",
    "Uncertain verdicts on gold claims with a definite verdict.",
    (m) =>
      `${m.unnecessaryAbstention} · ${percent(m.unnecessaryAbstentionRate)} of definite gold`,
  ],
  [
    "Correct uncertainty",
    "Uncertain verdicts on gold claims judged genuinely uncertain.",
    (m) => m.correctUncertainty,
  ],
  [
    "Missing / error / unrun",
    "Gold claims with no match, a check error, or work left after cancellation.",
    (m) => `${m.missing} / ${m.errors} / ${m.unrun}`,
  ],
  [
    "Extraction precision",
    "Matched spans ÷ all extracted spans. Repeated predictions count as extras.",
    (m) => percent(m.extraction?.precision ?? null),
  ],
  [
    "Extraction recall",
    "Matched spans ÷ all gold spans.",
    (m) => percent(m.extraction?.recall ?? null),
  ],
  [
    "Extraction F1",
    "Harmonic mean of extraction precision and recall.",
    (m) => percent(m.extraction?.f1 ?? null),
  ],
  [
    "Extracted / extra / compound",
    "Matched spans, unmatched predictions, and engine-flagged unresolved compounds.",
    (m) =>
      m.extraction
        ? `${m.extraction.matched} / ${m.extraction.extra} / ${m.extraction.unresolved}`
        : "N/A",
  ],
  [
    "Observed retrieval recall",
    "All gold quotes appeared in scored model candidates. Denominator is claims with gold evidence and observable NLI assessments.",
    (m) => `${percent(m.retrievalRecall)} · n=${m.retrievalTotal}`,
  ],
  [
    "Final evidence correctness",
    "Correct verdict and all gold quotes covered by final citations, with no unrelated citations. Denominator is all claims with gold evidence.",
    (m) => `${percent(m.evidenceCorrectness)} · n=${m.evidenceTotal}`,
  ],
  [
    "Warm p50 / p95",
    "Nearest-rank latency percentiles across successful evaluation calls after setup.",
    (m) =>
      `${milliseconds(m.p50Ms)} / ${milliseconds(m.p95Ms)} · n=${m.latencySamples}`,
  ],
];

function VerdictText({ value }: { value: Verdict }) {
  const { emoji, label } = verdictStyle[value];
  return (
    <span className="lab-verdict" data-verdict={value}>
      <span aria-hidden="true">{emoji}</span> {label}
    </span>
  );
}

function actualText(row?: ClaimRow) {
  if (!row) return "No result";
  if (row.actual) return <VerdictText value={row.actual.verdict} />;
  return row.outcome === "missing"
    ? "Missing claim"
    : row.outcome === "error"
      ? "Engine error"
      : "Not run";
}

function Technical({ claim }: { claim: ClaimResult }) {
  return (
    <details className="lab-technical">
      <summary>
        {claim.verifiedBy === "nli"
          ? "Model scores and candidate quotes"
          : "Rule details"}
      </summary>
      {claim.verifiedBy === "rules" ? (
        <code>{claim.ruleId}</code>
      ) : claim.verifiedBy === "nli" ? (
        claim.assessments.map(({ evidence, scores }, index) => (
          <div key={index}>
            <p>
              {Object.entries(scores)
                .map(([label, score]) => `${label} ${percent(score)}`)
                .join(" · ")}
            </p>
            {evidence.map((item) => (
              <blockquote key={item.passageId}>{item.quote}</blockquote>
            ))}
          </div>
        ))
      ) : (
        <p>{claim.reason}</p>
      )}
    </details>
  );
}

function Inspector({ item, runs }: { item: BenchmarkCase; runs: Run[] }) {
  const [claimId, setClaimId] = useState(item.claims[0]?.id);
  const selectedClaim = item.claims.find((claim) => claim.id === claimId);
  const results = runs.map(
    (run) =>
      [run.engine, run.cases.find((entry) => entry.id === item.id)] as const,
  );
  return (
    <div className="lab-inspector">
      <p className="lab-note">
        {item.description} · {item.domain} · {item.difficulty}
      </p>
      <div className="lab-inputs">
        <div>
          <h4>Reference</h4>
          {item.sources.map((source, index) => {
            const quote = selectedClaim?.evidence.find(
              (entry) =>
                entry.sourceId === source.sourceId &&
                entry.page === source.page &&
                source.text.slice(entry.start, entry.end) === entry.quote,
            );
            return (
              <blockquote key={source.sourceId}>
                {item.sources.length > 1 && <small>Document {index + 1}</small>}
                {quote ? (
                  <>
                    {source.text.slice(0, quote.start)}
                    <mark>{quote.quote}</mark>
                    {source.text.slice(quote.end)}
                  </>
                ) : (
                  source.text
                )}
              </blockquote>
            );
          })}
        </div>
        <div>
          <h4>Original AI answer</h4>
          <blockquote>{item.answer}</blockquote>
        </div>
      </div>
      <div
        className="lab-table-scroll lab-claim-table"
        tabIndex={0}
        role="region"
        aria-label="Claim verdict comparison"
      >
        <table className="lab-table">
          <thead>
            <tr>
              <th scope="col">Gold claim</th>
              <th scope="col">Expected</th>
              {results.map(([id]) => (
                <th scope="col" key={id}>
                  {engineName(id)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {item.claims.map((gold) => {
              const rows = results.map(
                ([id, result]) =>
                  [
                    id,
                    result?.claims.find((row) => row.gold.id === gold.id),
                  ] as const,
              );
              return (
                <tr key={gold.id}>
                  <th scope="row">
                    <button
                      type="button"
                      className="lab-claim-pick"
                      aria-pressed={claimId === gold.id}
                      onClick={() => setClaimId(gold.id)}
                    >
                      {gold.standalone}
                    </button>
                  </th>
                  <td>
                    <VerdictText value={gold.verdict} />
                  </td>
                  {rows.map(([id, row]) => (
                    <td key={id}>
                      {actualText(row)}
                      {row?.actual && (
                        <small>
                          {matchesOutcome(row, "passed")
                            ? "✓ Correct"
                            : "Verdict differs"}
                        </small>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {item.claims
        .filter((gold) => gold.id === claimId)
        .map((gold) => (
          <section
            className="lab-claim-detail"
            aria-label="Selected claim"
            key={gold.id}
          >
            <p>
              <b>Expected</b> · <VerdictText value={gold.verdict} />
            </p>
            <div>
              <p>
                <b>Gold explanation.</b> {gold.explanation}{" "}
                {gold.review === "suggested" && (
                  <em>Ambiguity flagged for review.</em>
                )}
              </p>
              <p className="lab-note">{gold.text}</p>
              {gold.evidence.map((entry) => (
                <blockquote key={entry.passageId}>
                  <mark>{entry.quote}</mark>
                  <CopyValue value={entry.quote} label="Copy quote" />
                  <details>
                    <summary>Source location</summary>
                    {entry.sourceId} · {entry.start}–{entry.end}
                  </details>
                </blockquote>
              ))}
              {results.map(([id, result]) => {
                const row = result?.claims.find(
                  (row) => row.gold.id === gold.id,
                );
                const actual = row?.actual;
                return (
                  <div className="lab-engine-detail" key={id}>
                    <p>
                      <b>{engineName(id)}</b> · {actualText(row)}
                    </p>
                    {row?.outcome === "error" &&
                      result?.deepChecks?.map(
                        (check, i) =>
                          check.validation.issues.length > 0 && (
                            <p key={i}>
                              Validation · {check.validation.issues.join(", ")}
                            </p>
                          ),
                      )}
                    {actual && (
                      <>
                        <p>{actual.reason}</p>
                        {actual.evidence.map((entry) => (
                          <blockquote key={entry.passageId}>
                            <small>
                              {entry.sourceId} · {entry.start}–{entry.end}
                            </small>
                            <mark>{entry.quote}</mark>
                            <CopyValue value={entry.quote} label="Copy quote" />
                          </blockquote>
                        ))}
                        <Technical claim={actual} />
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      {results.map(
        ([id, result]) =>
          result && <RunDiagnostics key={id} id={id} result={result} />,
      )}
      <Link
        className="lab-link"
        href={`/?benchmark=${encodeURIComponent(item.id)}`}
      >
        Open in Playground <ArrowUpRight size={14} aria-hidden="true" />
      </Link>
    </div>
  );
}

function RunDiagnostics({ id, result }: { id: string; result: CaseRun }) {
  if (!result.extra.length && !result.errors.length && !result.unresolved)
    return null;
  return (
    <div className="lab-diagnostics">
      <h4>{engineName(id)} diagnostics</h4>
      {!!result.unresolved && (
        <p>{result.unresolved} unresolved compound prediction(s).</p>
      )}
      {result.extra.map((claim, index) => (
        <p key={index}>
          Extra span {claim.start}–{claim.end}: {claim.text} ·{" "}
          <VerdictText value={claim.verdict} />
        </p>
      ))}
      {[...new Set(result.errors)].map((error) => (
        <p key={error}>Engine error: {error}</p>
      ))}
    </div>
  );
}

function Explorer({ items, runs }: { items: BenchmarkCase[]; runs: Run[] }) {
  const [query, setQuery] = usePreference<string>("case-query", "");
  const [outcome, setOutcome] = usePreference<
    OutcomeFilter | "missed-contradiction"
  >("outcome", "all", [...Object.keys(outcomes), "missed-contradiction"]);
  const [categoryChoice, setCategory] = usePreference<string>(
    "case-category",
    "",
  );
  const [difficulty, setDifficulty] = usePreference<string>(
    "case-difficulty",
    "",
  );
  const [engineChoice, setEngine] = usePreference<string>("case-engine", "");
  const [open, setOpen] = useState("");
  const tags = [...new Set(items.flatMap((item) => item.categories))];
  const category = tags.some((tag) => tag === categoryChoice)
    ? categoryChoice
    : "";
  const engine = runs.some((r) => r.engine === engineChoice)
    ? engineChoice
    : "";
  const filtered = items.filter(
    (item) =>
      (!category || item.categories.some((tag) => tag === category)) &&
      (!difficulty || difficulty === item.difficulty) &&
      `${item.title} ${item.domain} ${item.answer} ${item.sources.map(({ text }) => text).join(" ")}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (outcome === "all" ||
        runs.some(
          (run) =>
            (!engine || engine === run.engine) &&
            run.cases
              .find(({ id }) => id === item.id)
              ?.claims.some((row) =>
                outcome === "missed-contradiction"
                  ? row.gold.verdict === "contradicted" &&
                    row.actual?.verdict !== "contradicted"
                  : matchesOutcome(row, outcome),
              ),
        )),
  );
  return (
    <section className="lab-explorer" aria-labelledby="explorer-title">
      <div className="lab-section-heading">
        <div>
          <p className="lab-label">Casebook</p>
          <h2 id="explorer-title">Test explorer</h2>
        </div>
        <p className="lab-note" aria-live="polite">
          {filtered.length} of {items.length} scenarios
        </p>
      </div>
      <div className="lab-fields lab-filters">
        <label>
          Search{" "}
          <span className="lab-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              placeholder="Title, source, or claim"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </span>
        </label>
        <label>
          Outcome
          <select
            value={outcome}
            onChange={(event) =>
              setOutcome(
                event.target.value as OutcomeFilter | "missed-contradiction",
              )
            }
          >
            {Object.entries({
              ...outcomes,
              "missed-contradiction": "Missed contradictions",
            }).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <Popover.Root>
          <Popover.Trigger className="outline-button">
            <SlidersHorizontal size={14} /> Filters
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner sideOffset={6}>
              <Popover.Popup className="lab-popover lab-fields">
                <label>
                  Category
                  <select
                    value={category}
                    onChange={(event) => setCategory(event.target.value)}
                  >
                    <option value="">All categories</option>
                    {tags.map((tag) => (
                      <option key={tag} value={tag}>
                        {categories[tag]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Difficulty
                  <select
                    value={difficulty}
                    onChange={(event) => setDifficulty(event.target.value)}
                  >
                    <option value="">Any difficulty</option>
                    <option value="standard">Standard</option>
                    <option value="challenging">Challenging</option>
                  </select>
                </label>
                <label>
                  Filter engine
                  <select
                    value={engine}
                    onChange={(event) => setEngine(event.target.value)}
                  >
                    <option value="">Any engine</option>
                    {runs.map(({ engine }) => (
                      <option key={engine} value={engine}>
                        {engineName(engine)}
                      </option>
                    ))}
                  </select>
                </label>
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      </div>
      {!filtered.length && (
        <p className="lab-note">No scenarios match these filters.</p>
      )}
      {filtered.map((item) => (
        <Dialog.Root
          key={item.id}
          open={open === item.id}
          onOpenChange={(value) => setOpen(value ? item.id : "")}
        >
          <Dialog.Trigger className="lab-test lab-test-trigger">
            <span>
              <strong>{item.title}</strong>
              <small>
                {categories[item.categories[0]]} · {item.difficulty}
              </small>
            </span>
            <span
              className="lab-test-scores"
              aria-label="Correct verdict totals"
            >
              <span>Gold · {item.claims.length} claims</span>
              {runs.map((run) => {
                const result = run.cases.find((entry) => item.id === entry.id);
                const correct = result?.claims.filter((row) =>
                  matchesOutcome(row, "passed"),
                ).length;
                return (
                  <span key={run.engine}>
                    {engineName(run.engine)} · {correct ?? "–"}/
                    {item.claims.length}
                  </span>
                );
              })}
            </span>
            <ArrowRight size={16} aria-hidden="true" />
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Backdrop className="semantic-backdrop" />
            <Dialog.Popup className="lab-dialog">
              <header>
                <div>
                  <p className="lab-note">{categories[item.categories[0]]}</p>
                  <Dialog.Title>{item.title}</Dialog.Title>
                </div>
                <Dialog.Close
                  className="icon-button"
                  aria-label="Close inspector"
                >
                  <X size={20} />
                </Dialog.Close>
              </header>
              <Inspector item={item} runs={runs} />
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
      ))}
    </section>
  );
}

function CopyValue({
  value,
  label = "Copy full value",
}: {
  value: string;
  label?: string;
}) {
  const [status, setStatus] = useState("");
  return (
    <>
      <button
        type="button"
        className="text-button lab-copy"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setStatus("Copied");
          } catch {
            setStatus("Copy unavailable");
          }
        }}
      >
        <Copy size={13} />
        {label}
      </button>
      <span role="status">{status}</span>
    </>
  );
}
function Hash({ value }: { value: string }) {
  return (
    <span className="lab-hash">
      <code tabIndex={0} title={value}>
        {value}
      </code>
      <CopyValue value={value} />
    </span>
  );
}

function Interval({ run }: { run: Run }) {
  const bounds = accuracyInterval(run.cases);
  return <>{bounds ? bounds.map(percent).join(" – ") : "N/A"}</>;
}

export function BenchmarkResults({
  report,
  track,
  onTrack,
  origin,
  running,
}: {
  running: boolean;
  report: BenchmarkReport;
  track: Track;
  onTrack: (track: Track) => void;
  origin: "saved" | "live";
}) {
  const [tab, setTab] = usePreference<string>("tab", "overview", [
    "overview",
    "categories",
    "tests",
    "technical",
  ]);
  const [tagFilter, setTagFilter] = usePreference<string>("tag", "");
  const [engineFilter, setEngineFilter] = usePreference<string>(
    "breakdown",
    "",
  );
  const available = [...new Set(report.runs.map((run) => run.track))];
  const active = available.includes(track) ? track : available[0];
  const runs = report.runs.filter((run) => run.track === active);
  const visibleRuns = runs.some((run) => run.engine === engineFilter)
    ? runs.filter((run) => run.engine === engineFilter)
    : runs;
  const tags = [
    ...new Set(runs.flatMap((run) => Object.keys(run.categories))),
  ] as (keyof typeof categories)[];
  const reportCases = cases.filter((item) =>
    report.dataset.caseIds.includes(item.id),
  );
  const [verifiedReport, setVerifiedReport] = useState<BenchmarkReport>();
  useEffect(() => {
    let active = true;
    const selected = report.dataset.caseIds.flatMap(
      (id) => cases.find((item) => item.id === id) ?? [],
    );
    if (
      datasetVersion === report.dataset.version &&
      selected.length === report.dataset.caseIds.length
    )
      void fingerprint(selected)
        .then((hash) => {
          if (active && hash === report.dataset.fingerprint)
            setVerifiedReport(report);
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [report]);
  const suites =
    verifiedReport === report
      ? [...new Set(reportCases.map(({ suite }) => suite))].join(", ")
      : report.dataset.version;
  return (
    <>
      <div className="lab-report-meta">
        <p
          aria-label={
            origin === "saved"
              ? "Saved historical measurement"
              : "Fresh local measurement"
          }
        >
          {origin === "live" && (
            <>
              {report.dataset.caseIds.length <= 3
                ? "Sample"
                : reportCases.length ===
                      cases.filter((c) => c.suite === suites).length ||
                    reportCases.length === cases.length
                  ? "Full suite"
                  : "Subset"}{" "}
              · {running ? "In progress" : report.status} ·{" "}
            </>
          )}
          {suites} · {report.dataset.caseIds.length} scenarios ·{" "}
          {runs[0].metrics.total} gold claims · {report.startedAt.slice(0, 10)}{" "}
          UTC
        </p>
        <span title="AI-authored labels awaiting human review">
          Provisional AI labels
        </span>
      </div>
      {report.status !== "completed" && (
        <p role="status" className="lab-incomplete">
          {running
            ? "In progress"
            : report.pauseUntil
              ? "Paused"
              : report.status === "cancelled"
                ? "Cancelled. Incomplete report."
                : "Incomplete report."}{" "}
          {runs
            .filter((r) => r.metrics.errors || r.metrics.unrun)
            .map((r) => {
              const m = r.metrics;
              return (
                <span key={r.engine}>
                  {engineName(r.engine).split(" ").at(-1)} · {m.errors} errors ·{" "}
                  {m.missing} missing · {m.unrun} unrun.{" "}
                </span>
              );
            })}
          All gold claims count toward accuracy.
          {!running &&
            origin === "live" &&
            " " +
              (runs
                .flatMap((run) => run.cases.flatMap((item) => item.errors))
                .at(-1) ?? "")}
        </p>
      )}
      <Tabs.Root value={tab} onValueChange={setTab} className="lab-tabs">
        <div className="lab-nav">
          <Tabs.List className="lab-tabs-list" aria-label="Benchmark views">
            <Tabs.Tab value="overview">
              <ChartColumn />
              Overview
            </Tabs.Tab>
            <Tabs.Tab value="categories">
              <Grid2X2 />
              Categories
            </Tabs.Tab>
            <Tabs.Tab value="tests">
              <Files />
              Cases
            </Tabs.Tab>
            <Tabs.Tab value="technical">
              <CodeXml />
              Technical
            </Tabs.Tab>
          </Tabs.List>
          {available.length > 1 ? (
            <div
              className="lab-segment lab-track"
              role="group"
              aria-label="Report evaluation track"
            >
              {available.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active === value}
                  onClick={() => onTrack(value)}
                >
                  {value === "atomic" ? "Standalone claims" : "End-to-end"}
                </button>
              ))}
            </div>
          ) : (
            <span className="lab-note">
              {active === "atomic" ? "Standalone claims" : "End-to-end"}
            </span>
          )}
        </div>
        <Tabs.Panel value="overview">
          {active === "atomic" && (
            <p className="lab-note">
              Standalone claims go directly to verification.
            </p>
          )}
          <Overview runs={runs} />
        </Tabs.Panel>
        <Tabs.Panel value="technical">
          <p className="lab-note">
            {report.environment.runtime} · Active run time{" "}
            {milliseconds(report.wallMs ?? null)} ·{" "}
            {report.scoringVersion ?? "strict-v1"} ·{" "}
            {report.environment.engineVersion !==
            process.env.NEXT_PUBLIC_ENGINE_VERSION
              ? "Historical engine version"
              : "Current engine version"}
          </p>
          {runs.map(
            ({ engine, metrics: { deep }, setupMs, cases }) =>
              deep && (
                <section key={engine} className="lab-matrix">
                  <h3>Deep usage</h3>
                  <p>
                    Gateway {deep.gatewayRequests} · Cloudflare{" "}
                    {deep.cloudflareRequests ?? "Unknown"} · Reported neurons{" "}
                    {deep.knownNeurons ?? "Unknown"}
                  </p>
                  <p>
                    Reported tokens · {deep.knownInputTokens} input ·{" "}
                    {deep.knownOutputTokens} output
                  </p>
                  <p>
                    Reported cost ·{" "}
                    {deep.knownCostUsd > 0 || !deep.unknownCostOperations
                      ? "$" + deep.knownCostUsd.toFixed(7)
                      : "Unknown"}{" "}
                    · {deep.unknownAttempts ?? deep.unknownCostOperations}{" "}
                    attempts without reported cost
                  </p>
                  <p>
                    Setup {milliseconds(setupMs)} · Preparation{" "}
                    {milliseconds(
                      deep.preparationSamplesMs.reduce((a, b) => a + b, 0),
                    )}{" "}
                    · Retry {milliseconds(deep.retryMs ?? null)} · Longest queue
                    wait{" "}
                    {milliseconds(
                      Math.max(...cases.map((c) => c.queueMs ?? 0)),
                    )}
                  </p>
                  <p>
                    Decisions · {deep.decisions.accept} accept ·{" "}
                    {deep.decisions.review} review · {deep.decisions.reject}{" "}
                    reject
                  </p>
                </section>
              ),
          )}

          <details className="lab-analysis" open>
            <summary>
              <b>Verdict, extraction and evidence metrics</b>
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <div
              className="lab-table-scroll"
              tabIndex={0}
              role="region"
              aria-label="Detailed metrics"
            >
              <table className="lab-table">
                <thead>
                  <tr>
                    <th scope="col">Metric</th>
                    {runs.map((run) => (
                      <th scope="col" key={run.engine}>
                        {engineName(run.engine)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">
                      Accuracy · 95% interval
                      <small>
                        2,000 scenario bootstrap samples · seed 1729. Small
                        suites can give unstable bounds.
                      </small>
                    </th>
                    {runs.map((run) => (
                      <td key={run.engine}>
                        {run.metrics.unrun === 0 && !running ? (
                          <Interval run={run} />
                        ) : (
                          "N/A"
                        )}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">
                      Extra approvals
                      <small>Unmatched supported predictions</small>
                    </th>
                    {runs.map((run) => (
                      <td key={run.engine}>
                        {
                          run.cases
                            .flatMap((c) => c.extra)
                            .filter((c) => c.verdict === "supported").length
                        }
                      </td>
                    ))}
                  </tr>
                  {measurements.map(([name, description, display]) => (
                    <tr key={name}>
                      <th scope="row">
                        {name}
                        <small>{description}</small>
                      </th>
                      {runs.map((run) => (
                        <td key={run.engine}>{display(run.metrics)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <details className="lab-analysis">
            <summary>
              <b>Confusion matrices and models</b>
              <ChevronDown size={16} />
            </summary>
            {runs.map(({ engine, metrics, model, setupMs }) => (
              <div key={engine} className="lab-matrix">
                <h3>{engineName(engine)} · confusion matrix</h3>
                <div
                  className="lab-table-scroll"
                  tabIndex={0}
                  role="region"
                  aria-label={`${engine} confusion matrix`}
                >
                  <table className="lab-table">
                    <thead>
                      <tr>
                        <th scope="col">Gold ↓ / predicted →</th>
                        {[...verdicts, "missing", "error", "not-run"].map(
                          (label) => (
                            <th scope="col" key={label}>
                              {label}
                            </th>
                          ),
                        )}
                        <th scope="col">Recall</th>
                      </tr>
                    </thead>
                    <tbody>
                      {verdicts.map((verdict) => {
                        const row = metrics.confusion[verdict];
                        const total = Object.values(row).reduce(
                          (sum, n) => sum + n,
                          0,
                        );
                        return (
                          <tr key={verdict}>
                            <th scope="row">
                              {verdict} ({total})
                            </th>
                            {Object.entries(row).map(([label, n]) => (
                              <td key={label} data-diagonal={label === verdict}>
                                {n}
                              </td>
                            ))}
                            <td>
                              {percent(total ? row[verdict] / total : null)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {model && (
                  <p className="lab-note">
                    {model.id} · {model.dtype} · {model.device} · Setup{" "}
                    {milliseconds(setupMs)}
                    <br />
                    <Hash value={model.revision} />
                  </p>
                )}
              </div>
            ))}
          </details>
          <details className="lab-analysis">
            <summary>
              <b>Dataset, runtime and timing</b>
              <ChevronDown size={16} />
            </summary>
            <p className="lab-note">
              AI-authored labels, awaiting human review.{" "}
              <Link className="lab-link" href="/benchmark/review">
                Review v2 labels ↗
              </Link>
              <br />
              Schema v{report.schemaVersion} · Strict v1 evidence ·{" "}
              {report.environment.runtime}
            </p>
            <p className="lab-note">
              Warm times include evaluation and any worker round trip for this
              track. Compare timings within a runtime. Browser WASM and Node CPU
              run differently.
            </p>
            <dl className="lab-reproduction">
              <dt>Dataset</dt>
              <dd>
                {report.dataset.version} ·{" "}
                <Hash value={report.dataset.fingerprint} />
              </dd>
              <dt>Engine signature</dt>
              <dd>
                <Hash value={report.environment.engineVersion} />
              </dd>
              <dt>Runtime hardware</dt>
              <dd>{report.environment.hardware ?? "Unavailable"}</dd>
              <dt>Run timestamp</dt>
              <dd>{report.startedAt}</dd>
            </dl>
          </details>
        </Tabs.Panel>
        <Tabs.Panel value="categories">
          <section className="lab-categories" aria-labelledby="category-title">
            <div className="lab-section-heading">
              <div>
                <p className="lab-label">Breakdown</p>
                <h2 id="category-title">Accuracy by category</h2>
              </div>
            </div>
            <div className="lab-fields">
              <label>
                Category
                <select
                  value={tags.some((t) => t === tagFilter) ? tagFilter : ""}
                  onChange={(e) => setTagFilter(e.target.value)}
                >
                  <option value="">All categories</option>
                  {tags.map((t) => (
                    <option key={t} value={t}>
                      {categories[t]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Engine
                <select
                  value={
                    runs.some((r) => r.engine === engineFilter)
                      ? engineFilter
                      : ""
                  }
                  onChange={(e) => setEngineFilter(e.target.value)}
                >
                  <option value="">All measured engines</option>
                  {runs.map((r) => (
                    <option key={r.engine} value={r.engine}>
                      {engineName(r.engine)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="lab-note">
              Categories can overlap. Each row shows correct verdicts out of all
              gold claims in its scenarios.
            </p>
            <div
              className="lab-table-scroll"
              tabIndex={0}
              role="region"
              aria-label="Category accuracy"
            >
              <table className="lab-table lab-chart">
                <thead>
                  <tr>
                    <th scope="col">Category</th>
                    {visibleRuns.map((run) => (
                      <th scope="col" key={run.engine}>
                        {engineName(run.engine)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tags
                    .filter(
                      (t) =>
                        !tags.some((k) => k === tagFilter) || t === tagFilter,
                    )
                    .map((tag) => (
                      <tr key={tag}>
                        <th scope="row">{categories[tag]}</th>
                        {visibleRuns.map((run) => {
                          const metric = run.categories[tag];
                          return (
                            <td key={run.engine} data-engine={run.engine}>
                              {metric ? (
                                <>
                                  <span>
                                    {percent(metric.accuracy)}{" "}
                                    <small>
                                      · {metric.correct}/{metric.total}
                                    </small>
                                  </span>
                                  <div className="lab-bar" aria-hidden="true">
                                    <i
                                      style={{
                                        width: percent(metric.accuracy ?? 0),
                                      }}
                                    />
                                  </div>
                                </>
                              ) : (
                                "N/A"
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        </Tabs.Panel>
        <Tabs.Panel value="tests">
          {verifiedReport === report ? (
            <Explorer
              key={`${report.startedAt}:${active}`}
              items={reportCases}
              runs={runs}
            />
          ) : (
            <p className="lab-note">
              Original scenarios are available when the dataset fingerprint
              matches this report. Export JSON to inspect the recorded gold
              claims.
            </p>
          )}
        </Tabs.Panel>
      </Tabs.Root>
    </>
  );
}
