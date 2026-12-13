<div align="center">
  <img src="public/mascot/welcome.svg" alt="Pinocchio, the little wooden fact checker" width="144" />

  <h1>Pinocchio.</h1>
  <h3>Every claim needs proof.</h3>
  <p>A little wooden puppet with a big question: <i>is that actually true?</i></p>
  <p>Check AI answers against your own documents, find the evidence, and see where the answer goes wrong.</p>

  <a href="https://pinocchio.chandrashekhar.me/"><img src="https://img.shields.io/badge/Explore_the_Playground-292C24?style=for-the-badge&logo=vercel&logoColor=white" alt="Explore the Playground" /></a>
  <a href="https://pinocchio.chandrashekhar.me/benchmark"><img src="https://img.shields.io/badge/Benchmark_Lab-647553?style=for-the-badge" alt="Benchmark Lab" /></a>
  <a href="https://pinocchio.chandrashekhar.me/docs"><img src="https://img.shields.io/badge/Read_the_Docs-B27953?style=for-the-badge" alt="Documentation" /></a>

  <br /><br />

  <a href="https://github.com/StarDust130/pinocchio/actions/workflows/ci.yml"><img src="https://github.com/StarDust130/pinocchio/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <img src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&amp;logoColor=white" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Local--first-647553" alt="Local-first" />
  <img src="https://img.shields.io/badge/Core-no_paid_API-B27953" alt="No paid API required for the core" />

  <sub>Built for SafeAI's <b>Grounded or not</b> engineering take-home · December 2026</sub>
</div>

---

## 🌱 The idea

AI can produce a convincing answer even when the source says something completely different. A similar sentence, a confident tone, or a citation alone is not proof.

Pinocchio is a **source-grounded claim checker**, not a general-purpose fact checker. Give it a reference document and an AI-generated answer. It extracts factual claims, checks them against the supplied evidence, and explains its verdict with original source quotations.

I started with the assignment's small, keyless TypeScript function and CLI, then explored what a usable evaluation product could look like — document uploads, three verification engines, a visual evidence inspector, and a reproducible Benchmark Lab.

> **The design constraint:** build as much as possible without paying for inference. Keep simple checks local, download a small model only when needed, and use cloud AI selectively for the hard cases.

## 📖 A little tour

### 01 · Playground

Paste text or attach TXT and text-based PDF documents. Choose a verification engine, check claims, and click a finding to inspect the original evidence. Built-in examples make it easy to explore without preparing your own files.

<a href="https://pinocchio.chandrashekhar.me/">
  <img src="public/SS/playground.png" alt="Pinocchio Playground — document editor, AI answer and evidence-backed findings" width="100%" />
</a>

### 02 · Benchmark Lab

Who checks the checker? Compare engines on the same labeled cases, explore errors and evidence, and inspect latency, accuracy, uncertainty and provider usage. Published measurements open instantly, without inference. Quick and Semantic can run locally in the browser; live Deep benchmarks are restricted to local development.

<a href="https://pinocchio.chandrashekhar.me/benchmark">
  <img src="public/SS/benchmark.png" alt="Benchmark Lab — visual engine comparisons and evaluation metrics" width="100%" />
</a>

### 03 · Docs

An interactive product guide explaining the engines, verdicts, examples, evidence, privacy and limitations in plain English.

<a href="https://pinocchio.chandrashekhar.me/docs">
  <img src="public/SS/docs.png" alt="Pinocchio documentation and engine guide" width="100%" />
</a>

## 🪵 Four verdicts, not a guess

<div align="center">
  <table>
    <tr>
      <td align="center" width="25%"><img src="public/mascot/static/verified.svg" width="80" alt="Verified puppet" /><br /><b>Supported</b><br /><sub>The evidence establishes the claim.</sub></td>
      <td align="center" width="25%"><img src="public/mascot/static/contradiction.svg" width="80" alt="Contradicted puppet" /><br /><b>Contradicted</b><br /><sub>The evidence conflicts with the claim.</sub></td>
      <td align="center" width="25%"><img src="public/mascot/static/missing-proof.svg" width="80" alt="Missing proof puppet" /><br /><b>Unsupported</b><br /><sub>Required support is absent within the checked scope.</sub></td>
      <td align="center" width="25%"><img src="public/mascot/static/uncertain.svg" width="80" alt="Uncertain puppet" /><br /><b>Uncertain</b><br /><sub>Evidence, context or verification is inconclusive.</sub></td>
    </tr>
  </table>
