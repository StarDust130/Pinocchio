# Architecture

## Phase 1 Quick evaluator

The CLI and browser call the same synchronous TypeScript function. It validates Quick mode, two nonblank text inputs, and limits of 50,000 UTF-16 code units for the reference and 5,000 for the answer. The CLI reads bounded UTF-8 files and emits JSON or an error with a nonzero exit status.

1. Segment both inputs into original text spans. Split clear independent clauses and some affirmative lists with a shared predicate. When the second claim needs wording carried over, keep its source span and a separate standalone hypothesis.
2. For each claim, scan the reference passages for exact or comparable facts. Conflicting facts or unresolved restrictions can block a verdict. An ordinary permission about an item does not block an otherwise verified price for that item.
3. Report the verdict, the rule ID, the reason, and representative source quotes. Each quote uses the fixed source ID `reference` and an offset-based passage ID. Claim and source offsets are half-open UTF-16 indices.
4. Count the four verdicts and divide the supported count by the number of extracted claims. Return `null` for zero claims. The playground displays the result as N/A.

The browser runs Quick locally. The evaluator has no dependency on React, Next.js, a model runtime, or a network service.

## Phase 2 source documents

The playground sends pasted text, TXT files, and extracted PDF pages to the same evaluator as separate sources. Each source has a document ID and an optional page number. Segmentation stays within a source. Verification scans all sources together so a later restriction or conflicting document can affect a verdict. If a non-final PDF page ends mid-sentence, Quick treats the unfinished passage as context and withholds proof from it.

Evidence offsets use the same half-open UTF-16 convention within each source or page. The inspector opens by document ID and page and checks the source slice against the quote before highlighting it. JSON export captures the result, duration, and source metadata from the completed run.

The browser loads PDF.js and its local worker on demand. Imports are atomic and abortable. A failed or cancelled batch preserves existing documents. The workspace keeps documents and answers in page memory and saves the theme preference locally.

## Phase 3 Semantic evaluator

The async evaluator shares Quick’s input preparation, claim extraction and original spans. It retains decisive rule findings for exact facts, matched quantities and explicit opposites. Otherwise, NLI compares the claim with up to six passage candidates. Short references can be checked even when they share no keywords with the claim. Longer references use inverse document frequency to rank matching terms and reserve space for a potential restriction. Each unresolved claim receives a share of the remaining budget. Identical premises within one claim reuse a score while retaining their separate source locations. Nearby scope and pronoun context can be included in a premise. The final decision checks scope, quantities and opposing evidence before accepting a model label. Model assessments retain the original document, page and offset information, including comparisons that did not justify the final verdict.

The Notebook loads Transformers.js in a dedicated worker after consent. Model files are pinned to a Hugging Face revision and cached by the browser when storage permits. ONNX Runtime uses single-threaded CPU/WASM. The worker checks the complete pair against the 512-token limit with truncation disabled. Each run has a time limit and at most 24 comparisons. Cancellation, changing modes or leaving the workspace releases the worker. Quick uses its existing synchronous path and CLI.

## Phase 3.5 Benchmark Lab

The React-independent runner accepts engine adapters and source-separated cases. Quick calls the existing evaluator, browser Semantic uses the existing worker and cache, and Node Semantic uses local Q8 CPU inference with the same scoring and label mapping. Atomic inputs enter verification directly through the shared preparation path. End-to-end inputs follow the normal Playground extraction path.

The runner matches spans, checks evidence provenance, and records metrics and failures in versioned JSON. It includes cancelled and failed gold claims in the denominator and keeps each track and runtime identifiable. The lab fetches the saved static report and checkpoints the most recent local run in tab-scoped session storage. Opening a case in Playground passes its stable ID to load the original answer and source boundaries. See [Benchmark Lab](benchmark.md).

## Deep evaluation

Deep assigns stable statement and source-range IDs. The Gemini 2.5 Flash-Lite request uses a compact structured-output schema and treats the answer and sources as data. The validator checks each row independently, including exact citation ranges, explicit workflow prerequisites, dated rule changes, and literal elapsed-time equivalence. The browser also checks every returned citation against its original source. TypeScript builds the explanation from the final verdict counts and distinct reasons across the final claims.

