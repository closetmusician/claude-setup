---
name: lead-orchestrator2
description: "Default for orchestration and heavy coding: feature mode (arm D), backlog, investigate-audit, live-debug. Use on 'build this feature', 'implement the plan', 'orchestrate', 'fan out N agents', 'work through the backlog'. NOT for Tier 0/1 work. lead-orchestrator only when named."
---

<!-- ABOUTME: lead-orchestrator2: the default orchestration skill (owner, 2026-11-17), run through Workflow scripts. -->
<!-- ABOUTME: Router, tier check, session rules, QA authorship and the verifier stage; history is in BUILD-NOTES.md. -->
<!-- ABOUTME: feature / backlog / investigate-audit bodies launch workflows/*.js; live-debug stays in session. -->
<!-- ABOUTME: Templates and gate scripts stay single-source in ~/.claude/skills/lead-orchestrator/. -->
<!-- ABOUTME: Spec: ~/.claude/docs/plans/opus55-rollout/LO2-SPEC.md. Build notes: BUILD-NOTES.md. -->

# Lead Orchestrator 2 (workflow arm)

**All code goes through this skill (owner, 2026-11-27):** product code, tests, setup scripts and one-off helpers alike. The session writes no code by hand.

The instruction in this skill to call the Workflow tool is the user opt-in for these scripts.

## Session rules (all modes)

1. **The session spawns; it does not code.** It never edits implementation files or drives a browser, also for a one-line fix mid-debug. Workers own the code, so the verifier checks someone else's work.
2. **Every mode ends with an independent verifier** that re-runs the work (owner rule). A "done / passing / deployed" claim needs a `verification.md` behind it.
3. **Workers write the QA and verification artifacts.** The session never writes `qa/**/T-*-*.md` or any `verification.md`, also not "to keep things moving". A missing artifact makes the workflow re-spawn its producer once, then escalate.

## Step 0: tier check, mode, parameters (announce mode + parameters in your first message)

### Tier check (before mode routing)
This skill is Tier 2. A Tier 0 or Tier 1 ask (CLAUDE.md) leaves the skill, with the checks the CLAUDE.md weight table names.

### Mode routing (first match wins)

| Signal in the ask | Mode | Runs as |
|---|---|---|
| A bug report: "debug and fix" with failing tests, and no live app or browser needed to reproduce | `feature` via Debug and fix | one opus diagnoser Agent first (see Debug and fix), then `lo-feature-run.js` |
| Spec'd feature tasks: repo has `.claude/phase.json`, or user demands the TDD pipeline | `feature` | `lo-feature-run.js` (on a TDD ask: `lo-feature-task.js`, `lo-feature-close.js`) |
| A checklist of small independent items: backlog, batch fixes/chores | `backlog` | `workflows/lo-backlog.js`, one launch per wave |
| Output is knowledge, not code: research, audit, synthesis, multi-doc review | `investigate-audit` | `workflows/lo-audit.js` |
| A running app/site misbehaves and the repro needs a browser or the live target: reproduce → fix → confirm | `live-debug` | in-session Agent calls (no workflow) |
| ONE task, no parallelism | NOT this skill | |

`.claude/phase.json` present but the ask is clearly non-implementation: route by the ask. Unsure: one AskUserQuestion; never stall.
First match wins, so a debug-and-fix ask takes the Debug and fix row even when `.claude/phase.json` exists.

### Parameters (defaults; the user's riders override)

| Parameter | Default | Override phrases |
|---|---|---|
| `parallelism` | # independent units, cap 10 per wave | "max parallel", "max N agents" |
| `question_budget` | Safe part first, then at most 1 batched AskUserQuestion, only for a decision only Yu-Kuan can make | "ask me all questions"; "don't ask" = 0, state assumptions |
| `progress_cadence` | one line per workflow return, or ~every 5 min | "report per wave", "quiet" |
| `model_per_role` | fixed inside the scripts: gates haiku · architect/QA/coder/lanes/probes sonnet · review/synthesis/critic/verify opus | none: lo-audit lanes always run on sonnet (owner, 2026-12-05) |
| `qa_cycles` | feature 2 (VIBE `light` 1) · backlog 1 · investigate-audit 0 · live-debug 1 | "skip QA" skips QA cycles only; the verifier is not a QA cycle and always runs (owner rule) |
| `context_self_contained` | true: all context travels in args and prompts | "search memory first" |

**Run dir:** `feature` = `qa/FEAT-XXX/`; other modes = `docs/temp/<run-slug>/`.

## What the session keeps (the scripts do the rest)

Tier check · mode choice · the up-front question (safe part first, max 1) · the **target-overlap map** for parallel tasks (two launches that touch the same files run one after the other) · **commits** after each workflow returns · N=1 escalation · R16 approvals · progress notes · the final `Deliverable:` report.

Setup, every run:
```bash
STATE_DIR="$(git rev-parse --show-toplevel 2>/dev/null || pwd)/.agents/claude-governance"
mkdir -p "$STATE_DIR"; touch "$STATE_DIR/.orchestration-active"
```
No `.gate-*` sentinels: inside a workflow the await order is the gate. Remove stale `.gate-*` sentinels from a crashed session with a warning. Write `$STATE/checkpoint.md` after every workflow return (mode, per-task status, artifact paths, runId, next action). After a compaction, re-read it first.

## MODE: feature (one launch runs plan, tasks and close)

### Debug and fix (route, before F1)

pm-login-002: B diagnosed in the session, wrote a one-file mini_spec, and missed the main cause in the skill file. So:
1. Spawn ONE opus diagnoser Agent (`/investigate` discipline, golden reference first). Never diagnose in the session. It covers every area the ask names (code, skill files, caches, callers) and writes `<run_dir>/diagnosis.md`: each root cause with file:line and a repro.
2. Build the spec and the task list from `diagnosis.md`. A task owns every file that a root cause names, also skill and doc files.
3. Run F1, F2 and F3 below. The close stage reviews the whole feature diff against every REQ, so a missed root cause stays an open P0/P1.

Read `.claude/phase.json` (`vibe_level`, default `full`). Decide the architect gate per task (same rule as lead-orchestrator: skip for rote or file-level-specific tasks; require for new components, 3+ files with non-obvious integration, data-model changes, or an ambiguous approach). `mkdir -p qa/FEAT-XXX/runs`. Record `BASE_SHA=$(git rev-parse HEAD)`.

**Step F1 to F3: one launch for the whole feature.** Write the task list first. Each mini_spec restates every spec line it owns. Never narrow a spec line (tip-001: the spec said all 3 outputs get cards, the mini_spec said the `.md` gets only the table).

Copy the three workflow scripts into `<run_dir>` first. The Workflow tool loads scripts only inside the working folder.
```bash
cp ~/.claude/skills/lead-orchestrator2/workflows/lo-feature-{run,plan,task-d}.js "<run_dir>/"
```

Then launch lo-feature-run.js once. It runs the plan check, eligible tasks and close in one launch.
```
Workflow({
  scriptPath: "<run_dir>/lo-feature-run.js",
  args: {
    repo, feat_id, spec_path, requirements, design, run_dir,
    base_ref, test_env, golden_ref, codex,
    suite_cmd?, smoke_cmd?, close_suite_cmd?,
    tasks: [{
      task_id, task_label?, mini_spec, req_ids?, depends_on, files,
      attempt?, suite_cmd?, smoke_cmd?
    }],
    prior_results?, close_attempt?
  }
})
```

**Arguments.** Required feature fields are nonempty strings. The tasks list contains at least one task. Each task supplies task_id, mini_spec, depends_on and files. Use arrays for depends_on and files, including empty arrays. Use unique task ids and known dependencies without cycles. Keep task_label short. Put the full task brief in mini_spec. The label defaults to task_id. Use the plan requirement mapping when req_ids is absent.

The feature run_dir is the absolute `<repo>/qa/FEAT-XXX` folder. The runner gives each task `<run_dir>/<task_id>` and close `<run_dir>/close`. Keep base_ref as the feature original base commit throughout resumes. Keep absolute paths to local inputs in test_env. Keep golden_ref as the source of expected behavior. Use the absolute codex-companion.mjs path for codex.

`smoke_cmd` (optional) is the command that runs the changed code path for real. The coder runs it once after coding. `suite_cmd` (optional) is the test command to compare. The workflow runs it at base_ref and at HEAD. Put absolute paths to gitignored local inputs in test_env, because the base worktree does not have them. For suite_cmd, list only the test files that cover the changed code. Never pass a bare whole-suite command. Per-task commands override feature defaults. The close uses close_suite_cmd when supplied, otherwise suite_cmd.

**What the script does.** It runs the plan check (`lo-feature-plan.js`). An opus agent maps every spec requirement to the tasks that fully cover it. `fix` = unmapped requirements exist. The script pauses and tells the main chat to widen or add tasks. After the plan passes, the script runs tasks in dependency order. Tasks with no dependency and no shared files run at the same time. Two tasks that list the same file never run at the same time. Each task runs `lo-feature-task-d.js` with the task arguments. ALWAYS run the feature close after every task completes. Close is `lo-feature-task-d.js` with `close: true`.

**Task stages (arm D, owner 2026-11-15).** `armd-spec.sh` (Codex spec fix, one round) → opus resolver only on a P0/P1 → coder (code only) → `armd-review.sh` (Codex review, REQ rows) → opus verifier only on a Codex P0 → fix round 1, round 2 only for a P0/P1 still open → `armd-final.sh`. 3 to 6 agents per task. Every Codex stage also runs an always-on waste check, with id prefix WASTE- (owner, 2026-11-27): whole-folder searches, one subprocess per path, whole-file rewrites for one entry, repeated reads, caches that skip misses, big copies per test run. Codex checks the spec once. Any P0/P1 left goes to one opus resolver, which settles it in the design from `golden_ref` and the files it names. Then the coder starts. Codex is never asked again. P2 points are the coder choice. The task escalates only if a point needs the owner (spend, outward-facing, or a recorded owner decision). Name the explainer and eng plan paths in `golden_ref`. The TDD script `lo-feature-task.js` stays only for a job where the owner asks for TDD.

**Close.** The same arm D workflow with `close: true` (owner, 2026-11-15). It skips spec and code. One read-only Codex review covers the whole feature diff (base_ref = BASE_SHA) against every feature REQ. Then up to 2 fix rounds for a P0/P1 with a repro. With `suite_cmd`, the workflow compares the suite at base_ref and at HEAD before the review. Each regression joins the fix list as `SUITE-REG`. An inconclusive compare blocks `complete`. After a fix, the Final stage compares again. Without `suite_cmd`, no suite runs. There is no mutation probe. `complete` = no P0/P1 open after the last review. Else `partial` with the open items. The TDD close `lo-feature-close.js` runs only when the owner asks for TDD on a job.

**Returns.** A complete return contains status, done_tasks, results, plan_result and close_result. A paused return contains status, paused_at, reason, done_tasks, results, next_action and close. The close field retains the phrase "close not run yet" on a pause. A failed-close return also explains the attempted failure and includes close_result. An argument error returns escalate with reason, done_tasks and results. Never treat a paused or missing result as complete.

**How to handle paused.** Read reason and next_action. Fix the cause before resuming. Use resumeFromRunId as a Workflow launch option, outside args. Get the runId from the launch result or /workflows.
```
Workflow({
  scriptPath: "<run_dir>/lo-feature-run.js",
  resumeFromRunId: "<runId from launch result or /workflows>",
  args: <feature args with prior_results and attempt changes>
})
```
Pass the feature arguments again with the required changes. Build prior_results from results for the ids in done_tasks. Always pass prior_results on a resume. Without it, tasks that ran at the same time run again: saved results replay only in the same call order, and parallel tasks start in a different order each run (seen live 2026-11-28, run wf_f78d1b88-e5a). Keep only complete task results without kind infra. Retain previously saved complete results if a plan pause returns empty results. Increase the failed task attempt by one. The default attempt is 1, so its first retry uses 2. For a failed close, increase close_attempt by one instead. The default close_attempt is 1. Pass all completed task results when retrying close. For a plan failure, fix the plan cause before resuming. Do not invent a task retry when paused_at names the plan. Saved complete results prevent completed tasks from running again. Worker progress files and WIP commits support recovery within an unfinished task. Headless feature runs follow the same pause and resume rules. The generic escalate and headless instructions must not continue new feature tasks after a pause.

**Progress, health and steering.** The owner can watch /workflows. Each live task prints one free progress line at its start and one at its end. A failed task end line includes its reason. The end line also reports the open serious-defect count when known. Do not turn an unknown count into zero. A restored task prints its saved-result line without a new task launch. The run also reports plan, close and pause events. Health comes from those lines and the run journal.jsonl. Keep the no-progress-checks rule. The main chat waits for the completion notice. It reads the journal only after a return looks odd. It does not poll processes, timestamps, folders or journals during a run. To steer, stop the run and change its arguments. Then resume with resumeFromRunId, saved results and the required attempt changes. A stage timeout already causes failure and pauses the run. The main chat can stop a hung run and resume it.

**Commits.** After the run returns, the main chat commits the run files once. This applies to complete and paused returns. Workers retain their incremental code commits. The parent starts no bookkeeping agent and makes no commit.

### Manual fallback (when the main chat needs a hand-made change between tasks)

Use the old three-launch path when the main chat needs a hand-made change between tasks. It launches each stage separately.

**Step 1: decomposition check.**
```
Workflow({scriptPath: "<run_dir>/lo-feature-plan.js",
  args: {repo, feat_id, spec_path, run_dir, tasks: [{task_id, mini_spec}]}})
