# Pinocchio 🤥

Every claim needs proof.

Pinocchio checks whether an AI answer is supported by a reference document. This repository is a **starter**, not a finished take-home or a production-proven evaluator.

## Start

Use Node.js 22 or newer and npm.

```bash
bash scripts/setup.sh
npm run dev
```

Open http://localhost:3000. No key or model download is required for the baseline. The setup script resolves latest stable dependencies and pins them on the first run. Commit `package-lock.json` and use `npm ci` thereafter.

```bash
npm run check
npm run build
npm run evaluate -- --reference datasets/policy.txt --answer datasets/answer.txt
```

## What works now (baseline implementation)

A reusable pure TypeScript function, CLI, editable playground, three example cases and regression tests. The baseline checks exact sentence matches and narrowly defined opposing statements, and abstains otherwise. The unsupported example intentionally returns uncertain: the checker cannot yet establish that label. This is a limitation to improve, not a passed benchmark case.

## What to build next

1. Complete the required claim-level checker and test real unseen inputs.
2. Improve evidence retrieval, numeric rules and conservative claim splitting.
3. Add optional PDF, local NLI, and hosted Jev/LLM adapters.
4. Compare engines with human-reviewed data and publish measured results.
5. Add the optional agent sandbox and deployment safeguards.

See [the assignment](docs/assignment.md), [architecture](docs/architecture.md) and [limitations](docs/limitations.md). `AGENTS.md` gives Codex working instructions.

Install extension packages when needed:

```bash
npm run setup:extensions -- pdf
npm run setup:extensions -- semantic
npm run setup:extensions -- deep
npm run setup:extensions -- storage
npm run setup:extensions -- e2e
```

## Status

No hosted endpoints, PDF parser, NLI inference, persistent storage, or benchmark results yet. Do not publish fabricated metrics. No API keys are needed for the core. Before submission, record what you actually changed, verified and would improve.
