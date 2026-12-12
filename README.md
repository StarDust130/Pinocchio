# Pinocchio 🤥

**Every claim needs proof.**

Pinocchio checks whether an AI answer is supported by its source documents. It points out contradictions, unsupported claims and uncertainty, and shows the evidence behind each verdict.

Built for the SafeAI **Grounded or not** take-home. The goal is a small, trustworthy evaluator, with optional experiments inspired by real AI products.

## 🚦 Current status

Phase 0 — setup complete. The initial GitHub CI run for `b83d188` passed. The current engine is a sentence-matching baseline, not a complete claim-level evaluator. Quick mode exists in limited form; all other features below are planned, not shipped.

## 🚀 Run locally

Use Node.js matching `.nvmrc` and npm. The lockfile is the source of truth for dependencies.

```bash
npm ci
npm run dev
```

Open http://localhost:3000. No API key or model download is needed for the baseline.

```bash
npm run evaluate -- --reference datasets/policy.txt --answer datasets/answer.txt
npm test
npm run check
npm run build
```

## 🔍 What does it do?

Reference: Returns are allowed within 30 days. Used products cannot be returned.

AI answer: Returns are allowed within 30 days. Used products can be returned. Refunds are instant.

| Claim | Target verdict |
| --- | --- |
| Returns within 30 days | Supported |
| Used products can be returned | Contradicted |
| Instant refunds | Unsupported |

This is an illustrative target, not a measured result from the current baseline. A fourth verdict, **uncertain**, means the checker cannot reliably decide.

## 🧠 How it works

```text
Reference + AI answer
  → extract claims and source passages
  → find relevant evidence
  → verify each claim
  → validate evidence and choose verdicts
  → return scores, reasons and a decision
```

The evaluator is independent of the web UI. The CLI, Playground, Sandbox and benchmark will share the same core engine.

| Mode | Plan |
| --- | --- |
| ⚡ Quick | Local rules; no model or API key. |
| 🧠 Semantic | Rules + optional quantized local NLI model. |
| 🔬 Deep | Rules + hosted Jev decision model, with selective LLM escalation. |

Groundedness is the fraction of extracted factual claims that are supported, not a probability of truth. No factual claims means N/A. Relevance and completeness require extra inputs and are separate scores. A serious contradiction must not be hidden by a good average score.

## 🧪 Planned product

- **Playground:** editable examples, pasted text, text-based PDFs, evidence highlights and report export.
- **Agent Sandbox:** real AI answers, strict/balanced/stress-test profiles, monitoring and bounded guardrails.
- **Benchmark Lab:** human-reviewed examples, measured accuracy, false acceptance, abstention, latency and cost; inspect failures.

## 🛠️ Stack

Next.js, TypeScript, Tailwind, shadcn/ui, Vitest, Playwright. PDF.js for PDF text, Transformers.js for local NLI, AI SDK/Gateway for optional hosted inference, IndexedDB/Dexie only if local history is useful. No dedicated backend, remote DB or login required.

## 🗺️ Roadmap

See [docs/roadmap.md](docs/roadmap.md) for phase goals, acceptance checks and Codex workflow. [AGENTS.md](AGENTS.md) contains agent instructions. Also read [assignment](docs/assignment.md), [architecture](docs/architecture.md) and [limitations](docs/limitations.md).

## 🔒 Privacy and limitations

Local modes should keep document content on-device. Hosted modes require explicit consent and must be disabled until server-side secrets, rate limits, budget limits and request bounds are ready. Never log raw private documents by default. No evaluator is perfect; similar words are not proof, exceptions can be missed and model confidence can be wrong.

## 🎯 Production inspiration

WAWM: policy-grounded customer answers. Academy: software instructions checked against documentation and app state. Assure: text-based inspection observations checked against requirements. These are synthetic examples, not claims about frty2's internal implementation. Photo verification is outside the initial scope.

## 📝 Before submission

Keep the required core runnable without a paid API. Publish real benchmark results only. Record actual time spent, what Codex generated, what was reviewed or changed, known failures and one improvement. Do not claim unfinished work is complete.
