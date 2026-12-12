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

## 🎨 Phase 2 — Playground and document inputs

**Learn:** A clean interface on top of a reusable engine; document provenance.

- [ ] Preload the required examples and allow editing text/answer or uploading multiple TXT/text-based PDFs.
- [ ] Parse PDFs locally with PDF.js; preserve document/page/source offsets. Reject scanned or failed extraction with a helpful message. Cap file sizes, pages and total input.
- [ ] Show each claim, verdict, exact evidence, source page and reason. Highlight evidence, show warnings, export JSON.
- [ ] Optional question for relevance; optional explicit checklist for missing required facts. Report unavailable metrics as N/A; do not infer completeness from document length.
- [ ] Session memory first; add IndexedDB via Dexie only if persistent history is worth it. Provide clear/export controls if stored. Store preferences locally.
- [ ] Accessible responsive UI, loading/error/empty states; no accounts or remote DB.

**Done when:** an unseen PDF/text and pasted answer run through the same engine as the CLI; citations point to real text; parse failures are visible; no API key needed.

**Explain it yourself:** Why parse PDFs in the browser? Where is the user's data? What is lost on refresh or clearing browser storage?

## 🧠 Phase 3 — Semantic mode

**Learn:** NLI (entailment, contradiction, neutral), retrieval versus verification, model confidence.

- [ ] Verify installed Transformers.js API, model license, pinned revision, label mapping and actual quantized download size. Proposed model: Xenova/nli-deberta-v3-xsmall (~87 MB weights, plus files).
- [ ] Optional download dialog, real progress, cancellation and cache handling. Use a Web Worker for browser inference; separate Node adapter for CLI benchmarks if supported.
- [ ] Run NLI on claim + relevant evidence (premise/hypothesis order). Respect model token limits; preserve exceptions and avoid silent truncation.
- [ ] Compare semantic and rule outputs; abstain on conflicts or weak evidence. Choose thresholds on validation data, not held-out results.
- [ ] Handle download/inference failure with an explicit warning and optional Quick fallback. Never label a fallback as Semantic.

**Done when:** real NLI executes on unseen paraphrases, browser stays responsive, mode and model metadata are accurate, and offline Quick remains available. Record measured performance; no assumption that NLI is better.

**Explain it yourself:** Why does NLI differ from embeddings? Why is neutral not always proof of unsupported? Why do we need calibration?

## 🔬 Phase 4 — Deep mode and decision policy

**Learn:** Specialized decision APIs, LLM judges, structured outputs, cost and failure handling.

- [ ] Server-only Next.js route + provider adapters; verify the current [Vercel AI Gateway](https://vercel.com/ai-gateway) decision interface and availability of `liquid/d1.3-ultra`. Pin compatible versions; do not assume experimental APIs work.
- [ ] Rules first, `liquid/d1.3-ultra` via Vercel AI Gateway for unresolved bounded classification; optional LLM for complex claim extraction and hard cases. Judge gets source text as untrusted data, not instructions.
- [ ] Validate schemas, exact evidence IDs/quotes and input bounds. Distinguish not-found evidence from failed retrieval and provider errors.
- [ ] Decision policy separates factual verdicts from accept/reject/review. Uncertain/high-risk claims do not silently pass; no automatic approval from an average score.
- [ ] Keep hosted mode off until server-side secrets, real platform/persistent rate limiting, spending controls, timeout, bounded retry, privacy notice and explicit consent work. Limit payload, claims and provider calls. Never log private text by default.
- [ ] Record actual model, latency, usage/cost (or unknown), escalation and failures. No silent mode downgrade.

**Done when:** hosted calls actually work with a configured key, mocked failures are tested, abuse protections are verified before public activation, and no-key users can still use Quick. If `liquid/d1.3-ultra` is unavailable or budget is missing, keep Deep disabled and document it rather than fake results.

**Explain it yourself:** When is `liquid/d1.3-ultra` preferable to a generative judge? When would we escalate? Why are probabilities not guarantees? How do Vercel Functions protect the key?

## 📊 Phase 5 — Benchmark Lab (evaluate our evaluator)

**Learn:** Human labels, meta-evaluation, overfitting, precision/recall and latency/cost trade-offs.

- [ ] Build a small human-reviewed dataset first (20–40 diverse cases); expand toward 100 only if labels are good. Include genuine model output and clearly labeled adversarial examples.
- [ ] Separate development, validation and held-out sets by policy document. Freeze held-out labels before scoring. Do not tune using held-out results.
- [ ] Test exact facts, paraphrases, numbers, negation, unsupported claims, mixed answers, exceptions, conflicting sources, missing facts and prompt injection.
- [ ] Benchmark the same gold claims across modes to isolate verification; also test end-to-end claim extraction and retrieval. Count missed claims, not only extracted ones.
- [ ] Report per-verdict accuracy, supported precision, contradiction recall, false acceptance among non-supported gold claims, abstention/coverage, extraction recall, evidence retrieval recall, p50/p95 latency and real API usage/cost. Include sample counts and hardware/model versions. Separate cold/warm timing and do not count errors as correct.
- [ ] Save versioned JSON results and failures; show them in the Benchmark Lab. Optional small custom benchmark only; never run a full paid benchmark on page load.

**Done when:** reproducible runner (add `npm run benchmark`), real saved reports, failures inspectable, no fabricated metrics. Document which mode is actually better and why—or say it isn't.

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
