import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  FileText,
  ScanSearch,
} from "lucide-react";
import { Copy } from "@/components/animate-ui/icons/copy";
import { Download } from "@/components/animate-ui/icons/download";
import type {
  ClaimResult,
  Evidence,
  EvaluationResult,
  Verdict,
} from "@/engine";
import type { ReferenceDocument } from "@/lib/documents";
import type { DeepResult, SourceText } from "@/engine/types";
import {
  claimExcerpts,
  evidenceKind,
  exactExcerpt,
  orderClaims,
  resultSummary,
  verdictOrder,
  verdicts,
} from "./result-view";

export type VerdictFilter = Verdict | "all";

function formatPercent(value: number) {
  if (value === 0 || value === 1) return `${value * 100}%`;
  if (value < 0.001) return "<0.1%";
  return `${Math.min(99.9, Math.round(value * 1000) / 10)}%`;
}

function sourceName(source: Evidence, documents: ReferenceDocument[]) {
  const name =
    documents.find(({ id }) => id === source.sourceId)?.name ??
    "Pasted reference";
  return source.page === undefined ? name : `${name} · Page ${source.page}`;
}

function hasTechnicalIssue(claim: ClaimResult) {
  return (
    claim.verifiedBy === "judge" &&
    !!claim.unresolved &&
    claim.status !== "insufficient-coverage"
  );
}