</div>

Groundedness is the proportion of extracted factual claims that are supported. It is **not** a probability that an answer is true. If no factual claims are extracted, the score is N/A. Uncertainty is a valid outcome, not something to hide.

For Deep, the answer-level decision is separate from individual claim verdicts. Retrieved evidence may support all checked claims without establishing that every exception in the document was considered.

## 🧠 Three engines. One standard of evidence.

| | ⚡ Quick | 🧠 Semantic | 🔬 Deep |
| :--- | :--- | :--- | :--- |
| **Approach** | Deterministic TypeScript rules | Rules + local natural language inference (NLI) | Adaptive full-context or hybrid retrieval + LLM judgment |
| **Runs on** | Browser / Node.js | Browser WASM worker / Node CPU benchmark | Browser orchestration + server-side AI calls |
| **Best for** | Simple facts, quantities, explicit contradictions | Paraphrases and short contextual passages | Longer policies, exceptions, multi-document reasoning |
| **Inference API cost** | None | None | Usage-based; bounded hosted checks |
| **Trade-off** | Fast and transparent, but narrow | More flexible, but model setup and memory cost | Richer reasoning, but external providers, latency and imperfect retrieval |

### ⚡ Quick — don't use an LLM when a rule will do

A framework-independent TypeScript evaluator scans the reference passages, compares recognized facts and quantities, checks conflicting context, and returns evidence-backed verdicts. It abstains when the rules cannot safely establish a result.

- No API keys, network inference, or model download.
- Shared evaluator for the browser and the CLI.
- Exact source offsets and readable rule-based reasons.

### 🧠 Semantic — bring the model to the browser

Quick's decisive findings are retained. For unresolved claims, Semantic selects relevant passages and uses a pinned, quantized **DeBERTa-v3-xsmall NLI** model to estimate entailment, contradiction and neutrality. Scope, quantities, entity alignment and competing evidence are checked before accepting model output.

Transformers.js and ONNX Runtime run in a dedicated worker. The model and runtime assets are downloaded with consent and cached when possible. The first setup can require roughly 123 MB of downloads; subsequent checks can reuse those assets.

No user document or answer needs to be sent to an inference API. The model still has limited context and comparison budgets, so difficult claims may remain uncertain.

### 🔬 Deep — spend intelligence only where it matters

Deep adapts to the size and structure of the reference instead of embedding every document or sending every page on every request.

- **Small references:** send full extracted text directly to Gemini 2.5 Flash-Lite via Vercel AI Gateway; no embedding calls needed.
- **Large references:** chunk text in a browser worker, combine BM25 keyword ranking with Cloudflare Workers AI vectors, and select relevant rules, neighboring passages, exceptions and revisions.
- **Validation:** verify structured model output, statement IDs, original citation ranges and selected consistency rules. Repair invalid findings or expand retrieval when warranted, within bounded budgets.
- **Reuse:** bundled example indexes and optional IndexedDB checkpoints avoid unnecessary re-indexing.

The embedding model is `@cf/google/embeddinggemma-2` with 768-dimensional vectors. There is no hosted vector database. Citation validation verifies that quoted text exists; it does not magically guarantee that every inference is semantically correct.

## 🏗️ Architecture

```mermaid
flowchart TD
    A[Reference text / TXT / PDF] --> B[Browser document processing]
    C[AI-generated answer] --> D[Claim extraction]
    B --> E[Source passages + original offsets]
    D --> F{Selected engine}
    E --> F
    F -->|Quick| Q[Deterministic rules]
    F -->|Semantic| N[Rules + local NLI worker]
    F -->|Deep| R{Reference fits full context?}
    R -->|Yes| J[Gemini Flash-Lite via AI Gateway]
    R -->|No| K[Local chunking + BM25]
    K --> H[Cloudflare embeddings]
    H --> V[Vector ranking + relevant context]
    V --> J
    J --> X[Structured judgment + citation validation]
    Q --> Y[Verdicts, reasons and evidence]
    N --> Y
    X --> Y
    Y --> Z[Playground highlights / JSON / Benchmark Lab]
```

### Why this architecture?