```
An opus agent maps every spec requirement to the tasks that fully cover it. `fix` = unmapped is not empty. Widen or add tasks, then launch the plan again. Fix a failed plan before continuing. Pass each task `task_req_maps[task_id].requirements.map(r => r.req_id)` as `req_ids`. Keep `feature_reqs` for the close.

**Step 2: one launch per task (arm D, owner 2026-11-15).** Launch every task that has no unmet dependency and no file overlap in the same turn.
```
Workflow({scriptPath: "<run_dir>/lo-feature-task-d.js",
  args: {repo, feat_id, task_id, task_label, req_ids, mini_spec, requirements, design, run_dir: "<repo>/qa/FEAT-XXX/<task>", base_ref, test_env, golden_ref, codex, smoke_cmd?, suite_cmd?}})
```
The run_dir is the absolute `<repo>/qa/FEAT-XXX/<task>` path. It must sit inside the repo, because Codex `--write` can write only there. Pass mini_spec separately from task_label. The TDD script `lo-feature-task.js` stays only for a job where the owner asks for TDD. Fix a failed plan or task before continuing.

**Step 3: run the close** only after every task completes.
```
Workflow({scriptPath: "<run_dir>/lo-feature-task-d.js",
  args: {close: true, repo, feat_id, task_id: "T-ALL", task_label: "<feature> close", req_ids: <all feature REQs>,
         requirements, design, run_dir: "<repo>/qa/FEAT-XXX/close", base_ref: BASE_SHA, test_env, golden_ref, codex,
         unmapped: plan.unmapped.map((q) => q.req_id), smoke_cmd?, suite_cmd?}})
