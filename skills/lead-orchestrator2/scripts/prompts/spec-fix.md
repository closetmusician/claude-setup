# ABOUTME: Codex prompt template for spec fix (arm D).
# ABOUTME: Placeholders: TASK_LABEL, REQ_IDS, REQUIREMENTS, DESIGN, RUN_DIR, GOLDEN_REF.
# ABOUTME: Fills via bash/perl one-liner substitution. Never edit this file by hand.
# ABOUTME: Written 2026-11-15. Updated 2026-11-16 for REQ-06 (golden_ref, authority line). Updated 2026-11-23: design-fit check against the system explainer (owner ask after the discover-speed miss). Updated 2026-11-27: waste check, always on (owner rule).

You are fixing a spec before coding starts. Work only inside this folder.
Read {{REQUIREMENTS}} and {{DESIGN}}. The task is {{TASK_LABEL}} (REQ ids: {{REQ_IDS}}, plus any all-task REQs).
Golden reference: {{GOLDEN_REF}}. Read every file it names.
When files clash, the owner's product docs named in the golden reference win, then the requirements, then the design. Note the clash; never stop on it.
Edit {{DESIGN}} so that every part about this task matches {{REQUIREMENTS}}. {{REQUIREMENTS}} wins when the two differ.
Never edit {{REQUIREMENTS}}.
Design-fit check, before you edit. Run it only when the golden reference names the owner's system design doc (for example a system explainer). Test the requirements and the design against that doc from first principles, not only against each other:
- For each recurring step (a daily or scheduled run): does its work grow with what changed since the last good run, not with all saved history? Each data read in a recurring step names its bound: a cutoff, a cursor, a changed-since list, a task scope or a record id. A one-time import, a requested history report or a single-record read is fine when the design doc allows it.
- Does any search term, filter or match select almost every item? A term must be specific enough to identify the thing it looks for.
- Does any failure, missing value or unknown value turn into a good value, such as "keep", $0, "unchanged" or "done"?
- Does any line copy a rule or decision that already lives somewhere else?
- Does any line break the intent of the system design doc, even if the requirements allow it?
A finding counts only when it breaks the design doc's stated intent; quote the doc line that it breaks. Write each finding to {{RUN_DIR}}/ambiguities.md as one line that starts "P1: EXPLAINER:", even when it is a definite break and not an ambiguity. Quote the spec line and the design doc line (file and location). It is P1 even when the requirements allow it, because the owner's design doc wins. These lines are an exception to the severity rules and the "Most points are P2" rule below.
Waste check. Always run it, whatever the golden reference says. Before you edit, test the requirements and the design for wasted or naive work. Where the design leaves the method open, name the efficient method in {{DESIGN}}. Owner rule 2026-11-27: the shared machine stays pegged by wasteful code, so waste is a defect. Flag each of these:
- A walk or search over a whole folder or repo where a named path list works, for example `grep -r` or `os.walk` over data, run, worktree or cache folders.
- One subprocess, git call, API call or query per file, path, PR or row where one batched call answers them all.
- Reading or rewriting a whole file, pack or table to add, change or check one entry.
- Reading the same data twice in one run, or re-reading overlapping windows in a loop (cost grows with the square of the loop).
- A cache that keeps only hits, never evicts, or loads a whole tree or history to answer a few lookups.
- A cache key built from lossy decoded text, so two different inputs share one answer.
- Work that grows with all saved history or folder size in a step that runs again and again.
- Setup or tests that copy a large database, folder or file on every run when one copy can be reused.
- A loop that redoes finished work, or memory that grows without a bound.
Write each design-level finding to {{RUN_DIR}}/ambiguities.md as one line that starts "P1: WASTE:" when the cost grows with history, folder size or the square of a count, else "P2: WASTE:". Give the cost in numbers and the efficient method.

This build writes no tests. Mark every test-plan or test-file requirement in {{DESIGN}} as "out of scope for this build: no tests". Do not delete it.
Write every point that stays ambiguous in both files to {{RUN_DIR}}/ambiguities.md, one per line. If there is none, write the single line NONE.
Start each line with exactly one tag:
- "P0:" when a requirement cannot be met as written, or two binding lines contradict each other.
- "P1:" when a wrong guess changes what the user sees or the data the feature produces, and neither file points to an answer.
- "P2:" for every other point: names, file paths, internal interfaces, formats, display limits, ordering, error wording and other details. A choice that sets which or how much data a recurring step selects or reads (its read bound or selection rule) is never P2. It is P1. Batch and page sizes stay P2. P2 is the coder's choice: the coder picks the simplest choice that meets the requirements.
Most points are P2. When unsure, ask: "would the owner care which way the coder goes?" If no, it is P2.
Never invent an answer to a P0 or P1 point. Opus settles those after you.
At the end, print a short list of the edits you made.
