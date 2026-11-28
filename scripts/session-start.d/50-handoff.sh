#!/usr/bin/env bash
# ABOUTME: SessionStart drop-in: points the model at this session's handoff file (rules/session-handoff.md cases 2 and 3).
# ABOUTME: Looks for <session_id>.md in one folder of ~/.claude/handoffs, else the .by-pid/<claude pid> pointer.
# ABOUTME: Prints one [Handoff] line only when the file is under 48 hours old. Skips when source is compact.
# ABOUTME: Sourced by session-start.sh; fail-open: any error prints nothing and changes nothing.
# ABOUTME: Spec: docs/temp/hooks-2026-11-28/spec.md Hook B.

# Purpose: print the absolute path of this session's usable handoff, or nothing.
# Usage: _ho_find   (reads HOOK_STDIN_JSON, HOME, CLAUDE_PID)
# Gotchas: a direct file hit blocks the pointer step, even if that file is stale. The pointer is deleted once read.
_ho_find() {
  local h="$HOME/.claude/handoffs" sid src d f best="" pid="" pp cmd p
  command -v jq >/dev/null 2>&1 || return 0
  # One jq call per field, so one field's text can never shift into the other.
  src="$(printf '%s' "${HOOK_STDIN_JSON:-}" | jq -r '.source // "" | strings')" || return 0
  sid="$(printf '%s' "${HOOK_STDIN_JSON:-}" | jq -r '.session_id // "" | strings')" || return 0
  [[ "$src" == compact ]] && return 0
  if [[ "$sid" =~ ^[A-Za-z0-9_-]+$ ]]; then
    for d in "$h"/* "$h"/.[!.]* "$h"/..?*; do
      f="$d/$sid.md"
      [[ -f "$f" ]] && { [[ -z "$best" || "$f" -nt "$best" ]] && best="$f"; }
    done
  fi
  if [[ -z "$best" ]]; then
    pid="${CLAUDE_PID:-}"
    if [[ -z "$pid" ]]; then
      pid=$$
      while [[ "$pid" -gt 1 && $SECONDS -lt $((_ho_t0 + 2)) ]]; do
        read -r pp cmd < <(ps -o ppid=,comm= -p "$pid") || { pid=""; break; }
        [[ "${cmd##*/}" == claude && "$pid" != $$ ]] && break
        pid="$pp"
      done
      [[ "${cmd##*/}" == claude ]] || pid=""
    fi
    [[ "$pid" =~ ^[0-9]+$ ]] || return 0
    p="$h/.by-pid/$pid"
    [[ -f "$p" ]] || return 0
    best="$(cat "$p")" || return 0
    rm -f "$p" || return 0
  fi
  [[ -f "$best" ]] || return 0
  [[ -n "$(find "$best" -mmin -2880)" ]] || return 0   # under 48 hours old, as in the rule's snippet
  printf '%s\n' "$best"
}

_ho_t0=$SECONDS
_ho_path="$(_ho_find 2>/dev/null)" || _ho_path=""
if [[ "$_ho_path" == /* ]]; then
  echo "[Handoff] This session has a handoff: $_ho_path. Read it silently and weave its context into your reply to the owner's first message. Do not dump the raw block. Do not mention it again unless asked."
fi
unset _ho_path _ho_t0
unset -f _ho_find