| Decision | Why I chose it | What I gave up |
| :--- | :--- | :--- |
| Local rules first | Zero inference cost, instant feedback and transparent decisions | Limited grammar and semantic coverage |
| Browser NLI | Better language understanding without paying per request or operating a model server | Initial download, device memory and CPU limits |
| Adaptive Deep | Avoid indexing tiny documents; use selected evidence for large ones | Retrieval can miss a distant exception |
| Cloudflare embeddings + AI Gateway | Separate inexpensive retrieval from hosted reasoning | Provider quotas, availability and network latency |
| IndexedDB / in-memory indexes | Reuse work without operating a vector database | Device-local storage, not shared durable infrastructure |
| Next.js route handlers | One deployment and server-side secrets; no dedicated backend | Serverless limits; durable production quotas need additional design |
| Static benchmark reports | Honest, reproducible comparisons without paying for every visitor | Published measurements represent a specific engine version and dataset |

The three modes are different points on a **speed, cost, privacy and accuracy trade-off**, not three names for the same model. The user chooses how much work the checker should do.

### Inspired by real product problems

The Deep examples are synthetic, inspired by the product areas in the take-home brief — not integrations with or claims about frty2's internal implementation.

| Example | What it tests |
| :--- | :--- |
| **WAWM · Customer support** | Refunds, policy exceptions, shipping rules and accurate customer answers |
| **Academy · Training** | Documentation-grounded instructions, permissions and workflow order |
| **Assure · Inspection** | Text-based observations, thresholds, requirements and revision dates |

The example PDFs and precomputed indexes are bundled in [`public/deep/`](public/deep/).

## 📊 Who checks the checker?

Benchmark Lab separates **answer groundedness** (does the document support this answer?) from **evaluator accuracy** (did Pinocchio produce the correct verdict?).

The v1 dataset contains **30 synthetic scenarios and 120 gold claims**, split into development, validation and held-out families. The historical comparison below uses 18 held-out scenarios and 72 claims, evaluated end-to-end on Node.js on a Ryzen 5 5500U laptop.

| Historical v1 measurement | ⚡ Quick | 🧠 Semantic | 🔬 Deep |
| :--- | ---: | ---: | ---: |
| Verdict accuracy | 6.9% (5/72) | 31.9% (23/72) | 87.5% (63/72) |
| Contradiction recall | 0% | 44.4% | 100% |
| False approvals (matched gold claims) | 0 | 0 | 3 |
| Median check time | 0.51 ms | 191 ms | 1.42 s |
| P95 check time | 8.42 ms | 316 ms | 3.66 s |

These are **recorded historical results**, not estimates of current or production accuracy. The labels are AI-authored and provisional. The Deep run was incomplete: four missing claims, two validation errors and three incorrect approvals account for its nine missed verdicts. Local engines often abstained; low accuracy is not the same as a high false-approval rate. Setup time and cooldowns are not included in per-check latency.

Deep reported **$0.0033061 in known Gateway charges** across 23 attempts, with three rate-limited attempts of unknown cost. The references fit full context, so no Cloudflare embeddings were required. The active three-engine run took about 33 seconds, with roughly 160 seconds elapsed including cooldowns and manual resumes. Provider limits can affect speed.

The Lab records extraction quality, precision, recall, abstention, evidence correctness, confusion matrices, scenario-level uncertainty intervals, latency and available provider usage. It supports separate atomic and end-to-end tracks, session checkpoints and JSON export. Missing and failed claims remain in the denominator.

The v2 draft contains 30 scenarios and 63 claims, including longer references and adversarial examples. Human review, a frozen approved dataset and fresh measurements are still needed. Cases used for debugging are diagnostics, not fresh held-out evidence.

