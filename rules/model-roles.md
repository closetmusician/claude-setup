# Model Roles

ABOUTME: Which model tier does which work, and the hard rule that keeps Fable off the
ABOUTME: front line. Canonical home — CLAUDE.md, vibe-protocol.md, dispatch-protocol.md
ABOUTME: Rule 3 and policy/route-policy.json all point here and must not restate it.
ABOUTME: Mechanized by scripts/governance/model-role-guard.sh (PreToolUse, hard deny).
ABOUTME: Written 2026-09-11 on Yu-Kuan's instruction; decisions D1-D7: docs/plans/harness/model-roles-decisions.md.

## 1. The rule

**Fable reviews and critiques. Fable never chairs a session and never does the work.**

This holds for every agent in every position: the session, a subagent, a member of an
agent team, a fork.

Opus 5.5 chairs sessions (D7). The chair does Tier 0 work itself (CLAUDE.md task size tiers). Tier 1-2 work goes to the workhorses below:

| Tier | What it is for | Examples |
|---|---|---|
| **haiku** | Mechanical batches with an exact spec | Rename sweeps, format fixes, counts, existence checks, file moves |
| **sonnet** | Standard execution. **The default when unsure.** | Implement from a written spec, targeted search, write tests, draft from a template |
| **opus** | Judgment | Architecture, audit, synthesis across agents, adversarial review, ambiguous debugging, PRD and briefing prose, anything customer-visible |
| **fable** | Review and critique **only** (D7). Not the session chair. | Redline a draft, adversarially review a plan, critique a design |

## 2. What "never does the work" means

A Fable session may NOT edit files, write files, or run a command that changes state.
It has exactly one allowlist — the paperwork an orchestrator owns:

- `docs/plans/**`
- `qa/**`
- `handoffs/**`
- `specs/` directories, and any file named `*spec*.md`
- any file named `*review*.md` (this covers `T-XXX-ready-for-review.md`)
- `ORCHESTRATION.md`

Everything else is delegated.

Git splits in two, because commit sequencing is an orchestrator duty (dispatch-protocol
Rule 10). Fable MAY move work forward: `add`, `commit`, `push`, `tag`, and every read-only
command (`status`, `log`, `diff`, `show`, `fetch`). Fable may NOT rewrite or discard what
exists: `apply`, `checkout`, `switch`, `restore`, `reset`, `revert`, `merge`, `rebase`,
`stash`, `clean`, `rm`, `mv`, `cherry-pick`, `init`, `config`, `filter-branch`. Those are hands-on repair
work, so they go to a worker.

## 3. What every session owes its subagents

**Every `Agent`/`Task` spawn must name a `model`.** An omitted `model` makes the subagent
inherit the parent, which is the exact path by which Fable ends up doing hands-on work one
level down. This applies in every session, not only Fable ones.

- A `fork` always inherits the parent model, so a Fable session may not fork. Spawn a
  fresh agent with an explicit tier instead.
- A `fable` subagent is allowed only when the dispatch is review, critique, audit,
  verification, assessment, synthesis, or orchestration. Production work on Fable is denied.
- Escalation and de-escalation between tiers: dispatch-protocol.md Rule 4.

## 4-6. Escape hatches, enforcement, decisions

`scripts/governance/model-role-guard.sh` hard-denies each violation, in subagents too. Its deny
message names the per-call escape hatch. The hatches, the enforcement details and the binding
decisions D1-D7: `~/.claude/docs/plans/harness/model-roles-decisions.md`.
