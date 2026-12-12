# Architecture

## Phase 1 Quick evaluator

The CLI and browser call the same synchronous TypeScript function. It validates Quick mode, two nonblank text inputs, and limits of 50,000 UTF-16 code units for the reference and 5,000 for the answer. The CLI reads bounded UTF-8 files and emits JSON or an error with a nonzero exit status.

1. Segment both inputs into original text spans. Split coordinated clauses only when each side is independently recognized and any qualifiers have a clear scope.
2. For each claim, scan the reference passages for exact or comparable facts. A related passage or recognized restriction can block a verdict. Word overlap is used only to find possible context.
3. Report the verdict, the rule ID, the reason, and representative source quotes. Each quote uses the fixed source ID `reference` and an offset-based passage ID. Claim and source offsets are half-open UTF-16 indices.
4. Count the four verdicts and divide the supported count by the number of extracted claims. Return `null` for zero claims. The playground displays the result as N/A.

The browser runs Quick locally. The evaluator has no dependency on React, Next.js, a model runtime, or a network service.

## Phase 2 source documents

The playground sends pasted text, TXT files, and extracted PDF pages to the same evaluator as separate sources. Each source has a document ID and an optional page number. Segmentation stays within a source. Verification scans all sources together so a later restriction or conflicting document can affect a verdict. If a non-final PDF page ends mid-sentence, Quick treats the unfinished passage as context and withholds proof from it.

Evidence offsets use the same half-open UTF-16 convention within each source or page. The inspector opens by document ID and page and checks the source slice against the quote before highlighting it. JSON export captures the result, duration, and source metadata from the completed run.

The browser loads PDF.js and its local worker on demand. Imports are atomic and abortable. A failed or cancelled batch preserves existing documents. The workspace keeps documents and answers in page memory and saves the theme preference locally.

## Later phases

Use full-document scans for bounded inputs. Benchmark retrieval before adding it. Semantic optionally downloads a quantized NLI model in a browser worker. Node benchmarking needs its own runtime adapter. Deep calls a server-only Jev or LLM adapter with explicit user consent.

Static examples and versioned benchmark JSON in Git. Session memory first; IndexedDB only if history matters. No remote database. Hosted endpoints must remain disabled until persistent/platform rate limiting, spending limits, input caps, timeouts and privacy notices are configured. Never expose API keys. Use text-based PDFs only at first.

Evaluate the evaluator using human-reviewed held-out documents. Report claim extraction, evidence retrieval, verification, false acceptance, abstention, latency and cost separately. Compare modes on identical claims as well as end-to-end answers.

frty2 inspiration: WAWM policy responses; Academy software instructions; Assure structured observations vs. inspection decisions. These are synthetic examples, not claims about internal systems.
