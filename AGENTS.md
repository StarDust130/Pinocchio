# Instructions for Codex

Read README.md, docs/assignment.md and docs/architecture.md before changing code. The required take-home comes first.

- Propose a small plan and identify the biggest correctness risk before writing code.
- Work in small changes with tests. Explain the reason for each change in plain words.
- Preserve source offsets and qualifiers; do not hardcode fixture-specific verdicts.
- Add a failing test for a genuine bug before fixing it when practical. Keep held-out cases separate.
- Never invent benchmark results, citations, model compatibility or completed work.
- No authentication, DB, dedicated backend or unnecessary abstractions. Ask before introducing major dependencies.
- Keep API keys server-side. Disable public hosted inference until real abuse protections exist.
- Run npm run check and npm run build, report failures and limitations honestly.
- Do not add optional features before the core works. Do not commit secrets or proprietary data.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
