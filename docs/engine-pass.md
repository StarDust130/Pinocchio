# Engine diagnostics

The starting tree was clean at `a01d857bc0203cd2ca4ff339c97486876e97a03f`. All measurements below are diagnostics. The labels are provisional, and the inspected v1 held-out set is unsuitable for independent evaluation. I left the historical JSON and Lab UI intact. No model, index format, dependency, authorization setting or spending limit changed.

## What changed

- Sentence detection now handles common physical PDF wraps while slicing immutable source text. Simple lists retain the raw answer spans and reconstruct shared wording for verification. Collective and conditional statements can still require review.
- Quick compares explicit dates, durations, disjoint bounds, ranges, mandatory actions, temporal prerequisites and named list members. A different item in an open list does not exclude the requested one. Nearby restrictions still matter.
- Semantic ranks rare terms higher, reserves a counterexample slot, and divides 24 comparisons among unresolved claims. A score can be reused for identical premise and hypothesis text while each source retains its own assessment. A missing or oversized comparison cannot count as neutral evidence.
- Deep checks joint actor citations, identical measurement frames, conflicting values and changed triggers. It reserves revision evidence even for undated questions and keeps distinct page locations. Unresolved same-scope conflicts receive contextual quotes without a validation error. The prompt asks for contrary evidence and explicit precedence. Gateway retries stop on quota signals even when wrapped in a transient status. Cloudflare stops on a 429 without a retry window.
- The runner separates matched spans from technical failures, supports opt-in exact alternative proof sets and reports class metrics, contextual evidence, retrieval paths and answer decisions. The draft still needs review and a frozen import before use as a human-approved benchmark.

## End-to-end comparison

Node v26.13.1, Linux x64, AMD Ryzen 5 5500U, 12 logical cores. Each local run used the six development and six validation cases, with separate process setup for each suite. The cloud comparison used only the development case `parcel`. All used strict-v1 scoring. Every gold span matched, with zero extras, errors or observed false approvals. No answer was accepted. These suites contain no gold uncertainty and no all-supported answer, so uncertainty recall and acceptance of correct answers are unmeasured here.

| Engine | Correct verdicts | Abstentions | Correct final evidence | p50 / p95 ms | Work |
| --- | --- | --- | --- | --- | --- |
| Quick before | 2/48 | 46 | 2/36 | 0.80 / 11.40 | Local rules |
| Quick after | 7/48 | 41 | 7/36 | 1.16 / 12.12 | Local rules |
| Semantic before | 14/48 | 33 | 13/36 | 183 / 208 | 130 assessed pairs |
| Semantic after | 19/48 | 29 | 17/36 | 177 / 198 | 117 assessed pairs |
| Deep before | 4/4 | 0 | 2/2 | 2861 / 2861 | 1 Gateway, $0.0001659 |
| Deep after | 4/4 | 0 | 2/2 | 2003 / 2003 | 1 Gateway, $0.0001708 |

All local gains were on development. Quick rose from 2 to 7 and Semantic from 7 to 12 there. Validation stayed at 0/24 and 7/24 respectively. Semantic removed one false contradiction, an unlisted item in an open list. Observed NLI candidate recall was 33/33 before and 28/28 after. More claims took rule shortcuts, changing the denominator. Deep used full coverage for the short case and reported 771 input and 222 output tokens before, 820 and 222 after. There is only one latency observation per Deep version. Timing differences do not establish a speedup.

The pinned Q8 Node model took 3.08 and 1.47 seconds to initialize before, 1.42 and 1.30 seconds after. Filesystem cache warmth was uncontrolled. Replaying actual development and validation scores at a shared 0.90 threshold produced one false approval. At 0.98 validation fell to 5/24. I retained 0.95 and the 0.20 opposing-evidence threshold. There is too little data to calibrate two independent thresholds reliably. Scores are model outputs, not probabilities of real-world correctness.

### Class breakdown

Each cell gives precision / recall as counts, derived from the saved confusion matrices. A dash means the denominator is zero. There were no additional extracted spans. Quick left 41 claims for review and Semantic left 29. Both local engines still miss most contradictions and unsupported claims.

| Run | Supported | Contradicted | Unsupported | Uncertain |
| --- | --- | --- | --- | --- |
| Quick before | 2/2 · 2/23 | — · 0/13 | — · 0/12 | 0/46 · — |
| Quick after | 6/6 · 6/23 | 1/1 · 1/13 | — · 0/12 | 0/41 · — |
| Semantic before | 11/11 · 11/23 | 3/4 · 3/13 | — · 0/12 | 0/33 · — |
| Semantic after | 14/14 · 14/23 | 4/4 · 4/13 | 1/1 · 1/12 | 0/29 · — |
| Deep both runs, per run | 1/1 · 1/1 | 1/1 · 1/1 | 2/2 · 2/2 | — · — |

