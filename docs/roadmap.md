# 🗺️ Pinocchio roadmap

**Goal:** Check AI answers against source documents, show evidence, and measure how reliable the checker is. Build a working take-home first; everything after Phase 1 is optional learning and product work.

**Rule:** One phase at a time. Do not move on until its checks pass or the remaining limitation is explicitly recorded. Keep a runnable core commit before adding extras. Stop early if time is limited and report actual time honestly.

## ✅ Phase 0 — Setup (done)

- ✅ Next.js, TypeScript, Tailwind and shadcn/ui.
- ✅ Shared starter engine, CLI, example data, tests and docs.
- ✅ Compatible dependencies and committed npm lockfile.
- ✅ GitHub repository and passing CI at `b83d188`.

The current engine is a baseline. Installed model packages do not mean their features work yet.

## ✅ Phase 1 — Core assignment (complete)

**Learn:** Groundedness, atomic claims, evidence, rules and abstention. The evaluator checks existing answers, not a chatbot.

- ✅ Write manually labeled supported, unsupported and mixed examples; keep real expected labels separate from baseline behavior.
- ✅ Define the shared input/output contract, including claim spans, source IDs/offsets, verdict, reason, evidence and warnings.
- ✅ Split source and answer conservatively; preserve conditions, negation, entities and numbers. Expose unresolved compound claims rather than silently dropping them.
- ✅ Scan all passages for small inputs. Add bounded retrieval only if necessary; include neighboring context and exceptions.
- ✅ Implement narrow deterministic rules for exact facts, comparable numbers/units, explicit opposites and simple conditions. Never treat word similarity as proof. Mark clearly absent topics unsupported only within the stated rule scope; abstain on ambiguous or incomplete evidence.
- ✅ Aggregate supported/contradicted/unsupported/uncertain; compute supported fraction, with N/A for zero claims. Return reasons and real quotes, not fabricated evidence.
- ✅ Test the three required cases, unseen policies, negation, number mismatch, exceptions, conflicting text and empty input. Replace the baseline expectation workaround only when the actual behavior is fixed.
- ✅ Keep the function and CLI working without hosted APIs or model downloads. Update limitations and quick-start docs.

Phase 1 was verified with the full test suite, typecheck, lint, production build, CLI smoke checks, and the basic playground flow.

**Done when:** all three required cases meet their true labels, quotes match source offsets, tests and build pass, and a reviewer can run the CLI with one command after `npm ci`. A mixed answer has distinct claim verdicts. Document gaps. Save a core commit (suggested: `feat: complete core groundedness checker`).

**Explain it yourself:** Why does a 60-day claim conflict with a 30-day maximum? Why can an exact match still miss an exception? What makes unsupported different from uncertain?

## ✅ Phase 2 — Playground and document inputs (complete)

**Learn:** A clean interface on top of a reusable engine; document provenance.

- ✅ Load the three assignment examples or edit a custom answer and reference.
- ✅ Read multiple TXT and text-based PDF sources locally. Preserve file and page boundaries, enforce limits, and explain failed extraction.
- ✅ Show verdicts, reasons, and exact source highlights. Export the completed evaluation as JSON.
- ✅ Build the responsive Wooden Notebook in two themes, with eight SVG mascot states and reduced-motion alternatives.
- ✅ Keep documents in page memory and save the theme preference locally. Show relevance and completeness as N/A.

