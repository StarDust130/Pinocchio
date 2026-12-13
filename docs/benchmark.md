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

In the web app, open Benchmark to inspect the saved Node diagnostic refresh. The report selector also offers the historical comparison, baseline and Deep sample. Choose a suite, engine and track to run locally. Select a category or scenario to narrow the run. You can cancel, export the selected report or open a case in Playground. Semantic uses the existing worker and cache and requests consent on a cache miss. **Published report** loads a static measurement. **Run benchmark** starts new inference. Advanced settings control the track, case filters and sample size. The sample takes the first three matching scenarios in fixture order, or fewer if filtered. The v1 held-out sample covers collection, voucher and invoice. It is a repeatable smoke check with limited domain coverage.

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

Start the local server with `npm run dev:deep`. Only development loopback requests with matching Host and Origin are eligible. The browser checks availability before showing consent. A separate PUT enrolls a run identity on the server. POST requests pass the original Deep route validations. The server verifies the selected fixtures and track and meters every attempt, including retries. Credentials remain on the server. The production route rejects benchmark enrollment and benchmark headers.

Local development has unlimited starts and no shared daily or per-process provider counters. The ignored `.pinocchio/benchmark.json` ledger keeps authorized run settings, charges against each run's reserve, and retry deadlines across server restarts. A matching resume reuses its run identity across UTC midnight. The server locks each ledger transaction and fails closed on unreadable state.

The reserve charges two planning cents per Gateway attempt and one per Cloudflare attempt. This is a hard limit on estimated units, not a provider invoice guarantee. A smaller reserve can stop a run before completion. Check unknown usage, failed attempts and the actual provider dashboards before spending more. Concurrency defaults to two checks. Backend retries use capped exponential backoff with jitter. A prolonged throttle pauses scheduling. The local CLI saves the checkpoint, waits for the provider's retry deadline, and resumes unfinished cases with one worker. Browser runs can still be resumed manually. Each active pass has a 15-minute deadline.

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

The [historical published comparison](../public/benchmark-held-out-all.json) is one Node run on 18 held-out answers. The JSON records the exact hardware, configuration, signature, UTC start, model and predictions. All 72 gold claims remain in each denominator. The labels are provisional.

| Engine | Correct | Scenario bootstrap 95% interval | False approvals | Extra supported spans | Median per answer |
| --- | --- | --- | --- | --- | --- |
| Quick | 5/72 (6.9%) | 1.4–12.5% | 0/41 | 0 | 0.51 ms |
| Semantic | 23/72 (31.9%) | 20.8–44.4% | 0/41 | 1 | 191.4 ms |
| Deep | 63/72 (87.5%) | 77.8–95.8% | 3/41 | 3 | 1,422.2 ms |

The report is incomplete. Deep attempted every answer, but two invalid citations on the pet-sitter case produced errors. Four gold spans were missing and three genuinely uncertain claims received false approvals. Each answer received an operational rejection. The results have not been tuned or rerun to remove these failures.

Two Gateway cooldowns required explicit resumes. Three of 23 Gateway attempts returned rate limits with unknown charges. Recorded charges totaled $0.0033061 for the other attempts with 15,337 reported input tokens and 4,431 output tokens. The synthetic references fit the full-context path, so there were no Cloudflare calls. Active runner time across all three engines was 33.26 seconds. About 2 minutes 40 seconds elapsed including cooldowns and manual resumes. The 10–20 second target was not achieved. The last report retains the earlier failed attempts alongside recovered cases.

## V1 diagnostic refresh

The [r2 report](../public/benchmark-held-out-all-r2.json) measures commit `c50bf005f8aa728ad1bfb4c3eb1c07f9959e54a7` on all 18 v1 held-out scenarios and all 72 gold claims, end to end. Prior inspection makes this a diagnostic suite. Both runs used Node v26.13.1 on an AMD Ryzen 5 5500U. The refresh used the hash-checked DeBERTa XSmall Q8 bundle locally and Gemini 2.5 Flash-Lite through Gateway. The report records the engine fingerprint, model revision, policy and per-case results.

