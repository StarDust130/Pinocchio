"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  FlaskConical,
  SlidersHorizontal,
  Play,
  Database,
  Cpu,
  Trash2,
} from "lucide-react";
import { Download } from "@/components/animate-ui/icons/download";
import { categories } from "../../../datasets/benchmark-cases";
import { Button } from "@/components/ui/button";
import { Mascot } from "@/components/notebook/mascot";
import { SemanticConsent } from "@/components/notebook/semantic-consent";
import { cases, suites, type BenchmarkCase } from "@/benchmark/data";
import { deepBenchmarkEngine, deepBudget } from "@/benchmark/deep";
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
import {
  usePreference,
  clearSession,
  restoreReport,
  saveReport,
  storageWarning,
} from "./session";
import { isReport } from "@/benchmark/insights";
import { BenchmarkResults } from "./results";

type Budget = ReturnType<typeof deepBudget>;
type Quota = {
  sample: number;
  full: number;
  gateway: number;
  cloudflare: number;
};
type Selection = {
  cases: BenchmarkCase[];
  mode: string;
  track: Track;
  budget?: Budget;
  quota?: Quota;
  resume?: BenchmarkReport;
};
const published = {
  reliability: {
    label: "Published · V1 reliability diagnostic",
    url: "/benchmark-held-out-all-r3.json",
  },
  comparison: {
    label: "Published · V1 diagnostic refresh",
    url: "/benchmark-held-out-all-r2.json",
  },
  historical: {
    label: "Published · V1 historical comparison",
    url: "/benchmark-held-out-all.json",
  },
  baseline: {
    label: "Published · V1 baseline",
    url: "/benchmark-wooden-notebook-v1.json",
  },
  sample: { label: "Deep · 3-case sample", url: "/benchmark-deep-sample.json" },
};
const subscribe = () => () => {};
const loopback = () => ["localhost", "127.0.0.1"].includes(location.hostname);
const usesCloud = (mode: string) => mode === "deep" || mode === "all";

export function BenchmarkLab() {
  const [epoch, reset] = useState(0);
  return (
    <Lab
      key={epoch}
      clear={() => {
        clearSession();
        reset(epoch + 1);
      }}
    />
  );
}

