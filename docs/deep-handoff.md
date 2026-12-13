# Phase 4 handoff

This page describes the original Phase 4 handoff. The current Deep path and verified release limits are in [Architecture](architecture.md#deep-evaluation) and [Known limitations](limitations.md).

## Where to work

| Area | Reusable code |
| --- | --- |
| Evaluators | [Quick and shared input preparation](../src/engine/evaluate.ts), [rules](../src/engine/rules.ts), [Semantic](../src/engine/semantic.ts), [public exports](../src/engine/index.ts) |
| Local inference | [Pinned model and cache check](../src/engine/semantic-model.ts), [worker client](../src/lib/semantic-client.ts), [worker](../src/lib/semantic.worker.ts), [NLI scoring](../src/lib/nli-score.ts) |
| Playground | [Workspace](../src/components/notebook/workspace.tsx), [consent dialog](../src/components/notebook/semantic-consent.tsx), [findings](../src/components/notebook/findings.tsx), [source panel](../src/components/notebook/source-panel.tsx), [document import](../src/lib/documents.ts) |
| CLI and benchmark | [Evaluate CLI](../cli/evaluate.ts), [Benchmark CLI](../cli/benchmark.ts), [runner and report types](../src/benchmark/runner.ts), [fixtures](../src/benchmark/data.ts), [Benchmark guide](benchmark.md) |

## Evaluation contract

[Engine types](../src/engine/types.ts) define an answer plus either a reference string or source records with `sourceId`, text and an optional page. `atomic: true` accepts an already prepared single claim. The reference and answer limits are 50,000 and 5,000 UTF-16 code units respectively. Quick is synchronous. Semantic is asynchronous and takes a scoring callback.

Results contain claims, verdict counts, warnings and groundedness. Verdicts are `supported`, `contradicted`, `unsupported` and `uncertain`. Groundedness is supported claims divided by extracted claims, or `null` for zero claims. Each claim carries its original text and offsets, reason and evidence, with rule or NLI provenance. Evidence carries source and passage IDs, optional page, exact quote and half-open UTF-16 offsets into that source. `Mode` reserves `deep`; `EvaluationResult` currently contains Quick and Semantic only.

## Phase 4 guardrails

- Preserve Quick and Semantic behavior, local execution, model consent and cache reuse, source offsets, and the keyless Quick CLI. Keep rule decisions and existing regression fixtures intact.
- Keep verdicts separate from accept, reject or review policy. Treat source text as untrusted input, validate structured output and exact evidence against original sources, and distinguish provider errors from missing evidence.
- Keep credentials server-side. The original plan kept public hosted inference disabled until safeguards were in place; current availability and limits are documented in [Architecture](architecture.md#deep-evaluation) and [Known limitations](limitations.md). Treat the proposed provider and model as candidates whose compatibility needs verification.
- Preserve frozen benchmark labels, fingerprints and saved reports. Benchmark accuracy and answer groundedness are separate measures. See [Benchmark methodology](benchmark.md) and [known limitations](limitations.md) for extraction, PDF, retrieval and Semantic constraints.

## Verification status

The latest recorded `npm run check` passed lint, typecheck and 147 unit tests, with one existing PostCSS lint warning. The Benchmark UI refinement passed a production build and 18 default Playwright tests (two opt-in model tests skipped). A separate Benchmark browser run passed all five tests, including real Semantic inference and cache reuse. These browser runs predate the latest consent copy. Semantic and Benchmark browser tests still look for “Load local model” in places where the dialog now says “Download model”. Correct those locators before relying on a fresh browser run.
