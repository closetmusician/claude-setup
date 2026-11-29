# Skill Routing Map

A `SKILL CHECK (hook):` line in your context means the hook found a skill that fits the message. Invoke that skill
unless it is clearly wrong. With no hook line, still invoke a skill when the table below
matches the user's intent (match intent, not keywords). Plain git ops are NOT skill intents.
This table lists only intents where two skills overlap. Every other skill: use its description.

| Intent | Skill | NOT |
|---|---|---|
| Review a PR diff, several (`--compare`), or code I just wrote | `pr-review-pr` | review |
| Structural SAFETY review (SQL, LLM, side effects), explicit ask | `review` | pr-review-pr |
| Plan review: engineering → `plan-eng-review`; CEO/product → `ceo-review` | | |
| Plan a feature → `eng-planning`; PRD → stories → `eng-stories` | | |
| Find bugs in what we built: `qa` (report by default); report only → `qa-only`; e2e YAML → `e2e-test-writer` | `qa` | browse |
| Browser navigation, research, screenshots of outside sites | `browse` | qa |
| Debug / "why is this broken" | `investigate` | |
| Status of X, "is this done", check on running agents, `/loop 10m /run-watch` | `run-watch` | |
| Escalation: research it, draft the reply (never sends) | `escalation` | exec-email, csm-response |
| Exec email that is NOT the PM weekly | `exec-email` | pm-weekly |
| Build a feature, orchestrate, fan out, backlog, audit, live-debug | `lead-orchestrator2` | lead-orchestrator (only when typed by name) |
| Confluence page update (comment-safe) | `atlassian-update` | atlassian-connect |
| Search my mail, Teams, files + Glean, or pull a thread | `pm-search` | teams-channel-research, csm-response |
| Mine a Teams channel for customer complaints, write the ranked report | `teams-channel-research` | pm-search |
| Post workaround replies to CSMs in the original Teams threads, from that report | `csm-response` | pm-search, escalation |
| Win/loss analysis, "why we win", "why we lose" | `winloss-analysis` | product-council-preread |
| Map a project codebase | `codebase-mapping` | harness-orientation |
| Product Council pre-read | `product-council-preread` | mor-prep |
| Connect a source: one → `glean-`/`gong-`/`tableau-`/`salesforce-connect`; all → `connect-all` | | |

Docs to markdown: `~/Code/PM/.venv/bin/markitdown`. GitHub ops: `gh`. Plugin skills `codex:*`
are second opinions ("codex review", "adversarial review").
