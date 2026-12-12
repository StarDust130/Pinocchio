"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, FlaskConical, SlidersHorizontal } from "lucide-react";
import { Download } from "@/components/animate-ui/icons/download";
import { categories } from "../../../datasets/benchmark-cases";
import { Button } from "@/components/ui/button";
import { Mascot } from "@/components/notebook/mascot";
import { SemanticConsent } from "@/components/notebook/semantic-consent";
import { cases, suites, type BenchmarkCase } from "@/benchmark/data";
import { deepBenchmarkEngine, deepBenchmarkOperations } from "@/benchmark/deep";
import { engineName } from "@/benchmark/presentation";
import {
  runBenchmark,
  type BenchmarkReport,
  type Engine,
  type Progress,
  type Track,
} from "@/benchmark/runner";
import { evaluate } from "@/engine";
import {
  hasCachedSemanticModel,
  modelBytes,
  semanticModel,
} from "@/engine/semantic-model";
import {
  createSemanticWorker,
  semanticRequest,
  type SemanticActivity,
} from "@/lib/semantic-client";
import { Popover } from "@base-ui/react/popover";
import { Dialog } from "@base-ui/react/dialog";
import { LabSelect } from "./select";
import { BenchmarkResults } from "./results";

type Selection = { cases: BenchmarkCase[]; mode: string; track: Track; deepOperations?: number };
const baselineUrl = "/benchmark-wooden-notebook-v1.json";

