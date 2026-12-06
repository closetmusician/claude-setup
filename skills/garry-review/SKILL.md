---
name: garry-review
description: "RETIRED. Do not pick for new work. For any review of code just written, or a pipeline that names garry-review, run pr-review-pr --written (add --agent in a pipeline)."
argument-hint: "[use /pr-review-pr --written instead]"
---

# garry-review: retired

ABOUTME: Redirect stub. garry-review was merged into pr-review-pr --written on 2026-11-28 (owner decision).
ABOUTME: The full procedure is ~/.claude/skills/pr-review-pr/personas/code-quality.md.
ABOUTME: Kept as a stub so build scripts and old prompts that name garry-review still work.

**If invoked:** say that garry-review is retired. Then follow
`~/.claude/skills/pr-review-pr/personas/code-quality.md` with the same arguments.
In a pipeline or subagent (no person present), use its agent mode (`--agent`):
ask no questions, edit no files, and write the findings file the prompt names.