function Lab({ clear }: { clear: () => void }) {
  const local = useSyncExternalStore(subscribe, loopback, () => false);
  const [publication, setPublication] = usePreference<keyof typeof published>(
    "publication",
    "reliability",
    Object.keys(published),
  );
  const [suite, setSuite] = usePreference<string>("suite", "held-out", [
    ...suites,
    "all",
  ]);
  const [mode, setMode] = usePreference<string>("mode", "quick", [
    "quick",
    "semantic",
    "both",
  ]);
  const [track, setTrack] = usePreference<Track>("track", "end-to-end", [
    "atomic",
    "end-to-end",
  ]);
  const [viewTrack, setViewTrack] = usePreference<Track>(
    "viewTrack",
    "end-to-end",
    ["atomic", "end-to-end"],
  );
  const [archive, setArchive] = useState<
    Partial<Record<keyof typeof published, BenchmarkReport>>
  >({});
  const saved = archive[publication];
  const [live, setLive] = useState<BenchmarkReport>();
  const [origin, setOrigin] = usePreference<"saved" | "live">(
    "origin",
    "saved",
    ["saved", "live"],
  );
  const [storageError, setStorageError] = useState(false);
  const [scope, setScope] = usePreference<string>("scope", "full", [
    "sample",
    "full",
  ]);
  const [selection, setSelection] = useState<Selection>();
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!selection) return;
    const start = performance.now();
    const timer = setInterval(
      () => setSeconds(Math.floor((performance.now() - start) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [selection]);
  const [gatewayCap, setGatewayCap] = usePreference<string>("gateway", "");
  const [cloudflareCap, setCloudflareCap] = usePreference<string>(
    "cloudflare",
    "",
  );
  const [workers, setWorkers] = usePreference<string>("workers", "2", [
    "1",
    "2",
  ]);
  const [cap, setCap] = usePreference<string>("cap", "");
  const [activeId, setActiveId] = useState<string>();
  const [pending, setPending] = useState<Selection>();
  const [progress, setProgress] = useState<Progress>();
  const [activity, setActivity] = useState<SemanticActivity>();
  const [error, setError] = useState("");
  const [savedError, setSavedError] = useState("");
  const [caseId, setCaseId] = usePreference<string>("caseId", "", [
    "",
    ...cases.map((c) => c.id),
  ]);
  const [category, setCategory] = usePreference<string>("category", "", [
    "",
    ...Object.keys(categories),
  ]);
  const controller = useRef<AbortController | null>(null);
  const selected = cases.filter(
    (item) => suite === "all" || item.suite === suite,
  );
  const matching = selected.filter(
    (item) =>
      (!caseId || item.id === caseId) &&
      (!category || item.categories.some((tag) => tag === category)),
  );
  const runnable = scope === "sample" ? matching.slice(0, 3) : matching;
  const report = origin === "saved" || !live ? saved : live;
  const running = !!selection && !!activeId && activeId === live?.runId;
  const usage = running
    ? live?.runs.find((r) => r.engine === "deep")?.metrics.deep
    : undefined;
  const custom =
    scope === "sample" ||
    track === "atomic" ||
    category ||
    caseId ||
    (usesCloud(mode) &&
      (workers !== "2" || cap || gatewayCap || cloudflareCap));
  useEffect(() => {
    const warn = () => setStorageError(true);
    window.addEventListener("lab-storage-error", warn);
    let active = true;
    void restoreReport().then((previous) => {
      if (active && previous) setLive(previous);
    });
    return () => {
      active = false;
      window.removeEventListener("lab-storage-error", warn);
    };
  }, []);

  useEffect(() => {
    const request = new AbortController();
    void fetch(published[publication].url, { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const value: BenchmarkReport = await response.json();
        if (
          !isReport(value) ||
          ((publication === "baseline" || publication === "sample") &&
            value.status !== "completed")
        )
          throw new Error();
        if (!request.signal.aborted)
          setArchive((current) => ({ ...current, [publication]: value }));
      })
      .catch(() => {
        if (!request.signal.aborted)
          setSavedError(
            "The saved baseline couldn’t be loaded. You can still start a local run.",
          );
      });
    return () => {
      request.abort();
    };
  }, [publication]);
  useEffect(() => {
    return () => {
      controller.current?.abort();
      controller.current = null;
    };
  }, []);

  async function execute(config: Selection, cacheOnly: boolean) {
    if (controller.current) return;
    if (usesCloud(config.mode) && !loopback()) return;
    const request = new AbortController();
    controller.current = request;
    setSelection(config);
    setActiveId(undefined);
    setPending(undefined);
    setSeconds(0);
    setProgress(undefined);
    setActivity(undefined);
    setError("");
    const adapters: Engine[] = [];
    if (["quick", "both", "all"].includes(config.mode))
      adapters.push({ id: "quick", check: (input) => evaluate(input).claims });
    if (["semantic", "both", "all"].includes(config.mode)) {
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
      if (usesCloud(config.mode)) {
        const { DeepSession } = await import("@/deep/client");
        adapters.push(
          deepBenchmarkEngine(
            new DeepSession(),
            "Browser + Gateway",
            config.budget,
          ),
        );
      }
      let streaming = false;
      const result = await runBenchmark({
        cases: config.cases,
        engines: adapters,
        tracks: [config.track],
        signal: request.signal,
        resume: config.resume,
        checkpoint: (partial) => {
          if (controller.current !== request) return;
          saveReport(partial);
          setActiveId(partial.runId);
          setLive(partial);
          if (!streaming) {
            setOrigin("live");
            setViewTrack(config.track);
            streaming = true;
          }
        },
        progress: (value) => {
          if (controller.current === request) setProgress(value);
        },
        yieldControl: () => new Promise((resolve) => setTimeout(resolve, 0)),
        environment: {
          engineVersion:
            process.env.NEXT_PUBLIC_ENGINE_VERSION ?? "unavailable",
          runtime:
            config.mode === "quick"
              ? "Browser · JavaScript"
              : config.mode === "deep"
                ? "Browser · worker + AI Gateway"
                : config.mode === "all"
                  ? "Browser · JavaScript + ONNX WASM + AI Gateway"
                  : "Browser · JavaScript + ONNX WASM",
          hardware: `${navigator.hardwareConcurrency || "Unknown"} reported logical cores · ${navigator.userAgent}`,
        },
      });
      if (controller.current !== request) return;
      saveReport(result);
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

  async function start(resume?: BenchmarkReport) {
    if (controller.current || pending) return;
    const config: Selection = resume
      ? {
          resume,
          cases: resume.dataset.caseIds.flatMap((id) =>
            cases.filter((c) => c.id === id),
          ),
          mode:
            resume.runs.length === 3
              ? "all"
              : resume.runs.length === 2
                ? "both"
                : resume.runs[0].engine,
          track: resume.runs[0].track,
        }
      : { cases: runnable, mode, track };
    if (!config.cases.length) return;
    if (usesCloud(config.mode) && !loopback()) return;
    if (config.mode === "quick") {
      void execute(config, false);
      return;
    }
    const request = new AbortController();
    controller.current = request;
    setSelection(config);
    setProgress(undefined);
    setSeconds(0);
    setError("");
    if (usesCloud(config.mode)) {
      try {
        const defaults = deepBudget(config.cases, [config.track]);
        const previous = resume?.policies?.deep;
        const budget = deepBudget(config.cases, [config.track], {
          concurrency: Number(previous?.concurrency ?? workers) as 1 | 2,
          gateway: Number(
            previous?.gateway ??
              (gatewayCap
                ? Math.min(defaults.gateway, Number(gatewayCap))
                : defaults.gateway),
          ),
          cloudflare: Number(
            previous?.cloudflare ??
              (cloudflareCap
                ? Math.min(defaults.cloudflare, Number(cloudflareCap))
                : defaults.cloudflare),
          ),
          maxUsd:
            previous?.maxUsd !== undefined
              ? Number(previous.maxUsd)
              : cap
                ? Number(cap)
                : undefined,
        });
        const response = await fetch("/api/deep", {
          cache: "no-store",
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]),
        });
        const status = await response.json();
        if (!response.ok || !status.available)
          throw new Error(
            "Deep requires an enabled local development server and Gateway credentials.",
          );
        if (!status.quota)
          throw new Error("The local quota ledger is unavailable.");
        const quota: Quota = status.quota;
        if (
          !resume?.runs.find((r) => r.engine === "deep")?.setupMs &&
          !(budget.sample ? quota.sample : quota.full)
        )
          throw new Error(
            "No starts left for this run size. Daily allowances reset at midnight UTC.",
          );
        if (!quota.gateway || (budget.cloudflare && !quota.cloudflare))
          throw new Error(
            "Provider allowance exhausted. Check the local server and daily quota.",
          );
        if (controller.current === request && !request.signal.aborted)
          setPending({ ...config, budget, quota });
      } catch (e) {
        if (controller.current === request && !request.signal.aborted)
          setError(
            e instanceof Error
              ? e.message
              : "Could not check Deep availability.",
          );
      } finally {
        if (controller.current === request) {
          controller.current = null;
          setSelection(undefined);
        }
      }
      return;
    }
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
            <FlaskConical size={15} /> Benchmark Lab
          </p>
          <h1>
            Who checks the{" "}
            <em>
              checker<span>?</span>
            </em>
          </h1>
          <p>
            Compare verdicts against labeled claims.{" "}
            <Link href="/docs#benchmark" className="lab-link">
              How it works <ArrowUpRight size={14} />
            </Link>
          </p>
        </div>
        <div className="lab-sketch" aria-hidden="true">
          <svg
            viewBox="0 0 310 156"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          >
            <path
              strokeDasharray="3 6"
              d="M8 107Q41 45 80 74C131 112 67 130 82 85Q96 41 135 53M206 89Q282 103 289 43"
            />
            <g stroke="var(--conflict)" strokeWidth="2.6">
              <path d="m42 43 14 12m0-15L43 57M258 106l7 6 12-17" />
            </g>
            <path
              stroke="var(--match)"
              strokeWidth="2.5"
              d="m104 27 5 6 13-18m117 33 3-10 4 9 9 3-9 3-3 10-4-10-8-2z"
            />
            <path d="M113 146q63-5 116 0m-98 4 77-1" />
          </svg>
          <Mascot state="thinking" scale={0.34} />
        </div>
      </header>

      <section className="lab-controls" aria-labelledby="lab-run">
        <h2 id="lab-run" className="sr-only">
          Run settings
        </h2>
        <div className="lab-fields lab-run-fields">
          <label>
            <span>
              <Database size={14} />
              Dataset
            </span>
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
            <span>
              <Cpu size={14} />
              Engine
            </span>
            <LabSelect
              label="Engine"
              value={mode}
              disabled={!!selection}
              onChange={(value) => setMode(value)}
            >
              <option value="quick">⚡ Quick</option>
              <option value="semantic">🧠 Semantic</option>
              <option value="deep" disabled>🔬 Deep · Coming soon</option>
              <option value="both">🏠 All Local · Quick + Semantic</option>
            </LabSelect>
          </label>
          <Popover.Root>
            <Popover.Trigger
              className="outline-button lab-advanced"
              disabled={!!selection}
              aria-label="Advanced run settings"
              title="Advanced run settings"
            >
              <SlidersHorizontal size={16} /> Advanced
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner sideOffset={8} align="end">
                <Popover.Popup className="lab-popover">
                  <p className="lab-note">
                    Run settings · {runnable.length} scenarios
                  </p>
                  <div className="lab-fields">
                    <label>
                      Run size
                      <LabSelect
                        label="Run size"
                        value={scope}
                        onChange={setScope}
                      >
                        <option value="full">Full selection</option>
                        <option value="sample">Sample · first 3 matches</option>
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
                    {usesCloud(mode) && (
                      <>
                        <label>
                          Concurrent checks
                          <LabSelect
                            label="Concurrent checks"
                            value={workers}
                            onChange={setWorkers}
                          >
                            <option value="1">1</option>
                            <option value="2">2</option>
                          </LabSelect>
                        </label>
                        <label>
                          Gateway attempts
                          <input
                            className="lab-search"
                            type="number"
                            min="1"
                            max="48"
                            value={gatewayCap}
                            placeholder="Automatic"
                            onChange={(e) => setGatewayCap(e.target.value)}
                          />
                        </label>
                        <label>
                          Cloudflare attempts
                          <input
                            className="lab-search"
                            type="number"
                            min="0"
                            max="112"
                            value={cloudflareCap}
                            placeholder="Automatic"
                            onChange={(e) => setCloudflareCap(e.target.value)}
                          />
                        </label>
                        <label>
                          Estimated reserve limit (USD)
                          <input
                            className="lab-search"
                            type="number"
                            min="0.02"
                            max="2.08"
                            step="0.01"
                            value={cap}
                            placeholder="Automatic"
                            onChange={(e) => setCap(e.target.value)}
                          />
                        </label>
                      </>
                    )}
                  </div>
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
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
              disabled={
                (!saved && !savedError && !live) ||
                !runnable.length ||
                (!local && usesCloud(mode))
              }
              onClick={() => void start()}
            >
              <Play size={15} fill="currentColor" /> Run benchmark
            </Button>
          )}
        </div>
        {custom && (
          <p className="lab-scope">
            {scope === "sample" ? "Sample" : "Selection"} · {runnable.length}{" "}
            scenarios ·{" "}
            {track === "atomic" ? "Standalone claims" : "End-to-end"}{" "}
            <button
              onClick={() => {
                setTrack("end-to-end");
                setCategory("");
                setCaseId("");
                setScope("full");
                setWorkers("2");
                setCap("");
                setGatewayCap("");
                setCloudflareCap("");
              }}
              disabled={!!selection}
            >
              Reset
            </button>
          </p>
        )}
        {storageError && <p role="alert">{storageWarning}</p>}
        {selection && (
          <div className="lab-progress">
            <p role="status">
              {seconds}s · {selection.track} ·
              {progress
                ? progress.phase === "setup"
                  ? activity?.type === "download"
                    ? `🧠 Loading model · ${(activity.bytes / 1e6).toFixed(1)} / ${(modelBytes / 1e6).toFixed(1)} MB`
                    : progress.engine === "deep"
                      ? "Authorizing local Deep run…"
                      : "🧠 Preparing the local Semantic model…"
                  : `${engineName(progress.engine)} · ${progress.title} · ${progress.completed} of ${progress.total} engine-case checks finished`
                : "Preparing benchmark…"}
              {progress?.track === "atomic" && (
                <>
                  {" "}
                  · {progress.claimsCompleted}/{progress.claimsTotal} claims
                </>
              )}
              {selection.budget && (
                <>
                  {" "}
                  · Gateway {progress?.gatewayRequests ?? 0}/
                  {selection.budget.gateway} · Cloudflare{" "}
                  {progress?.cloudflareRequests ?? 0}/
                  {selection.budget.cloudflare}
                </>
              )}
            </p>
            {selection.budget && usage && (
              <p>
                Reported cost so far · ${usage.knownCostUsd.toFixed(7)} plus any
                unreported usage
              </p>
            )}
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
            <h2 id="lab-results">
              {report && report.runs.length === 1
                ? "Engine results"
                : "Engine comparison"}
            </h2>
            {(!live || origin === "saved") && (
              <select
                disabled={!saved && !savedError}
                className="lab-published"
                aria-label="Published report"
                value={publication}
                onChange={(e) => {
                  setSavedError("");
                  setPublication(e.target.value as keyof typeof published);
                  setViewTrack("end-to-end");
                }}
              >
                {Object.entries(published).map(([id, item]) => (
                  <option key={id} value={id}>
                    {item.label}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="lab-report-actions">
            {live && (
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
                  Published
                </button>
                <button
                  type="button"
                  disabled={!live}
                  aria-pressed={origin === "live"}
                  onClick={() => setOrigin("live")}
                >
                  Session
                </button>
              </div>
            )}
            {live && (
              <button
                className="text-button"
                aria-label="Clear results"
                title="Clear results"
                disabled={!!selection}
                onClick={clear}
              >
                <Trash2 size={16} />
              </button>
            )}
            <button
              type="button"
              className="text-button"
              disabled={!report}
              aria-label="Export JSON"
              title="Export JSON"
              onClick={exportReport}
            >
              <Download size={15} animateOnHover aria-hidden="true" />{" "}
              <span>Export JSON</span>
            </button>
          </div>
        </div>
        {origin === "live" &&
          live &&
          !selection &&
          live.status !== "completed" &&
          live.schemaVersion === 2 && (
            <div className="lab-resume">
              <button
                className="outline-button"
                onClick={() => void start(live)}
              >
                Resume run
              </button>
              {live.pauseUntil && (
                <span>
                  Retry after {new Date(live.pauseUntil).toLocaleString()}
                </span>
              )}
            </div>
          )}
        {report ? (
          <BenchmarkResults
            report={report}
            track={viewTrack}
            onTrack={setViewTrack}
            running={running && report === live}
            origin={report === saved ? "saved" : "live"}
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
      {pending &&
        usesCloud(pending.mode) &&
        pending.budget &&
        pending.quota && (
          <Dialog.Root
            open
            onOpenChange={(open) => {
              if (!open) setPending(undefined);
            }}
          >
            <Dialog.Portal>
              <Dialog.Backdrop className="semantic-backdrop" />
              <Dialog.Popup className="semantic-dialog">
                <Dialog.Title>
                  {pending.resume
                    ? "Resume Deep?"
                    : pending.budget.sample
                      ? "Run a Deep sample?"
                      : "Run Deep benchmark?"}
                </Dialog.Title>
                <Dialog.Description>
                  Local development only · {pending.cases.length} scenarios ·{" "}
                  {pending.budget.checks} checks. Gemini receives answers and
                  source text via AI Gateway. Indexed runs also send text to
                  Cloudflare.
                </Dialog.Description>
                <p>
                  Run limits including retries · {pending.budget.gateway}{" "}
                  Gateway and {pending.budget.cloudflare} Cloudflare requests.
                  Estimated reserve ${pending.budget.maxUsd.toFixed(2)}. Actual
                  charges can differ.
                </p>
                <p>
                  Remaining · {pending.quota.full} full starts,{" "}
                  {pending.quota.sample} samples, {pending.quota.gateway}{" "}
                  Gateway and {pending.quota.cloudflare} Cloudflare attempts.
                  Daily limits reset at midnight UTC. Process limits also apply.
                </p>
                {pending.mode === "all" && (
                  <p>
                    Includes Quick and Semantic. Semantic may download about 123
                    MB of model files to this browser.
                  </p>
                )}
                <details>
                  <summary>Planning limits</summary>
                  <p>
                    Up to {pending.budget.inputTokenAllowance.toLocaleString()}{" "}
                    input and{" "}
                    {pending.budget.outputTokenAllowance.toLocaleString()}{" "}
                    output tokens reserved for estimation.{" "}
                    {pending.budget.concurrency} concurrent checks before
                    throttling. The server counts attempts, including retries.
                  </p>
                </details>
                {pending.resume && (
                  <p>
                    Resume uses the original allowance and skips completed work.
                  </p>
                )}
                <div className="semantic-dialog-actions">
                  <Dialog.Close className="text-button">Cancel</Dialog.Close>
                  <Button
                    type="button"
                    className="primary-button"
                    onClick={() => void execute(pending, false)}
                  >
                    Agree &amp; run
                  </Button>
                </div>
              </Dialog.Popup>
            </Dialog.Portal>
          </Dialog.Root>
        )}
      {pending && !usesCloud(pending.mode) && (
        <SemanticConsent
          onConfirm={() => void execute(pending, false)}
          onCancel={() => setPending(undefined)}
        />
      )}
    </main>
  );
}