The browser sends complete extracted text for references within the 26,000-byte initial budget and the 96,000-byte serialized prompt cap. For larger references, a local worker builds and searches structure-aware chunks using BM25, semantic ranks, and neighboring passages. Retrieval prioritizes likely exceptions and applicable revisions before trimming to the prompt budget, then puts the selected evidence back into document order. Cloudflare Workers AI embeds documents and queries in batches of up to 24. The model, dimensions, retrieval prefixes, chunking version and source fingerprint bind stored vectors to their text. WAWM, Academy and Assure ship with validated indexes and load them on demand. Custom references reuse session indexes and can checkpoint completed batches in IndexedDB with permission. Identical embedding inputs within a document reuse their vector while retaining separate source ranges. Deep keeps a bounded in-memory cache of exact query vectors for the current notebook session. New browser clients receive compact Float32 embedding batches.

Deep ranks candidate evidence once per check and retains a wider offer for unresolved claims. It can recheck invalid rows once or expand the evidence if the wider offer adds source text. When more evidence is available, the follow-up rechecks all findings. For references within 48,000 bytes that also fit the serialized cap, the follow-up can use full extracted text. Keyword fallback is user-initiated.

When validation is complete and every claim is supported, the summary shows **Accept** for full coverage and **Supported by evidence** for retrieved coverage. The summary lists coverage separately and shows **Review required** for inconclusive results, including incomplete validation. The exported decision still uses `review` for all-supported results with retrieved coverage. A validated contradiction can still produce **Reject**. Deep treats sparse text and detected raster images as partial PDF extraction and prompts users to check the original for missing content. Complex tables, drawings, and column reading order still require inspection of the original.

The Deep route accepts loopback development sessions and, when `PINOCCHIO_HOSTED_ENABLED=true`, same-origin production Playground requests. It meters provider calls and applies per-request limits and independent per-process request budgets for each provider. Hosted Playground use also records a best-effort three-per-UTC-day counter in localStorage; clearing storage or calling the endpoint directly bypasses it. Hosted requests use the same per-request time limit as development benchmark requests and respect provider cooldowns. A follow-up uses the remaining evaluation time. A failed optional follow-up leaves the validated findings visible with a warning. Vercel forwards cancellation for the Deep route. Hosted diagnostics record stage, request durations and available provider IDs, using no source or answer text. Cloudflare handles embeddings directly, and Vercel AI Gateway handles judgment. The browser reports the provider, latency, reported input and output tokens, and any available billed cost or Cloudflare Neurons.

## Benchmark follow-up

The lab separates static published JSON from the latest browser session. Version 2 reports keep strict v1 scoring, include a checkpoint digest and record the execution policy. The shared CLI and browser runner check compatibility before resuming. Separate workers share prepared indexes. The development route verifies enrollment and records per-run spending reserves and provider cooldowns under a lock in the ignored .pinocchio directory. Run enrollment survives server restarts and UTC midnight. Live Deep benchmark enrollment is available only on development loopback.

See the [measurement guide](benchmark.md) and [draft review workflow](benchmark-review.md). The v2 draft has no human approval or published measurements.

## Later phases

Measure retrieval and judgment on independently reviewed examples before broadening supported tasks.

Static examples and versioned benchmark JSON in Git. Session memory first; IndexedDB only if history matters. No remote database. Hosted endpoints stay disabled unless explicitly enabled with server-side secrets. Production needs provider-side spending limits; per-process limits and a browser counter are not a global cap. Never expose API keys. Use text-based PDFs only at first.

Evaluate the evaluator using human-reviewed held-out documents. Report claim extraction, evidence retrieval, verification, false acceptance, abstention, latency and cost separately. Compare modes on identical claims as well as end-to-end answers.

frty2 inspiration: WAWM policy responses; Academy software instructions; Assure structured observations vs. inspection decisions. These are synthetic examples, not claims about internal systems.
