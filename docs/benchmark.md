# Benchmark Lab

The Playground measures groundedness in one answer. The Benchmark Lab measures how often the evaluator agrees with independently prepared gold verdicts. A gold contradiction correctly identified is a pass. A gold uncertainty correctly identified is also a pass.

## Data and review

Wooden Notebook v1 contains 30 synthetic scenarios and 120 claims across customer support, education, equipment inspection, general documents, everyday facts and technical documentation. The documents and AI-answer-style text are illustrative, with no customer data or integrations.

The examples and verdicts were AI-authored by reading the reference documents before running either engine. No human review has taken place. The inspector shows the claim wording, verdict, supporting source ranges and reasoning behind each label. Ambiguous gold claims carry a review flag.

| Dataset | Purpose | Scenarios | Claims |
| --- | --- | ---: | ---: |
| Demo | Playground walkthroughs, outside the lab | — | — |
| Development | Investigate failures and build fixes | 6 | 24 |
| Validation | Compare changes and calibrate policies | 6 | 24 |
| Held-out | Independent baseline on distinct document families | 18 | 72 |

The [gold fixtures](../datasets/benchmark-cases.ts) and [dataset fingerprints](../datasets/benchmark-freeze-v1.json) were frozen before scoring. Tests verify those hashes, original offsets, IDs and absence of identical normalized source texts across splits. Scenario families were separated by authoring judgment. This does not detect semantic near-duplicates automatically. The earlier [engineering audits](engineering-audit.md) remain separate.

If a held-out case informs an engine change, treat the suite as diagnostic and create a new held-out version. Correct genuine label errors in a new version with a documented reason. Keep earlier labels and measurements reproducible.

## Tracks and metrics

End-to-end runs use the full answer and match predictions one-to-one by original UTF-16 span, allowing boundary whitespace and final punctuation differences. A single merged prediction can miss multiple gold claims. Unmatched predictions count as extras, including duplicates. Unresolved compounds are reported separately.

Atomic runs pass one prepared standalone claim directly to the same verifier, skipping answer extraction. Each call gets its own comparison budget and lacks answer-level context, so track differences can reflect more than extraction.

| Metric | Calculation |
| --- | --- |
| Verdict accuracy | Matching verdicts ÷ all gold claims. Missing, failed and unrun claims stay in the denominator. |
| Supported precision | Correct supported predictions ÷ all supported predictions, including extra approvals. |
| Contradiction recall | Matching contradictions ÷ all gold contradictions. Missed contradictions count every gold contradiction without a matching verdict. |
| False approval rate | Incorrectly supported gold claims ÷ all gold claims other than supported. |
| False contradiction rate | Incorrectly contradicted gold claims ÷ all gold claims other than contradicted. |
| Coverage and abstention | Matched non-uncertain verdicts ÷ gold claims, and matched uncertain verdicts ÷ gold claims. Missing, errors and unrun account for any remaining share. |
| Unnecessary uncertainty | Wrong uncertain verdicts, also reported as a rate over non-uncertain gold claims. Correct uncertainty is separate. |
| Extraction precision, recall and F1 | Matched spans ÷ predictions, matched spans ÷ gold spans, and their harmonic mean. End-to-end only. |
| Observed retrieval recall | All gold quote ranges found across scored NLI candidates or Deep's offered ranges ÷ gold claims with evidence and observable retrieval. Rule shortcuts lack comparable candidate traces. |
| Final evidence correctness | Correct verdict with all gold ranges covered and no unrelated final quote ÷ all gold claims with gold evidence. |
| Warm p50 and p95 | Nearest-rank percentiles across successful calls after setup. End-to-end times one answer. Atomic times one standalone claim. |

New reports count a matched span even if its judgment later fails validation. That claim still counts as an error for verdict accuracy. The default `strict-v1` checks the primary ranges using containment and rejects unrelated final quotes. The runner option `scoringVersion: "adjudicated-v2"` requires exact spans and allows supplied alternative proof sets. It records unfamiliar citations for review, excludes them from automatically scored evidence, and reports uncertainty context separately. The runner validates quotes against their source. Passing alternatives to the runner assumes the caller already reviewed them. The draft review workflow still requires human approval.

