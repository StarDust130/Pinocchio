# Known limitations

- Baseline uses sentence segments, not atomic claims. It may count non-factual sentences.
- Exact matches can miss exceptions elsewhere in a document.
- Narrow negation rules are not general contradiction detection.
- Paraphrases, numbers, context and unsupported claims need stronger verification.
- The unsupported example is a known baseline miss; do not count abstention as correct.
- The score is a supported-sentence rate in this starter, not a calibrated truth probability.
- No measured model accuracy or latency yet. No production guarantees.

Next: establish a labeled benchmark and improve the core, then compare semantic approaches.
