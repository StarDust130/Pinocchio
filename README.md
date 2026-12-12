# Pinocchio 🤥

**Every claim needs proof.**

Pinocchio checks whether an AI answer is supported by its source documents. It points out contradictions, unsupported claims and uncertainty, and shows the evidence behind each verdict.

Built for the SafeAI **Grounded or not** take-home. The goal is a small, trustworthy evaluator, with optional experiments inspired by real AI products.

## 🚦 Current status

The Wooden Notebook playground supports local TXT and text-based PDF imports, highlighted evidence, and JSON reports. Quick uses deterministic rules in the browser and text-file CLI. Semantic adds an optional model for differently worded claims. Open Benchmark to inspect a saved held-out baseline, run the engines locally, and inspect individual failures. See the [benchmark guide](docs/benchmark.md) and [known limitations](docs/limitations.md).

## 🚀 Run locally

Use Node.js matching `.nvmrc` and npm. The lockfile is the source of truth for dependencies.

```bash
npm ci
npm run dev
```

Open http://127.0.0.1:3000. Paste or upload reference material, enter an answer, and select **Check claims**. The summary appears below the editors. Open a highlighted claim or expand its result to inspect the verdict, reason, and original source text. PDF evidence opens the relevant page and shows the exact quotation. Quick works without an API key or model download.

```bash
npm run evaluate -- --reference datasets/policy.txt --answer datasets/answer.txt
npm run benchmark -- --suite development --track end-to-end
npm test
npm run check
npm run build
```

For browser checks, install Chromium with `npx playwright install chromium`, run `npm run build`, then run `npm run test:e2e`.

### Test Deep locally

Set `AI_GATEWAY_API_KEY` in `.env.local`. The judge and embedding model default to `google/gemini-2.5-flash-lite` and `google/text-embedding-005`. Leave `PINOCCHIO_JUDGE_MODEL` and `PINOCCHIO_EMBEDDING_MODEL` unset to use those defaults, or set them to those exact values.

Set `PINOCCHIO_HOSTED_ENABLED=true` in `.env.local`, restart with `npm run dev`, and open **http://localhost:3000** or **http://127.0.0.1:3000**. You can instead run `npm run dev:deep` to opt in explicitly. Both launchers accept a port argument such as `-- 3433` and bind to the loopback interface. Keep the browser and API on the same address and port.

Select Deep and click **Agree & continue →** to grant cloud-processing consent. **Remember my documents on this device** is optional. The local setting applies only to the loopback development server. The app uses a relative API URL, so a Vercel custom domain needs no separate CORS setup. Deep inference stays closed on deployments until production abuse and spending controls are in place. If the Playground is ready but Gateway refuses a check, verify the team’s credits and model access in the Gateway dashboard.

Small references can be checked directly. For large custom references, select **Prepare search index** first. Preparation may send all extracted text to the embedding model. An unchanged prepared reference reuses its document vectors. Clearing saved data removes the browser index, and uploaded PDF originals stay in the current workspace session.

## 🔍 What does it do?

The bundled CLI example uses a 30-day returns policy. Its answer repeats the 30-day rule, claims a 60-day window, and claims that customers receive free replacements.

| Claim | Quick verdict |
| --- | --- |
| Returns are allowed within 30 days. | Supported |
| Returns are allowed within 60 days. | Contradicted |
| Customers receive free replacements. | Unsupported |

Quick also returns **uncertain** when it cannot resolve the evidence. Each reported quote includes a source ID, passage ID, and half-open offsets into the original text. Claim offsets point into the answer. Both use JavaScript UTF-16 indices.

## 🧠 How it works

```text
Reference + AI answer
  → extract claims and source passages
  → scan all reference passages for each claim
  → compare matching facts and check for conflicting context
  → return verdicts, original evidence, reasons and counts
```

The CLI and playground use the same framework-independent TypeScript evaluator.

| Mode | Availability |
| --- | --- |
| ⚡ Quick | Local rules; no model or API key. |
| 🧠 Semantic | Local rules and an opt-in NLI model in the browser. First setup needs about 123 MB for model and runtime. |
| 🔬 Deep | Restricted local cloud testing. |

Groundedness is the fraction of extracted factual claims that are supported. The detailed verdicts show what is contradicted, unsupported, or uncertain even when the fraction is high. An answer with zero extracted factual claims has a score of N/A.

## 🧪 Planned product

- **Agent Sandbox:** real AI answers, strict/balanced/stress-test profiles, monitoring and bounded guardrails.
- **Benchmark Lab follow-up:** human-review the gold labels and measure hosted cost once Deep is available.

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
