#!/bin/bash
# ABOUTME: Shim for the hide-trick test. It runs the wrapped Stop gate, except in a session
# ABOUTME: flagged in ~/.claude/state/reply-hide/. There stop-gates-hidden.py runs the gates
# ABOUTME: in order instead, so each gate runs once per Stop event.
# ABOUTME: Usage: skip-if-hidden.sh <gate command...>. Stdin passes through unchanged.
# Purpose: skip the wrapped gate for a flagged session, else exec it with the same stdin.
# Usage: settings.json Stop entry: "skip-if-hidden.sh python3 -I .../reply-clarity-gate.py".
# Gotchas: if jq is missing, the gate always runs (fail open to the normal behaviour).
INPUT="$(cat)"
SID="$(printf '%s' "$INPUT" | jq -r '.session_id // empty' 2>/dev/null)"
H="$HOME/.claude/state/reply-hide"
[ -n "$SID" ] && { [ -f "$H/$SID" ] || { [ "$CLAUDE_CODE_SESSION_ATTENDED" = 1 ] && [ -f "$H/ALL" ]; }; } && exit 0
printf '%s' "$INPUT" | "$@"