| Metric, historical → refresh | Quick | Semantic | Deep |
| --- | ---: | ---: | ---: |
| Correct verdicts out of 72 | 5 → 8 | 23 → 26 | 63 → 65 |
| False approvals on matched claims | 0 → 0 | 0 → 0 | 3 → 3 |
| Extra supported predictions | 0 → 0 | 1 → 0 | 3 → 0 |
| Abstentions | 71 → 68 | 51 → 49 | 1 → 2 |
| Matched gold spans out of 72, as recorded | 72 → 72 | 72 → 72 | 66 → 72 |
| Extra predicted spans | 1 → 0 | 1 → 0 | 3 → 0 |
| Extraction F1, as recorded | 99.3% → 100% | 99.3% → 100% | 93.6% → 100% |
| Correct final evidence out of 53 | 1 → 4 | 15 → 18 | 37 → 40 |
| Warm p50 / p95 per answer | 0.51 / 8.42 → 0.55 / 9.55 ms | 191 / 316 → 195 / 282 ms | 1.42 / 3.66 → 1.35 / 2.91 s |

Historical Deep extraction excluded rows with failed verification. Four gold spans were missing and two more were lost from the historical extraction count by that scoring convention. The current scorer counts all three extracted spans with invalid citations on the pet-sitter case and marks their verdicts as errors. All engines attempted every scenario. The refresh retains its incomplete status, with zero missing or unrun claims and three Deep citation errors. Deep falsely approved the same three matched claims in both runs, one each in invoice, meter and replica. Deep rejected 17 answers and sent one to review.

Deep used concurrency one, a 32-attempt Gateway cap and zero Cloudflare allowance. The $0.64 reserve was a planning bound. The checkpoint recovered after two Gateway rate limits at their respective retry times. Gateway attempts went from 23 to 21, unknown-charge attempts from three to two, and reported charges from $0.0033061 to $0.0032966. Reported input tokens went from 15,337 to 15,498 and output tokens from 4,431 to 4,367. Both runs made zero Cloudflare requests. The refresh took 35.20 seconds of active runner time and about 143 seconds including cooldowns. Semantic initialization took 2.40 seconds and recorded NLI assessments went from 238 to 226.

Use the full-run command above with `--gateway 32 --cloudflare 0 --max-usd 0.64 --concurrency 1` and fresh output paths to reproduce the refresh policy. Resume the same run from its last checkpoint after any recorded cooldown.

## V1 reliability diagnostic

The [r3 report](../public/benchmark-held-out-all-r3.json) reruns all three engines on the same 18 scenarios and 72 labels as r2. This is a diagnostic comparison on inspected, provisional cases. Both historical reports remain available.

| Metric | Deep r2 | Deep r3 |
| --- | ---: | ---: |
| Correct verdicts | 65/72 | 66/72 |
| False approvals | 3 | 1 |
| False contradictions | 0 | 1 |
| Strict final evidence | 40/53 | 41/53 |
| Technical claim errors | 3 | 3 |
| Warm p50 / p95 | 1.35 / 2.91 s | 1.36 / 5.26 s |
| Gateway attempts | 21 | 21 |
| Known Gateway charges | $0.0032966 | $0.0032974 |

Quick and Semantic matched 8 and 26 verdicts respectively, the same as r2. All cases were attempted. R3 retains failed status because three pet citations failed validation. A meter claim still falsely passed. The replica result changed from false support to false contradiction because the conflicting records did not establish the active value. The invoice deadline wording still received uncertainty. Two throttled Gateway attempts had unknown charges, and the checkpoint resumed twice. All cases fit full context, so these runs did not measure hybrid retrieval or use Cloudflare.

### Refined engine smoke checks

Two synthetic references separate from the v1 diagnostic cases were checked locally using real providers. They are engineering probes and do not measure independent accuracy.

| Probe | Observed result | Gateway attempts and known cost |
| --- | --- | --- |
| Archive badge and prerequisite | Both paraphrases supported and full-reference Accept in 2.03 s | 1 · $0.0001173 |
| 75-page ceramics vault PDF, initial check | Hybrid judged the old rule supported. The selected-passage decision was Review. | 1 · $0.0005304 |
| Same PDF with explicit revision validation | Page 75 reached the judge. The model still omitted it, and validation returned an incomplete Review. The one-judgment probe capped repair. | 1 · $0.0005399 |

Each long-document check used four Cloudflare preparation requests and one query request. The last preparation took 10.75 s and the warm check took 3.91 s. Each recorded roughly 2.84 Neurons across preparation and lookup, with dollar charges unavailable. A separate local rerun matched 8/72 verdicts for Quick and 26/72 for Semantic.