**Verified after UI refinement:** The production build, 104 unit and regression tests, 11 Playwright tests, and the original Quick CLI example passed. Desktop and mobile were inspected in both themes, including the verdict summaries and PDF evidence view. See [document limits](limitations.md#playground-document-limits) for the remaining PDF constraints.

**Explain it yourself:** Why parse PDFs in the browser? Where is the user's data? What is lost on refresh or clearing browser storage?

## ✅ Phase 3 — Semantic mode (complete)

**Learn:** NLI (entailment, contradiction, neutral), retrieval versus verification, model confidence.

- ✅ Verified Transformers.js 4.3.2 with pinned Xenova DeBERTa Q8, its upstream Apache-2.0 license, label mapping, and asset sizes.
- ✅ Added an opt-in dialog, model file progress, cancellation and cache reuse. A dedicated browser worker runs single-threaded CPU/WASM and releases the model on mode changes.
- ✅ Ran paired NLI on source passages and original claims, with context checks, original evidence offsets, and a 512-token limit without truncation.
- ✅ Preserved reliable rules results, reconsidered narrow absent-topic cases, and abstained on unresolved scope and competing scores. Used separate validation examples and production smoke cases.
- ✅ Added retry and explicit Quick fallback for local model errors. Reports identify the actual mode and model.

**Verified:** Production build, 118 unit and regression tests, 14 Playwright flows including real local inference and cache reuse, and the Quick CLI example. The production smoke test exercised paraphrase, direction, contradiction, withheld approval, and the token limit. See [Semantic limits and measurements](limitations.md#semantic-verification-limits) for hardware and known misses.

**Explain it yourself:** Why does NLI differ from embeddings? Why is neutral not always proof of unsupported? Why do we need calibration?

## ✅ Phase 3.5 — Benchmark Lab

- ✅ Freeze 30 synthetic scenarios and 120 independently labeled claims across development, validation and held-out suites. Labels are AI-authored and await human review.
- ✅ Run Quick and Semantic end-to-end and on standalone claims in the CLI and browser. Reuse the pinned model, with consent and cached browser setup.
- ✅ Publish a saved Node baseline with an engine signature, dataset fingerprint, evidence, verdicts, errors and timing. Keep earlier engineering audits separate.
- ✅ Add the comparison, category breakdown, searchable case inspector, cancellation, JSON export and Playground handoff. Verify the production browser model and cache-reuse flow.

See [Benchmark Lab](benchmark.md) for methodology, actual measurements, limitations and reproduction commands.

## 🔬 Phase 4 — Deep mode and decision policy

Deep selects full-context judgment for small inputs and hybrid search for larger references. Gemini Flash-Lite runs through Vercel AI Gateway, and Cloudflare Workers AI provides embeddings directly. Custom indexes can resume from saved batches. WAWM, Academy and Assure have validated Cloudflare index artifacts. Hosted Playground inference is opt-in; live Deep benchmark runs remain local-only.

**Learn:** Specialized decision APIs, LLM judges, structured outputs, cost and failure handling.

- ✅ Server-only Next.js route with Gemini Flash-Lite judgment and a separate Cloudflare EmbeddingGemma 2 adapter.
- ✅ Treat source and answer text as untrusted. The judge returns application-assigned statement and evidence IDs, with per-finding local validation.
- ✅ Validate citations against original source ranges, enforce input bounds, and distinguish invalid or missing judgments from evidence uncertainty.
- ✅ Give contextual Accept, Reject or Review required explanations derived from the final findings. A validated contradiction can justify rejection even with selected passages.
- ✅ Require cloud consent, keep credentials server-side, bound requests and time, and report available model usage. Hosted Playground inference requires explicit server opt-in; live Deep benchmarks stay local. The three-per-day browser counter is best effort, and server limits are not a global spending cap.
- ✅ Verify all three example artifacts, run the three live example checks and check unfamiliar 3-page and 100-page synthetic PDFs. The 100-page example left one elapsed-time claim unresolved.
- On 13 December 2026, the [engine follow-up](engine-pass.md) verified the elapsed-time claim and distant restriction using keyword search on extracted page text. Independent accuracy remains unmeasured.
- On 14 December 2026, production browser smoke checks took 2.93 s for the prepared Assure example, 1.37 s for a new three-page PDF after extraction, and 3.37 s for a prepared 46-page PDF. Cold indexing of the 46-page PDF took 3.89 s in the final run and 10.94 s in an earlier run. Prepared WAWM and Academy request-path checks took 5.68 s and 6.13 s and returned Review required after citation repair. All three deployed vector artifacts validated. Production logs recorded a cancelled judgment, and the large PDF check cited the final-page amendment. These timings describe individual smoke checks.
- Later on 14 December, the protected production candidate verified the WAWM dispatch, Academy invitation, and Assure aisle-width checks in 1.65–2.40 s, 2.05–2.63 s, and 1.84–4.19 s, respectively. Each reused the bundled index and used one query embedding batch and one judge request. Repeating WAWM in the same session took 0.95–1.08 s with no embedding request. A two-document check took 2.85 s and cited both documents. In the browser, a three-page PDF took 1.85 s after extraction and a prepared 46-page PDF took 3.37 s, citing the last-page amendment. Cold indexing of the large PDF took 5.39 s on retry and 83.53 s in an earlier run, when the two provider calls took 4.56 s combined. A separate Assure browser check took 6.46 s. Gateway throttled some back-to-back verification requests and the browser gave a specific retry time. These are smoke measurements, with provider and network variability.
- The public rollout verified Quick's highlighted contradiction, the pinned Semantic browser model, and the three Deep examples. Deep browser times were 4.76 s for WAWM (page 4), 5.80 s for Academy (page 5), and 3.71 s for Assure (pages 5–6). Each used one query embedding batch and one judge request, with no document embeddings. A new three-page PDF took 2.84 s after extraction, with a supported and a contradicted claim both citing page 1. The browser rejected a corrupt PDF with a specific error and accepted the next upload. The 46-page PDF took 9.90 s to index on the first run and 4.88 s on retry. Its first warm check took 8.38 s and left the fee claim unresolved after repair. A later run confirmed the judge had cited the same complete fee sentence too many times. The follow-up fix compacts those exact repeats while keeping the original citation limit for distinct evidence.
- After the citation fix, the public browser checks returned the expected verdicts and source pages for WAWM (5.30 s), Academy (5.27 s), Assure (3.05 s), and the three-page PDF (1.36 s after extraction). The 46-page PDF indexed in 4.35 s and evaluated in 4.35 s, citing the page 46 amendment and the fee rule. Repeating the same evaluation took 2.85 s with no embedding calls. All six Deep evaluations used one judge request each. Matching Gateway entries returned HTTP 200 and took 0.90–1.76 s, with no throttling or retries in this sample. Quick and the real Semantic worker also passed on the public site. The two built-in checks above five seconds show that browser latency still varies.

**Hosted Playground evaluation is available behind an explicit server opt-in.** Independent human-reviewed accuracy, durable abuse protection and global spending limits remain pending. The three-per-day browser counter is best effort and does not replace them. A single Academy comparison gave no accuracy gain over Flash-Lite plus repair. Secondary models stay outside the runtime path.

**Explain it yourself:** When is `liquid/d1.3-ultra` preferable to a generative judge? When would we escalate? Why are probabilities not guarantees? How do Vercel Functions protect the key?

## 📊 Phase 5 — Benchmark follow-up

**Learn:** Human labels, meta-evaluation, overfitting, precision/recall and latency/cost trade-offs.

- [ ] Build a small human-reviewed dataset first (20–40 diverse cases); expand toward 100 only if labels are good. Include genuine model output and clearly labeled adversarial examples.
- [ ] Add fresh held-out cases with long documents, more difficult extraction and genuine model answers. Freeze revised labels before scoring.
- ✅ Extend the runner and publish the [v1 comparison](benchmark.md#adaptive-deep-comparison-on-v1) with actual token counts, known charges and runtime. All 18 cases were attempted. Two invalid citations left the report incomplete.
- ✅ Add a separate session report, automatic cooldown resume, checkpoint recovery and seeded scenario bootstrap intervals for accuracy.
- [ ] Finish [human review](benchmark-review.md) of the 30 v2 drafts, verify family separation and integrate the approved frozen export with the scoring path.
- [ ] Adjudicate alternative proof sets on the reviewed labels. Preserve historical JSON and keep large paid runs manual.

**Done when:** a human-reviewed suite and real measured Deep reports are reproducible and inspectable.

**Explain it yourself:** What is the difference between answer groundedness and evaluator accuracy? Why is false acceptance important? How do we avoid test leakage?

## 🛡️ Phase 6 — Hardening, deployment and submission

**Learn:** Reproducible delivery and communicating trade-offs.

- [ ] Audit secret handling, source privacy, bounds, prompt injection, citation integrity, timeout, cancellation, retries and hosted spending/rate limits. Safety is implemented during each phase; this is the final review.
- ✅ Run lint, typecheck, tests, build and focused Playwright flows. Keep ordinary CI free of paid calls and heavy model downloads; opt-in integration smoke tests separately.
- ✅ Deploy to Vercel; test fresh browser and no-key experience, PDF errors and hosted-disabled state. Verify limits with deployed settings, not just local tests.
- [ ] Include synthetic WAWM support, Academy tutor and Assure text-observation scenarios; optional Baka-chan loan policy. Explain Assure photo verification is out of scope.
- ✅ Update README with actual working features, demo URL, measured results, known failures, real Codex usage, actual time and one next improvement. Keep core easy to run. Review repository for secrets and private data.

**Done when:** a reviewer can run the core, read the code, inspect actual evidence and tests, and understand limits. Submit the working repo even if optional phases are incomplete.

## 🧭 Architecture decisions

- One TypeScript repo; engine independent of React/Next.js; CLI, UI and benchmarks reuse it. Keep modules small, avoid unnecessary abstractions.
- Full scan first; benchmark BM25 before adopting it. Add embeddings only if they address measured retrieval failures.
- Local text/PDF processing and local NLI; Next.js server functions only for hosted inference. No dedicated backend or remote database.
- Static examples and official benchmark JSON in Git. Browser memory first, optional IndexedDB for history. No permanent server filesystem storage.
- No login, billing, teams, queues, vector database or extra infrastructure for the take-home. If a safety requirement needs a service not available, disable the hosted feature rather than bypass it.

## 🤝 How Codex and I work

1. Read README, AGENTS, assignment, architecture, limitations and this roadmap. Inspect current code and tests.
2. For the requested phase only: explain the problem, propose a small plan, alternatives, risks and tests in plain English. Stop for my review before coding.
3. Write meaningful failing tests for new behaviors where practical; implement the smallest correct change, then refactor. Never change expected labels to hide a failure.
4. Run `npm run check` and `npm run build`; report actual output, what was not run, and any remaining limitations. Explain changed files and trade-offs. Ask before new dependencies or major architecture changes.
5. Update phase checkboxes only after evidence supports them; record actual progress and suggested commit message. Do not claim tests or deployment passed without evidence. No automatic commit/push unless requested.
6. Before moving on, I should be able to explain the data flow, why we chose this solution, where it breaks, and how to test it.

**Success is a working, understandable checker with honest evidence—not a long feature list.**
