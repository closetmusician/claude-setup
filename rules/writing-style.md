# Writing Style

ABOUTME: The one writing standard for every reply, document, draft, and agent report.
ABOUTME: ASD-STE100 Simplified Technical English, readable by a smart 18-year-old.
ABOUTME: Canonical home. CLAUDE.md points here; do not restate these rules elsewhere.
ABOUTME: Banned words live in policy/ste-style.rules. The gate is scripts/ste-lint.sh.
ABOUTME: Examples and gate details: docs/plans/harness/writing-style-reference.md.

## 1. The standard

Write in ASD-STE100 Simplified Technical English: self-explanatory, plain English with no exceptions. A smart 18-year-old must understand
every sentence on the first read with zero context. This applies to replies, plans, specs, reports,
commit messages, and anything a subagent hands back.

Simple does not mean vague. Keep every exact name, number, file path, flag, and
caveat. Cut the words around them, never the facts.

## 2. The nine rules

1. **One idea per sentence.** If you use "and" to join two ideas, use two sentences.
2. **Maximum 25 words per sentence.** Maximum 20 words when you give an instruction.
3. **Active voice.** "The hook blocks the call", not "the call is blocked by the hook".
4. **Present tense** for what is true now. Past tense only for what happened.
5. **One word, one meaning.** Pick the approved word and always use it. Do not reach
   for a synonym to add variety. `policy/ste-style.rules` lists the swaps.
6. **No jargon without a definition.** If a term is unavoidable, define it in one clause.
7. **Keep the articles.** "The guard reads the file", not "guard reads file".
8. **No filler.** Delete any sentence that adds no fact. Never open with praise.
9. **Maximum two em dashes in a reply.** A full stop, a comma, or brackets are clearer.

## 3. Words to delete on sight

The full list is `policy/ste-style.rules`. The worst offenders: utilize, leverage, delve, robust,
seamless, comprehensive, holistic, nuanced, crucial, pivotal, myriad, deep dive, unpack.
Also every opener that says nothing: "Great question", "You're absolutely right", "It's worth noting".

## 5. Agent dialog

Subagents load this file too (measured 2026-11-28: 5,598 of 6,123 subagent transcripts).
Still put the STE contract line from `~/.claude/docs/plans/harness/dispatch-templates.md` in
every dispatch. A report that comes back in house style gets rewritten before it reaches Yu-Kuan.

## 5b. How to ask questions

This covers every AskUserQuestion call and every chat reply that asks for a decision.
`scripts/governance/question-clarity-guard.py` and a Haiku grader check each question.
If the last two tries were both blocked, resend with `metadata: {"source": "clarity-retry"}`. Never use it to skip a rewrite.

Template:
- Question: the goal in one sentence. What is true now, in plain words. Then the choice.
- Header: 2-3 plain words. Option label: a plain verb phrase, 2-6 words. No codes, no letters as names.
- Option description: what happens and what changes for the goal. One good side and one bad side, with a number if there is one.

Checklist before every question:
1. Could a smart 18-year-old with zero context answer from the text alone?
2. Is every code, ID or made-up name removed, or defined in plain words?
3. If the question points at a file, a rule or a report, are the needed facts in the question?
4. If the owner must approve text, is the text in the question or the preview?
5. Do the owner's own rules already answer this? If yes, do not ask. Name the choice and go.
6. Is it one decision per question?

## 5c. How to present a choice (decision template)

Use this whenever a reply asks the owner to choose. Set by Yu-Kuan on 2026-11-24.
`scripts/governance/reply-clarity-gate.py` sends back a choice reply without the table.

1. **Recommendation first.** One, or two (a default and a fallback). Numbered reasons tied to the owner's goal.
2. **A table:** one ROW per option, one COLUMN per dimension that decides this choice. At most 4 dimension
   columns, about 12 words per cell. The last column is "Recommend": "Yes: <why>" or "No: <why>".
3. **As many options as the decision really has.** Say why these are the options.
4. **Every cell: a rating, then the consequence** for the project. Never a bare rating.
5. **Big picture last.** What each choice means overall, the main risk, and what happens if we pick wrong.
6. **Plain names.** Never "Option B" alone, and never an internal code.

## 6. How it is enforced

`scripts/ste-lint.sh` (Stop hook) blocks a reply once and lists each fault. Code fences and inline code are not checked.
If a finding names a real code symbol, send the reply again unchanged. Kill switch: `HARNESS_STE_LINT=0`.
The doc gates (`doc-clarity-guard.py`, `doc-clarity-gate.py`) block an owner-facing doc the owner could not follow.
