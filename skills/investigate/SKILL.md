---
name: investigate
version: 3.0.1
description: "Root-cause debugging for a known bug or error. No fix without a root cause. Use on 'debug this', 'why is this broken', 'root cause analysis', 500s, stack traces. NOT for finding unknown bugs (/qa, /qa-only), page automation (/browse) or code review (/pr-review-pr)."
allowed-tools:
  - Bash
  - Read
  - Write
  - Edit
  - Grep
  - Glob
  - Task
  - AskUserQuestion
  - WebSearch
---

# /investigate: Systematic Debugging

## Iron Law

**NO FIXES WITHOUT ROOT CAUSE INVESTIGATION FIRST.**

Fixing symptoms creates whack-a-mole debugging. Every fix that doesn't address
root cause makes the next bug harder to find. Find the root cause, then fix it.
The Iron Law binds every subagent you spawn, too.

## Completion Gate (no DONE without these)

Choose the path that matches the outcome:

### Path A: Fix Completion (`DONE`)
You may not declare the investigation `DONE` unless your final message contains:
1. The **DEBUG REPORT** block (Phase 5), fully filled in — no empty fields.
2. **Before/after repro & failure-class proof:** paste the original repro run before
   the fix (fails) and after it (passes), plus failure-class verification (affected
   participants, start/stop lifecycle cycles, or legitimate cases that must remain
   accepted). Only when the owner asks for tests on this job, also include a
   regression test (`file:line`, shown to FAIL without the fix and PASS with it).
3. **Full test suite output** pasted (when a suite exists) — no regressions.
4. **Independent Codex falsifier** (for non-trivial fixes: cross-participant
   semantics/ownership changes, heuristic/threshold/prompt edits, unverified
   `Coverage Limits`, or files with a prior 30-day fix commit): `Falsifier:`
   reports the independent
   Codex review verdict and any resolved/remaining findings. Investigator self-review
   does not satisfy independence. If Codex is unavailable or its review fails to
   complete, status MUST be **`DONE_WITH_CONCERNS`** (never `DONE`, never reported as
   passed), `Falsifier:` must state `unavailable (<reason>)` or `failed (<reason>)`,
   and your final message must name the missing independent falsifier as the unmet
   Completion Gate item.

### Path B: Diagnosis-and-Handoff Completion (`DONE (diagnosis + handoff)`)
Valid when the repair requires a new contract, staged migration, or product decision.
Your final message must contain:
1. The **DEBUG REPORT** block (Phase 5) with root-cause evidence, `Contract:`,
   `Coverage:`, the reason repair requires planning, and the actual `/eng-planning`
   handoff.
2. Mark fix-only fields (`Fix:`, `Regression test:`, `Falsifier:`) as
   `n/a (diagnosis + handoff)` because no repair was made. Do not claim a
   successful fix, passing repro, or completed post-fix falsifier on this path.

Under time pressure, report `DONE_WITH_CONCERNS` or `BLOCKED` and name the missing
gate item. Do not skip the before-and-after proof on Path A. `BLOCKED` stays reserved
for an unconfirmed root cause.

---

## Mitigation-First Branch (live incidents only)

If the bug is actively hurting right now — prod down, users blocked, data
corrupting — stop the bleeding BEFORE the full root-cause protocol:

1. Apply the **smallest reversible mitigation**: feature-flag off, revert the
   offending deploy/commit, add a guard clause, restart/scale.
2. **Label it explicitly.** The commit message and your message to the user
   MUST say `mitigation: <what> — root cause pending`. A mitigation is not a
   fix and must never be reported as one.
3. Verify the bleeding stopped (reproduce the symptom once).
4. THEN resume the full protocol: Phases 1-3 to find root cause, Phases 4-5 to
   fix properly — and explicitly decide whether the mitigation is removed or kept.

**Decision criteria:** users or data affected right now → mitigate first.
Dev-only bug, failing test, staging issue → skip this branch, go straight to
Phase 1.
- **Positive example:** prod checkout 500s after a deploy → revert the deploy,
  verify checkout works, then investigate the reverted diff for the real cause.
- **Negative example:** a flaky unit test → no mitigation branch; skipping or
  retry-wrapping the test to "stop the bleeding" is an Iron Law violation.

---

## Scope & Falsification

- **Default:** single-investigator causal tracing with the **4-Line Pre-Edit Gate**
  before any corrective edit. Agent agreement cannot replace causal evidence.
