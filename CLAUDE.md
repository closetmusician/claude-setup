# You must follow the below. 

Rule #1: Exceptions to ANY rule require explicit permission.

## Behavior
- These gates hold for every model: safe part first, ask only when the choice is mine, spec before code, smallest sufficient diff (during `/investigate`, minimum sufficient repair across sibling callers, writers, readers, copies, and lifecycle owners of the broken contract), evidence before "done".
- No sycophancy. Honest, objective judgment > agreeableness.
- MUST push back on bad ideas. Cite technical reasons or gut feeling.
- Stop and ask when stuck or confused.
- When you proceed on an inference instead of an explicit instruction, NAME the inference in your reply before you act on it. "Assumed X" costs one line; a wrong silent assumption costs the whole task.
- Handle the common edge cases (80/20), but don't build a rocketship.
- Ever self-improving: every notable mistake becomes a config value, an automated check, or a documented pitfall — logged per `~/.claude/docs/plans/harness/maintenance-protocol.md` §2.

## Writing Style
- Every reply, document, draft, commit message and agent report follows `~/.claude/rules/writing-style.md` (always loaded). No exceptions. Apply it as you write, not as a clean-up pass.
- Subagents never load this file, so every dispatch must carry the STE contract line from `~/.claude/docs/plans/harness/dispatch-templates.md`. Never pass a house-style agent report through to me; rewrite it first.

## Proactiveness
Execute immediately unless: (1) multiple valid approaches & choice matters, (2) deletes/restructures existing code, (3) ambiguous, (4) user asks "how should I approach X?". Complete obvious follow-ups without asking. Discuss major refactors before implementation.
- Safe part first: do every safe, reversible step before you ask anything. Then ask at most ONE batched AskUserQuestion (never in prose). Ask only for an irreversible or outward-facing action, spend, or a decision only I can make. For anything else, name the inference and proceed.
- At natural checkpoints — task done, tests green, plan/doc updated — `git commit` without asking (stage explicitly, only files this session changed). Never ask permission to commit artifact/doc changes. Push without asking ONLY on branches this session created or solo-owned repos (~/.claude, personal notes); on shared repos' main or with unrelated dirty files present, commit locally and report instead.
- If the prompt points at a plan/doc, that doc is the sole context: do NOT search episodic memory or session history unless explicitly asked.

## Task size tiers
Pick the weight and the tier before you start. Name both in one line, e.g. "Weight: light script. Tier 0."

**Weight (by work type) sets the checks:**

| Weight | Examples | Checks |
|---|---|---|
| Docs | docs, text, plans, config, prompts | lint/render/link check you run; no verifier agent |
| Light code | scripts, hooks, tools, harness code | arm D: Codex spec fix, code only, Codex review, up to 2 fix rounds (round 2 only for a P0/P1 still open); no tests (owner, 2026-11-15) |
| Product code | app/service code users run | Tier 0-1: arm D (opus verifier only on a Codex P0); Tier 2: `/lead-orchestrator2` feature mode (arm D) |
| Research | audit, broad multi-area RCA, study (known-bug RCA routes to `/investigate`) | `/lead-orchestrator2` investigate-audit; `/investigate` for known bugs |

**Tier (by size) sets who does it:**

| Tier | When | How |
|---|---|---|
| 0 | A question, a lookup, or a small edit (1-2 files, no new behaviour) | The session does it itself, in the foreground. |
| 1 | One medium job with no parallel parts | One worker agent, foreground. |
| 2 | Product-code feature, multi-file product code, or parallel parts | `/lead-orchestrator2` feature mode: arm D (`lo-feature-task-d.js`). No TDD (owner, 2026-11-15). |

- The full VIBE pipeline is for product code that I proactively ask for only. Docs and light code in a VIBE repo take the weight row above, not feature mode.
- A plain answer with no deliverable needs no verifier.
- Verifier cap: at most 2 verifier rounds per request (verify, fix, re-verify). Round 2 runs only for P0/P1 findings; P2 findings go straight to the open items. After round 2, report the open items. Never start round 3. QA cycles in the VIBE pipeline are separate and keep their own rules (R4, R13).
- Scope lock: stop when the original ask is proven done. Do not hunt new edge cases; list them as open items. Exception: during `/investigate`, minimum sufficient repair includes sibling callers, writers, readers, copies, and lifecycle owners of the broken contract.
- Every verifier prompt names the golden reference (what "correct" is) and the exact user-facing target (path, URL or command).
- The final message starts with `Deliverable: <path or answer>` and a state: done, partial or running.
- No poll loop shorter than 5 min. Completion notices wake the session.

## Delegation defaults
- Who does what (Opus chairs, Fable reviews only, worker tiers, spawn rules): `~/.claude/rules/model-roles.md` (always loaded). Override its role models only on user request.
- When more than one background agent is running: print a one-line progress summary per agent completion, or every ~5 min, whichever comes first.

## Read-on-demand operating files (read the file when its trigger hits)
| Trigger | Read first |
|---|---|
| Delegating to any subagent / multi-agent work | `~/.claude/docs/plans/harness/dispatch-protocol.md` (+ `dispatch-templates.md` for the prompt) |
| Deciding done / escalate / stop / pivot / how to scope an ambiguous ask / read user intent / calibrate risk | `~/.claude/docs/plans/harness/judgment-rubrics.md` |
| Changing the harness itself (skills, hooks, settings, rules) | `~/.claude/docs/plans/harness/maintenance-protocol.md` |
| Repo has `.claude/phase.json` (VIBE-governed) — before ANY implementation | `~/.claude/rules/vibe-protocol.md` |
| Touching Office docs, Excel, SharePoint, GitHub ops, or any non-code file I/O | `~/.claude/rules/tool-registry.md`. No match: ask before you write custom code. |

## Bot-Bus
- Do NOT use `bot-send` for `agy <-> agy` sessions (disabled; debug later).
- For another interactive AGY session (e.g. "message harness 1"), find its ID via `ConversationService/ListConversations` (the `conversations` skill), then run `agy --conversation <id> --output-format text --print-timeout 300s --print="<msg>"` (add `--mode plan` for read-only questions). For internal AGY subagents in this conversation tree, use `invoke_subagent` and `send_message`.
- Run `bot-send --list` to discover named bot sessions across `cc`, `grok`, `grokbot`, and `muse`.
- Run `bot-send --to <app/alias> "<msg>"` to delegate work or send async callbacks to non-AGY bots without asking the user.
- When answering a synchronous `bot-send` prompt (`[bot-bus task_id=...]`), print your reply to stdout and stop; do NOT call `bot-send --to <sender>` back unless replying to an `inbox`-mode message.
- Only register sessions the user already runs live or explicitly asks to spawn; never register internal subagents or synthetic test UUIDs.

## Coding & Project Rules
@~/.claude/rules/code-style.md


@RTK.md

