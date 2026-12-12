# Architecture (planned)

Reference + answer → claim extraction → evidence retrieval → verifier → verdicts and evidence → decision/report.

The core engine must work outside Next.js. CLI, playground, sandbox and benchmarks use the same evaluator. Quick is always available. Semantic optionally downloads a quantized NLI model in a browser worker; Node benchmarking needs its own runtime adapter. Deep calls a server-only Jev/LLM adapter with explicit user consent.

Use full-document scans for small inputs, then benchmark BM25 if needed. Do not use similarity as proof. Preserve entity, qualifiers, exceptions and source offsets. A quote existing in the source is necessary but not sufficient to prove a claim. Unsupported means evidence does not establish the claim; uncertain means the checker cannot decide. Never silently downgrade modes.

Static examples and versioned benchmark JSON in Git. Session memory first; IndexedDB only if history matters. No remote database. Hosted endpoints must remain disabled until persistent/platform rate limiting, spending limits, input caps, timeouts and privacy notices are configured. Never expose API keys. Use text-based PDFs only at first.

Evaluate the evaluator using human-reviewed held-out documents. Report claim extraction, evidence retrieval, verification, false acceptance, abstention, latency and cost separately. Compare modes on identical claims as well as end-to-end answers.

frty2 inspiration: WAWM policy responses; Academy software instructions; Assure structured observations vs. inspection decisions. These are synthetic examples, not claims about internal systems.
