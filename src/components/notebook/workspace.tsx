"use client";

import { Popover } from "@base-ui/react/popover";
import { Tabs } from "@base-ui/react/tabs";
import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Copy } from "@/components/animate-ui/icons/copy";
import { RotateCcw } from "@/components/animate-ui/icons/rotate-ccw";
import { Button } from "@/components/ui/button";
import {
  evaluate,
  INPUT_LIMITS,
  type EvaluationResult,
  type Evidence,
} from "@/engine";
import {
  importDocuments,
  referenceSources,
  textLength,
  type ImportProgress,
  type ReferenceDocument,
} from "@/lib/documents";
import { hasCachedSemanticModel, modelBytes } from "@/engine/semantic-model";
import {
  createSemanticWorker,
  semanticRequest,
  type SemanticActivity,
} from "@/lib/semantic-client";
import examples from "../../../datasets/examples.json";
import semanticExamples from "../../../datasets/semantic-examples.json";
import semanticLabels from "../../../datasets/semantic-example-labels.json";
import {
  AnnotatedAnswer,
  Findings,
  ResultSummary,
  type VerdictFilter,
} from "./findings";
import { Mascot, mascotState, noseScale } from "./mascot";
import { orderClaims } from "./result-view";
import { SemanticConsent } from "./semantic-consent";
import { SourcePanel, type SourceAddress } from "./source-panel";

const exampleNames: Record<string, string> = {
  supported: "Fully supported",
  unsupported: "Missing evidence",
  mixed: "Mixed verdicts",
};
const initial = examples.find(({ id }) => id === "mixed") ?? examples[0];
const groups = [...new Set(semanticExamples.map(({ group }) => group))];
const libraryExamples = semanticExamples.map((item) => {
  const labels: string[] = Object.values(
    semanticLabels[item.id as keyof typeof semanticLabels],
  );
  const expected = labels.every((label) => label === "supported")
    ? "✅ Supported"
    : labels.includes("supported")
      ? "🧐 Mixed"
      : labels.includes("contradicted")
        ? "❌ Contradicted"
        : "🔍 Unsupported";
  return { ...item, expected };
});
type ActiveMode = EvaluationResult["mode"];

interface Report {
  result: EvaluationResult;
  answer: string;
  duration: number;
  sources: {
    id: string;
    name: string;
    kind: string;
    pages: { number?: number; length: number }[];
  }[];
}

