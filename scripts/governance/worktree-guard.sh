#!/usr/bin/env bash
# ABOUTME: Forces a worktree when two Claude sessions work in the same git checkout, in ANY repo.
# ABOUTME: PreToolUse (Edit|Write|NotebookEdit|Bash): the first live session in a checkout keeps it.
# ABOUTME: A later session gets a deny that tells it to move to its own worktree.
# ABOUTME: Modes: (no arg) PreToolUse guard; `notice` SessionStart warning; `release` SessionEnd cleanup.
# ABOUTME: Kill switch: HARNESS_WORKTREE_GUARD=0. Written 2026-11-28 after two commit sweeps (owner ask).

set -uo pipefail
trap 'exit 0' ERR
[[ "${HARNESS_WORKTREE_GUARD:-1}" == "0" ]] && exit 0
command -v jq >/dev/null 2>&1 || exit 0
[[ -z "${HOME:-}" && -z "${HARNESS_WORKTREE_CLAIMS_DIR:-}" ]] && exit 0

MODE="${1:-guard}"
CLAIMS="${HARNESS_WORKTREE_CLAIMS_DIR:-$HOME/.claude/scripts/governance/state/worktree-claims}"
LIVE_MIN="${HARNESS_WORKTREE_LIVE_MIN:-20}"
INPUT="${HOOK_STDIN_JSON:-$(cat 2>/dev/null || true)}"
SID="$(printf '%s' "$INPUT" | jq -r '.session_id // empty' 2>/dev/null | tr -cd 'A-Za-z0-9_-')"
CWD="$(printf '%s' "$INPUT" | jq -r '.cwd // empty' 2>/dev/null)"
[[ -z "$SID" ]] && exit 0

# Purpose: drop this session's claims when it ends, so a later session is not blocked for 20 min.
# Usage: SessionEnd hook, `worktree-guard.sh release`.
# Gotchas: removes only this session's own claim files.
if [[ "$MODE" == "release" ]]; then
  find "$CLAIMS" -name "$SID" -type f -delete 2>/dev/null
  exit 0
fi

# Purpose: find the checkout (worktree root) that the tool call touches.
# Usage: Edit/Write -> the file's folder; Bash -> cwd, only for commands that change files or the index.
# Gotchas: git-ignored files (memory, scratch state) and paths outside git are never guarded.
TOOL="$(printf '%s' "$INPUT" | jq -r '.tool_name // empty' 2>/dev/null)"
TARGET="$CWD"
if [[ "$MODE" == "guard" ]]; then
  case "$TOOL" in
    Edit|Write|NotebookEdit)
      FILE="$(printf '%s' "$INPUT" | jq -r '.tool_input.file_path // .tool_input.notebook_path // empty')"
      [[ -z "$FILE" ]] && exit 0
      TARGET="$(dirname "$FILE")"
      while [[ ! -d "$TARGET" && "$TARGET" != "/" ]]; do TARGET="$(dirname "$TARGET")"; done ;;
    Bash)
      CMD="$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty')"
      # Split on ; && || | and newlines. Track `cd <dir>`. Skip git's global options
      # (-C <dir> sets the folder, -c <k=v>, --flag). Print the folder of the first
      # git command that changes files or the index. `stash list|show` is read-only.
      TARGET="$(CMD="$CMD" CWD="$CWD" perl -e '
        my $dir = $ENV{CWD};
        my $abs = sub { my $p = shift; $p =~ s/^["\x27]|["\x27]$//g; $p =~ s/^~/$ENV{HOME}/; $p =~ m{^/} ? $p : "$dir/$p" };
        for my $seg (split /&&|\|\||[;|\n]/, $ENV{CMD}) {
          my @t = split " ", $seg; next unless @t;
          if ($t[0] eq "cd" && @t > 1) { $dir = $abs->($t[1]); next }
          next unless $t[0] eq "git";
          my ($d, $i) = ($dir, 1);
          while ($i < @t && $t[$i] =~ /^-/) {
            if ($t[$i] eq "-C") { $d = $abs->($t[$i+1] // ""); $i += 2 }
            elsif ($t[$i] eq "-c") { $i += 2 } else { $i++ }
          }
          my $sub = $t[$i] // ""; my $next = $t[$i+1] // "";
          next if $sub eq "stash" && $next =~ /^(list|show)$/;
          if ($sub =~ /^(add|commit|mv|rm|reset|restore|checkout|switch|stash|rebase|cherry-pick|apply|revert)$/) { print $d; exit }
        }')"
      [[ -z "$TARGET" ]] && exit 0 ;;
    *) exit 0 ;;
  esac
fi
TOP="$(git -C "$TARGET" rev-parse --show-toplevel 2>/dev/null)" || exit 0
[[ -z "$TOP" ]] && exit 0
if [[ "$MODE" == "guard" && -n "${FILE:-}" ]]; then
  git -C "$TOP" check-ignore -q "$FILE" 2>/dev/null && exit 0
fi

# Purpose: record this session in the checkout. The file body is the first-seen time; mtime is the heartbeat.
# Gotchas: the first-seen time decides who keeps the checkout; a heartbeat older than LIVE_MIN counts as gone.
KEY="$(printf '%s' "$TOP" | shasum | cut -c1-16)"
DIR="$CLAIMS/$KEY"
mkdir -p "$DIR" 2>/dev/null || exit 0
printf '%s\n' "$TOP" > "$DIR/.path"
# A new session only looks at SessionStart; it claims the checkout on its first guarded call.
# Times are in microseconds, so two sessions in the same second still get an order.
# A stale claim (no call for LIVE_MIN) restarts at now: a returning session does not take the checkout back.
NOW="$(perl -MTime::HiRes=time -e 'printf "%d", time*1e6')"
if [[ "$MODE" == "notice" ]]; then MINE="$NOW"
else
  if [[ ! -s "$DIR/$SID" || -z "$(find "$DIR/$SID" -mmin "-$LIVE_MIN" 2>/dev/null)" ]]; then
    printf '%s\n' "$NOW" > "$DIR/$SID"
  fi
  touch "$DIR/$SID"
  MINE="$(cat "$DIR/$SID")"
fi

# Purpose: find an earlier live session in the same checkout.
OWNER=""
while IFS= read -r f; do
  other="$(basename "$f")"
  [[ "$other" == "$SID" ]] && continue
  first="$(cat "$f" 2>/dev/null)"
  [[ "$first" =~ ^[0-9]+$ ]] || continue
  if (( first < MINE )) || { (( first == MINE )) && [[ "$other" < "$SID" ]]; }; then OWNER="$other"; break; fi
done < <(find "$DIR" -maxdepth 1 -type f ! -name '.path' -mmin "-$LIVE_MIN" 2>/dev/null)
[[ -z "$OWNER" ]] && exit 0

MSG="Another Claude session (id ${OWNER:0:8}) is working in ${TOP}. Two sessions in one checkout share one git index, so one session's commit can take the other's files. Move to your own worktree first: call EnterWorktree, or run \`git -C ${TOP} worktree add <path> -b <branch>\` and work there. Before you merge back, message the other session (SendMessage). Kill switch: HARNESS_WORKTREE_GUARD=0."

if [[ "$MODE" == "notice" ]]; then
  printf '[Worktree] %s\n' "$MSG"
  exit 0
fi
jq -cn --arg r "worktree-guard: BLOCKED. $MSG" \
  '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:$r}}'
exit 0