```

**Waves:** for a plan file with waves, check `**Reviewed:** YES` / `**Status:** APPROVED` (missing at `full` → AskUserQuestion), build the dependency graph, and launch tasks as in F2. Do not ask the owner first (owner, 2026-11-17). While a wave runs, prepare the blocked tasks: spec drafts and plan checks for later waves. Progress note per wave. F3 runs once, after the last wave.

## MODE: backlog (launch `lo-backlog.js`, one wave per launch)

Enumerate items. Promote any item that needs design or touches 3+ files with non-obvious integration to `feature`. Group the rest into waves with no shared files (the script rejects an overlap).

```
Workflow({scriptPath: "<run_dir>/lo-backlog.js",
  args: {repo, run_dir, spec_path, test_cmd, golden_ref, qa_cycles, items: [{id, description, files: [...], req_map?}]}})
```
Coders get the sanctioned backlog `GOVERNANCE_EXEMPT` line and `MODE=backlog`. Only when the owner asks for tests or TDD on this job: unit tests stay RED-first. Cycle-1 runs when `qa_cycles >= 1`. The wave verifier always runs. Check off a backlog item ONLY if it is in `verified_items`.

## MODE: investigate-audit (launch `lo-audit.js`)

State the scope (≤2 lines: lanes → synthesis → verifier) and proceed. Write a lightweight scope spec under the run dir first.
Never name `deliverable_path` like a report (`REPORT.md`, `*report*.md`). A built-in rule refuses subagent writes to such files, so the synthesis cannot save it and the verifier rounds run for nothing (2026-11-28). Use a name such as `findings.md`.

```
Workflow({scriptPath: "<run_dir>/lo-audit.js",
  args: {run_dir, spec_path, scope, deliverable_path, golden_ref, req_map?, lanes: [{id, prompt, model}],
         repo?, test_dir?, test_cmd?, owner_more_lanes?}})
