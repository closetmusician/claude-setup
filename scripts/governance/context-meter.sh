#!/usr/bin/env bash
# ABOUTME: PostToolUse hook (matcher *): warns once per top-level chat when the context reaches 300k tokens.
# ABOUTME: Context = input + cache_creation + cache_read tokens of the last assistant record in the last 1 MB of the transcript.
# ABOUTME: Re-arms when the context falls below 300k. Subagents (payload has agent_id) are skipped: no output, no state.
# ABOUTME: Never blocks; fail-open: any error exits 0, no output. State: ~/.claude/state/context-meter/<encoded session_id>.
# ABOUTME: Spec: qa/FEAT-CONTEXT-WARN/requirements.md and design.md.

set -uo pipefail
trap 'exit 0' ERR
exec 2>/dev/null   # advice hook: never print errors

LIMIT=300000
WINDOW=1048576   # read at most this many bytes from the end of the transcript

# Purpose: print the context size of the last assistant record in the transcript tail, or nothing.
# Usage: context_size <transcript_path>
# Gotchas: tail -c bounds the read at WINDOW bytes even if the file grows; a cut first line is invalid JSON and is skipped. Absent counters count as 0; a non-number counter or no counter at all is unusable.
context_size() {
  tail -c "$WINDOW" "$1" |
    jq -nR '[inputs | fromjson? | select(type == "object" and .type == "assistant")] | last
      | .message.usage // empty | select(type == "object")
      | [.input_tokens, .cache_creation_input_tokens, .cache_read_input_tokens] as $c
      | select(($c | map(. != null) | any) and ($c | map(. == null or (type == "number" and . >= 0)) | all))
      | $c | map(. // 0) | add | floor'
}

# Purpose: compare the context with the saved latch, save the change, and print the warning on a new crossing.
# Usage: meter <state file> <context>
# Gotchas: a mkdir lock stops two calls warning for the same crossing. Bad state content or a busy lock ends silently.
meter() {
  local f="$1" ctx="$2" latch="" text i got=0
  mkdir -p "${f%/*}" || return 0
  for i in 1 2 3 4 5 6 7 8 9 10; do mkdir "$f.lock" && { got=1; break; }; sleep 0.05; done
  (( got )) || return 0
  trap 'rmdir "$f.lock"' RETURN
  if [[ -e "$f" ]]; then
    latch="$(cat "$f")" || return 0
    [[ "$latch" == 0 || "$latch" == 1 ]] || return 0
  fi
  if (( ctx < LIMIT )); then
    [[ "$latch" == 0 ]] || printf '0\n' > "$f"
    return 0
  fi
  [[ "$latch" == 1 ]] && return 0
  printf '1\n' > "$f" || return 0
  text="Long chat: the context is about $(( ctx / 1000 ))k tokens. Each request re-reads all of it. At the next stop, consider /handoff, then /clear, then resume from the handoff."
  jq -cn --arg t "$text" '{systemMessage:$t, hookSpecificOutput:{hookEventName:"PostToolUse", additionalContext:$t}}'
}

command -v jq >/dev/null 2>&1 || exit 0
INPUT="$(cat)"
PARSED="$(printf '%s' "$INPUT" | jq -r '
  select((.agent_id // "") == "" and (.session_id | type) == "string" and .session_id != "" and (.transcript_path | type) == "string" and .transcript_path != "")
  | [(.session_id | @base64 | gsub("/"; "_") | gsub("\\+"; "-") | gsub("="; "")), (.transcript_path | @base64)] | @tsv')" || exit 0
IFS=$'\t' read -r KEY TPATH <<< "$PARSED"
TPATH="$(printf '%s' "${TPATH:-}" | base64 -d; printf x)" || exit 0
TPATH="${TPATH%x}"
[[ -n "${KEY:-}" && -n "${TPATH:-}" && -r "$TPATH" ]] || exit 0
CTX="$(context_size "$TPATH")" || exit 0
[[ "$CTX" =~ ^[0-9]{1,12}$ ]] || exit 0
meter "$HOME/.claude/state/context-meter/$KEY" "$CTX"
exit 0
