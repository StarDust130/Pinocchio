# Pinocchio 🤥

**Every claim needs proof.**

Pinocchio checks whether an AI answer is supported by its source documents. It points out contradictions, unsupported claims and uncertainty, and shows the evidence behind each verdict.

Built for the SafeAI **Grounded or not** take-home. The goal is a small, trustworthy evaluator, with optional experiments inspired by real AI products.

## 🚦 Current status

The Wooden Notebook playground supports local TXT and text-based PDF imports, highlighted evidence, and JSON reports. Quick uses deterministic rules in the browser and text-file CLI. Semantic adds an optional model for differently worded claims. Open Benchmark to compare three measured engines, explore individual failures, or resume a local run. See the [benchmark guide](docs/benchmark.md) and [known limitations](docs/limitations.md).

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

Copy the settings from `.env.example` into `.env.local`. Set `AI_GATEWAY_API_KEY` for Gemini 2.5 Flash-Lite. Set `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` for Workers AI with `@cf/google/embeddinggemma-2` (768 dimensions). Small references can use the Gemini key alone. Keep both credentials server-side.

Set `PINOCCHIO_HOSTED_ENABLED=true` and run `npm run dev`, or run `npm run dev:deep` for explicit local opt-in. Both accept a port, for example `npm run dev:deep -- 3433`. Open the loopback address printed by the server. Deployment inference stays closed pending durable abuse and spending controls.

Select Deep and click **Agree & continue →**. Deep sends the answer and full text or selected passages to Gemini through Vercel AI Gateway. For larger references, **Prepare search index** sends extracted chunks to Cloudflare Workers AI. Later hybrid checks send answer-derived queries to Cloudflare. WAWM, Academy, and Assure use bundled Cloudflare indexes. Selecting a challenge reads local assets.

**Remember my documents on this device** enables IndexedDB checkpoints. To resume after reload, reattach the same file and select **Prepare search index**. Uploaded PDF originals stay in the current workspace session. If Cloudflare is unavailable, Deep can offer an explicit **Check with keyword search** action. Results identify the coverage used.

To regenerate the synthetic example indexes with the configured Cloudflare account:

```bash
node --env-file=.env.local --import tsx scripts/prepare-deep-examples.ts --indexes-only --embed
npm test -- tests/deep-examples.test.ts tests/deep-retrieval.test.ts
```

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
- **Benchmark Lab follow-up:** review the [v2 labels](docs/benchmark-review.md) and freeze approved cases before scoring. The current comparison uses provisional v1 labels.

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