### Withdrawn v1.4 diagnostic

The withdrawn run measured all three engines on 18 scenarios and 72 claims. Two Deep citation errors left it in failed status. The raw measurement is retained locally in `.pinocchio/withdrawn-v14.json`.

| Engine | Correct verdicts, v1.3 → v1.4 | False approvals | Strict evidence matches | Warm p50 / p95, v1.4 |
| --- | ---: | ---: | ---: | ---: |
| Quick | 8/72 → 8/72 | 0 → 0 | 4/53 → 4/53 | 0.58 / 10.06 ms |
| Semantic | 26/72 → 26/72 | 0 → 0 | 18/53 → 18/53 | 228 / 430 ms |
| Deep | 66/72 → 65/72 | 1 → 0 | 41/53 → 38/53 | 1.44 / 3.08 s |

Deep's v1.3 p50/p95 was 1.36/5.26 s. Known Gateway charges went from $0.0032974 for 21 attempts to $0.0036217 for 25 attempts. Two throttled attempts have unknown charges. The run resumed twice after provider cooldowns. No Cloudflare calls were needed for these references.

The remaining misses include two collection claims where conflict validation withheld a decision, an invoice deadline with competing scopes, a ferry claim that should have remained uncertain, two invalid pet citations, and an unresolved replica conflict incorrectly labeled contradicted. The unchanged diagnostic labels informed earlier development. These measurements do not establish unseen accuracy.

Comparing the saved claim rows isolates three regressions:

- **Warehouse opening times (two claims).** Validation treated a different warehouse's time as competing evidence and withheld both verdicts after repair. Conflict hints now preserve named scope before comparing values.
- **Seasonal ferry (one claim).** Gemini labeled a schedule with an unresolved season boundary unsupported. The judge instructions distinguish facts that are absent from rules that exist but have unresolved applicability.
- **Persistent misses.** The pet repair still failed actor citation validation on two pronoun claims. The saved report records the validator's feedback but does not preserve the rejected citation IDs, so it cannot establish whether Gemini omitted the antecedent or cited a chain the validator rejected. Repair now receives candidate antecedent IDs. Gemini treated competing replica values as a contradiction despite the unverified active configuration, and treated the invoice deadline as uncertain. The updated prompt distinguishes an unresolved active value from a claim that fails under every applicable rule.

Claim alignment did not regress on these cases. All references fit full context, so hybrid retrieval was outside this comparison. The meter false approval and one pet contradiction improved in the withdrawn run. The recovered pet contradiction still missed the strict evidence target.

The earlier replacement attempt recovered both warehouse verdicts. Quick and Semantic finished with 8/72 and 26/72. Deep recorded 39 correct, four request errors and 28 unrun claims before hitting the checkpoint's five-resume limit after Gateway throttling and local contention. The provisional invoice judgment remained uncertain. This incomplete attempt stays local in `.pinocchio/replacement-final-result.json`.

The [Refined report](../public/benchmark-held-out-all-r4.json) completed scoring all 72 claims after two automatic cooldowns. Quick scored 8, Semantic 26, and Deep 67. Deep had zero false approvals, two citation validation errors, and 40 of 53 strict evidence matches, compared with 41 for v1.3. Deep p95 was 2.71 seconds and known Gateway cost was $0.00362224. The five misses were two rejected actor citations, uncertainty about a deadline that every cited policy contradicts, a replica conflict marked contradicted despite an unresolved active value, and a wrong replica count marked unsupported instead of contradicted. Benchmark Lab retains the failed status and offers the full report alongside v1.3.

A separate 44-page synthetic observatory reference exercised real hybrid search. Deep correctly rejected a winter claim citing the amendment on page 44. Four Cloudflare indexing requests and one query used about 3.29 Neurons in total. The successful Gateway judgment cost $0.0004183.

A full-context probe checked a glass-negative transfer procedure and a two-day release paraphrased as 48 hours. After the Gateway cooldown, Deep supported both claims and returned Accept. The successful judgment took 1.45 s at the Gateway and cost $0.0001323.

After the Refined benchmark finished, a separate live probe checked a paraphrased permission to transport a replica across two documents. Deep returned Accept with complete citation validation. The other document's restriction applied to original specimens. This probe was outside the benchmark.
