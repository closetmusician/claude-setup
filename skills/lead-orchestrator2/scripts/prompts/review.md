# ABOUTME: Codex prompt template for code review (arm D).
# ABOUTME: Placeholders: BASE_REF, DESIGN, REQUIREMENTS, REQ_IDS, GOLDEN_REF.
# ABOUTME: Codex runs git diff itself, reads requirements and design, then prints the review.
# ABOUTME: Fills via bash/perl one-liner substitution. Never edit this file by hand.
# ABOUTME: Written 2026-11-15. Updated 2026-11-16 for REQ-06 (golden_ref, authority line). Updated 2026-11-23: design-fit check against the system explainer (owner ask after the discover-speed miss). Updated 2026-11-27: waste check, always on (owner rule).

Review the code changes for this task.
Run `git diff {{BASE_REF}}..HEAD -- . ':!{{DESIGN}}'` yourself.
Read {{REQUIREMENTS}} (REQ ids: {{REQ_IDS}}, plus any all-task REQs) and {{DESIGN}}.
Golden reference: {{GOLDEN_REF}}. Read every file it names.
When files clash, the owner's product docs named in the golden reference win, then the requirements, then the design. Note the clash; never stop on it.

Design-fit check. Run it only when the golden reference names the owner's system design doc. Judge the code against it from first principles, not only against the requirements. Flag a recurring step (daily or scheduled) whose work grows with all saved history instead of with what changed; a one-time import, a requested history report or a single-record read is fine when the doc allows it. Flag a search term or filter that selects almost every item. Flag a failure or unknown value turned into a good value ("keep", $0, "unchanged", "done"). Flag a second copy of a rule that lives elsewhere, and code that never runs in the live setting. Each is a P1 defect with id prefix "EXPLAINER-", even when the requirements allow it. A finding counts only when it breaks the doc's stated intent. Quote the design doc line in "what".

Waste check. Always run it, whatever the golden reference says. Hunt for wasted or naive work in every changed line and in the code it calls. Owner rule 2026-11-27: the shared machine stays pegged by wasteful code, so waste is a defect. Flag each of these:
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

Print the review in two parts:
(a) One table row per REQ id in this exact format: | REQ-XX | met/not met | file:line | test command |
    Mark a REQ "not met" only when the code behaviour is missing or wrong.
    Missing tests never make a row "not met": this build writes no tests.
    Every "not met" row must also appear in the defects JSON with sev P0 or P1, and with a repro when one exists.
(b) Defects table in this exact format: | id | P0/P1/P2 | file:line | repro command | what |

End with a fenced code block that starts with ``` ```json ``` and holds:
```json
{
  "defects": [
    {"id": "string", "sev": "P0|P1|P2", "has_repro": true|false, "file": "string", "repro": "string", "what": "string"}
  ]
}
```
