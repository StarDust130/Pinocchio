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

Zero denominators display N/A. The confusion matrix distinguishes missing predictions, errors and unrun claims. Category totals include every claim in each tagged scenario and can overlap. Setup measures initialization and any asset loads during setup. Compare latency within a runtime. Node CPU and browser WASM have different runtime and transport costs.

## Run and reproduce

In the web app, open Benchmark to inspect the saved Node baseline without the model. Choose a suite, engine and track to run locally. Select a category or scenario to narrow the run. You can cancel, export the selected report or open a case in Playground. Semantic uses the existing worker and cache and requests consent on a cache miss. Live results stay in page memory and incomplete results are labeled.

~~~bash
npm run benchmark -- --suite development --track end-to-end
npm run benchmark -- --suite held-out --case pet --track atomic
~~~

For Semantic, supply the pinned DeBERTa XSmall Q8 bundle from the revision in the report, keeping the original tokenizer and ONNX file layout. The CLI checks asset hashes and works offline. Pass a new output path to preserve earlier results.

~~~bash
npm run benchmark -- --engine both --suite held-out --track both --model /path/to/pinned-deberta-q8 --out benchmark-reproduction.json
~~~

The [saved baseline](../public/benchmark-wooden-notebook-v1.json) records the SHA-256 signature of engine and runtime sources, dataset fingerprint, model version, hardware, setup and check latency, and original predictions. The schema version is independent of the dataset version.

### Opt-in Deep samples

Select **Deep (local cloud)** and narrow the run using **Advanced run settings**. A confirmation shows the operation bound before any Gateway request. The run uses the same Deep session and guarded endpoint as the Playground, with synthetic sources and no gold verdicts sent to the judge. Opening a saved report makes no inference requests.

With the Deep development server running on loopback, the CLI can reproduce the same path without handing the CLI a Gateway key:

~~~bash
npm run benchmark -- --engine deep --suite development --case parcel --track end-to-end --allow-cloud
~~~

Pass `--deep-url http://127.0.0.1:3433` for a different local port. A sample is capped at 16 estimated cloud operations, including preparation, query embeddings and possible repair. Exceeding that bound requires a smaller subset. The run stops sending cloud requests after an evaluation error. Deep reports include warm check latency, separate preparation samples, validation and retrieval traces, operational decision counts, and available Gateway request, token and cost measurements. Unknown cost is reported separately. These samples do not establish independent accuracy.

## What the baseline found

On 72 held-out gold claims, Quick matched 5 verdicts and Semantic matched 23. Each engine produced the same verdict totals on both tracks. Quick missed 18 contradictions and Semantic missed 10. Semantic also made two false contradictions. Neither engine made a false approval on this set, and both often abstained. All 72 end-to-end gold spans were matched. Each engine also produced one extra prediction.

This is one small synthetic English suite. It does not estimate general production accuracy. Candidate recall is conditional on observed retrieval. Evidence scoring compares authored ranges, so alternative valid citations may fail. The lab has no human adjudication or uncertainty intervals. The historical report contains Quick and Semantic measurements only.
