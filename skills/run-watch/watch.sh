#!/bin/bash
# ABOUTME: Zero-token background shell watcher for /run-watch. Sleeps between stat checks and exits only on change, stall, or completion.
# ABOUTME: Usage: watch.sh [--plan <path>] [--root <dir>] [--watch <path1,path2>] [--interval <sec>] [--stall <sec>] [--state <file>]
# ABOUTME: Exits 0 with verdict line (CHANGED, STALLED, STOP <reason>) so AGY/CC wakes the main session only when action is needed.
# ABOUTME: Never reads transcript bodies; hashes stat mtimes and plan checklist counts only.

set -u

INTERVAL=120
STALL_SECS=600
PLAN=""
ROOT=""
WATCH_PATHS=""
STATE=""

while [ $# -gt 0 ]; do
  case "$1" in
    --plan) PLAN="${2:-}"; shift 2 ;;
    --root) ROOT="${2:-}"; shift 2 ;;
    --watch) WATCH_PATHS="${2:-}"; shift 2 ;;
    --interval) INTERVAL="${2:-120}"; shift 2 ;;
    --stall) STALL_SECS="${2:-600}"; shift 2 ;;
    --state) STATE="${2:-}"; shift 2 ;;
    -h|--help)
      echo "Usage: watch.sh [--plan <path>] [--root <dir>] [--watch <p1,p2>] [--interval 120] [--stall 600] [--state <file>]"
      exit 0
      ;;
    *) echo "ERROR: unknown arg $1" >&2; exit 2 ;;
  esac
done

# Purpose: Compute a lightweight signature of plan checklist counts and watched file/dir mtimes.
# Usage: sig=$(compute_sig)
# Gotchas: Uses stat -f '%Fm %N' (macOS); ignores missing optional paths without failing.
compute_sig() {
  local pcounts="0/0"
  if [ -n "$PLAN" ] && [ -r "$PLAN" ]; then
    pcounts=$(awk '/^[[:space:]]*[-*][[:space:]]+\[[ xX]\]/{t++} /^[[:space:]]*[-*][[:space:]]+\[[xX]\]/{d++} END{printf "%d/%d", d+0, t+0}' "$PLAN")
  fi

  local mtimes=""
  if [ -n "$ROOT" ] && [ -d "$ROOT" ]; then
    mtimes+=$(find "$ROOT" -maxdepth 4 \( -name 'agent-*.jsonl' -o -name '*.json' -o -name '*.db' -o -name '*.log' \) -print0 2>/dev/null | xargs -0 stat -f '%Fm %N' 2>/dev/null | sort -k2)
    mtimes+=$'\n'
  fi

  if [ -n "$WATCH_PATHS" ]; then
    local IFS=','
    for wp in $WATCH_PATHS; do
      [ -e "$wp" ] && mtimes+=$(stat -f '%Fm %N' "$wp" 2>/dev/null)$'\n'
    done
  fi

  if [ -n "$PLAN" ] && [ -e "$PLAN" ]; then
    mtimes+=$(stat -f '%Fm %z %N' "$PLAN" 2>/dev/null)$'\n'
  fi

  local hash
  hash=$(printf '%s\n%s\n' "$pcounts" "$mtimes" | cksum | cut -d' ' -f1)
  printf '%s|%s\n' "$pcounts" "$hash"
}

if [ -z "$ROOT" ] && [ -n "${CLAUDE_CODE_SESSION_ID:-}" ]; then
  for d in "$HOME"/.claude/projects/*/"$CLAUDE_CODE_SESSION_ID"; do
    [ -d "$d" ] && ROOT="$d" && break
  done
fi

if [ -z "$STATE" ]; then
  key=$(printf '%s|%s|%s' "$PLAN" "$ROOT" "$WATCH_PATHS" | cksum | cut -d' ' -f1)
  STATE="/tmp/run-watch-${key}.state"
fi

baseline=$(compute_sig)
if [ -f "$STATE" ]; then
  prev=$(cat "$STATE" 2>/dev/null || true)
else
  prev="$baseline"
  printf '%s\n' "$baseline" > "$STATE"
fi

# Check if already done before sleeping.
pcounts="${baseline%%|*}"
done_n="${pcounts%%/*}"
total_n="${pcounts##*/}"
if [ "$total_n" -gt 0 ] 2>/dev/null && [ "$done_n" -eq "$total_n" ] 2>/dev/null; then
  printf '%s\n' "$baseline" > "$STATE"
  echo "items ${done_n}/${total_n}"
  echo "STOP all items done"
  exit 0
fi

# If state already changed since last wake, return immediately.
if [ "$baseline" != "$prev" ]; then
  printf '%s\n' "$baseline" > "$STATE"
  echo "items ${done_n}/${total_n}"
  echo "CHANGED"
  exit 0
fi

elapsed_quiet=0
while true; do
  sleep "$INTERVAL"
  curr=$(compute_sig)
  cpcounts="${curr%%|*}"
  cdone="${cpcounts%%/*}"
  ctotal="${cpcounts##*/}"

  if [ "$ctotal" -gt 0 ] 2>/dev/null && [ "$cdone" -eq "$ctotal" ] 2>/dev/null; then
    printf '%s\n' "$curr" > "$STATE"
    echo "items ${cdone}/${ctotal}"
    echo "STOP all items done"
    exit 0
  fi

  if [ "$curr" != "$baseline" ]; then
    printf '%s\n' "$curr" > "$STATE"
    echo "items ${cdone}/${ctotal}"
    echo "CHANGED"
    exit 0
  fi

  elapsed_quiet=$((elapsed_quiet + INTERVAL))
  if [ "$elapsed_quiet" -ge "$STALL_SECS" ]; then
    printf '%s\n' "$curr" > "$STATE"
    echo "items ${cdone}/${ctotal}"
    echo "STALLED ${elapsed_quiet}s with no change"
    exit 0
  fi
done
