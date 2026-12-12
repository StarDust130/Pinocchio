import { ArrowUpRight, ChevronDown } from "lucide-react";
import { Copy } from "@/components/animate-ui/icons/copy";
import { Download } from "@/components/animate-ui/icons/download";
import type {
  ClaimResult,
  Evidence,
  EvaluationResult,
  Verdict,
} from "@/engine";
import type { ReferenceDocument } from "@/lib/documents";
import {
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

function explanation(claim: ClaimResult, mode: EvaluationResult["mode"]) {
  if (mode === "semantic") return claim.reason;
  const { verdict, ruleId } = claim;
  switch (ruleId) {
    case "quantity-conflict":
      return "The amounts differ for the same fact and conditions.";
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
  const { counts, groundedness, claims } = result;
  const { heading, detail } = resultSummary(result);
  return (
    <section
      id="result-summary"
      className="result-summary"
      aria-label="Evaluation summary"
    >
      <div className="summary-top">
        <div role="status">
          <h2>
            {claims.length && counts.supported === claims.length
              ? "Everything checks out."
              : claims.length && counts.uncertain === claims.length
                ? "Couldn’t verify this answer."
                : heading}
          </h2>
          {claims.length > 0 && (
            <p>
              <strong>
                {counts.supported} of {claims.length} claims verified.
              </strong>
            </p>
          )}
          {counts.supported === 0 && <p className="finding-note">{detail}</p>}
        </div>
        <details className="technical score-reading">
          <summary>Evaluation details</summary>
          <strong>
            {groundedness === null ? "N/A" : `${groundedness * 100}%`}
          </strong>
          <div>
            <b>Groundedness</b>
            <small>
              {claims.length} {claims.length === 1 ? "claim" : "claims"} ·{" "}
              {duration < 1 ? "<1" : Math.round(duration)} ms
              {result.mode === "semantic" && " · Semantic"}
            </small>
          </div>
        </details>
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
          {verdictOrder.map((verdict) => (
            <li key={verdict} data-verdict={verdict}>
              <span className="verdict-dot" aria-hidden="true" />
              <b>{counts[verdict]}</b> {verdicts[verdict].label}
            </li>
          ))}
        </ul>
        <div className="summary-actions">
          {claims.length > 0 && (
            <a className="text-button review-link" href="#evidence-inspector">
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
    </section>
  );
}

export function Findings({
  result,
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
  const modeName = result.mode === "quick" ? "Quick" : "Semantic";
  const availableVerdicts = verdictOrder.filter(
    (verdict) => counts[verdict] > 0,
  );
  const ordered = orderClaims(claims).filter(
    ({ claim }) => filter === "all" || claim.verdict === filter,
  );
  return (
    <section
      className="findings"
      id="evidence-inspector"
      aria-labelledby="findings-title"
    >
      <div className="findings-header">
        <h2 id="findings-title">Here’s what we found.</h2>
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
            const numeric =
              claim.ruleId === "quantity-conflict" ||
              claim.ruleId === "comparable-quantity";
            const sourceLabel = !claim.evidence.length
              ? "Source evidence"
              : claim.verdict === "supported"
                ? "Supporting evidence"
                : claim.verdict === "contradicted"
                  ? "Contradicting evidence"
                  : "Source context";
            return (
              <li
                key={claim.start}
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
                      <span aria-hidden="true">{emoji}</span> {label}
                    </span>
                    <span className="claim-title">{claim.text}</span>
                    <span className="claim-number">Claim {index + 1}</span>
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
                      {result.mode === "semantic" && (
                        <p className="finding-note">
                          {claim.verifiedBy === "nli"
                            ? "🧠 Evaluated by local AI"
                            : claim.ruleId === "scope-unresolved" ||
                                claim.ruleId === "compound-claim"
                              ? "🛡️ Left unresolved by a safety check"
                              : "⚡ Checked by rules"}
                        </p>
                      )}
                      <div className="claim-comparison" data-quantity={numeric}>
                        <div className="source-block">
                          <h4>{sourceLabel}</h4>
                          {claim.evidence.length ? (
                            claim.evidence.map((evidence) => (
                              <figure
                                className="evidence-quote"
                                key={evidence.passageId}
                              >
                                <blockquote>{evidence.quote}</blockquote>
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
                                      {sourceName(evidence, documents)}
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
                      <details className="technical">
                        <summary>Technical details</summary>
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
                        {result.mode === "quick" && <p>{claim.reason}</p>}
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
      <details className="technical">
        <summary>{modeName} notes and limitations</summary>
        {result.mode === "semantic" && (
          <p>
            <code>{result.model.id}</code> · {result.model.dtype.toUpperCase()}{" "}
            / WASM · revision <code>{result.model.revision.slice(0, 7)}</code>
          </p>
        )}
        <p>Relevance · N/A &nbsp; Completeness · N/A</p>
        <ul>
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