## Additional local probes

I wrote ten provisional labels and rationales across eight new short scenarios before running either version. They include ceramics, theatre dates, an open conservation inventory, publishing approval, competing rigging weights, a greenhouse, a loom and museum services. They deliberately exercise the new grammar, so they overlap the development work conceptually. They are separate from validation and are unsuitable as a holdout.

Quick matched 1/10 before and 6/10 after. Semantic matched 4/10 before and 10/10 after, with nine then four real NLI calls. Neither version falsely approved a claim. Peak RSS for the combined Node probe process with both versions and one model was about 636 MiB. This does not isolate the memory of a single engine.

## Additional live Deep checks

Each run used Flash-Lite once through the local development route. Prepared hybrid searches used one Cloudflare query request each and reused bundled vectors. These are repeated engineering checks of known examples.

| Case | Verdicts in order | Decision | Time | Pages cited |
| --- | --- | --- | --- | --- |
| Assure inspection versions, first | Supported, contradicted | Reject | 2.14 s | 19 |
| Assure inspection versions, repeat | Supported, contradicted | Reject | 1.93 s | 19 |
| Academy invitation | Supported, supported | Review | 1.96 s | 5 |
| WAWM confirmation | Contradicted, contradicted | Reject | 2.30 s | 5, 12 |
| Harbor Survey, 100 pages | Supported, contradicted | Reject | 5.44 s | 1, 100 |

Both Assure runs preserved the original October observation and applied the new minimum to December reinspection. Academy remained under review because the search covered selected passages. The Harbor run used page text from `pdftotext` and explicit keyword search. It verified three days against 72 hours and found the distant flood-alert restriction. This checks long-document retrieval and judgment. It does not measure PDF.js reading order or hybrid retrieval on that PDF.

The five additional checks reported 18,336 input tokens, 775 output tokens and $0.0021436 in Gateway charges. The four Cloudflare queries reported 243 input tokens and approximately 0.03734 Neurons. Their dollar cost is unknown. Across all seven live checks the known Gateway cost was $0.0024803. No production service was used for benchmark execution.

## Reproduction and limitations

Local raw reports, confusion matrices, cutoff replay and per-call usage are under the ignored directory `.pinocchio/engine-pass-2026-12-13/`. The engine fingerprints start with `8a78ffa6` for baseline, `f38fd3dd` for the cloud sample and `9c6d627c` for the final local runs. After the cloud sample I tightened Semantic's exhaustive-coverage guard and anchored the physical-line regex to avoid repeatedly scanning long PDF lines. No additional cloud calls were made for those edits.

Run the following with the pinned local model directory and fresh output paths. The cloud command consumes budget and requires the authorized development server.

~~~bash
npm run benchmark -- --engine both --suite development --track end-to-end --model "$MODEL" --out development.json
npm run benchmark -- --engine both --suite validation --track end-to-end --model "$MODEL" --out validation.json
npm run benchmark -- --engine deep --suite development --case parcel --track end-to-end --gateway 2 --cloudflare 0 --max-usd 0.04 --allow-cloud --out parcel.json
~~~

Remaining risks include ambiguous actors, conditions spanning paragraphs, supersession expressed outside the selected text, unusual tables and missing image content. The rule grammar is deliberately narrow. One correct citation cannot establish that all necessary evidence was considered. A human-reviewed unseen suite remains the main requirement before any general accuracy claim.

## Verification

`npm run check` passed 302 tests and type checking, with the existing anonymous default export lint warning in `postcss.config.mjs`. The production build passed. The Quick CLI returned one supported, one contradicted and one unsupported finding on the sample pair.

All 39 Playwright tests passed using the installed Chromium headless shell (revision 1255 via `PINOCCHIO_CHROMIUM`) with `PINOCCHIO_REAL_MODEL=1` and two workers. The final Playground run took 86.071 s for opt-in download and setup, 3.509 s to reopen from cache with external model requests blocked, and 44–120 ms for five warm single-pair checks. Download time depends on the network. The browser also verified the kiln duration and loom range probes. A simulated worker crash had cleared an unchanged completed report. The workspace now restores it with an explicit notice only for the same input revision, and edits still invalidate results.

The starting baseline and Deep comparison are partial because only one scenario ran on both cloud versions. Extraction, Quick, Semantic and Deep have tested improvements with the limits above. Evaluation is partial pending human review and an independent holdout. Local verification is complete.
