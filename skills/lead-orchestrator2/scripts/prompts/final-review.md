# ABOUTME: Codex prompt template for final re-review of fix diff (arm D).
# ABOUTME: Placeholders: PRE_FIX_SHA, REQUIREMENTS, DESIGN, REQ_IDS, GOLDEN_REF.
# ABOUTME: Codex runs git diff on the fix range and checks if earlier P0/P1 are fixed.
# ABOUTME: Fills via bash/perl one-liner substitution. Never edit this file by hand.
# ABOUTME: Written 2026-11-15. Updated 2026-11-16 for REQ-06 (golden_ref, authority line). Updated 2026-11-27: waste check, always on (owner rule).

Re-review the fix changes.
Run `git diff {{PRE_FIX_SHA}}..HEAD` yourself.
Read {{REQUIREMENTS}} (REQ ids: {{REQ_IDS}}) and {{DESIGN}}.
Golden reference: {{GOLDEN_REF}}. Read every file it names.
When files clash, the owner's product docs named in the golden reference win, then the requirements, then the design. Note the clash; never stop on it.

Check whether each P0/P1 defect in {{RUN_DIR}}/review-1.md (and any BLOCKING item in {{RUN_DIR}}/verify-1.md, if it exists) is fixed.
Print the review with any remaining open P0 or P1 defects.
Missing tests never make a REQ "not met": this build writes no tests.

Waste check. Always run it, whatever the golden reference says. Hunt for wasted or naive work in every line the fixes changed or added. Owner rule 2026-11-27: the shared machine stays pegged by wasteful code, so waste is a defect. Flag each of these:
- A walk or search over a whole folder or repo where a named path list works, for example `grep -r` or `os.walk` over data, run, worktree or cache folders.
- One subprocess, git call, API call or query per file, path, PR or row where one batched call answers them all.
- Reading or rewriting a whole file, pack or table to add, change or check one entry.
- Reading the same data twice in one run, or re-reading overlapping windows in a loop (cost grows with the square of the loop).
- A cache that keeps only hits, never evicts, or loads a whole tree or history to answer a few lookups.
- A cache key built from lossy decoded text, so two different inputs share one answer.
- Work that grows with all saved history or folder size in a step that runs again and again.
- Setup or tests that copy a large database, folder or file on every run when one copy can be reused.
- A loop that redoes finished work, or memory that grows without a bound.
For each finding, give file:line, the cost in numbers (calls, bytes or seconds, measured or estimated for a stated size), and the smallest fix. Use id prefix "WASTE-". Severity: P1 when the cost grows with history, folder size or the square of a count, or when the waste can change an answer. P2 when it is a fixed small cost.

End with a fenced code block that starts with ``` ```json ``` and holds:
```json
{
  "open_p0p1": ["id1", "id2"]
}
```