[Explore Benchmark Lab](https://pinocchio.chandrashekhar.me/benchmark) · [Measurement methodology](docs/benchmark.md) · [Review workflow](docs/benchmark-review.md) · [Raw historical report](public/benchmark-held-out-all.json)

## 🚀 Run it locally

**Prerequisites:** Node.js 22+ (the repo pins Node 22 in `.nvmrc`) and npm.

```bash
git clone https://github.com/StarDust130/pinocchio.git
cd pinocchio
npm ci
npm run dev
```

Open **http://127.0.0.1:3000**. Quick works immediately, without API credentials. Semantic is optional and asks before downloading its model.

### The original assignment — one command, no API keys

```bash
npm run evaluate -- --reference datasets/policy.txt --answer datasets/answer.txt
```

Given a source stating that returns are allowed within 30 days:

| Claim in the answer | Verdict |
| :--- | :--- |
| Returns are allowed within 30 days. | 🟢 Supported |
| Returns are allowed within 60 days. | 🔴 Contradicted |
| Customers receive free replacements. | 🟡 Unsupported |

The CLI prints JSON containing each claim, its verdict, reason, evidence and summary counts. The core evaluator can also be imported from [`src/engine/index.ts`](src/engine/index.ts).

### Optional: enable Deep locally

Copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

Set your own server-side credentials:

```dotenv
AI_GATEWAY_API_KEY=your_gateway_key
PINOCCHIO_JUDGE_MODEL=google/gemini-2.5-flash-lite

CLOUDFLARE_ACCOUNT_ID=your_account_id
CLOUDFLARE_API_TOKEN=your_workers_ai_token
PINOCCHIO_EMBEDDING_PROVIDER=cloudflare
PINOCCHIO_EMBEDDING_MODEL=@cf/google/embeddinggemma-2

PINOCCHIO_HOSTED_ENABLED=true
```

```bash
npm run dev:deep
```

Small references only need the Gateway configuration. Large references use Cloudflare for embeddings. Select Deep, accept the cloud-processing notice and prepare an index when prompted.

To use another port: `npm run dev:deep -- 3433`.

**Deployment:** set `PINOCCHIO_HOSTED_ENABLED=true` and configure the server-side Gateway key to enable Deep Playground checks in production. The browser allows three evaluation attempts per UTC day using localStorage. That limit is best effort: clearing storage, using another browser or calling the endpoint directly bypasses it. Server-side request limits, input caps, timeouts and origin checks still apply, but they are per process and reset with serverless instances; they are not a global spending cap. Configure provider-side spending limits before enabling production Deep. Live Deep benchmark runs remain local-only. Never put provider keys in `NEXT_PUBLIC_` variables or commit `.env.local`.

### Run a benchmark

```bash
# Free, local Quick benchmark
npm run benchmark -- --suite development --track end-to-end

# Semantic: use the pinned local Q8 model directory
npm run benchmark -- --engine semantic --suite held-out --track end-to-end --model /path/to/pinned-deberta-q8 --out semantic-report.json

# Explicitly authorized, small Deep diagnostic (with the local server running)
npm run benchmark -- --engine deep --suite development --case parcel --track end-to-end --allow-cloud --out deep-report.json
```

See the [benchmark guide](docs/benchmark.md) for full-run budgets, checkpoint/resume commands and model setup. Use fresh output paths so historical reports are preserved. Live Deep runs consume provider allowances and may incur charges.

## 🛠️ Under the hood

| Layer | Tools |
| :--- | :--- |
| Product UI | Next.js 16, React 19, TypeScript, Tailwind CSS 4, shadcn/ui, Motion, Lucide |
| Document processing | PDF.js, Web Workers, original UTF-16 source spans |
| Local evaluation | TypeScript rules, Transformers.js, quantized DeBERTa, ONNX Runtime WASM |
| Deep retrieval | BM25, Cloudflare Workers AI, Float32 vectors, IndexedDB via Dexie |
| Cloud judgment | Vercel AI SDK / AI Gateway, Gemini 2.5 Flash-Lite, Zod validation |
| Engineering | Vitest, Playwright, ESLint, Prettier, GitHub Actions |
| Hosting | Vercel; no dedicated backend, authentication or remote database |

```text
pinocchio/
├── src/
│   ├── app/                 # Playground, Benchmark, Docs and API route
│   ├── components/          # Notebook UI, evidence viewer and benchmark UI
│   ├── engine/              # Shared extraction, rules and Semantic evaluator
│   ├── deep/                # Adaptive retrieval, judgment, indexing and cache
│   ├── benchmark/           # Dataset, runner, reports, scoring and review
│   ├── lib/                 # PDF import and browser model workers
│   └── server/              # Provider adapters and local benchmark enrollment
├── cli/                     # Keyless evaluator and benchmark CLI
├── datasets/                # Fixtures, frozen labels and v2 review draft
├── public/                  # Mascots, PDF examples, indexes and saved reports
├── tests/                   # Unit and regression tests
├── e2e/                     # Browser tests
├── scripts/                 # Local launcher and asset preparation
└── docs/                    # Architecture, methodology and limitations
```

## 🧪 Quality checks

```bash
npm run check               # lint + typecheck + unit tests
npm run build               # production build
npx playwright install chromium
npm run test:e2e             # browser checks (build first)
```

GitHub Actions runs the checks and production build. Tests cover the original assignment, claim boundaries, evidence offsets, model-response validation, retrieval, provider failures, cached results, benchmark integrity and UI behavior. Real model/browser runs and hosted inference checks are separate from ordinary mocked tests.

## 🔐 Privacy, cost and honest limitations

- Quick and Semantic process document content on the device. Semantic downloads model/runtime assets with consent; those asset requests are not document inference requests.
- Deep requires consent because it sends answer text and full or selected source content to the Gateway model, and document chunks or queries to Cloudflare when indexing is needed. Use non-sensitive documents for a demo.
- Custom document indexes can stay in session memory or persist in IndexedDB with permission. Uploaded documents are not stored in a remote application database.
- Text-based PDFs are supported; OCR, image-only claims, complex tables and layout reconstruction remain limitations. A text layer can omit visual information.
- Quick and Semantic accept up to 50,000 reference characters; Deep accepts up to 600,000 extracted characters, five files, 100 pages per PDF and 300 pages combined, subject to additional request and processing limits. All modes cap answer text at 5,000 characters.
- The Deep route has bounded requests, timeouts, provider budgets, input caps and same-origin checks. Hosted Playground use adds a best-effort three-per-UTC-day browser counter; clearing storage or calling the endpoint directly bypasses it. Server counters are per process and reset with serverless instances, so they are not a global spending cap. Live Deep benchmark runs remain local-only. Provider free allowances, pricing and limits can change.
- Neither a high NLI score nor an exact citation proves an inference is correct. Pinocchio does not verify the truth of the reference itself, guarantee completeness, or establish production accuracy.

[Full limitations](docs/limitations.md) · [Architecture notes](docs/architecture.md)

## 🌳 If I had more time and budget

The next step is not adding more models for the sake of it. It is making the evaluator more reliable on real documents.

| Next improvement | Why it matters |
| :--- | :--- |
| **A human-reviewed, unseen evaluation suite** | Measure generalization, catch false approvals, calibrate Semantic and avoid tuning on held-out cases |
| **Stronger claim and context reasoning** | Handle implicit facts, conflicting authorities, pronouns, conditions and compound claims more consistently |
| **Production-ready Deep** | Add durable quotas, abuse protection, observability, reliable job execution and hard spending controls before opening unrestricted inference |
| **Better retrieval and selective verification** | Improve evidence recall, rerank difficult cases and use stronger reasoning only when cheaper checks are inconclusive |
| **Document understanding beyond text** | OCR, table extraction, layout-aware parsing and multimodal inspection evidence |
| **Measured performance at scale** | Benchmark cold/warm latency, memory, provider cost and reliability across devices and large inputs |

I would keep Quick and Semantic local. More budget should buy **better verification**, not replace inexpensive deterministic work with unnecessary LLM calls.

## 🧭 The assignment and the process

The required core accepts a reference and an AI answer, returns a verdict per claim, and includes supported, unsupported and mixed examples with automated tests. The Playground, Semantic, Adaptive Deep and Benchmark Lab are extensions of that core.

I used Codex throughout implementation, architecture exploration, tests and debugging. I reviewed its proposed solutions, changed the design when cost or correctness was a concern, and used measured failures to guide improvements. The remaining engine hardening and human-reviewed evaluation are not claimed as complete.

[Original assignment](docs/assignment.md) · [Development roadmap](docs/roadmap.md) · [Engineering audit](docs/engineering-audit.md) · [Agent instructions](AGENTS.md)

---

<div align="center">
  <img src="public/puppet-mark.svg" alt="Pinocchio mark" width="44" />
  <p><b>Built by <a href="https://chandrashekhar.me/">Chandrashekhar Yadav</a> with OpenAI Codex</b></p>
  <p>With curiosity and a healthy distrust of confident answers.</p>
  <p><a href="https://pinocchio.chandrashekhar.me/">Live demo</a> · <a href="https://github.com/StarDust130/pinocchio">GitHub</a> · <a href="https://pinocchio.chandrashekhar.me/docs">Docs</a></p>
  <sub>🤥 A confident answer is not the same as a grounded answer.</sub>
</div>
