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

Deep selects full-context judgment for small inputs and hybrid search for larger references. Gemini Flash-Lite runs through Vercel AI Gateway, and Cloudflare Workers AI provides embeddings directly. Custom indexes can resume from saved batches. WAWM, Academy and Assure have validated Cloudflare index artifacts. Public inference remains closed.

**Learn:** Specialized decision APIs, LLM judges, structured outputs, cost and failure handling.

- ✅ Server-only Next.js route with Gemini Flash-Lite judgment and a separate Cloudflare EmbeddingGemma 2 adapter.
- ✅ Treat source and answer text as untrusted. The judge returns application-assigned statement and evidence IDs, with per-finding local validation.
- ✅ Validate citations against original source ranges, enforce input bounds, and distinguish invalid or missing judgments from evidence uncertainty.
- ✅ Give contextual Accept, Reject or Review required explanations derived from the final findings. A validated contradiction can justify rejection even with selected passages.
- ✅ Require cloud consent, keep credentials server-side, bound requests and time, and report available model usage. Public hosted inference remains disabled pending durable abuse and spending safeguards.
- ✅ Verify all three example artifacts, run the three live example checks and check unfamiliar 3-page and 100-page synthetic PDFs. The 100-page example left one elapsed-time claim unresolved.

**Restricted local evaluation is available.** Independent human-reviewed accuracy and public production safeguards remain pending. A single Academy comparison gave no accuracy gain over Flash-Lite plus repair. Secondary models stay outside the runtime path.

**Explain it yourself:** When is `liquid/d1.3-ultra` preferable to a generative judge? When would we escalate? Why are probabilities not guarantees? How do Vercel Functions protect the key?

## 📊 Phase 5 — Benchmark follow-up

**Learn:** Human labels, meta-evaluation, overfitting, precision/recall and latency/cost trade-offs.

- [ ] Build a small human-reviewed dataset first (20–40 diverse cases); expand toward 100 only if labels are good. Include genuine model output and clearly labeled adversarial examples.
- [ ] Add fresh held-out cases with long documents, more difficult extraction and genuine model answers. Freeze revised labels before scoring.
- [x] Extend the runner and publish the [v1 comparison](benchmark.md#adaptive-deep-comparison-on-v1) with actual token counts, known charges and runtime. All 18 cases were attempted. Two invalid citations left the report incomplete.
- [x] Add a separate session report, explicit resume, local quotas and seeded scenario bootstrap intervals for accuracy.
- [ ] Finish [human review](benchmark-review.md) of the 30 v2 drafts, verify family separation and integrate the approved frozen export with the scoring path.
- [ ] Adjudicate alternative proof sets on the reviewed labels. Preserve historical JSON and keep large paid runs manual.

**Done when:** a human-reviewed suite and real measured Deep reports are reproducible and inspectable.

**Explain it yourself:** What is the difference between answer groundedness and evaluator accuracy? Why is false acceptance important? How do we avoid test leakage?

## 🤖 Phase 6 — Agent Sandbox

**Learn:** Live generation, offline/online evaluation and runtime guardrails.

- [ ] Use real model output grounded in selected policies, via the server-side provider route.
- [ ] Strict (source only), Balanced (normal policy-grounded support), Stress Test (deliberately induced errors, visibly labeled). No hardcoded answers disguised as live output.
- [ ] Monitor: show response and then verdict. Guardrail: buffer candidate answer, evaluate before delivery, reject/review or regenerate once and re-evaluate; safe fallback if unresolved.
- [ ] Show trace: source → candidate answer → evaluation → decision → final response. Debug candidate text stays visibly separate from delivered response.
- [ ] Reuse existing API safety, user consent and local storage strategy. No extra chatbot platform or autonomous tools.

**Done when:** a real question produces a real answer and fresh evaluation; the guardrail never delivers an unverified candidate as an approved response; provider failure is handled. Stress-test results are not normal hallucination rates.

**Explain it yourself:** Why monitor asynchronously? Why buffer guardrail output? What happens if the judge is wrong or unavailable?

## 🛡️ Phase 7 — Hardening, deployment and submission

**Learn:** Reproducible delivery and communicating trade-offs.

- [ ] Audit secret handling, source privacy, bounds, prompt injection, citation integrity, timeout, cancellation, retries and hosted spending/rate limits. Safety is implemented during each phase; this is the final review.
- [ ] Run lint, typecheck, tests, build and focused Playwright flows. Keep ordinary CI free of paid calls and heavy model downloads; opt-in integration smoke tests separately.
- [ ] Deploy to Vercel; test fresh browser and no-key experience, PDF errors and hosted-disabled state. Verify limits with deployed settings, not just local tests.
- [ ] Include synthetic WAWM support, Academy tutor and Assure text-observation scenarios; optional Baka-chan loan policy. Explain Assure photo verification is out of scope.
- [ ] Update README with actual working features, demo URL, measured results, known failures, real Codex usage, actual time and one next improvement. Keep core easy to run. Review repository for secrets and private data.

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