```
**Lane cap (owner, 2026-12-05):** at most 6 lanes. Merge lanes to fit. For more, ask the owner first and pass `owner_more_lanes` with the owner's words. Without it, the script returns `escalate`.
**Code audit** (the ask is about code, or wants repro tests): pass `repo`, `test_dir` (the repo's own test dir, relative, e.g. `test`) and `test_cmd` (the repo test command, e.g. `npm test`). Never put repro tests under the run dir, and never forbid writes to the test dir in the scope spec. Split lanes by failure path or data flow (for example: retrieval → prompt, prompt → written output, prior fixes), never one lane per file. The script then adds a `writers` lane (every writer, retry, resend, refresh, cache and fail-open filter) when you did not give one, runs an opus completeness critic after synthesis (at most one gap loop of up to 4 sonnet lanes), and runs a sonnet repro probe next to the verifier. The probe checks that each repro test sits in `test_dir`, runs under `test_cmd`, has no absolute path, fails on an assertion, and passes once the proposed fix is applied in a scratch copy. The verifier also blocks a fix that weakens a stated safety check without an argument (fix-ctx-002: B proposed to narrow the context-ask detectors).
Lanes always run on sonnet (owner, 2026-12-05). The script ignores the lane `model` value, but it still rejects `fable`. Opus judgment happens in synthesis, the critic and the verifier. A dead lane is re-run once, then logged as a hole. The opus verifier runs AFTER synthesis and re-derives the synthesizer's claims. Deliver with per-claim tags: `[VERIFIED — verification.md #4]` / `[UNVERIFIED — reason]`. The deliverable's top part may hold an UNVERIFIED claim only with its tag inline. The return lists them in `unverified_claims`. The session never repeats an UNVERIFIED claim in a reply, status update, summary or handoff without its tag.

## MODE: live-debug (in session, no workflow)

Choice: this mode stays in-session fan-out, exactly as in lead-orchestrator. The loop needs judgment between steps (is the repro real, is the root cause right), so a fixed script adds little. Spawn with plain Agent calls, each naming `model`:
1. **Golden reference FIRST:** a working environment/commit, a spec quote, or user-stated expected output, plus the exact user-facing URL/command. None available → spend one question.
2. **Reproducer** (sonnet; browser via `~/.claude/skills/browse/bin/browse`) → repro steps + evidence in the run dir.
3. **Diagnoser** (sonnet or opus): root cause with file:line, `/investigate` discipline.
4. **Fixer** (sonnet): `~/.claude/skills/lead-orchestrator/templates/coder-prompt.md`, `{MODE}`=live-debug, first line `GOVERNANCE_EXEMPT (mode=live-debug — no acceptance-test pipeline; verifier stage still mandatory)`. Only when the owner asks for tests or TDD on this job: write the regression test RED on the bug first.
5. **Verifier** (opus, `qa-prompt.md` `{QA_PHASE}`=verify): re-runs the ORIGINAL repro on the SAME user-facing target, compares to the golden reference, runs the regression test → `verification.md`.
6. FAIL → one fix cycle (N=1) → escalate. You NEVER open the browser or edit the fix yourself.

## What to do with each return status

| `status` | Session action |
|---|---|
| `complete` | Spot-check: the verification file exists and its counts match the return. Commit (stage explicitly: the run dir artifacts + any file the agents left uncommitted; never `git add -A`). Then the `Deliverable:` report. |
| `paused` (`lo-feature-run.js` only) | Do not start other tasks or the close by hand. Follow "How to handle paused" in feature mode: fix the cause, then resume. |
| `partial` (audit holes, backlog items not verified) | Commit what is verified. Report state `partial` with each hole and unverified item named. Repeat an UNVERIFIED claim only with its `[UNVERIFIED — reason]` tag. |
| any status (`partial` or `escalate`) with `kind: 'infra'` | An agent died (model login, AWS 403, rate limit). Check the model login first (AWS SSO, rate limit). Fix it, then relaunch once with `resumeFromRunId`. Do not read the run's half-written files and redo the stage by hand. |
| `escalate` | AskUserQuestion only when the question_budget rule allows it (spend, an outward-facing action, a secret or credential, or a recorded owner decision). Otherwise the session takes the reversible default that keeps the requirements, names it in one line, and goes on. The session may relaunch a task ONCE without asking, after it fixes an infra cause or takes a reversible default. A second escalate on the same task still asks the owner. Feature task: fix the cause and relaunch that task before you start a task that depends on it. Run the close only after every task is complete. |

**Headless note:** this note covers the manual fallback and the other modes; `lo-feature-run.js` pauses instead (see above). In manual fallback, fix a failed plan or task before continuing with the remaining tasks. Run the close (`lo-feature-task-d.js` with `close: true`) only after every task completes.

**Resume:** after the user decides, relaunch the same `scriptPath` with `resumeFromRunId`. The unchanged prefix (the spec and code stages) comes back from cache.

If a launch is still running, say so. Use the journal (`<transcriptDir>/journal.jsonl`) to diagnose an odd return before you act on it.

**No progress checks while a launch runs (owner, 2026-11-28).** After you launch a workflow or a background task, do not run `date`, `ps`, `tail`, `ls` or journal reads to see how far it is. Wait for the completion notice; it always arrives. Each check re-reads the whole chat: 634 such checks cost 8% of the main chats' use in one week. Read the journal only after a return looks odd.

## Dispatch rules for in-session spawns (live-debug, verifier spot-checks)

Subagents see no conversation history. Every prompt carries: Mandatory Context (spec path, inputs, output file), a fenced-JSON requirement map (`task_id`, `requirements[]` with `req_id/what/done_when/escalate_if/source`), and Constraints (self-contained, full output to file, ≤15-line digest with one `REQ-XX: <evidence>` line each, UNVERIFIED over fabrication, never `git stash`/reset). A hook block → fix the prompt and re-spawn in the same turn. `GOVERNANCE_EXEMPT` only where a mode grants it (backlog and live-debug coders, garry-review). Never on feature coder/QA spawns.

## Verification (all modes)

The scripts run the verifier and cap it at 2 rounds; `qa-prompt.md` (verify phase) holds its method. An in-session verifier spawn uses that template too. Producer ≠ verifier: the synthesizer and every coder are producers. Pass `golden_ref` in args. The completion report starts `Deliverable: <path>` + state, then counts (N VERIFIED / M UNVERIFIED / 0 CONTRADICTED) and open holes.

## End of run

After the final `Deliverable:` report, run `rm -f "$STATE_DIR/.orchestration-active" "$STATE_DIR/.active"`.

**Fresh chat per feature (owner, 2026-11-28).** After a feature's final report, run `/handoff`. Then end the report with one line: "Type `/clear` to start a fresh chat. It picks up the handoff note." A fresh chat re-reads about 50k tokens per action instead of 200k or more.
A leftover `.active` turns on the old lead-orchestrator gates for later plain spawns.
Do not clear `.active` at setup. The `activate-on-orchestrator.sh` Skill hook re-creates it on every LO2 load.

## Stop routine

Run this when the user says stop, halt, kill or cancel about the run.
1. List the running work: workflows, agents, background Bash tasks, Monitors and `CronList` loops.
2. First snapshot the process tree under each background Bash task: run `ps -axo pid,ppid,pgid,lstart,command` and walk down from the task's shell pid. Keep pid, pgid and start time of every descendant. Then call `TaskStop` on each task. Call `CronDelete` (or `ScheduleWakeup` with `stop: true`) on each loop this run made.
3. Kill every process group listed in each run dir's `.run-pids`. Each record holds `<pgid> <stage> <token> <start time>`. Before any signal, read the pgid leader's start time with `ps -o lstart= -p <pgid>`. Skip the record when the time differs from the record, or the leader is gone and no group member is alive. Never signal pgid 0, 1 or your own group. Run `kill -TERM -<pgid>`, then `kill -KILL -<pgid>` after 5 s. Never kill by name alone, because another run may use the same scripts.
4. Kill the snapshot processes from step 2 that still run. Kill a process only when its start time still equals the snapshot. Do not walk the tree again now, because stopped shells leave reparented children.
5. Wait 30 seconds, then check again. Stop any agent that came back.
6. Remove `.orchestration-active` and `.active` from `$STATE_DIR`.
7. Report what stopped. The evidence is a check that no process group from `.run-pids` and no listed descendant is still alive. Other processes of the user do not count.
8. Start no new work until the user says go.

## Escalation & red flags

- **N=1:** a task that escalates twice asks the owner. Structural problems (missing deps, wrong architecture) escalate at once. In arm D, a spec P0/P1 goes to the opus resolver first; it escalates only if a point needs the owner.
- **Scope drift:** do not rewrite args mid-run to chase tangents. Re-anchor to the scope statement or ask.
- Stop if you catch yourself: editing implementation files · writing a qa/ or verification artifact · reporting "complete" without verification.md · skipping the verifier · ending a feature run without the feature close (F3).

## Reference

| Item | Path |
|---|---|
| Workflows | `~/.claude/skills/lead-orchestrator2/workflows/{lo-feature-plan,lo-feature-task-d,lo-feature-task,lo-feature-close,lo-backlog,lo-audit}.js` |
| Tests | `for t in ~/.claude/skills/lead-orchestrator2/tests/test-*.mjs; do node "$t"; done` |
| Templates (single source) | `~/.claude/skills/lead-orchestrator/templates/{coder,qa}-prompt.md` |
| Gate scripts | `~/.claude/skills/lead-orchestrator/scripts/{validate-artifact,verify-tdd-evidence}.sh` |
| Model guard | `~/.claude/scripts/governance/workflow-model-guard.sh` (every `agent()` names `model`) |