The new JSON metrics split retrieval by path, count assessed NLI pairs, and report class precision and recall. Reused assessments can outnumber model calls. For local engines, answer acceptance is an all-predictions-supported proxy. Missing claims in such answers are counted separately. Deep uses the actual coverage-aware decision. Historical JSON remains unchanged. See the [engine pass measurements](engine-pass.md).

Zero denominators display N/A. The confusion matrix distinguishes missing predictions, errors and unrun claims. Category totals include every claim in each tagged scenario and can overlap. Setup measures initialization and any asset loads during setup. Compare latency within a runtime. Node CPU and browser WASM have different runtime and transport costs.

## Run and reproduce

In the web app, open Benchmark to inspect the saved Node baseline without the model. Choose a suite, engine and track to run locally. Select a category or scenario to narrow the run. You can cancel, export the selected report or open a case in Playground. Semantic uses the existing worker and cache and requests consent on a cache miss. **Published report** loads a static measurement. **Run benchmark** starts new inference. Advanced settings control the track, case filters and sample size. The sample takes the first three matching scenarios in fixture order, or fewer if filtered. The v1 held-out sample covers collection, voucher and invoice. It is a repeatable smoke check with limited domain coverage.

The current tab keeps its latest local report, settings, checkpoint, search and view in session storage. Leaving aborts active work. Reloading never starts paid work. Resume checks the run identity, exact ordered selection, engine signature, runtime, model, scorer, policy and checkpoint digest before continuing. A fresh run replaces the session report. Export it first to keep another copy. Clear results removes Lab state. Closing a tab normally clears it, but browser session restore may retain data. Storage can be unavailable or full. A failed write leaves only the last successfully saved checkpoint, and in-flight requests can still incur charges.

The Technical tab derives a 95% percentile interval for accuracy from each complete report without changing the JSON. Seed 1729 initializes a 32-bit linear congruential generator. Each of 2,000 replicates draws as many scenarios as the suite contains with replacement, keeping each scenario’s claims together. The ratio of total correct to total claims is computed for each replicate. The bounds use nearest ranks 50 and 1950. Fewer than two scenarios gives N/A. Repeated or related families, tiny samples and label errors can make these bounds misleading.

False approval means that a checker marked a non-supported gold claim supported. People may rely on that incorrect statement. A downstream acceptance decision applies to a whole answer and can still reject it because another claim conflicts. The three-case [Deep sample](../public/benchmark-deep-sample.json) illustrates this distinction. It had one false approval but zero answer-level acceptances. The sample matched 11 of 12 claims, with a median of 2,603 ms per answer and 4.50 seconds total. Three Gateway requests reported $0.0005179, 2,379 input tokens and 700 output tokens. No Cloudflare calls were needed. See the [v2 review workflow](benchmark-review.md) before using new labels.

~~~bash
npm run benchmark -- --suite development --track end-to-end
npm run benchmark -- --suite held-out --case pet --track atomic
~~~

For Semantic, supply the pinned DeBERTa XSmall Q8 bundle from the revision in the report, keeping the original tokenizer and ONNX file layout. The CLI checks asset hashes and works offline. Pass a new output path to preserve earlier results.

~~~bash
npm run benchmark -- --engine both --suite held-out --track both --model /path/to/pinned-deberta-q8 --out benchmark-reproduction.json
~~~

The [saved baseline](../public/benchmark-wooden-notebook-v1.json) records the SHA-256 signature of engine and runtime sources, dataset fingerprint, model version, hardware, setup and check latency, and original predictions. The schema version is independent of the dataset version.

### Opt-in Deep runs

Start the local server with `npm run dev:deep`. Only development loopback requests with matching Host and Origin are eligible. The browser checks availability and the remaining quota before showing consent. A separate PUT reserves a run identity on the server. POST requests still pass the original Deep route validations. The server verifies the selected fixtures and track and meters every attempt, including retries. Credentials remain on the server. The production route rejects benchmark enrollment and benchmark headers, so live Deep runs remain local-only.

