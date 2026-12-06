## Design Philosophy
- YAGNI: no code > code. Extensibility only when it doesn't conflict. No error handling for scenarios that cannot occur (80/20 edge-case rule in CLAUDE.md still governs real cases).
- BUILD METHOD = arm D (owner, 2026-11-15): Codex fixes the design against the requirements → code only → Codex review, one row per REQ → up to 2 fix rounds (P0/P1 with a repro; round 2 only for a P0/P1 still open). No failing-test-first and no new tests unless the owner asks for them on that job. Evidence: product-ai-tools `apps/progress-tracking/docs/research/tdd-audit-2026-11-14/results-4arm.md`.
- Multi-step tasks: state a brief plan with a verification per step ("do X → verify: Y"). Turn vague asks into verifiable goals ("fix the bug" → "reproduce it, fix it, show it no longer reproduces"; write a test only when the owner asks).
- DRY: flag repetition.
- Explicit > clever. "Engineered enough" — not fragile, not over-abstracted.
- Size self-check before handing code back: if it could be half the lines and still read clearly, rewrite it. Ask "would a senior engineer call this overcomplicated?" — if yes, simplify.

## Code Style
- Match surrounding style (consistency > standards). No manual whitespace changes.
- Smallest reasonable changes only. No rewrites without permission. No backward-compat code without approval. During `/investigate`, "smallest reasonable change" means minimum sufficient repair across the broken contract's owners and callers.
- Surgical-change test: every changed line must trace to the user's request. Remove imports/variables/functions that YOUR change made unused; pre-existing dead code — mention it, don't delete it (exception: during `/investigate`, you may delete broken legacy or compat branches that cause the bug, as well as code made unused by the repair; unrelated dead code remains outside scope).
- Fix bugs in the code you are changing at once; log unrelated bugs (Memory & Tools below). Deduplicate even if difficult.

## Naming
Names = "what it does", not "how" or "history".
BANNED: impl details (ZodValidator), temporal (NewAPI, LegacyHandler), pattern names (ToolFactory) unless clarifying. Hard stop on: new/old/legacy/wrapper/unified.
PREFERRED: domain stories — Registry not ToolRegistryManager, execute() not executeToolWithValidation().

## Documentation
- File headers: MANDATORY 5-line ABOUTME: block at file start.
- Functions: MANDATORY 3+ line comment (Purpose, Usage, Gotchas). Comment key execution blocks.
- BANNED in comments: "New/Improved/Better/Refactored", instructional text, refs to old behavior.
- Remove obsolete comments. Never remove existing unless proven false.

## Testing
- All failures are your fault. Fix them; NEVER delete failing tests.
- New tests only when the owner asks (arm D default). NO mocks in E2E tests — real data/APIs only. NEVER write tests that validate mocked behavior; warn on existing mock-tests.
- Test output must be pristine; expected errors captured/asserted.
- Anti-patterns catalog: `~/.claude/docs/vibe-manual.md` §6.5.

## Version Control
- Init git if missing (ask). Handle uncommitted changes before starting (ask).
- Create WIP branch if task undefined. Commit frequently.
- Never skip hooks. Stage explicitly: `git status`, then `git add <paths>` or `git add -u` (the git-safety hook denies `git add -A`, `--all` and `.`). Don't add random test files.
- Another Claude session works in the same repo (any repo): work in your own worktree (`EnterWorktree` or `git worktree add`). Message that session before you merge back. `scripts/governance/worktree-guard.sh` denies edits and git index commands for a second live session in one checkout.

## Debugging Protocol
Root cause only — no symptom fixes/workarounds (exception: during an active live incident, `/investigate` may apply its labeled Mitigation-First Branch — "mitigation: <what> — root cause pending" — before completing root-cause repair). For any real bug: invoke `/investigate` (it owns the root-cause protocol). Quick sanity order when triaging inline: read the error carefully → reproduce → check git diff → single hypothesis → minimal test → ONE fix at a time.

## Memory & Tools
- Issue tracking: TaskCreate/TaskUpdate. Never discard tasks without approval.
- Log lessons per `~/.claude/docs/plans/harness/maintenance-protocol.md` §2 (insights, failed approaches, decisions). Log unrelated bugs there instead of fixing immediately.
- Search episodic memory before complex tasks (unless the prompt points at a plan/doc — then that doc is sole context, per CLAUDE.md); document architectural decisions and patterns in Yu-Kuan's feedback.
