---
# Loads only when a protected file, a rule or a skill is touched. Owner yes, 2026-11-28: saves ~0.7k tokens per session.
paths:
  - "**/CLAUDE.md"
  - "**/vibe-manual.md"
  - "**/rules/*.md"
  - "**/docs/plans/harness/*.md"
  - "**/skills/**/SKILL.md"
---
# Protected Files

Do not delete, move, empty or overwrite these files with empty content: CLAUDE.md and skills route to them every session. The git-safety hook blocks `rm` and `git rm` of CLAUDE.md, vibe-manual.md, vibe-protocol.md, code-style.md and protected-files.md. This rule alone protects the rest.
Edit in-place only; slimming content is allowed ONLY via the approval flow in
`~/.claude/docs/plans/harness/maintenance-protocol.md` §1 (show diff, get yes, back up first).

## Protected File List
- `~/.claude/CLAUDE.md` — global user instructions
- `~/.claude/docs/vibe-manual.md` — full VIBE protocol (source of truth)
- `~/.claude/rules/vibe-protocol.md` — VIBE quick reference
- `~/.claude/rules/code-style.md` — engineering standards
- `~/.claude/rules/tool-registry.md` — Office/SharePoint tool routing
- `~/.claude/rules/protected-files.md` — this file (self-protecting)
- `~/.claude/docs/plans/harness/dispatch-protocol.md` — delegation rules (CLAUDE.md routes here)
- `~/.claude/docs/plans/harness/judgment-rubrics.md` — done/escalate/stop rubrics
- `~/.claude/docs/plans/harness/dispatch-templates.md` — delegation templates
- `~/.claude/docs/plans/harness/maintenance-protocol.md` — harness change authority
- `~/.claude/docs/plans/harness/lessons-learned.md` — append-only lessons log (never truncate)

## Rules
1. When promoting a file from a project repo to `~/.claude/`, update all relative path
   references to absolute `~/.claude/` paths (documented pitfall — see MEMORY.md 2026-03-21).
2. If a rule or skill references a doc via relative path, verify it exists at that path
   from `~/.claude/` before proceeding.
3. Path stability is load-bearing: CLAUDE.md and skills route to these exact paths every
   session. Renames require updating every referrer in the same change.
