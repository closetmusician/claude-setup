---
name: run-watch
description: "One status check on a long multi-agent run. It finds stalled or off-track agents and pushes them to finish. It prints a plain-English table: % done, % left, a do/don't decision and an ETA per item. Below it go the total ETA and speed-ups. Safe speed-ups run at once. The rest become checklist items in the plan. Run it on a timer with \"/loop 10m /run-watch [plan path]\". Use on \"check on all agents\", \"are the agents stuck\", \"push them to finish\", \"status table with ETA\", \"/run-watch\". Also the light done check: \"is this done\", \"what is the status of X\" (supersedes evidence-backed-status). NOT for harness speed (use speed-tune). NOT for starting the run (use lead-orchestrator2)."
---

<!-- ABOUTME:
  run-watch SKILL.md - one check of a live multi-agent run, built to repeat under /loop.
  Inputs: the running agents in this session and the run's plan file (eng-plan*.md).
  Outputs: nudges to stuck agents, one status table, speed-ups run or logged to the plan.
  Written 2026-11-10 because Yu-Kuan typed the same /loop prompt on every long run.
-->

# run-watch

Weight: none (a check, no deliverable). Tier 0. Time box: about 3 minutes per check.

Start it with `/loop 10m <tick prompt>` (see "Tick"), not with `/run-watch`. The loop is the fallback for agents that go quiet.

On the first check, tell the user that the loop cannot catch a stuck main session.
Ticks fire only when this session can take a turn (lessons-learned.md, "/loop is not a stall watchdog").
Only a script outside the session can catch a stall.

## Steps

1. **List the work.** Call `ListAgents`. Add running background Bash tasks and workflows.
   Read the plan file (step 6 says how to find it) for the item list and dependencies.
   Each row in the table is one plan item or one agent brief, not one tool call.
   List every remaining job in the owner's ask, also queued ones and jobs with no agent yet.

2. **Check each agent.** Find its transcript with
   `find ~/.claude/projects -name "agent-<id>.jsonl"`. Read its mtime and its last 20 lines.
   Give it one state:
   - `working`: it wrote to its transcript inside the last loop interval.
   - `stalled`: no write for one full loop interval or more.
   - `off track`: any of these. It hits the same error 3 or more times. It works on files
     or questions outside its brief. It uses over twice the median tool calls of its peers
     with no new file on disk. It redoes a part that is already finished.
   - `blocked`: it waits on a person, a login, or another item.
   - `done`: it returned. Check one output file exists before you trust the claim.
   - `queued`: not started; it waits on another item. Say which one.

3. **Push.** Send one `SendMessage` to each agent that is not `working` or `done`.
   - Stalled: "Status check. Your brief is <X>. Finish <next step> before the next check.
     If you are blocked, report the blocker now and stop."
   - Off track: "Stop work on <Z>; it is outside your brief. Write it down as an open item.
     Go back to <next step>."
   - Second push with no progress: tell it to save its partial work to `docs/temp/` and return.
   - Third check with no progress: confirm the partial work is on disk. Then call `TaskStop`.
     Spawn a narrower brief on the same model tier. Report this in the table.
   - Blocked on a person: do not push. Put the question in the "Do or don't" cell.

4. **Measure each item.**
   - % done = finished steps ÷ total steps. Count steps from the plan checklist or the brief's
     list of outputs. An agent's own claim is not a count. If no steps are countable, write
     the number with "(est.)".
   - % left = 100 minus % done.
   - ETA = time spent × (% left ÷ % done). Round to 5 minutes. Below 10% done, use the
     plan's estimate or write "unknown".
   - Add the time for checks the item still needs (tests, verifier, QA).

5. **Print the report.** Use this exact table.

   | Item | Agent | State | Done | Left | Do or don't, and what it means | ETA |
   |---|---|---|---|---|---|---|
   | T-11 Jira batch | sonnet-2 | working | 60% | 40% | Do: keep going. The Jira stage drops from 25 min to under 2 min. | 20 min |
   | T-12 manifest read | sonnet-3 | off track | 30% | 70% | Don't: let it redesign the cache. That doubles the ETA. It got a push back to the brief. | 45 min |

   Under the table, print:
   - **Total time left.** This is the longest chain of remaining items, not the sum.
     Parallel agents overlap. Name the chain, e.g. "T-12 → T-9b → verify = 70 min".
   - **Speed-ups.** One line each, tagged `[done now]` or `[logged to plan §<n>]`.
   - **Changes since the last check**, in at most 3 lines.

6. **Act on speed-ups.** Run a speed-up at once only if all of these are true:
   - It is reversible.
   - It stays inside the scope the owner approved.
   - It skips no gate (verifier, QA cycle, phase gate, or a failing test first on a TDD job).
   - It is not outward-facing (no push to a shared repo, no PR, no message to a person).
   - It does not change a file that another running agent owns.
   Examples that pass: start an independent item on a free worker now. Split one big item
   across two workers on separate files. Narrow a brief that is too wide. Stop a duplicate
   test run.

   Log every other speed-up to the plan: the path you got, else the highest-version
   `docs/eng-plan*.md` in the run's repo. Read `logging.md` in this folder first for the format.

7. **Stop the loop when the run ends:** every item is `done` and no agent, workflow or background task still runs, nothing changed for 3 ticks in a row, or the user says stop.
   No updates means delete the cron, also when an item waits on the owner (owner, 2026-11-28).
   Print the final table and the open items. Then call `CronDelete` (fixed interval) or
   `ScheduleWakeup` with `stop: true` (self-paced).

## Done check (light)

Use it for "is this done" or "what is the status of X", with or without a running loop.
Also use it before you report any item as `done` in the table.

1. Write the claim in one sentence.
2. Name the proof: a command and its output, a file:line, a commit, or a probe.
3. Run that check in this turn, and paste the key output line.
4. Lead with one status word: `verified` (checked now, output shown), `observed` (read now),
   `unverified` (someone else claimed it), or `candidate` (not yet proven).
5. No proof you can name means no "done". Use `unverified` or `candidate`.

The full word list, the probe menu and the rules for usage numbers are in `evidence.md`
in this folder. Read it when a claim is about a usage count, a schedule, or a subagent report.

## Tick

The loop prompt is short: "Run `bash ~/.claude/skills/run-watch/tick.sh <plan path> <state file>`. Obey the last line."
- `NO-CHANGE <n>`: print one line, "No change since <time> (<n> quiet ticks)".
- `CHANGED`: run steps 1 to 7 in full. In step 2, search only the session's `subagents/` folder (the root saved in the state file) before you search all of `~/.claude/projects`.
- `STOP <reason>`: if the reason is "all items done", first call `ListAgents` and check background tasks and workflows. If any still run, treat it as `CHANGED`.
  Otherwise print the final table line and the reason. Then call `CronDelete` for this loop's id (`ScheduleWakeup` with `stop: true` when self-paced).

## Rules

- Never change an owner decision recorded in the plan. Raise it in the "Do or don't" cell.
- A push or a respawn keeps the agent's model tier.
- Keep it short. A check with no change prints the table and "No change since <time>".
