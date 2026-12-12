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

The async evaluator shares Quick’s input preparation, claim extraction and original spans. It retains decisive rule findings for exact facts, matched quantities and explicit opposites. Otherwise, NLI compares the claim with up to four distinct passages. Short references can be checked even when they share no keywords with the claim. Longer references use lexical ranking. Nearby scope and pronoun context can be included in a premise. The final decision checks scope, quantities and opposing evidence before accepting a model label. Model assessments retain the original document, page and offset information, including comparisons that did not justify the final verdict.

The Notebook loads Transformers.js in a dedicated worker after consent. Model files are pinned to a Hugging Face revision and cached by the browser when storage permits. ONNX Runtime uses single-threaded CPU/WASM. The worker checks the complete pair against the 512-token limit with truncation disabled. Each run has a time limit and at most 24 comparisons. Cancellation, changing modes or leaving the workspace releases the worker. Quick uses its existing synchronous path and CLI.

## Phase 3.5 Benchmark Lab

The React-independent runner accepts engine adapters and source-separated cases. Quick calls the existing evaluator, browser Semantic uses the existing worker and cache, and Node Semantic uses local Q8 CPU inference with the same scoring and label mapping. Atomic inputs enter verification directly through the shared preparation path. End-to-end inputs follow the normal Playground extraction path.

The runner matches spans, checks evidence provenance, and records metrics and failures in versioned JSON. It includes cancelled and failed gold claims in the denominator and keeps each track and runtime identifiable. The lab fetches the saved static report and keeps local runs in page memory. Opening a case in Playground passes its stable ID to load the original answer and source boundaries. See [Benchmark Lab](benchmark.md).

## Deep local evaluation

Deep assigns statement and evidence IDs in application code. The judge returns judgments by ID. The local validator checks each judgment independently and binds exact citation ranges back to the original source. A bounded follow-up can repair missing or invalid findings without replacing valid rows. Citation checks reject some mismatches and do not independently prove entailment.

The browser prepares custom PDF, TXT and Markdown references. Small inputs use full extracted text. Large inputs use browser-local keyword search with hybrid ranking where vectors are available. Custom vectors are prepared in a separate explicit action, reused for warm checks, and saved to IndexedDB only with permission. Retrieved-only results can show supported statements and still require operational review. A sparse custom PDF page also blocks full-coverage acceptance.

The loopback-only Gateway route meters requests and returns available usage. Browser cloud consent and optional index persistence remain separate. Keep public inference closed until verified platform abuse and spending controls are in place.

## Later phases

Measure retrieval and judgment on independently reviewed examples before broadening supported tasks.

Static examples and versioned benchmark JSON in Git. Session memory first; IndexedDB only if history matters. No remote database. Hosted endpoints must remain disabled until persistent/platform rate limiting, spending limits, input caps, timeouts and privacy notices are configured. Never expose API keys. Use text-based PDFs only at first.

Evaluate the evaluator using human-reviewed held-out documents. Report claim extraction, evidence retrieval, verification, false acceptance, abstention, latency and cost separately. Compare modes on identical claims as well as end-to-end answers.

frty2 inspiration: WAWM policy responses; Academy software instructions; Assure structured observations vs. inspection decisions. These are synthetic examples, not claims about internal systems.