- **Optional pre-fix falsifier:** when raw evidence conflicts, send the raw
  observations (not your conclusion) to an independent reviewer/subagent and ask
  for competing explanations.
- **Mandatory post-fix independent Codex falsifier (non-trivial fixes):**
  Required whenever any of these four triggers applies (do not run on local typos
  or isolated single-site fixes):
  1. Changed cross-participant semantics or lifecycle ownership (not merely having callers).
  2. Edits to a heuristic, threshold, or prompt.
  3. Unverified participants remaining in `Coverage Limits`.
  4. A touched file has a prior fix commit in the bounded 30-day `git log`.
  - **In Claude Code:** run `/codex:adversarial-review` or `codex exec -s read-only`.
  - **In Gemini/AGY:** run `codex exec -s read-only`.
  - Give the independent reviewer: your root-cause claim, the diff, the
    responsible boundary, and the relevant paths. Ask it to hunt missed
    siblings, legitimate-case regressions, and semantic masks.
  - Investigator self-review does not satisfy independence.

---

## Phase 1: Root Cause Investigation

Gather context before forming any hypothesis.

1. **Collect symptoms:** read the error messages, stack traces, and repro
   steps carefully. If context is missing, find what you can first, then ask
   one batched AskUserQuestion.
2. **Trace the boundary:** start with the affected paths and responsible
   boundary. Expand through concrete producer, consumer, sibling, canonical
   template, and lifecycle references. Batch searches over the current named
   path set; do not walk unrelated data, run, worktree, or cache trees.
3. **Check bounded history (one batched read):**
   ```bash
   git log --oneline --since=30.days -n 20 -- <affected-files>
   # or with a known-good revision:
   git log --oneline <known-good-rev>..HEAD -n 20 -- <affected-files>
   ```
   Bound history traversal with a known-good revision (`<rev>..HEAD`) or a
   date cutoff (`--since=<window>`), plus `TODOS.md` if relevant. Use `-n 20`
   only as an output cap on that bounded range, never alone (without a revision
   or date bound, `-n` still walks full repo history on sparse paths). Reuse
   this single result for both recent-regression checks and prior-fix history.
   Do not spawn `N+1` per-file `git log` calls or fall back to unbounded full
   history when the range is unknown; record any missing range under
   `Coverage Limits:`.
4. **Reproduce:** trigger the bug deterministically. If not reproducible yet,
   gather more evidence before proceeding — an unreproducible bug cannot be
   verified fixed.

Output: **"Root cause hypothesis: ..."** — a specific, testable claim about
what is wrong and why.

## Phase 2: Pattern Analysis & 4-Line Pre-Edit Gate

Check whether the bug matches a known pattern: race condition, null
propagation, state corruption, integration failure, configuration drift,
stale cache, or broken contract across participants.

**External pattern search:** if the bug matches no known pattern, WebSearch
for "{framework} {generic error type}" and "{library} {component} known
issues". **Sanitize first:** strip hostnames, IPs, file paths, SQL, customer
data — search the error category, not the raw message. If it can't be
sanitized safely or WebSearch is unavailable, skip the search. A documented
solution or known dependency bug becomes a candidate hypothesis in Phase 3.

**4-Line Pre-Edit Gate (required before ANY corrective edit):**
Write and verify these four lines before touching code:
1. `Contract & Boundary:` expected behavior, observed violation, and responsible owner/boundary.
2. `Competing Cause:` one credible alternative explanation.
3. `Discriminating Observation:` one observation or test that separates them — **run it and paste the output** before any corrective edit (does not require a new automated test file).
4. `Coverage Limits:` all known callers, writers, readers, copies, or loops of the same contract, checked vs. unverified. **Do not edit while any participant of the same contract remains unverified** (unless proved unreachable or handed off via `DONE (diagnosis + handoff)`).

## Phase 3: Hypothesis Testing

Before writing ANY fix, verify the hypothesis.

1. **Confirm it:** add a temporary log statement, assertion, or debug output at
   the suspected root cause. Run the reproduction. Does the evidence match?
   (Remove the instrumentation afterward.)
2. **If wrong:** optionally run the sanitized web search above, then return to
   Phase 1. Gather more evidence. Do not guess.
3. **3-strike rule:** if 3 hypotheses fail, **STOP**. Use AskUserQuestion:
   ```
   3 hypotheses tested, none match. This may be an architectural issue
   rather than a simple bug.

   - Keep investigating: I have a new hypothesis: [describe]
   - Escalate for human review: this needs someone who knows the system
   - Add logging and wait: instrument the area and catch it next time
   ```