export function reviewClaims(event: React.MouseEvent<HTMLAnchorElement>) {
  const target = document.getElementById("evidence-inspector");
  if (!target || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (location.hash !== "#evidence-inspector") history.pushState(history.state, "", "#evidence-inspector");
  const firstClaim = target.querySelector<HTMLButtonElement>(".claim-toggle");
  if (firstClaim?.getAttribute("aria-expanded") !== "true") firstClaim?.click();
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}

function DeepSummary({
  result,
  duration,
  onDownload,
}: {
  result: DeepResult;
  duration: number;
  onDownload: () => void;
}) {
  const { claims, counts, coverage, decision, groundedness } = result;
  const technicalCount = claims.filter(hasTechnicalIssue).length;
  const verdictCounts = {
    ...counts,
    uncertain: counts.uncertain - technicalCount,
  };
  const supportedByEvidence = decision === "review" && coverage === "retrieved" &&
    result.validation.complete && claims.length > 0 &&
    claims.every(({ verdict, unresolved, evidence }) => verdict === "supported" && !unresolved && evidence.length > 0);
  const displayDecision = supportedByEvidence ? "supported" : decision;
  const decisionLabel = {
    review: "Review required",
    accept: "Accept",
    reject: "Reject",
    supported: "Supported by evidence",
  }[displayDecision];
  const reason = result.decisionExplanation ?? result.warnings[0];
  const searchedFullText = result.retrieval.strategy === "full";
  const partialPdf = result.extraction
    ? result.extraction.sparsePages + result.extraction.imagePages > 0
    : coverage === "retrieved" && searchedFullText;
  return (
    <section
      id="result-summary"
      className="result-summary deep-summary"
      data-decision={displayDecision}
      aria-label="Evaluation summary"
    >
      <div className="deep-summary-top">
        <div className="deep-summary-main" role="status">
          <p className="deep-result-label">
            <ScanSearch size={15} aria-hidden="true" /> Deep findings
          </p>
          <h2>
            {claims.length
              ? `${counts.supported} of ${claims.length} claims supported`
              : "No factual claims found"}
          </h2>
          <ul
            className="verdict-list deep-breakdown"
            aria-label="Verdict breakdown"
          >
            {verdictOrder
              .filter((verdict) => verdictCounts[verdict] > 0)
              .map((verdict) => (
                <li key={verdict} data-verdict={verdict}>
                  <span className="deep-verdict-dot" aria-hidden="true" />
                  <b>{verdictCounts[verdict]}</b> {verdicts[verdict].label}
                </li>
              ))}
            {technicalCount > 0 && (
              <li data-verdict="uncertain">
                <span className="deep-verdict-dot" aria-hidden="true" />
                <b>{technicalCount}</b> Check incomplete
              </li>
            )}
          </ul>
        </div>
        <div className="deep-decision">
          <p className="deep-result-label">{supportedByEvidence ? "Claim judgment" : "Decision"}</p>
          <h3>{decisionLabel}</h3>
          {reason && <p>{reason}</p>}
          {result.followUpIssue && <p role="status">{result.followUpIssue}</p>}
        </div>
      </div>
      <div className="deep-summary-footer">
        <p className="summary-meta">
          <span>
            Groundedness{" "}
            {groundedness === null ? "N/A" : formatPercent(groundedness)}
          </span>
          <span>
            {coverage === "full" ? "Full reference" : searchedFullText ? "Full extracted text" : "Selected passages"}
          </span>
          {partialPdf && <span>Partial PDF extraction</span>}
          {partialPdf && <span>Check the original PDF for missing content.</span>}
          {coverage === "retrieved" && !searchedFullText && <span>Other sections may contain exceptions.</span>}
          {result.retrieval.strategy === "lexical" && <span>Keyword search only</span>}
          <span>{(duration / 1000).toFixed(2)} s</span>
        </p>
        <div className="summary-actions">
          {claims.length > 0 && (
            <a className="text-button review-link" href="#evidence-inspector" onClick={reviewClaims}>
              Review claims <ArrowRight size={14} aria-hidden="true" />
            </a>
          )}
          <button type="button" className="text-button" onClick={onDownload}>
            <Download size={16} animateOnHover aria-hidden="true" /> Download
            JSON
          </button>
        </div>
      </div>
    </section>
  );
}

function DeepEvidence({
  evidence,
  context,
  documents,
  inconclusive,
  onEvidence,
  onCopy,
}: {
  evidence: Evidence;
  context?: Evidence[];
  documents: ReferenceDocument[];
  inconclusive: boolean;
  onEvidence: (evidence: Evidence) => void;
  onCopy: (text: string) => void;
}) {
  const name = sourceName(evidence, documents);
  const wider = context?.find(
    (item) =>
      item.sourceId === evidence.sourceId &&
      item.page === evidence.page &&
      item.start <= evidence.start &&
      item.end >= evidence.end &&
      item.quote.length > evidence.quote.length &&
      item.quote.slice(
        evidence.start - item.start,
        evidence.end - item.start,
      ) === evidence.quote,
  );
  const link = inconclusive ? "Open source context" : evidence.page === undefined ? "Open evidence" : "View in PDF";
  return (
    <figure className="deep-evidence">
      <figcaption>
        <FileText size={15} aria-hidden="true" />
        <span>{name}</span>
      </figcaption>
      <blockquote>{evidence.quote}</blockquote>
      <div className="deep-evidence-actions">
        <button
          type="button"
          className="text-button evidence-link"
          onClick={() => onEvidence(evidence)}
          aria-label={`${link} · ${name}`}
        >
          {link}
          <ArrowUpRight size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-button"
          onClick={() => onCopy(evidence.quote)}
          title="Copy exact excerpt"
          aria-label="Copy exact excerpt"
        >
          <Copy size={15} animateOnHover aria-hidden="true" />
        </button>
      </div>
      {wider && (
        <details className="deep-evidence-context">
          <summary>Surrounding text</summary>
          <blockquote>{wider.quote}</blockquote>
        </details>
      )}
    </figure>
  );
}

function explanation(claim: ClaimResult, mode: EvaluationResult["mode"]) {
  if (mode !== "quick" || claim.ruleId === "quantity-conflict")
    return claim.reason;
  const { verdict, ruleId } = claim;
  switch (ruleId) {
    case "comparable-quantity":
      return "The amounts are equivalent.";
    case "exact-fact":
      return "The source supports this claim.";
    case "explicit-opposite":
      return "The source says the opposite under the same conditions.";
    case "conflicting-evidence":
      return "The sources give conflicting information about this claim.";
    case "scope-unresolved":
      return "A condition or exception may change how this claim applies.";
    case "compound-claim":
      return "Quick couldn’t separate the facts in this claim reliably.";
    default:
      return verdict === "unsupported"
        ? "Quick didn’t find proof for this claim in the supplied sources."
        : "Quick couldn’t determine whether the source supports this claim.";
  }
}

function highlightDifference(text: string, claim: ClaimResult) {
  if (claim.ruleId !== "quantity-conflict") return text;
  const amounts = [...text.matchAll(/\d+(?:[.,]\d+)*/gu)];
  if (amounts.length !== 1) return text;
  const [{ 0: amount, index }] = amounts;
  return (
    <>
      {text.slice(0, index)}
      <mark className="fact-difference">{amount}</mark>
      {text.slice(index + amount.length)}
    </>
  );
}

export function AnnotatedAnswer({
  answer,
  claims,
  selected,
  onSelect,
}: {
  answer: string;
  claims: ClaimResult[];
  selected: number | null;
  onSelect: (index: number) => void;
}) {
  return (
    <div
      className="text-sheet annotated-answer"
      aria-label="Highlighted answer"
    >
      {claims.map((claim, index) => (
        <span key={claim.start}>
          {answer.slice(claims[index - 1]?.end ?? 0, claim.start)}
          <button
            type="button"
            className="claim-highlight"
            data-verdict={claim.verdict}
            aria-pressed={selected === index}
            aria-label={`${verdicts[claim.verdict].label}: ${claim.text}`}
            onClick={() => onSelect(index)}
          >
            {answer.slice(claim.start, claim.end)}
          </button>
        </span>
      ))}
      {answer.slice(claims.at(-1)?.end ?? 0)}
    </div>
  );
}

export function ResultSummary({
  result,
  duration,
  onDownload,
}: {
  result: EvaluationResult;
  duration: number;
  onDownload: () => void;
}) {
  if (result.mode === "deep")
    return (
      <DeepSummary
        result={result}
        duration={duration}
        onDownload={onDownload}
      />
    );
  const { counts, groundedness, claims } = result;
  const { emoji, heading, detail } = resultSummary(result);
  return (
    <section
      id="result-summary"
      className="result-summary"
      aria-label="Evaluation summary"
    >
      <div className="summary-top">
        <div role="status">
          <h2>
            {emoji && <span aria-hidden="true">{emoji} </span>}
            {heading}
          </h2>
          {claims.length > 0 && (
            <p>
              <strong>
                {counts.supported} of {claims.length} claims verified.
              </strong>
            </p>
          )}
          {detail && <p className="finding-note">{detail}</p>}
        </div>
        {result.mode === "semantic" &&
          groundedness !== null &&
          !counts.uncertain && (
            <p className="supported-share">
              {formatPercent(groundedness)} supported
            </p>
          )}
      </div>
      <div className="score-bar" aria-hidden="true">
        {verdictOrder.map(
          (verdict) =>
            counts[verdict] > 0 && (
              <span
                key={verdict}
                data-verdict={verdict}
                style={{ flexGrow: counts[verdict] }}
              />
            ),
        )}
      </div>
      <div className="summary-footer">
        <ul className="verdict-list" aria-label="Verdict breakdown">
          {verdictOrder
            .filter((verdict) => counts[verdict] > 0)
            .map((verdict) => (
              <li key={verdict} data-verdict={verdict}>
                <span aria-hidden="true">{verdicts[verdict].emoji}</span>
                <b>{counts[verdict]}</b> {verdicts[verdict].label}
              </li>
            ))}
        </ul>
        <div className="summary-actions">
          {claims.length > 0 && (
            <a
              className="text-button review-link"
              href="#evidence-inspector"
              onClick={reviewClaims}
            >
              Review claims
            </a>
          )}
          <button type="button" className="text-button" onClick={onDownload}>
            <Download
              size={16}
              animateOnHover
              animateOnTap
              aria-hidden="true"
            />{" "}
            Download JSON
          </button>
        </div>
      </div>
      <p className="summary-meta">
        <span>
          Verified {groundedness === null ? "N/A" : formatPercent(groundedness)}
        </span>
        <span aria-hidden="true">·</span>
        <span>{result.mode === "semantic" ? "Semantic" : "Quick"}</span>
        <span aria-hidden="true">·</span>
        <span>{Math.round(duration)} ms</span>
      </p>
    </section>
  );
}

export function Findings({
  result,
  sources,
  documents,
  selected,
  active,
  filter,
  onFilter,
  onClaim,
  onEvidence,
  onCopy,
}: {
  result: EvaluationResult;
  sources: SourceText[];
  documents: ReferenceDocument[];
  selected: number | null;
  active?: Evidence;
  filter: VerdictFilter;
  onFilter: (filter: VerdictFilter) => void;
  onClaim: (index: number) => void;
  onEvidence: (evidence: Evidence) => void;
  onCopy: (text: string) => void;
}) {
  const { counts, claims, warnings } = result;
  const deep = result.mode === "deep";
  const judgeModel = deep
    ? (result.usage.find((entry) => entry.operation === "judge")?.model ??
      result.usage.filter((entry) => entry.operation !== "embed").at(-1)?.model)
    : undefined;
  const modeName =
    result.mode === "deep"
      ? "Deep"
      : result.mode === "quick"
        ? "Quick"
        : "Semantic";
  const availableVerdicts = verdictOrder.filter(
    (verdict) => counts[verdict] > 0,
  );
  const ordered = orderClaims(claims).filter(
    ({ claim }) => filter === "all" || claim.verdict === filter,
  );
  return (
    <section
      className={deep ? "findings deep-findings" : "findings"}
      id="evidence-inspector"
      tabIndex={-1}
      aria-labelledby="findings-title"
    >
      <div className="findings-header">
        <div className="findings-title-row">
          <h2 id="findings-title">Review claims</h2>
          <a
            className="how-it-works-link"
            href={`/docs#${result.mode}`}
            aria-label={`How ${modeName} mode works`}
          >
            <span aria-hidden="true">🧭</span> How it works ↗
          </a>
        </div>
        {availableVerdicts.length > 1 && (
          <div
            className="verdict-filters"
            role="group"
            aria-label="Filter by verdict"
          >
            <button
              type="button"
              aria-pressed={filter === "all"}
              onClick={() => onFilter("all")}
            >
              All <b>{claims.length}</b>
            </button>
            {availableVerdicts.map((verdict) => (
              <button
                type="button"
                key={verdict}
                aria-pressed={filter === verdict}
                onClick={() => onFilter(verdict)}
              >
                {verdicts[verdict].label} <b>{counts[verdict]}</b>
              </button>
            ))}
          </div>
        )}
      </div>
      {ordered.length > 0 && (
        <ul className="claim-list" aria-label="Evaluated claims">
          {ordered.map(({ claim, index }) => {
            const open = selected === index;
            const { label, emoji } = verdicts[claim.verdict];
            const technicalIssue = hasTechnicalIssue(claim);
            const excerpts = claimExcerpts(claim, sources);
            const inconclusive = evidenceKind(claim) === "context";
            const numeric =
              claim.ruleId === "quantity-conflict" ||
              claim.ruleId === "comparable-quantity";
            const sourceLabel = !excerpts.length
              ? "Source evidence"
              : claim.verdict === "supported"
                ? "Supporting evidence"
                : claim.verdict === "contradicted"
                  ? "Contradicting evidence"
                  : "Inconclusive source context";
            return (
              <li
                key={claim.verifiedBy === "judge" ? claim.id : claim.start}
                id={`claim-${claim.start}`}
                className="claim-row"
                data-verdict={claim.verdict}
              >
                <h3>
                  <button
                    type="button"
                    className="claim-toggle"
                    aria-expanded={open}
                    aria-controls={`claim-detail-${claim.start}`}
                    onClick={() => onClaim(index)}
                  >
                    <span className="claim-verdict">
                      {deep ? (
                        <span className="deep-verdict-dot" aria-hidden="true" />
                      ) : (
                        <span aria-hidden="true">{emoji}</span>
                      )}{" "}
                      {technicalIssue ? "Check incomplete" : label}
                    </span>
                    <span className="claim-title">
                      {highlightDifference(claim.text, claim)}
                    </span>
                    <ChevronDown size={17} aria-hidden="true" />
                  </button>
                </h3>
                <div
                  id={`claim-detail-${claim.start}`}
                  className="claim-detail"
                  hidden={!open}
                >
                  {open && (
                    <>
                      <p className="reason">
                        {explanation(claim, result.mode)}
                      </p>
                      {claim.verifiedBy === "judge" ? (
                        excerpts.length > 0 && (
                          <div
                            className="deep-citations"
                            aria-label={sourceLabel}
                          >
                            {inconclusive && <p className="finding-note">Inconclusive source context</p>}
                            {excerpts.map((evidence) => (
                              <DeepEvidence
                                key={evidence.passageId}
                                evidence={evidence}
                                context={claim.context?.filter((item) => exactExcerpt(sources, item))}
                                documents={documents}
                                inconclusive={inconclusive}
                                onEvidence={onEvidence}
                                onCopy={onCopy}
                              />
                            ))}
                          </div>
                        )
                      ) : (
                        <div
                          className="claim-comparison"
                          data-quantity={numeric}
                        >
                          <div className="source-block">
                            <h4>{sourceLabel}</h4>
                            {excerpts.length ? (
                              excerpts.map((evidence) => (
                                <figure
                                  className="evidence-quote"
                                  key={evidence.passageId}
                                >
                                  <blockquote>
                                    {highlightDifference(evidence.quote, claim)}
                                  </blockquote>
                                  <figcaption>
                                    <button
                                      type="button"
                                      className="text-button evidence-link"
                                      onClick={() => onEvidence(evidence)}
                                      aria-pressed={
                                        active?.passageId === evidence.passageId
                                      }
                                    >
                                      <span>
                                        {inconclusive ? "View source context" : "View original evidence"}{" "}
                                        <small>
                                          · {sourceName(evidence, documents)}
                                        </small>
                                      </span>{" "}
                                      <ArrowUpRight
                                        size={14}
                                        aria-hidden="true"
                                      />
                                    </button>
                                    <button
                                      type="button"
                                      className="icon-button"
                                      onClick={() => onCopy(evidence.quote)}
                                      aria-label="Copy original evidence"
                                    >
                                      <Copy
                                        size={16}
                                        animateOnHover
                                        animateOnTap
                                        aria-hidden="true"
                                      />
                                    </button>
                                  </figcaption>
                                </figure>
                              ))
                            ) : (
                              <p className="finding-note">
                                {modeName} has no source quote for this verdict.
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                      <details className="technical technical-panel">
                        <summary>
                          {!deep && <span aria-hidden="true">🧪</span>}
                          <span>Technical details</span>
                          <span className="disclosure-hint">
                            {deep
                              ? "Provenance and validation"
                              : "Model and evidence scores"}
                          </span>
                        </summary>
                        <p>
                          {claim.verifiedBy === "rules" && (
                            <>
                              Rule <code>{claim.ruleId}</code> ·{" "}
                            </>
                          )}
                          Answer offsets{" "}
                          <code>
                            {claim.start}–{claim.end}
                          </code>
                        </p>
                        <p>
                          {claim.verifiedBy === "judge" &&
                          result.mode === "deep"
                            ? `Deep judge${judgeModel ? ` · ${judgeModel}` : ""} · ${technicalIssue ? "incomplete validation" : claim.status === "insufficient-coverage" ? "insufficient coverage" : "validated output"}`
                            : claim.verifiedBy === "nli"
                              ? "Evaluated by the local model."
                              : "Checked by rules."}
                        </p>
                        {claim.verifiedBy === "nli" && (
                          <>
                            <p>
                              Scores are the model’s assessment of each source
                              comparison. They can be wrong.
                            </p>
                            <ol className="model-assessments">
                              {claim.assessments.map(
                                ({ evidence, scores }, index) => (
                                  <li
                                    key={evidence
                                      .map(({ passageId }) => passageId)
                                      .join("|")}
                                  >
                                    <span>Comparison {index + 1}</span>
                                    {" · "}
                                    Entailment{" "}
                                    {formatPercent(scores.entailment)}
                                    {" · "}
                                    Contradiction{" "}
                                    {formatPercent(scores.contradiction)}
                                    {" · "}
                                    Neutral {formatPercent(scores.neutral)}
                                    <br />
                                    <small>
                                      {evidence
                                        .map((item) =>
                                          sourceName(item, documents),
                                        )
                                        .join(", ")}
                                    </small>
                                    {evidence.map((item) => (
                                      <blockquote key={item.passageId}>
                                        {item.quote}
                                      </blockquote>
                                    ))}
                                  </li>
                                ),
                              )}
                            </ol>
                          </>
                        )}
                      </details>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!claims.length && (
        <p className="finding-note">
          {modeName} found no factual claims to inspect in this answer.
        </p>
      )}
      <details className="technical technical-panel notes-panel">
        <summary>
          {!deep && <span aria-hidden="true">📖</span>}{" "}
          {deep ? "Run details" : `${modeName} notes and limitations`}{" "}
          <span className="disclosure-hint">
            {deep ? "Search, usage and limitations" : "What to keep in mind"}
          </span>
        </summary>
        {result.mode === "semantic" && (
          <p>
            <code>{result.model.id}</code> · {result.model.dtype.toUpperCase()}{" "}
            / WASM · revision <code>{result.model.revision.slice(0, 7)}</code>
          </p>
        )}
        {result.mode === "deep" && (
          <div>
            <p>
              {result.promptVersion} · {result.retrieval.strategy} ·{" "}
              {result.retrieval.ranges.length} source ranges checked
              {result.retrieval.expanded ? " · expanded search" : ""}
            </p>
            {result.validation && (
              <p>
                Validation{" "}
                {result.validation.complete ? "complete" : "incomplete"}
              </p>
            )}
            {result.retrieval.preparationMs > 0 && (
              <p>
                Last index preparation {Math.round(result.retrieval.preparationMs)}{" "}
                ms
              </p>
            )}
            {[
              { label: "Evaluation", entries: result.usage },
              {
                label: "Last index preparation",
                entries: result.retrieval.preparationUsage,
              },
            ].map(
              ({ label, entries }) =>
                entries.length > 0 && (
                  <div className="deep-run-meter" key={label}>
                    <strong>{label}</strong>
                    <ul>
                      {entries.map((usage, index) => (
                        <li key={`${usage.model}-${index}`}>
                          <span>{usage.model}</span>
                          <small>
                            {usage.operation === "embed"
                              ? "Embedding · "
                              : usage.operation === "judge"
                                ? "Judge · "
                                : ""}
                            {usage.providerRequests} {usage.provider === "cloudflare" ? "Cloudflare" : "Gateway"}{" "}
                            {usage.providerRequests === 1 ? "request" : "requests"}
                            {" · "}{(usage.durationMs / 1000).toFixed(2)} s
                            {" · "}{usage.inputTokens ?? "unknown"} input tokens
                            {usage.operation !== "embed" && ` · ${usage.outputTokens ?? "unknown"} output tokens`}
                            {usage.neurons != null && ` · ${usage.neurons.toFixed(4)} Neurons`}
                            {" · "}{usage.costUsd === null ? "billed cost unavailable" : `$${usage.costUsd.toFixed(6)}`}
                            {usage.errorType
                              ? ` · ${usage.errorType}`
                              : usage.finishReason
                                ? ` · ${usage.finishReason}`
                                : ""}
                          </small>
                        </li>
                      ))}
                    </ul>
                  </div>
                ),
            )}
          </div>
        )}
        {!deep && <p>Relevance · N/A &nbsp; Completeness · N/A</p>}
        <ul>
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