export function Workspace({ scenario }: { scenario?: { answer: string; documents: ReferenceDocument[] } }) {
  const [reference, setReference] = useState(scenario ? "" : initial.reference);
  const [answer, setAnswer] = useState(scenario?.answer ?? initial.answer);
  const [example, setExample] = useState(scenario ? "" : initial.id);
  const [documents, setDocuments] = useState<ReferenceDocument[]>(scenario?.documents ?? []);
  const [report, setReport] = useState<Report>();
  const [selected, setSelected] = useState<number | null>(null);
  const [filter, setFilter] = useState<VerdictFilter>("all");
  const [preview, setPreview] = useState<SourceAddress | null>(
    scenario?.documents[0] ? { sourceId: scenario.documents[0].id } : null,
  );
  const [evidence, setEvidence] = useState<Evidence>();
  const [flashEvidence, setFlashEvidence] = useState<Evidence>();
  const [flashToken, setFlashToken] = useState(0);
  const [showClaims, setShowClaims] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [mode, setMode] = useState<ActiveMode>("quick");
  const [consent, setConsent] = useState(false);
  const [modelReady, setModelReady] = useState(false);
  const [activity, setActivity] = useState<SemanticActivity | null>(null);
  const worker = useRef<Worker | null>(null);
  const operation = useRef<AbortController | null>(null);
  const revision = useRef(0);

  useEffect(
    () => () => {
      operation.current?.abort();
      operation.current = null;
      worker.current?.terminate();
      worker.current = null;
      revision.current++;
    },
    [],
  );

  const sources = referenceSources(reference, documents);
  const referenceLength = textLength(sources);
  const busy = evaluating || !!progress;
  const canEvaluate =
    !!sources.length &&
    !!answer.trim() &&
    referenceLength <= INPUT_LIMITS.reference &&
    answer.length <= INPUT_LIMITS.answer;
  const mood = mascotState(
    busy,
    !!error,
    !reference.trim() && !documents.length && !answer.trim(),
    report?.result,
  );

  function invalidate() {
    revision.current++;
    setReport(undefined);
    setSelected(null);
    setFilter("all");
    setEvidence(undefined);
    setShowClaims(false);
    setError("");
    setNotice("");
  }

  function editReference(value: string) {
    invalidate();
    setExample("");
    setReference(value);
  }

  function editAnswer(value: string) {
    invalidate();
    setExample("");
    setAnswer(value);
  }

  function changeExample(id: string) {
    const entry = (mode === "quick" ? examples : semanticExamples).find(
      (item) => item.id === id,
    );
    if (!entry || operation.current) return;
    invalidate();
    setDocuments([]);
    setPreview(null);
    setExample(id);
    setReference(entry.reference);
    setAnswer(entry.answer);
  }

  function cancel() {
    operation.current?.abort();
    operation.current = null;
    setProgress(null);
    setEvaluating(false);
    setActivity(null);
    if (evaluating && mode === "semantic") releaseModel();
    setNotice("Operation cancelled.");
  }

  function releaseModel() {
    worker.current?.terminate();
    worker.current = null;
    setModelReady(false);
  }

  function changeMode(next: ActiveMode) {
    if (progress || next === mode) return;
    cancel();
    invalidate();
    setMode(next);
    setConsent(false);
    if (next === "semantic") {
      if (worker.current && modelReady)
        setNotice("👾 Semantic is ready. It checks meaning with a local model.");
      else void loadModel(true);
    }
  }

  async function loadModel(cacheOnly = false) {
    if (operation.current) return;
    setConsent(false);
    const controller = new AbortController();
    operation.current = controller;
    setError("");
    setNotice("");
    setEvaluating(true);
    setActivity({ type: "download", bytes: 0 });
    try {
      if (cacheOnly) {
        const cached = await hasCachedSemanticModel();
        if (operation.current !== controller) return;
        if (!cached) {
          setConsent(true);
          return;
        }
      }
      worker.current = createSemanticWorker();
      await semanticRequest(
        worker.current,
        { type: "load", cacheOnly },
        controller.signal,
        (value) => {
          if (operation.current === controller) setActivity(value);
        },
      );
      if (operation.current !== controller) return;
      setModelReady(true);
      setNotice("🧠 Semantic is ready. It checks meaning with a local model.");
    } catch (failure) {
      if (operation.current === controller) {
        releaseModel();
        if (cacheOnly) {
          setConsent(true);
          return;
        }
        setError(
          failure instanceof Error
            ? failure.message
            : "The local model could not load.",
        );
      }
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setActivity(null);
        setEvaluating(false);
      }
    }
  }

  function reset() {
    cancel();
    invalidate();
    setExample("");
    setReference("");
    setAnswer("");
    setDocuments([]);
    setPreview(null);
    setNotice("Notebook cleared.");
  }

  async function addFiles(files: File[], replacing?: string) {
    if (!files.length || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setProgress({ name: files[0].name });
    setError("");
    setNotice("");
    try {
      const retained = documents.filter(({ id }) => id !== replacing);
      const added = await importDocuments(
        files,
        retained,
        reference,
        controller.signal,
        (value) => {
          if (operation.current === controller) setProgress(value);
        },
      );
      if (operation.current !== controller) return;
      invalidate();
      setDocuments([...retained, ...added]);
      setExample("");
      setPreview({ sourceId: added[0].id, page: added[0].pages[0]?.number });
      setNotice(
        added.length === 1
          ? `${added[0].name} is ready.`
          : `${added.length} files are ready.`,
      );
    } catch (error) {
      if (operation.current === controller) {
        setError(
          error instanceof Error
            ? error.message
            : "The files could not be opened. Try adding them again.",
        );
      }
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setProgress(null);
      }
    }
  }

  function removeDocument(id: string) {
    if (operation.current) return;
    invalidate();
    setDocuments(documents.filter((item) => item.id !== id));
    if (preview?.sourceId === id) setPreview(null);
    setNotice("Source removed.");
  }

  function selectClaim(result: EvaluationResult, index: number | null) {
    const next = index === null ? undefined : result.claims[index]?.evidence[0];
    setSelected(index);
    setEvidence(next);
    setFlashEvidence(undefined);
    if (next) setPreview({ sourceId: next.sourceId, page: next.page });
  }

  function inspectEvidence(next: Evidence) {
    setEvidence(next);
    setFlashEvidence(next);
    setFlashToken((token) => token + 1);
    setPreview({ sourceId: next.sourceId, page: next.page });
    requestAnimationFrame(() => {
      const preview = document.querySelector<HTMLElement>(
        "[data-source-preview]",
      );
      preview?.scrollIntoView({ behavior: "smooth", block: "center" });
      preview?.focus({ preventScroll: true });
    });
  }

  async function run(requestedMode = mode) {
    if (!canEvaluate || operation.current) return;
    const semanticWorker = requestedMode === "semantic" ? worker.current : null;
    if (requestedMode === "semantic" && (!semanticWorker || !modelReady)) {
      setConsent(true);
      return;
    }
    const controller = new AbortController();
    operation.current = controller;
    invalidate();
    const startedRevision = revision.current;
    setEvaluating(true);
    try {
      // Let the browser paint the busy state before the bounded synchronous check.
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      if (operation.current !== controller) return;
      const start = performance.now();
      const result = semanticWorker
        ? await semanticRequest(
            semanticWorker,
            { type: "evaluate", input: { sources, answer } },
            controller.signal,
            (value) => {
              if (operation.current === controller) setActivity(value);
            },
          )
        : evaluate({ sources, answer });
      if (
        !result ||
        operation.current !== controller ||
        revision.current !== startedRevision
      )
        return;
      const duration = performance.now() - start;
      setReport({
        result,
        duration,
        answer,
        sources: [
          ...(reference.trim()
            ? [
                {
                  id: "notes",
                  name: "Pasted reference",
                  kind: "text",
                  pages: [{ length: reference.length }],
                },
              ]
            : []),
          ...documents.map(({ id, name, kind, pages }) => ({
            id,
            name,
            kind,
            pages: pages.map(({ number, text }) => ({
              number,
              length: text.length,
            })),
          })),
        ],
      });
      setShowClaims(result.claims.length > 0);
      selectClaim(
        result,
        orderClaims(result.claims).find(
          ({ claim }) => claim.verdict !== "supported",
        )?.index ?? null,
      );
      const completedRevision = revision.current;
      requestAnimationFrame(() => {
        if (revision.current === completedRevision) {
          document
            .getElementById("result-summary")
            ?.scrollIntoView({ block: "nearest" });
        }
      });
    } catch (failure) {
      if (operation.current === controller) {
        if (semanticWorker) releaseModel();
        setError(
          semanticWorker && failure instanceof Error
            ? failure.message
            : "Quick could not evaluate these inputs. Check your sources and try again.",
        );
      }
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setEvaluating(false);
        setActivity(null);
      }
    }
  }

  async function paste() {
    if (operation.current) return;
    const current = revision.current;
    try {
      const text = await navigator.clipboard.readText();
      if (current !== revision.current || operation.current) return;
      if (!text) {
        setNotice("Your clipboard contains no text.");
        return;
      }
      editAnswer(text);
      setNotice("Answer pasted.");
    } catch {
      if (current === revision.current)
        setNotice(
          "Clipboard access is blocked. Paste directly into the answer field.",
        );
    }
  }

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`${label} copied.`);
    } catch {
      setNotice(
        "Clipboard access is blocked. Select and copy the text directly.",
      );
    }
  }

  function download(snapshot: Report) {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            ...snapshot.result,
            durationMs: snapshot.duration,
            sources: snapshot.sources,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "pinocchio-report.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice("Report downloaded.");
  }

  function renderExamples(
    items: {
      id: string;
      title: string;
      description: string;
      expected: string;
    }[],
  ) {
    return items.map(({ id, title, description, expected }) => (
      <Popover.Close
        key={id}
        disabled={busy}
        aria-pressed={example === id}
        onClick={() => changeExample(id)}
      >
        <strong>{title}</strong>
        <small>{expected}</small>
        {description && <span>{description}</span>}
      </Popover.Close>
    ));
  }

  return (
    <main
      id="main"
      className="notebook-main"
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          void run();
        }
      }}
    >
      <section className="notebook-hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <h1 id="hero-title">Trust, but verify.</h1>
          <p className="hero-description">
            Check an AI answer against the sources you provide.
          </p>
        </div>
        <div className="mascot-stage">
          <Mascot state={mood} scale={noseScale(report?.result)} />
        </div>
      </section>

      <div className="notebook-toolbar">
        <div className="modes" role="group" aria-label="Evaluation modes">
          <button
            type="button"
            className={mode === "quick" ? "mode-current" : "mode-option"}
            disabled={!!progress}
            aria-pressed={mode === "quick"}
            onClick={() => changeMode("quick")}
          >
            <span aria-hidden="true">⚡</span> Quick <small>Local</small>
          </button>
          <button
            type="button"
            className={mode === "semantic" ? "mode-current" : "mode-option"}
            disabled={!!progress}
            aria-pressed={mode === "semantic"}
            onClick={() => changeMode("semantic")}
          >
            <span aria-hidden="true">🧠</span> Semantic{" "}
            <small>{modelReady ? "Ready" : "On device"}</small>
          </button>
          <span
            className="mode-upcoming"
            title="Advanced verification · Coming later"
          >
            <span aria-hidden="true">🔬</span> Deep <small>Soon</small>
          </span>
        </div>
        <Popover.Root>
          <Popover.Trigger className="example-library">
            📚 Example library
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner
              sideOffset={6}
              align="end"
              className="example-positioner"
            >
              <Popover.Popup
                className="example-list"
                aria-label="Example library"
              >
                <p className="example-caption">
                  Expected outcomes · Synthetic examples
                </p>
                {mode === "quick" ? (
                  renderExamples(
                    examples.map(({ id }) => ({
                      id,
                      title: exampleNames[id],
                      description: "",
                      expected:
                        id === "supported"
                          ? "✅ Supported"
                          : id === "unsupported"
                            ? "🔍 Unsupported"
                            : "🧐 Mixed",
                    })),
                  )
                ) : (
                  <Tabs.Root defaultValue={groups[0]}>
                    <Tabs.List
                      className="example-tabs"
                      aria-label="Example category"
                    >
                      {groups.map((group) => (
                        <Tabs.Tab key={group} value={group}>
                          {group.split(" · ")[0]}
                        </Tabs.Tab>
                      ))}
                    </Tabs.List>
                    {groups.map((group) => (
                      <Tabs.Panel key={group} value={group}>
                        {renderExamples(
                          libraryExamples.filter(
                            (item) => item.group === group,
                          ),
                        )}
                      </Tabs.Panel>
                    ))}
                  </Tabs.Root>
                )}
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      </div>

      {error && (
        <div className="workspace-error">
          <p role="alert">{error}</p>
          {mode === "semantic" && !modelReady && (
            <div className="semantic-error-actions">
              <button
                className="text-button"
                type="button"
                onClick={() => setConsent(true)}
              >
                Retry model setup
              </button>
              <button
                className="text-button"
                type="button"
                disabled={!canEvaluate}
                onClick={() => {
                  changeMode("quick");
                  void run("quick");
                }}
              >
                Run Quick instead
              </button>
            </div>
          )}
        </div>
      )}
      {consent && (
        <SemanticConsent
          onConfirm={() => void loadModel()}
          onCancel={() => setConsent(false)}
        />
      )}
      {mode === "semantic" && evaluating && (
        <div className="semantic-activity">
          <div>
            <p role="status">
              {activity?.type === "download"
                ? `Loading model · ${(activity.bytes / 1_000_000).toFixed(1)} / 95.9 MB`
                : activity?.type === "progress"
                  ? `Checked ${activity.checked} of ${activity.total} claims`
                  : activity?.type === "initialize"
                    ? "Preparing the local runtime…"
                    : "Preparing claims…"}
            </p>
            {activity?.type === "download" && (
              <progress
                aria-label="Model files loaded"
                max={modelBytes}
                value={activity.bytes}
              />
            )}
            {activity?.type === "progress" && activity.total > 0 && (
              <progress
                aria-label="Claims checked"
                max={activity.total}
                value={activity.checked}
              />
            )}
          </div>
          <button type="button" className="text-button" onClick={cancel}>
            Cancel Semantic
          </button>
        </div>
      )}
      {report && (
        <ResultSummary
          result={report.result}
          duration={report.duration}
          onDownload={() => download(report)}
        />
      )}
      <div className="notebook-spread">
        <SourcePanel
          notes={reference}
          length={referenceLength}
          documents={documents}
          view={preview}
          evidence={evidence}
          flashEvidence={flashEvidence}
          flashToken={flashToken}
          verdict={
            selected === null
              ? undefined
              : report?.result.claims[selected]?.verdict
          }
          busy={busy}
          progress={progress}
          onNotes={editReference}
          onView={setPreview}
          onRemove={removeDocument}
          onFiles={addFiles}
          onCancel={cancel}
        />
        <section
          className="notebook-page answer-panel"
          aria-labelledby="answer-title"
        >
          <div className="panel-title">
            <div>
              <h2 id="answer-title">AI answer</h2>
              <p>Paste the answer you want to check.</p>
            </div>
          </div>
          <div className="answer-tools">
            {report?.result.claims.length ? (
              <>
                <button
                  className="text-button notebook-tab"
                  aria-pressed={!showClaims}
                  onClick={() => setShowClaims(false)}
                >
                  Edit
                </button>
                <button
                  className="text-button notebook-tab"
                  aria-pressed={showClaims}
                  onClick={() => setShowClaims(true)}
                >
                  Claims
                </button>
              </>
            ) : null}
            <div className="answer-actions">
              <button
                type="button"
                className="text-button"
                aria-label="Paste answer"
                disabled={busy}
                onClick={paste}
              >
                Paste
              </button>
              <button
                type="button"
                className="icon-button"
                title="Copy answer"
                aria-label="Copy answer"
                disabled={!answer}
                onClick={() => copy(answer, "Answer")}
              >
                <Copy size={16} animateOnHover animateOnTap />
              </button>
              <button
                type="button"
                className="text-button"
                aria-label="Clear answer"
                disabled={busy || !answer}
                onClick={() => editAnswer("")}
              >
                Clear
              </button>
            </div>
          </div>
          {showClaims && report ? (
            <AnnotatedAnswer
              answer={report.answer}
              claims={report.result.claims}
              selected={selected}
              onSelect={(index) => {
                if (
                  filter !== "all" &&
                  report.result.claims[index].verdict !== filter
                )
                  setFilter("all");
                selectClaim(report.result, index);
              }}
            />
          ) : (
            <textarea
              aria-label="AI answer"
              className="text-sheet"
              readOnly={busy}
              value={answer}
              placeholder="Paste the answer you’d like Pinocchio to read…"
              onChange={(event) => editAnswer(event.target.value)}
              aria-describedby="answer-limit"
            />
          )}
          <div className="editor-footer">
            <span
              id="answer-limit"
              className={
                answer.length > INPUT_LIMITS.answer ? "over-limit" : ""
              }
            >
              {answer.length.toLocaleString("en-US")} / 5,000 chars
            </span>
            {showClaims && report && selected !== null && (
              <a href={`#claim-${report.result.claims[selected].start}`}>
                Inspect selected claim{" "}
                <ArrowRight size={13} aria-hidden="true" />
              </a>
            )}
          </div>
        </section>
      </div>
      <div className="run-row">
        <button
          type="button"
          className="text-button reset-button"
          onClick={reset}
        >
          <RotateCcw size={16} animateOnHover animateOnTap aria-hidden="true" />{" "}
          Reset
        </button>
        <div className="run-action">
          <kbd aria-hidden="true">Ctrl / ⌘ + Enter</kbd>
          <Button
            type="button"
            className="primary-button"
            disabled={busy || !canEvaluate}
            onClick={() => void run()}
          >
            {evaluating ? (
              <>
                <span className="activity-dot" aria-hidden="true" />{" "}
                {mode === "semantic" && !modelReady
                  ? "Loading model…"
                  : "Checking claims…"}
              </>
            ) : (
              <>
                {mode === "semantic" && !modelReady
                  ? "Set up Semantic"
                  : "Check claims"}{" "}
                <ArrowRight size={17} aria-hidden="true" />
              </>
            )}
          </Button>
        </div>
      </div>
      <div className="workspace-status" role="status">
        {notice ||
          (evaluating && mode === "quick"
            ? "Quick is checking the answer."
            : "")}
      </div>
      {report ? (
        <Findings
          result={report.result}
          documents={documents}
          selected={selected}
          active={evidence}
          filter={filter}
          onFilter={(next) => {
            setFilter(next);
            if (
              next !== "all" &&
              selected !== null &&
              report.result.claims[selected].verdict !== next
            )
              selectClaim(report.result, null);
          }}
          onClaim={(index) =>
            selectClaim(report.result, selected === index ? null : index)
          }
          onEvidence={inspectEvidence}
          onCopy={(text) => copy(text, "Evidence")}
        />
      ) : !canEvaluate && !busy ? (
        <div className="empty-notes">
          <p>
            {referenceLength > INPUT_LIMITS.reference ||
            answer.length > INPUT_LIMITS.answer
              ? "Shorten the text to fit the character limits."
              : "Add reference material and an answer to start checking claims."}
          </p>
        </div>
      ) : null}
      <footer className="notebook-footer">
        <p>
          {mode === "semantic"
            ? "🧠 Semantic checks meaning with a local model in your browser."
            : "⚡ Quick checks clear facts with fast, deterministic rules."}
        </p>
      </footer>
    </main>
  );
}