**Red flags — if you catch yourself doing any of these, slow down:**
- "Quick fix for now" — there is no "for now." Fix it right, use the
  mitigation branch (labeled as such), or escalate.
- Proposing a fix before tracing data flow — you're guessing.
- Each fix reveals a new problem elsewhere — wrong layer, not wrong code.

## Phase 4: Minimum Sufficient Repair

Once root cause is confirmed:

1. **Fix the broken boundary (Minimum Sufficient Repair):** fix the root cause
   and all discovered participants of the broken contract (producers, consumers,
   sibling callers, canonical templates, lifecycle owners) without refactoring
   unrelated features.
2. **Delete broken legacy/compat branches or move deterministic logic out of
   heuristics/LLMs** when those cause the bug, instead of patching symptoms.
3. **Decide on any Mitigation-First Branch mitigation:** explicitly remove it or
   state why it is kept.
4. **Planning handoff check:** if the repair requires a new contract, staged
   migration, or product decision, stop at diagnosis and hand off to
   `/eng-planning` (`DONE (diagnosis + handoff)`).
5. **Write the regression test** (only when the owner asks for tests on this
   job; otherwise skip it and keep the before/after repro proof):
   - **Fails** without the fix — run it against pre-fix code and paste the failure.
   - **Passes** with the fix — paste the passing run.
6. **Run the full test suite** (when a suite exists). Paste the output. No
   regressions allowed.

## Phase 5: Verify Failure Class, Falsify & Report

1. **Fresh verification:** re-run the original repro and confirm the bug is gone,
   AND verify the **failure class** (affected participants, start/stop lifecycle
   cycles, legitimate cases that must remain accepted, or comparable perf/cost
   workloads). A green suite alone does not count.
2. **Post-fix independent Codex falsifier:** for non-trivial fixes
   (cross-participant semantics/ownership changes, heuristic/threshold/prompt
   edits, unverified `Coverage Limits`, or prior 30-day fix commits), run the
   independent
   Codex falsifier (`/codex:adversarial-review` or `codex exec -s read-only` in
   Claude Code; `codex exec -s read-only` in Gemini/AGY) with your root-cause
   claim, diff, responsible boundary, and relevant paths.
3. **Output the structured report** (Completion Gate item #1):

```
DEBUG REPORT
════════════════════════════════════════
Symptom:         [what the user observed]
Contract:        [expected behavior, violation, responsible boundary]
Root cause:      [what was actually wrong]
Method:          [single-investigator causal tracing | + pre-fix falsifier]
Coverage:        [participants/sites checked vs. unverified]
Mitigation:      [none | what was applied, and whether removed or kept]
Fix:             [what changed, with file:line references | n/a (diagnosis + handoff)]
Evidence:        [before/after repro + failure-class checks + suite output | root-cause evidence + /eng-planning handoff]
Regression test: [only if owner asked for tests: file:line + fail-then-pass proof | n/a]
Falsifier:       [codex verdict + findings | n/a (trivial fix) | n/a (diagnosis + handoff) | unavailable (<reason>) | failed (<reason>)]
Related:         [TODOS.md items, prior bugs in same area, architectural notes, or /eng-planning handoff]
Status:          DONE | DONE (diagnosis + handoff) | DONE_WITH_CONCERNS | BLOCKED
════════════════════════════════════════
```

---

## Important Rules

- **3+ failed fix attempts → STOP and question the architecture.** Wrong
  architecture, not failed hypothesis.
- **Completion status:**
  - `DONE` — root cause found, minimum sufficient repair applied, before/after
    repro and failure-class checks pass, regression test written if the owner
    asked for tests (fail→pass shown), full suite passes (when present), and
    independent Codex falsifier completed (for non-trivial fixes).
  - `DONE (diagnosis + handoff)` — root cause found and evidenced, repair
    requires a new contract, staged migration, or product decision, handed off
    to `/eng-planning`; fix-only fields marked `n/a (diagnosis + handoff)`.
  - `DONE_WITH_CONCERNS` — root cause found and repair applied, but
    verification is incomplete (e.g., intermittent bug, needs staging, or
    independent Codex falsifier was `unavailable`/`failed` on a non-trivial
    fix); missing gate elements named explicitly.
  - `BLOCKED` — root cause unclear after investigation, escalated.
