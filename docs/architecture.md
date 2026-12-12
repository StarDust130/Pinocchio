# Architecture

## Phase 1 Quick evaluator

The CLI and browser call the same synchronous TypeScript function. It validates Quick mode, two nonblank text inputs, and limits of 50,000 UTF-16 code units for the reference and 5,000 for the answer. The CLI reads bounded UTF-8 files and emits JSON or an error with a nonzero exit status.

1. Segment both inputs into original text spans. Split coordinated clauses only when each side is independently recognized and any qualifiers have a clear scope.
2. For each claim, scan the reference passages for exact or comparable facts. A related passage or recognized restriction can block a verdict. Word overlap is used only to find possible context.
3. Report the verdict, the rule ID, the reason, and representative source quotes. Each quote uses the fixed source ID `reference` and an offset-based passage ID. Claim and source offsets are half-open UTF-16 indices.
4. Count the four verdicts and divide the supported count by the number of extracted claims. Return `null` for zero claims. The playground displays the result as N/A.

The browser runs Quick locally. The evaluator has no dependency on React, Next.js, a model runtime, or a network service.

## Later phases

Use full-document scans for bounded inputs. Benchmark retrieval before adding it. Semantic optionally downloads a quantized NLI model in a browser worker. Node benchmarking needs its own runtime adapter. Deep calls a server-only Jev or LLM adapter with explicit user consent.

Static examples and versioned benchmark JSON in Git. Session memory first; IndexedDB only if history matters. No remote database. Hosted endpoints must remain disabled until persistent/platform rate limiting, spending limits, input caps, timeouts and privacy notices are configured. Never expose API keys. Use text-based PDFs only at first.

Evaluate the evaluator using human-reviewed held-out documents. Report claim extraction, evidence retrieval, verification, false acceptance, abstention, latency and cost separately. Compare modes on identical claims as well as end-to-end answers.

frty2 inspiration: WAWM policy responses; Academy software instructions; Assure structured observations vs. inspection decisions. These are synthetic examples, not claims about internal systems.
