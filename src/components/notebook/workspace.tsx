"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { NotebookHeading } from "./notebook-heading";
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  MessageSquareText,
  ClipboardPaste,
  Copy,
  Eraser,
  ScanSearch,
  type LucideIcon,
} from "lucide-react";
import { Tooltip } from "@base-ui/react/tooltip";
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
import { DEEP_LIMITS, DEEP_STORAGE_PREFERENCE as deepPersistencePreference } from "@/deep/contracts";
import { recordHostedEvaluation } from "@/deep/hosted-limit";
import { deepExamples, type Challenge } from "@/deep/examples";
import type { DeepSession, DeepStage } from "@/deep/client";
import { fullReferenceFits } from "@/deep/judge";
import {
  createSemanticWorker,
  semanticRequest,
  type SemanticActivity,
} from "@/lib/semantic-client";
import examples from "../../../datasets/examples.json";
import semanticExamples from "../../../datasets/semantic-examples.json";
import {
  AnnotatedAnswer,
  Findings,
  ResultSummary,
  type VerdictFilter,
} from "./findings";
import { Investigator, Mascot, mascotState, noseScale } from "./mascot";
import { claimExcerpts, evidenceKind, orderClaims } from "./result-view";
import { SemanticConsent } from "./semantic-consent";
import { DeepConsent, DeepLimitDialog, DeepSettings } from "./deep-consent";
import type { ExpectedOutcome } from "./example-outcomes";
import { ExampleLibrary, selectedExampleTitle } from "./example-library";
import { SourcePanel, type SourceAddress } from "./source-panel";

const initial = examples.find(({ id }) => id === "mixed") ?? examples[0];
type ActiveMode = EvaluationResult["mode"];
const evaluationTimestamp = () => performance.now();

function DeepActivity({ stage, onCancel }: { stage?: DeepStage; onCancel: () => void }) {
  const [started] = useState(evaluationTimestamp);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setElapsed(evaluationTimestamp() - started), 200);
    return () => window.clearInterval(timer);
  }, [started]);
  return (
    <div className="semantic-activity deep-activity">
      <p role="status"><ScanSearch size={16} aria-hidden="true" /> {stage ?? "Starting Deep…"}</p>
      <span className="deep-elapsed" aria-label="Elapsed time">{(elapsed / 1000).toFixed(1)} s</span>
      <button type="button" className="text-button" onClick={onCancel}>Cancel Deep</button>
    </div>
  );
}
// Bump this key when what Deep sends or how it is processed changes.
const deepCloudPreference = "pinocchio-deep-cloud-consent-v3";

const deepAvailabilityMessages = {
  checking: "Checking Deep availability…",
  unreachable: "Couldn’t check Deep availability. Try again.",
  configuration:
    "Set the server-side Gateway key and allowlisted model, then restart the server.",
  "local-disabled":
    "Set PINOCCHIO_HOSTED_ENABLED=true in .env.local and restart npm run dev.",
  "local-address":
    "Deep is disabled on this address. Open the loopback URL to check claims.",
  disabled: "Cloud checks are disabled here. You can still explore examples.",
} as const;
type DeepAvailability = "ready" | keyof typeof deepAvailabilityMessages;