The ignored `.pinocchio/benchmark.json` ledger allows three full starts and six samples of up to three cases per UTC day, shared across tracks. A start is counted at enrollment. A matching resume before midnight UTC reuses the same slot. The shared daily ceiling is 48 Gateway and 112 Cloudflare attempts. The per-process caps still apply, with minute limits of 16 and 32 respectively. A restart does not reset the ledger. The server locks each ledger transaction and fails closed on unreadable state. This is a local guard for a trusted developer with access to the machine.

The reserve charges two planning cents per Gateway attempt and one per Cloudflare attempt. This is a hard limit on estimated units, not a provider invoice guarantee. A smaller reserve can stop a run before completion. Check unknown usage, failed attempts and the actual provider dashboards before spending more. Concurrency defaults to two checks. Backend retries use capped exponential backoff with jitter. A prolonged throttle pauses scheduling. Wait until the indicated time before resuming with reduced concurrency. Each invocation has a 15-minute deadline. Up to five explicit resumes are supported.

~~~bash
npm run benchmark -- --engine deep --sample --gateway 6 --cloudflare 0 --max-usd 0.12 --allow-cloud --out sample.json
npm run benchmark -- --engine all --model /path/to/pinned-deberta-q8 --suite held-out --track end-to-end --gateway 24 --cloudflare 0 --max-usd 0.48 --allow-cloud --checkpoint progress.json --out run.json
npm run benchmark -- --engine all --model /path/to/pinned-deberta-q8 --suite held-out --track end-to-end --gateway 24 --cloudflare 0 --max-usd 0.48 --allow-cloud --resume progress.json --checkpoint continued.json --out resumed.json
~~~

Use fresh paths for every output. Add `--deep-url http://127.0.0.1:3433` for a different local port. The examples use short v1 sources. Indexed inputs require a Cloudflare allowance. A separate sample is a new measurement. On resume, successful cases and standalone claims are kept. Requests interrupted before a response can consume budget without appearing in client totals. The JSON wall time sums active runner invocations and excludes time between manual resumes. Compare the UTC start and finish separately for elapsed time.

## What the baseline found

On 72 held-out gold claims, Quick matched 5 verdicts and Semantic matched 23. Each engine produced the same verdict totals on both tracks. Quick missed 18 contradictions and Semantic missed 10. Semantic also made two false contradictions. Neither engine made a false approval on this set, and both often abstained. All 72 end-to-end gold spans were matched. Each engine also produced one extra prediction.

This is one small synthetic English suite. It does not estimate general production accuracy. Candidate recall is conditional on observed retrieval. Evidence scoring compares authored ranges, so alternative valid citations may fail. The v1 labels remain provisional. The Technical tab computes uncertainty intervals from the original scenario rows. The historical report contains Quick and Semantic measurements only.

## Adaptive Deep comparison on v1

The default [published comparison](../public/benchmark-held-out-all.json) is one Node run on the same 18 held-out answers. The JSON records the exact hardware, configuration, signature, UTC start, model and predictions. All 72 gold claims remain in each denominator. The labels are provisional.

| Engine | Correct | Scenario bootstrap 95% interval | False approvals | Extra supported spans | Median per answer |
| --- | --- | --- | --- | --- | --- |
| Quick | 5/72 (6.9%) | 1.4–12.5% | 0/41 | 0 | 0.51 ms |
| Semantic | 23/72 (31.9%) | 20.8–44.4% | 0/41 | 1 | 191.4 ms |
| Deep | 63/72 (87.5%) | 77.8–95.8% | 3/41 | 3 | 1,422.2 ms |

The report is incomplete. Deep attempted every answer, but two invalid citations on the pet-sitter case produced errors. Four gold spans were missing and three genuinely uncertain claims received false approvals. Each answer received an operational rejection. The results have not been tuned or rerun to remove these failures.

Two Gateway cooldowns required explicit resumes. Three of 23 Gateway attempts returned rate limits with unknown charges. Recorded charges totaled $0.0033061 for the other attempts with 15,337 reported input tokens and 4,431 output tokens. The synthetic references fit the full-context path, so there were no Cloudflare calls. Active runner time across all three engines was 33.26 seconds. About 2 minutes 40 seconds elapsed including cooldowns and manual resumes. The 10–20 second target was not achieved. The last report retains the earlier failed attempts alongside recovered cases.
