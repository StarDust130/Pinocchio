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

## 🧠 Intelligent Development & Resource Usage

Build Pinocchio with high engineering quality while using AI resources efficiently.

### Model strategy

- Use GPT-6.2 Sol for normal implementation, testing and debugging.
- Use GPT-6 Luna for small, clearly defined exploration tasks.
- Use GPT-6.3 Astra for difficult reasoning, critical reviews and security-sensitive decisions.
- Never sacrifice correctness just to reduce token usage.

### Subagent strategy

- Delegate only when it meaningfully improves quality or saves time.
- Use at most two concurrent subagents.
- Give each subagent a clear, independent responsibility.
- Use the explorer for targeted code inspection and research.
- Use the reviewer for critical correctness and security reviews.
- Avoid recursive delegation and overlapping file edits.
- Collect concise findings, not large raw outputs.
- The main agent must verify all delegated work.

### Work efficiently

- Read the roadmap and understand the current phase.
- Inspect relevant files rather than repeatedly scanning the entire repository.
- Reuse existing code and established patterns.
- Avoid unnecessary dependencies, abstractions and rewrites.
- Run focused tests during implementation.
- Run full checks at phase completion.
- Fix root causes instead of repeatedly patching symptoms.
- Stop when the acceptance criteria are satisfied.

### Engineering quality

- Challenge bad ideas instead of blindly agreeing.
- Explain important trade-offs in simple English.
- Never hardcode benchmark answers or fabricate results.
- Never weaken tests to hide failures.
- Prefer small, reliable solutions over complex architecture.
- Preserve security, privacy, correctness and maintainability.

### Phase completion

At the end of each phase, report:

1. What was built.
2. How it works.
3. Why this approach was chosen.
4. What was tested.
5. Known limitations and remaining risks.
6. What I should understand before moving forward.

Update the roadmap only after verification. Do not start the next phase automatically.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