function AnswerAction({
  label,
  icon: Icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: LucideIcon;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        render={
          <button
            type="button"
            className="icon-button"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
          />
        }
      >
        <Icon size={16} aria-hidden="true" />
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={5} className="example-positioner">
          <Tooltip.Popup className="answer-tooltip" role="tooltip">
            {label}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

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

interface NotebookState {
  reference: string;
  presetReference?: string;
  answer: string;
  example: string;
  documents: ReferenceDocument[];
  report?: Report;
  selected: number | null;
  filter: VerdictFilter;
  evidence?: Evidence;
  showClaims: boolean;
  challenge?: Challenge;
  error: string;
  notice: string;
}

function notebook(preset = true): NotebookState {
  return {
    reference: preset ? initial.reference : "",
    presetReference: preset ? initial.reference : undefined,
    answer: preset ? initial.answer : "",
    example: preset ? initial.id : "",
    documents: [],
    selected: null,
    filter: "all",
    showClaims: false,
    error: "",
    notice: "",
  };
}

const clearResults = {
  report: undefined,
  selected: null,
  filter: "all",
  evidence: undefined,
  showClaims: false,
  error: "",
  notice: "",
} as const satisfies Partial<NotebookState>;

// Prevent edits to server-rendered examples before React owns the fields.
const subscribeToHydration = () => () => {};
const subscribeToPlatform = () => () => {};

export function Workspace({
  scenario,
  initialExample,
  expectedOutcomes,
}: {
  initialExample?: { id: string; reference: string; answer: string };
  scenario?: { answer: string; documents: ReferenceDocument[] };
  expectedOutcomes: {
    semantic: Record<string, ExpectedOutcome>;
    deep: Record<string, ExpectedOutcome>;
  };
}) {
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  );
  const isMac = useSyncExternalStore(
    subscribeToPlatform,
    () => /Mac|iPhone|iPad|iPod/u.test(navigator.platform || navigator.userAgent),
    () => false,
  );
  const [mode, setMode] = useState<ActiveMode>("quick");
  const [notebooks, setNotebooks] = useState<Record<ActiveMode, NotebookState>>(
    () => ({
      quick: scenario ? { ...notebook(false), ...scenario } : initialExample ? { ...notebook(false), reference: initialExample.reference, presetReference: initialExample.reference, answer: initialExample.answer, example: initialExample.id } : notebook(),
      semantic: notebook(),
      deep: notebook(false),
    }),
  );
  const {
    reference,
    presetReference,
    answer,
    example,
    documents,
    report,
    selected,
    filter,
    evidence,
    showClaims,
    challenge: activeChallenge,
    error,
    notice,
  } = notebooks[mode];
  const [viewer, setViewer] = useState<SourceAddress | null>(null);
  const [flashEvidence, setFlashEvidence] = useState<Evidence>();
  const [flashToken, setFlashToken] = useState(0);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const [consent, setConsent] = useState(false);
  const [deepConsent, setDeepConsent] = useState<
    "welcome" | "evaluate" | "evaluate-keyword" | "review"
  >();
  const deepSeed = useRef<AbortController | true | null>(null);
  const [cloudAllowed, setCloudAllowed] = useState(false);
  const [deepResetAt, setDeepResetAt] = useState<Date>();
  const [hostedDeep, setHostedDeep] = useState(false);
  const [deepState, setDeepState] = useState<DeepAvailability>("checking");
  const [deepLocalUrl, setDeepLocalUrl] = useState<string>();
  const [availabilityAttempt, setAvailabilityAttempt] = useState(0);
  const [keywordFallback, setKeywordFallback] = useState(false);
  const [deepStage, setDeepStage] = useState<DeepStage>();
  const [persistent, setPersistent] = useState(false);
  const deepSession = useRef<DeepSession | null>(null);
  const [modelReady, setModelReady] = useState(false);
  const [activity, setActivity] = useState<SemanticActivity | null>(null);
  const worker = useRef<Worker | null>(null);
  const operation = useRef<AbortController | null>(null);
  const revision = useRef(0);

  function update(change: Partial<NotebookState>, target = mode) {
    setNotebooks((previous) => ({
      ...previous,
      [target]: { ...previous[target], ...change },
    }));
  }

  useEffect(
    () => () => {
      operation.current?.abort();
      operation.current = null;
      worker.current?.terminate();
      worker.current = null;
      deepSession.current?.reset();
      revision.current++;
    },
    [],
  );

  useEffect(() => {
    if (mode !== "deep") return;
    const request = new AbortController();
    const signal = AbortSignal.any([
      request.signal,
      AbortSignal.timeout(10_000),
    ]);
    async function checkAvailability() {
      try {
        const response = await fetch("/api/deep", {
          cache: "no-store",
          signal,
        });
        if (!response.ok) throw new Error("Deep status request failed.");
        const { available, state, localUrl, hosted } = await response.json();
        if (request.signal.aborted) return;
        setHostedDeep(hosted === true);
        setDeepLocalUrl(
          state === "local-address" &&
            typeof localUrl === "string" &&
            /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/u.test(localUrl) &&
            Number(localUrl.slice(localUrl.lastIndexOf(":") + 1)) <= 65535
            ? localUrl
            : undefined,
        );
        if (available === true) setDeepState("ready");
        else if (
          available === false &&
          (state === "disabled" ||
            state === "configuration" ||
            state === "local-disabled" ||
            state === "local-address")
        )
          setDeepState(state);
        else setDeepState("unreachable");
      } catch {
        if (!request.signal.aborted) setDeepState("unreachable");
      }
    }
    void checkAvailability();
    return () => request.abort();
  }, [mode, availabilityAttempt]);

  async function session() {
    if (deepSession.current) return deepSession.current;
    const { DeepSession } = await import("@/deep/client");
    return (deepSession.current ??= new DeepSession());
  }

  const sources = useMemo(() => referenceSources(reference, documents), [reference, documents]);
  const referenceLength = textLength(sources);
  const presetSuffix = presetReference && `\n\n${presetReference}`;
  const manualReference =
    reference === presetReference
      ? ""
      : presetSuffix && reference.endsWith(presetSuffix)
        ? reference.slice(0, -presetSuffix.length)
        : reference;
  const referenceLimit =
    mode === "deep" ? DEEP_LIMITS.characters : INPUT_LIMITS.reference;
  const missingChallengeDocuments = activeChallenge?.documentIds.some(
    (id) => !documents.some((item) => item.id === id),
  );
  const busy = evaluating || !!progress;
  const fullDeep = useMemo(() => mode === "deep" && fullReferenceFits(sources, answer), [mode, sources, answer]);
  const prepareDeep = mode === "deep" && !fullDeep &&
    (!deepSession.current || deepSession.current.needsPreparation(sources, answer));
  const availabilityReason =
    mode === "deep" && deepState !== "ready"
      ? deepAvailabilityMessages[deepState]
      : undefined;
  const inputReason = !sources.some(({ text }) => text.trim())
    ? "Add reference text or attach a document to check claims."
    : !answer.trim() && !prepareDeep
      ? "Enter an AI answer to check claims."
      : mode === "deep" && missingChallengeDocuments
        ? "Attach all reference documents for this challenge."
        : referenceLength > referenceLimit
          ? `Shorten the reference to ${referenceLimit.toLocaleString("en-US")} characters or fewer.`
          : answer.length > INPUT_LIMITS.answer
            ? `Shorten the AI answer to ${INPUT_LIMITS.answer.toLocaleString("en-US")} characters or fewer.`
            : undefined;
  const disabledReason = progress
    ? `${progress.stage ?? "Reading"} ${progress.name}. Wait for document preparation to finish.`
    : evaluating
      ? mode === "semantic" && !modelReady
        ? "Semantic is loading the local model."
        : "A check is already running."
      : (availabilityReason ?? inputReason);
  const mood = mascotState(
    busy,
    !!error,
    !reference.trim() && !documents.length && !answer.trim(),
    report?.result,
  );

  function invalidate(change: Partial<NotebookState> = {}, target = mode) {
    revision.current++;
    setKeywordFallback(false);
    setFlashEvidence(undefined);
    setViewer((current) => current?.citation ? null : current);
    update({ ...clearResults, ...change }, target);
  }

  function editReference(value: string) {
    invalidate({ reference: value, presetReference: undefined, example: "" });
  }

  function editAnswer(value: string) {
    invalidate({ answer: value });
  }

  function changeExample(id: string) {
    const entry = [...examples, ...semanticExamples].find(
      (item) => item.id === id,
    );
    if (!entry || operation.current) return;
    const keepNotes = !!manualReference.trim();
    invalidate({
      reference: keepNotes
        ? `${manualReference}\n\n${entry.reference}`
        : entry.reference,
      presetReference: entry.reference,
      example: id,
      answer: entry.answer,
      challenge: undefined,
      notice: keepNotes ? "Example loaded with your reference text." : "",
    });
  }

  function cancel() {
    if (!operation.current) return;
    if (deepSeed.current === operation.current) deepSeed.current = true;
    operation.current.abort();
    operation.current = null;
    setProgress(null);
    setEvaluating(false);
    setActivity(null);
    setDeepStage(undefined);
    if (mode === "deep")
      deepSession.current?.retain(["notes", ...documents.map(({ id }) => id)]);
    if (evaluating && mode === "semantic") releaseModel();
    update({ notice: evaluating && prepareDeep ? "Preparation paused. Retry to resume completed batches." : "Operation cancelled." });
  }

  const syncDeepPrivacy = useEffectEvent((event: StorageEvent) => {
    if (event.storageArea !== localStorage) return;
    if (event.key === null || event.key === deepCloudPreference) {
      const allowed = readCloudConsent();
      setCloudAllowed(allowed);
      if (!allowed && mode === "deep") {
        cancel();
      }
    }
    if (event.key === null || event.key === deepPersistencePreference) {
      setPersistent(event.newValue === "true");
    }
  });
  useEffect(() => {
    const onStorage = (event: StorageEvent) => syncDeepPrivacy(event);
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  function releaseModel() {
    worker.current?.terminate();
    worker.current = null;
    setModelReady(false);
  }

  function changeMode(next: ActiveMode) {
    if (next === mode) return;
    const retrySeed =
      deepSeed.current instanceof AbortController &&
      deepSeed.current === operation.current;
    cancel();
    if (retrySeed) deepSeed.current = null;
    revision.current++;
    setViewer(null);
    setFlashEvidence(undefined);
    setMode(next);
    setConsent(false);
    setDeepConsent(undefined);
    if (next === "semantic" && (!worker.current || !modelReady))
      void loadModel(true, next);
    if (next === "deep") {
      setDeepState("checking");
      const allowed = readCloudConsent();
      setCloudAllowed(allowed);
      try {
        setPersistent(
          localStorage.getItem(deepPersistencePreference) === "true",
        );
      } catch {}
      if (!allowed) setDeepConsent("welcome");
      const deep = notebooks.deep;
      if (
        !deepSeed.current &&
        !deep.reference &&
        !deep.answer &&
        !deep.documents.length
      )
        void chooseChallenge();
    }
  }

  async function loadModel(cacheOnly = false, target = mode) {
    if (operation.current) return;
    setConsent(false);
    const controller = new AbortController();
    operation.current = controller;
    update({ error: "", notice: "" }, target);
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
      update({ notice: "Semantic is ready." }, target);
    } catch (failure) {
      if (operation.current === controller) {
        releaseModel();
        if (cacheOnly) {
          setConsent(true);
          return;
        }
        update(
          {
            error:
              failure instanceof Error
                ? failure.message
                : "The local model could not load.",
          },
          target,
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
    const retained = mode === "deep"
      ? documents.filter(({ id }) => deepExamples.some((example) => example.id === id))
      : [];
    invalidate({
      ...notebook(false),
      documents: retained,
      challenge: undefined,
      notice: "Notebook cleared.",
    });
    if (mode === "deep") {
      deepSeed.current = true;
      deepSession.current?.retain(retained.map(({ id }) => id));
    }
    setDeepConsent(undefined);
    setViewer(null);
  }

  async function addFiles(files: File[], replacing?: string) {
    if (!files.length || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setProgress({ name: files[0].name });
    update({ error: "", notice: "" });
    try {
      const retained = replacing
        ? documents.filter(({ id }) => id !== replacing)
        : [];
      const reusable = Object.entries(notebooks).flatMap(([owner, state]) =>
        owner === mode ? [] : state.documents,
      );
      const added = await importDocuments(
        files,
        retained,
        manualReference,
        controller.signal,
        (value) => {
          if (operation.current === controller) setProgress(value);
        },
        mode === "deep",
        reusable,
      );
      if (operation.current !== controller) return;
      const nextDocuments = [...retained, ...added];
      keepDeepDocuments(nextDocuments);
      if (viewer && !nextDocuments.some(({ id }) => id === viewer.sourceId))
        setViewer(null);
      invalidate({
        documents: nextDocuments,
        reference: manualReference,
        presetReference: undefined,
        answer: "",
        example: "",
        challenge: undefined,
        notice:
          mode === "deep" ? "Text ready." : added.length === 1
            ? `${added[0].name} is ready.`
            : `${added.length} files are ready.`,
      });
    } catch (error) {
      if (operation.current === controller) {
        keepDeepDocuments(documents);
        update({
          error:
            error instanceof Error
              ? error.message
              : "The files could not be opened. Try adding them again.",
        });
      }
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setProgress(null);
      }
    }
  }

  function keepDeepDocuments(remaining: ReferenceDocument[]) {
    if (mode === "deep")
      deepSession.current?.retain(["notes", ...remaining.map(({ id }) => id)]);
  }

  function removeDocument(id: string) {
    if (operation.current) return;
    const remaining = documents.filter((item) => item.id !== id);
    keepDeepDocuments(remaining);
    if (viewer?.sourceId === id) setViewer(null);
    invalidate({
      documents: remaining,
      challenge: activeChallenge?.documentIds.includes(id)
        ? undefined
        : activeChallenge,
      notice: "Source removed.",
    });
  }

  async function chooseChallenge(item?: Challenge) {
    const initial = item === undefined;
    if (operation.current || (!initial && mode !== "deep")) return;
    // Replace library sources as a group. Explicit uploads have separate IDs.
    const existing = notebooks.deep.documents.filter(
      ({ id }) =>
        !deepExamples.some((example) => example.id === id) ||
        item?.documentIds.includes(id),
    );
    const notes = initial ? "" : manualReference;
    const collection = initial
      ? deepExamples[Math.floor(Math.random() * deepExamples.length)]
      : undefined;
    const needed = collection
      ? [collection]
      : deepExamples.filter(
          ({ id }) =>
            item?.documentIds.includes(id) &&
            !existing.some((document) => document.id === id),
        );

    function apply(challenge: Challenge, documents = existing) {
      deepSession.current?.retain(["notes", ...documents.map(({ id }) => id)]);
      if (viewer && !documents.some(({ id }) => id === viewer.sourceId))
        setViewer(null);
      invalidate(
        {
          documents,
          challenge,
          example: "",
          answer: challenge.answer,
          reference: notes,
          presetReference: undefined,
        },
        "deep",
      );
    }

    if (item && !needed.length) {
      apply(item);
      return;
    }
    if (
      existing.length + needed.length > DEEP_LIMITS.documents ||
      needed.reduce((sum, example) => sum + example.pages, 0) +
        existing.reduce(
          (sum, document) =>
            sum + (document.kind === "pdf" ? document.pages.length : 0),
          0,
        ) >
        DEEP_LIMITS.combinedPages
    ) {
      update(
        {
          error:
            "Remove a source before adding this example. Deep supports five active documents and 300 PDF pages.",
        },
        "deep",
      );
      return;
    }
    const request = new AbortController();
    operation.current = request;
    if (initial) deepSeed.current = request;
    setProgress({
      name: needed.map(({ label }) => label).join(", "),
      stage: "Loading",
    });
    update({ error: "", notice: "" }, "deep");
    try {
      const { loadExample, loadChallenges } =
        await import("@/deep/load-example");
      request.signal.throwIfAborted();
      const [loaded, prepared, starterChoices] = await Promise.all([
        Promise.all(needed.map((example) => loadExample(example, request.signal))),
        session(),
        collection ? loadChallenges(collection, request.signal) : undefined,
      ]);
      if (collection) {
        const choices = starterChoices?.filter(
          ({ documentIds }) => documentIds.length === 1 && documentIds[0] === collection.id,
        ) ?? [];
        item = choices[Math.floor(Math.random() * choices.length)];
        if (!item)
          throw new Error("No starter challenge is available. Choose an example from the library.");
      }
      if (!item) return;
      if (operation.current !== request) return;
      const added = loaded.map(({ document }) => document);
      const nextDocuments = [...existing, ...added];
      if (
        textLength(referenceSources(notes, nextDocuments)) >
        DEEP_LIMITS.characters
      )
        throw new Error(
          "The example would exceed Deep’s combined 600,000-character limit.",
        );
      if (
        existing.some(({ fingerprint }) =>
          added.some((document) => fingerprint === document.fingerprint),
        )
      )
        throw new Error("This PDF is already in the notebook.");
      for (const example of loaded)
        prepared.useExample(example.sources, example.index);
      apply(item, nextDocuments);
    } catch (failure) {
      if (operation.current === request)
        update(
          {
            error:
              failure instanceof Error
                ? failure.message
                : "The example could not be opened.",
          },
          "deep",
        );
    } finally {
      if (operation.current === request) {
        operation.current = null;
        if (initial) deepSeed.current = true;
        setProgress(null);
      }
    }
  }

  function selectClaim(result: EvaluationResult, index: number | null) {
    const claim = index === null ? undefined : result.claims[index];
    const next = claim && evidenceKind(claim) === "proof" ? claimExcerpts(claim, sources)[0] : undefined;
    update({ selected: index, evidence: next });
    setFlashEvidence(undefined);
    setViewer((current) => current?.citation ? null : current);
  }

  function inspectEvidence(next: Evidence, claimIndex = selected) {
    const claim = claimIndex === null ? undefined : report?.result.claims[claimIndex];
    if (!claim || !claimExcerpts(claim, sources).includes(next)) return;
    const address = { sourceId: next.sourceId, page: next.page, citation: true as const };
    update({ selected: claimIndex, evidence: next });
    setFlashEvidence(next);
    setFlashToken((token) => token + 1);
    if (documents.some(({ id }) => id === next.sourceId)) {
      setViewer(address);
      return;
    }
    requestAnimationFrame(() => {
      const preview = document.querySelector<HTMLElement>(
        mode === "deep" || evidenceKind(claim) === "context"
          ? 'textarea[aria-label="Reference document"]' : "[data-source-preview]",
      );
      preview?.scrollIntoView({ behavior: "smooth", block: "center" });
      preview?.focus({ preventScroll: true });
    });
  }

  const activeClaim = selected === null ? undefined : report?.result.claims[selected];
  const activeKind = activeClaim && evidenceKind(activeClaim);
  const citations = report?.result.claims.flatMap((claim, index) =>
    evidenceKind(claim) === "proof" ? claimExcerpts(claim, sources).map((item) => ({ item, index })) : [])
    .filter(({ item }) => item.page !== undefined && documents.some(({ id, kind, pdf }) => id === item.sourceId && kind === "pdf" && !!pdf))
    .filter(({ item }, i, all) => all.findIndex((entry) => entry.item.passageId === item.passageId) === i) ?? [];
  const citationIndex = citations.findIndex(({ item }) => item.passageId === evidence?.passageId);

  async function run(cloudConfirmed = false, remember = persistent, keywordOnly = false) {
    if (disabledReason || operation.current) return;
    if (mode === "deep") {
      if (!cloudConfirmed && !readCloudConsent()) {
        setCloudAllowed(false);
        setDeepConsent(keywordOnly ? "evaluate-keyword" : "evaluate");
        return;
      }
      if (hostedDeep && (!prepareDeep || keywordOnly)) {
        let browserStorage: Storage | null = null;
        try {
          browserStorage = localStorage;
        } catch {
          // Sandboxed frames and blocked site data can reject the property.
        }
        const now = new Date();
        const daily = recordHostedEvaluation(browserStorage, now.toISOString().slice(0, 10));
        if (daily === "limit") {
          now.setUTCHours(24, 0, 0, 0);
          setDeepResetAt(now);
          return;
        }
        if (daily === "storage") {
          update({ notice: "Allow browser storage to use Deep evaluations." });
          return;
        }
      }
    }
    const semanticWorker = mode === "semantic" ? worker.current : null;
    if (mode === "semantic" && (!semanticWorker || !modelReady)) {
      setConsent(true);
      return;
    }
    const controller = new AbortController();
    operation.current = controller;
    invalidate();
    const startedRevision = revision.current;
    setEvaluating(true);
    try {
      if (operation.current !== controller) return;
      const start = evaluationTimestamp();
      const result =
        mode === "deep"
          ? await (
              await session()
            ).run(
              { sources, answer },
              {
                signal: controller.signal,
                persistent: remember,
                prepareOnly: prepareDeep && !keywordOnly,
                keywordOnly,
                stage: (stage) => {
                  if (operation.current === controller) setDeepStage(stage);
                },
              },
            )
          : semanticWorker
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
        operation.current !== controller ||
        revision.current !== startedRevision
      )
        return;
      if (!result) {
        update({ notice: "Search index ready. You can now check claims." });
        return;
      }
      const duration = evaluationTimestamp() - start;
      const snapshot: Report = {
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
      };
      update({
        report: snapshot,
        showClaims: result.claims.length > 0,
        filter: "all",
      });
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
      if (operation.current === controller && revision.current === startedRevision) {
        if (semanticWorker) releaseModel();
        const canUseKeywords = mode === "deep" && failure instanceof Error &&
          "keywordFallback" in failure && failure.keywordFallback === true;
        setKeywordFallback(canUseKeywords);
        const retry = failure instanceof Error && "retryAfter" in failure ? Number(failure.retryAfter) : 0;
        const message =
          (mode === "deep" || semanticWorker) && failure instanceof Error
            ? retry > 0 && Number.isFinite(retry) ? `${failure.message} Retry in ${retry} seconds.` : failure.message
            : "Quick could not evaluate these inputs. Check your sources and try again.";
        if (semanticWorker && report) {
          update({
            report,
            showClaims: report.result.claims.length > 0,
            error: `${message} Showing the previous completed check for these inputs.`,
          });
        } else {
          update({ error: message });
        }
      }
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setEvaluating(false);
        setActivity(null);
        setDeepStage(undefined);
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
        update({ notice: "Your clipboard contains no text." });
        return;
      }
      editAnswer(text);
      update({ notice: "Answer pasted." });
    } catch {
      if (current === revision.current)
        update({
          notice:
            "Clipboard access is blocked. Paste directly into the answer field.",
        });
    }
  }

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      update({ notice: `${label} copied.` });
    } catch {
      update({
        notice:
          "Clipboard access is blocked. Select and copy the text directly.",
      });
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
    update({ notice: "Report downloaded." });
  }

  function readCloudConsent() {
    try {
      return localStorage.getItem(deepCloudPreference) === "accepted";
    } catch {
      return cloudAllowed;
    }
  }

  function saveCloudConsent(allowed: boolean) {
    setCloudAllowed(allowed);
    try {
      if (allowed) localStorage.setItem(deepCloudPreference, "accepted");
      else localStorage.removeItem(deepCloudPreference);
    } catch {}
    if (!allowed) void import("@/deep/cache").then(({ invalidateDeepCache }) => invalidateDeepCache()).catch(() => {});
  }

  function rememberDocuments(value: boolean) {
    setPersistent(value);
    try {
      localStorage.setItem(deepPersistencePreference, String(value));
    } catch {}
    if (!value) void import("@/deep/cache").then(({ invalidateDeepCache }) => invalidateDeepCache()).catch(() => {});
  }

  async function clearSavedDocuments() {
    rememberDocuments(false);
    try {
      const { clearDeepCache } = await import("@/deep/cache");
      await clearDeepCache();
      update({ notice: "Saved documents cleared." });
    } catch {
      update({
        error: "Saved documents could not be cleared in this browser.",
      });
    }
  }

  return (
    <main
      id="main"
      className="notebook-main playground"
      data-mode={mode}
      onKeyDown={(event) => {
        if (
          !viewer &&
          !consent &&
          !deepConsent &&
          event.key === "Enter" &&
          (event.ctrlKey || event.metaKey)
        ) {
          event.preventDefault();
          void run();
        }
      }}
    >
      <NotebookHeading
        description={
          <>
            Check an AI answer against your sources.{" "}
            <Link href={"/docs#" + mode}>
              How it works <ArrowUpRight size={14} />
            </Link>
          </>
        }
      >
        {mode === "deep" ? (
          <Investigator>
            <Mascot state={mood} scale={noseScale(report?.result)} />
          </Investigator>
        ) : (
          <Mascot state={mood} scale={noseScale(report?.result)} />
        )}
      </NotebookHeading>

      <div className="notebook-toolbar">
        <div className="modes" role="group" aria-label="Evaluation modes">
          <button
            type="button"
            className={mode === "quick" ? "mode-current" : "mode-option"}
            aria-pressed={mode === "quick"}
            onClick={() => changeMode("quick")}
          >
            <span aria-hidden="true">⚡</span> Quick <small>Local</small>
          </button>
          <button
            type="button"
            className={mode === "semantic" ? "mode-current" : "mode-option"}
            aria-pressed={mode === "semantic"}
            onClick={() => changeMode("semantic")}
          >
            <span aria-hidden="true">🧠</span> Semantic <small>On device</small>
          </button>
          <button
            type="button"
            className={mode === "deep" ? "mode-current" : "mode-option"}
            aria-pressed={mode === "deep"}
            onClick={() => changeMode("deep")}
          >
            <span aria-hidden="true">🔬</span> Deep <small>Cloud</small>
          </button>
        </div>
        <div className="notebook-tools">
          {(activeChallenge || example) && (
            <p className="notebook-selection">
              <Bookmark aria-hidden="true" size={14} />
              <span>
                {activeChallenge ? (
                  <>
                    <b>
                      {
                        deepExamples.find(
                          ({ id }) => id === activeChallenge.documentIds[0],
                        )?.label
                      }
                    </b>{" "}
                    · {activeChallenge.title}
                  </>
                ) : (
                  selectedExampleTitle(example)
                )}
              </span>
            </p>
          )}
          <ExampleLibrary
            mode={mode}
            expectedOutcomes={expectedOutcomes}
            busy={busy}
            example={example}
            challenge={activeChallenge}
            onExample={changeExample}
            onChallenge={(item) => void chooseChallenge(item)}
          />
          {mode === "deep" && (
            <DeepSettings
              persistent={persistent}
              allowed={cloudAllowed}
              busy={busy}
              onPersistence={rememberDocuments}
              onClear={() => void clearSavedDocuments()}
              onReview={() => setDeepConsent("review")}
              onRevoke={() => {
                cancel();
                saveCloudConsent(false);
                update({ notice: "Cloud consent revoked." });
              }}
            />
          )}
        </div>
      </div>

      {deepResetAt && (
        <DeepLimitDialog resetAt={deepResetAt} onClose={() => setDeepResetAt(undefined)} />
      )}

      {mode === "deep" && deepConsent && (
        <DeepConsent
          persistent={persistent}
          onCancel={() => {
            if (!readCloudConsent()) changeMode("quick");
            else setDeepConsent(undefined);
          }}
          onConfirm={(remember) => {
            rememberDocuments(remember);
            saveCloudConsent(true);
            setDeepConsent(undefined);
            if (deepConsent === "evaluate" || deepConsent === "evaluate-keyword")
              void run(true, remember, deepConsent === "evaluate-keyword");
          }}
        />
      )}
      {mode === "deep" && evaluating && (
        <DeepActivity stage={deepStage} onCancel={cancel} />
      )}

      {error && (
        <div className="workspace-error">
          <p role="alert">{error}</p>
          {mode === "deep" && keywordFallback && answer.trim() && !disabledReason && (
            <button className="text-button" type="button" onClick={() => void run(false, persistent, true)}>
              Check with keyword search
            </button>
          )}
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
                onClick={() => changeMode("quick")}
              >
                Switch to Quick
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
      <div className="notebook-spread">
        <SourcePanel
          documentStatus={mode === "deep" ? (id) => deepSession.current?.documentStatus(id) ?? "Text ready" : undefined}
          key={mode}
          notes={reference}
          length={referenceLength}
          limit={referenceLimit}
          deep={mode === "deep"}
          documents={documents}
          viewer={viewer}
          evidence={evidence}
          evidenceKind={activeKind}
          evidenceNavigation={activeKind !== "proof" || citationIndex < 0 || citations.length < 2 ? undefined : {
            index: citationIndex, total: citations.length,
            move: (step) => {
              const next = citations[citationIndex + step];
              if (!next) return;
              inspectEvidence(next.item, next.index);
            },
          }}
          flashEvidence={flashEvidence}
          flashToken={flashToken}
          verdict={
            selected === null
              ? undefined
              : report?.result.claims[selected]?.verdict
          }
          busy={!hydrated || busy}
          progress={progress}
          onNotes={editReference}
          onView={setViewer}
          onRemove={removeDocument}
          onFiles={addFiles}
          onCancel={cancel}
        />
        <section
          className="notebook-page answer-panel"
          aria-labelledby="answer-title"
        >
          <div className="panel-title">
            <MessageSquareText className="editor-icon" aria-hidden="true" />
            <div>
              <h2 id="answer-title">AI answer</h2>
              <p>Paste the answer you want to check.</p>
            </div>
            <div className="answer-actions">
              <Tooltip.Provider delay={250}>
                <AnswerAction
                  label="Paste answer"
                  icon={ClipboardPaste}
                  disabled={busy}
                  onClick={() => void paste()}
                />
                <AnswerAction
                  label="Copy answer"
                  icon={Copy}
                  disabled={!answer}
                  onClick={() => void copy(answer, "Answer")}
                />
                <AnswerAction
                  label="Clear answer"
                  icon={Eraser}
                  disabled={busy || !answer}
                  onClick={() => editAnswer("")}
                />
              </Tooltip.Provider>
            </div>
          </div>
          <div className="notebook-page-body">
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
                    update({ filter: "all" });
                  selectClaim(report.result, index);
                }}
              />
            ) : (
              <textarea
                aria-label="AI answer"
                className="text-sheet"
                readOnly={!hydrated || busy}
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
            {report?.result.claims.length ? (
              <div
                className="answer-view"
                role="group"
                aria-label="Answer view"
              >
                <button
                  type="button"
                  className="text-button notebook-tab"
                  aria-pressed={!showClaims}
                  onClick={() => update({ showClaims: false })}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="text-button notebook-tab"
                  aria-pressed={showClaims}
                  onClick={() => update({ showClaims: true })}
                >
                  Claims
                </button>
              </div>
            ) : null}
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
          <kbd aria-hidden="true">{isMac ? "⌘ + Enter" : "Ctrl + Enter"}</kbd>
          <Button
            type="button"
            className="primary-button"
            disabled={!!disabledReason}
            aria-describedby={
              disabledReason ? "check-claims-reason" : undefined
            }
            onClick={() => void run()}
          >
            {evaluating ? (
              <>
                <span className="activity-dot" aria-hidden="true" />{" "}
                {mode === "semantic" && !modelReady
                  ? "Loading model…"
                  : prepareDeep ? "Preparing index…" : "Checking claims…"}
              </>
            ) : (
              <>
                {mode === "semantic" && !modelReady
                  ? "Set up Semantic"
                  : prepareDeep ? "Prepare search index" : "Check claims"}{" "}
                <ArrowRight size={17} aria-hidden="true" />
              </>
            )}
          </Button>
        </div>
      </div>
      <div className="workspace-status" role="status">
        {notice && <p>{notice}</p>}
        {disabledReason && (
          <p id="check-claims-reason">
            {disabledReason}
            {deepState === "local-address" &&
              disabledReason === availabilityReason &&
              deepLocalUrl && (
                <>
                  {" "}
                  <a
                    href={deepLocalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="deep-loopback-link"
                  >
                    Open {deepLocalUrl}
                  </a>{" "}
                  (new tab)
                </>
              )}
          </p>
        )}
      </div>
      {availabilityReason &&
        deepState !== "checking" &&
        !(deepState === "local-address" && deepLocalUrl) &&
        !busy && (
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setDeepState("checking");
              setAvailabilityAttempt((previous) => previous + 1);
            }}
          >
            Retry availability
          </button>
        )}
      {report && (
        <ResultSummary
          result={report.result}
          duration={report.duration}
          onDownload={() => download(report)}
        />
      )}
      {report ? (
        <Findings
          result={report.result}
          sources={sources}
          documents={documents}
          selected={selected}
          active={evidence}
          filter={filter}
          onFilter={(next) => {
            update({ filter: next });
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
      ) : null}
      <footer className="notebook-footer">
        <p>
          {mode === "semantic"
            ? "🧠 Semantic checks meaning with a local model in your browser."
            : mode === "deep"
              ? "🔬 Deep uses Cloudflare for hybrid search and Gemini through Vercel AI Gateway for judgment."
              : "⚡ Quick checks clear facts with fast, deterministic rules."}
        </p>
        <Link href="/docs#sources">
          Source limits <ArrowUpRight size={14} />
        </Link>
      </footer>
    </main>
  );
}
