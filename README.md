# senior-code-review

Panel code review for Claude Code: 18 single-concern reviewer agents (correctness, security, performance, reuse, tests, contracts, style, error-handling, concurrency, data-integrity, observability, dependencies, accessibility, privacy, config-secrets, docs, complexity, scope-creep) fanned out inside a deterministic Workflow. Every candidate finding is judged by an independent refute-by-default verifier; survivors are deduped across reviewers and ranked by severity.

## Layout

- `skills/senior-code-review/` — the conductor skill + 18 reviewer charter files (`reviewers/*.md`). Each charter defines one concern: fires-when, look-for, an Ignore section (ownership boundaries between reviewers), and a standard of evidence.
- `workflows/review-panel.js` — the engine: Scope → per-reviewer Find → per-candidate Verify → Synthesize.
- `bin/install.sh` — copies the workflow into `~/.claude/workflows/` (plugins cannot bundle workflows natively yet; the skill runs this on first use if the `review-panel` workflow is missing).

## Usage

- `/senior-code-review` — auto panel over the current branch diff
- `/senior-code-review security concurrency, thorough` — explicit panel
- `/senior-code-review quick security pass on PR 42` — single-reviewer shortcut (one agent, no workflow)

Reviewer charters are plain markdown — edit `reviewers/<name>.md` to retune a reviewer without touching the engine.
