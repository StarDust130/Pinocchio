# Quick and Semantic engineering audit

The [fixtures](../datasets/engineering-audit.json), [runner](../scripts/engineering-audit.mjs), and [version 1 measurements](../datasets/engineering-audit-v1.json) record the comparison against commit `936e213`. The held-out cases were scored after the engine changes were frozen. These synthetic cases are diagnostic, with labels assigned from the source before scoring.

| Correct verdicts, full answers | Quick before → after | Semantic before → after |
| --- | ---: | ---: |
| Development (16 claims) | 4 → 6 | 11 → 16 |
| Existing validation (8 claims) | 4 → 4 | 5 → 5 |
| Stress probes (14 claims) | 2 → 3 | 5 → 7 |
| Held out (10 claims) | 1 → 1 | 3 → 5 |
| Total (48 claims) | 11 → 14 | 24 → 33 |

| Full-answer measure | Quick before → after | Semantic before → after |
| --- | ---: | ---: |
| Matched original claim spans (48 target spans) | 44 → 48 | 44 → 48 |
| Gold evidence reached (31 supported or contradicted targets) | 29 → 31 | 26 → 30 |
| False approvals | 0 → 0 | 2 → 0 |
| False contradictions | 0 → 0 | 4 → 2 |
| Missed contradictions | 11 → 9 | 6 → 4 |
| Abstentions | 40 → 41 | 18 → 18 |
| Correct after scoring pre-separated claims (48) | 11 → 14 | 26 → 32 |

Evidence counts include scored Semantic comparisons and returned rule evidence. They do not imply that the final verdict used the right evidence. A missing claim counts as an incorrect verdict. Raw NLI with the labeled evidence remained at 32/41 correct top labels. Cases expecting uncertainty are excluded from the raw NLI score because the classifier has no uncertainty label.

On the held-out set, Semantic removed one false approval and increased false contradictions from one to two. It treated a different piano restorer and an unmentioned repair-kit accessory as contradictory. It also left the Sunday exception and two supported quantity claims unresolved. Quick extracted all ten claims but abstained on all ten. These failures remain in the results.

The measurements used the pinned DeBERTa XSmall Q8 model on Linux with one inference thread. Median full-answer time ranged from 0.24–1.94 ms across sets for updated Quick and 15.7–34.1 ms for updated Semantic. The held-out Semantic median increased from 27.3 to 34.1 ms as it checked more evidence. These local Node measurements exclude model setup and browser overhead.

The production browser suite passed all 15 tests with real Chromium WASM inference. Initial setup took 35.8 seconds, cached setup with external model requests blocked took 4.0 seconds, and five short warm checks took 40–157 ms each.

To reproduce, use the existing pinned model assets in a local directory containing `config.json`, tokenizer files and `onnx/model_quantized.onnx`. The runner prints one JSON line per claim and ends with the aggregate. It checks the original claim and quote offsets for every evaluation.

```bash
audit_model=/absolute/path/to/pinned/model
audit_baseline=$(mktemp -d)
git archive 936e213 src/engine | tar -x -C "$audit_baseline"

for suite in development validation diagnostics heldOut; do
  node scripts/engineering-audit.mjs "$audit_model" "$suite" "$audit_baseline/src/engine"
  node scripts/engineering-audit.mjs "$audit_model" "$suite"
done
```

General extraction, retrieval and NLI accuracy remain open problems. Meaning can depend on context beyond one passage, particularly for implicit exceptions, attribution, role changes and cross-references. Keep the existing model until a candidate improves these failures on fresh data at a reasonable browser cost.