export function BenchmarkLab() {
  const [suite, setSuite] = useState("held-out");
  const [mode, setMode] = useState("quick");
  const [track, setTrack] = useState<Track>("end-to-end");
  const [viewTrack, setViewTrack] = useState<Track>("end-to-end");
  const [saved, setSaved] = useState<BenchmarkReport>();
  const [live, setLive] = useState<BenchmarkReport>();
  const [origin, setOrigin] = useState<"saved" | "live">("saved");
  const [selection, setSelection] = useState<Selection>();
  const [pending, setPending] = useState<Selection>();
  const [progress, setProgress] = useState<Progress>();
  const [activity, setActivity] = useState<SemanticActivity>();
  const [error, setError] = useState("");
  const [savedError, setSavedError] = useState("");
  const [caseId, setCaseId] = useState("");
  const [category, setCategory] = useState("");
  const controller = useRef<AbortController | null>(null);
  const selected = cases.filter(
    (item) => suite === "all" || item.suite === suite,
  );
  const runnable = selected.filter(
    (item) =>
      (!caseId || item.id === caseId) &&
      (!category || item.categories.some((tag) => tag === category)),
  );
  const report = origin === "saved" ? saved : live;

  useEffect(() => {
    const request = new AbortController();
    void fetch(baselineUrl, { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const value: BenchmarkReport = await response.json();
        if (
          value.schemaVersion !== 1 ||
          value.status !== "completed" ||
          !Array.isArray(value.runs)
        )
          throw new Error();
        if (!request.signal.aborted) setSaved(value);
      })
      .catch(() => {
        if (!request.signal.aborted)
          setSavedError(
            "The saved baseline couldn’t be loaded. You can still start a local run.",
          );
      });
    return () => {
      request.abort();
      controller.current?.abort();
      controller.current = null;
    };
  }, []);

  async function execute(config: Selection, cacheOnly: boolean) {
    if (controller.current) return;
    const request = new AbortController();
    controller.current = request;
    setSelection(config);
    setPending(undefined);
    setProgress(undefined);
    setActivity(undefined);
    setError("");
    const adapters: Engine[] = [];
    if (config.mode === "quick" || config.mode === "both")
      adapters.push({ id: "quick", check: (input) => evaluate(input).claims });
    if (config.mode === "semantic" || config.mode === "both") {
      let worker: Worker | undefined;
      const activityUpdate = (value: SemanticActivity) => {
        if (!request.signal.aborted) setActivity(value);
      };
      adapters.push({
        id: "semantic",
        model: semanticModel,
        async setup(signal) {
          worker = createSemanticWorker();
          await semanticRequest(
            worker,
            { type: "load", cacheOnly },
            signal,
            activityUpdate,
          );
        },
        async check(input, signal) {
          if (!worker)
            throw new Error(
              "The Semantic worker stopped. Retry to start a fresh worker.",
            );
          try {
            const result = await semanticRequest(
              worker,
              { type: "evaluate", input },
              signal,
              activityUpdate,
            );
            if (!result)
              throw new Error("The Semantic worker returned no result.");
            return result.claims;
          } catch (failure) {
            worker.terminate();
            worker = undefined;
            throw failure;
          }
        },
        close() {
          worker?.terminate();
        },
      });
    }
    try {
      if (config.mode === "deep") {
        const response = await fetch("/api/deep", { signal: request.signal, cache: "no-store" });
        if (!response.ok || !(await response.json()).available)
          throw new Error("Deep benchmarks require an enabled, loopback development server.");
        const { DeepSession } = await import("@/deep/client");
        adapters.push(deepBenchmarkEngine(new DeepSession(), "Browser + Gateway"));
      }
      const result = await runBenchmark({
        cases: config.cases,
        engines: adapters,
        tracks: [config.track],
        signal: request.signal,
        progress: setProgress,
        yieldControl: () => new Promise((resolve) => setTimeout(resolve, 0)),
        environment: {
          engineVersion:
            process.env.NEXT_PUBLIC_ENGINE_VERSION ?? "unavailable",
          runtime:
            config.mode === "quick"
              ? "Browser · JavaScript"
              : config.mode === "deep" ? "Browser · worker + AI Gateway" : "Browser · JavaScript + ONNX WASM",
          hardware: `${navigator.hardwareConcurrency || "Unknown"} reported logical cores · ${navigator.userAgent}`,
        },
      });
      if (controller.current !== request) return;
      setLive(result);
      setViewTrack(config.track);
      setOrigin("live");
      if (
        cacheOnly &&
        result.status === "failed" &&
        result.runs.some(
          (run) => run.engine === "semantic" && run.setupMs === null,
        )
      ) {
        setError(
          "The cached model could not start. Try downloading the local model again.",
        );
        setPending(config);
      }
    } catch (failure) {
      if (controller.current === request)
        setError(
          failure instanceof Error
            ? failure.message
            : "The benchmark could not run.",
        );
    } finally {
      if (controller.current === request) {
        controller.current = null;
        setSelection(undefined);
      }
    }
  }

  async function start() {
    if (controller.current || !runnable.length) return;
    const config = { cases: runnable, mode, track };
    if (mode === "quick") {
      void execute(config, false);
      return;
    }
    if (mode === "deep") {
      try {
        setPending({ ...config, deepOperations: deepBenchmarkOperations(config.cases, [config.track]) });
        setError("");
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "This Deep sample exceeds the run limit.");
      }
      return;
    }
    const request = new AbortController();
    controller.current = request;
    setSelection(config);
    setError("");
    const cached = await hasCachedSemanticModel();
    if (controller.current !== request) return;
    controller.current = null;
    setSelection(undefined);
    if (request.signal.aborted) return;
    if (cached) void execute(config, true);
    else setPending(config);
  }

  function exportReport() {
    if (!report) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `pinocchio-${report.dataset.version}-${origin}-${report.status}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <main id="main" className="notebook-main benchmark-page">
      <header className="lab-hero">
        <div>
          <p className="kicker">
            <FlaskConical size={13} aria-hidden="true" /> Pinocchio / Benchmark
            Lab
          </p>
          <h1>
            Who checks the checker<span>?</span>
          </h1>
          <p>
            Compare our evaluation engines. See where they succeed and where
            they fail.
          </p>
          <Link href="/docs#benchmark" className="lab-link">
            How results are calculated{" "}
            <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </div>
        <Mascot state="thinking" scale={0.34} />
      </header>

      <section className="lab-controls" aria-labelledby="lab-run">
        <h2 id="lab-run" className="sr-only">
          Run settings
        </h2>
        <div className="lab-fields lab-run-fields">
          <label>
            Dataset
            <LabSelect
              label="Dataset"
              value={suite}
              disabled={!!selection}
              onChange={(value) => {
                setSuite(value);
                setCaseId("");
                setCategory("");
              }}
            >
              {suites.map((value) => (
                <option key={value} value={value}>
                  {value === "held-out"
                    ? "Held-out"
                    : value === "development"
                      ? "Development"
                      : "Validation"}
                </option>
              ))}
              <option value="all">All datasets</option>
            </LabSelect>
          </label>
          <label>
            Engine
            <LabSelect
              label="Engine"
              value={mode}
              disabled={!!selection}
              onChange={(value) => setMode(value)}
            >
              <option value="quick">⚡ Quick</option>
              <option value="semantic">🧠 Semantic</option>
              <option value="deep">🔬 Deep (local cloud)</option>
              <option value="both">Quick + Semantic</option>
            </LabSelect>
          </label>
          <label>
            Evaluation track
            <LabSelect
              label="Evaluation track"
              value={track}
              disabled={!!selection}
              onChange={(value) => setTrack(value as Track)}
            >
              <option value="end-to-end">End-to-end answer</option>
              <option value="atomic">Standalone claims</option>
            </LabSelect>
          </label>
          {selection ? (
            <Button
              type="button"
              className="outline-button"
              onClick={() => controller.current?.abort()}
            >
              Cancel run
            </Button>
          ) : (
            <Button
              type="button"
              className="primary-button"
              disabled={!runnable.length}
              onClick={() => void start()}
            >
              Run benchmark
            </Button>
          )}
          <Popover.Root>
            <Popover.Trigger
              className="outline-button lab-advanced"
              disabled={!!selection}
              aria-label="Advanced run settings"
              title="Advanced run settings"
            >
              <SlidersHorizontal size={17} />
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner sideOffset={8} align="end">
                <Popover.Popup className="lab-popover">
                  <p className="lab-note">
                    Run a subset · {runnable.length} scenarios
                  </p>
                  <div className="lab-fields">
                    <label>
                      Run category
                      <LabSelect
                        label="Run category"
                        value={category}
                        disabled={!!selection}
                        onChange={(value) => {
                          setCategory(value);
                          setCaseId("");
                        }}
                      >
                        <option value="">All categories</option>
                        {[
                          ...new Set(
                            selected.flatMap((item) => item.categories),
                          ),
                        ]
                          .sort()
                          .map((tag) => (
                            <option key={tag} value={tag}>
                              {categories[tag]}
                            </option>
                          ))}
                      </LabSelect>
                    </label>
                    <label>
                      Run scenario
                      <LabSelect
                        label="Run scenario"
                        value={caseId}
                        disabled={!!selection}
                        onChange={(value) => setCaseId(value)}
                      >
                        <option value="">All matching scenarios</option>
                        {selected
                          .filter(
                            (item) =>
                              !category ||
                              item.categories.some((tag) => tag === category),
                          )
                          .map(({ id, title }) => (
                            <option key={id} value={id}>
                              {title}
                            </option>
                          ))}
                      </LabSelect>
                    </label>
                  </div>
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
        </div>
        {selection && (
          <div className="lab-progress">
            <p role="status">
              {progress
                ? progress.phase === "setup"
                  ? activity?.type === "download"
                    ? `🧠 Loading model · ${(activity.bytes / 1e6).toFixed(1)} / ${(modelBytes / 1e6).toFixed(1)} MB`
                    : "🧠 Preparing the local Semantic model…"
                  : `${engineName(progress.engine)} · ${progress.title} · ${progress.completed} of ${progress.total} engine-case checks finished`
                : "Preparing benchmark…"}
            </p>
            {progress &&
              (progress.phase === "setup" && activity?.type === "download" ? (
                <progress
                  aria-label="Model download"
                  value={activity.bytes}
                  max={modelBytes}
                />
              ) : (
                <progress
                  aria-label="Benchmark progress"
                  value={progress.completed}
                  max={progress.total || 1}
                />
              ))}
          </div>
        )}
        {error && (
          <p role="alert" className="lab-note">
            {error}
          </p>
        )}
      </section>

      <section className="lab-reports" aria-labelledby="lab-results">
        <div className="lab-section-heading lab-report-heading">
          <div>
            <p className="lab-label">Run report</p>
            <h2 id="lab-results">Engine comparison</h2>
          </div>
          <div className="lab-report-actions">
            <div
              className="lab-segment"
              role="group"
              aria-label="Report origin"
            >
              <button
                type="button"
                aria-pressed={origin === "saved"}
                onClick={() => setOrigin("saved")}
              >
                Saved baseline
              </button>
              <button
                type="button"
                disabled={!live}
                aria-pressed={origin === "live"}
                onClick={() => setOrigin("live")}
              >
                Local run
              </button>
            </div>
            <button
              type="button"
              className="text-button"
              disabled={!report}
              onClick={exportReport}
            >
              <Download size={15} animateOnHover aria-hidden="true" /> Export
              JSON
            </button>
          </div>
        </div>
        {report ? (
          <BenchmarkResults
            report={report}
            track={viewTrack}
            onTrack={setViewTrack}
            origin={origin}
          />
        ) : (
          <div>
            <p role="status" className="lab-note">
              {savedError || "Loading the saved benchmark…"}
            </p>
            {!savedError && (
              <div className="lab-skeleton" aria-hidden="true">
                <span />
                <span />
              </div>
            )}
          </div>
        )}
      </section>
      {pending?.mode === "deep" && (
        <Dialog.Root open onOpenChange={(open) => { if (!open) setPending(undefined); }}>
          <Dialog.Portal>
            <Dialog.Backdrop className="semantic-backdrop" />
            <Dialog.Popup className="semantic-dialog">
              <Dialog.Title>Run a Deep sample?</Dialog.Title>
              <Dialog.Description>
                This sends the selected benchmark answers and document text to AI Gateway.
                This run allows up to {pending.deepOperations} cloud operations and can use credits.
              </Dialog.Description>
              <div className="semantic-dialog-actions">
                <Dialog.Close className="text-button">Cancel</Dialog.Close>
                <Button type="button" className="primary-button" onClick={() => void execute(pending, false)}>
                  Agree &amp; run
                </Button>
              </div>
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
      )}
      {pending && pending.mode !== "deep" && (
        <SemanticConsent
          onConfirm={() => void execute(pending, false)}
          onCancel={() => setPending(undefined)}
        />
      )}
    </main>
  );
}
