#!/bin/bash
# ABOUTME: Cheap tick for run-watch. Compares transcript mtimes, workflow journal mtimes and plan counts.
# ABOUTME: Usage: tick.sh <plan path> <state file>. Last output line is the verdict.
# ABOUTME: Verdicts: NO-CHANGE <n quiet ticks>, CHANGED, STOP <reason>. Errors print ERROR: and give CHANGED.
# ABOUTME: Root: ~/.claude/projects/*/$CLAUDE_CODE_SESSION_ID, or $RUN_WATCH_ROOT. Saved in the state file.
# ABOUTME: Written 2026-11-28 for FEAT-TOKEN-FIXES T-03 (REQ-08, REQ-09).

plan="$1"; state="$2"

# Purpose: print one error line, reset the saved quiet count, give the CHANGED verdict.
# Usage: fail "<what>"; needs $state; keeps the saved root when one is known.
# Gotchas: an error never counts as a quiet tick or as done work; the empty sig forces CHANGED next tick.
fail() {
  echo "ERROR: $1"
  [ -n "$state" ] && printf 'root=%s\nsig=\nquiet=0\n' "${root:-$old_root}" > "$state.tmp.$$" \
    && mv "$state.tmp.$$" "$state" 2>/dev/null
  echo "CHANGED"; exit 0
}

# Purpose: write the state file by temp file and move, so a crash keeps the old state.
# Usage: save_state <root> <signature> <quiet count>.
# Gotchas: a failed write gives ERROR and CHANGED.
save_state() {
  tmp="$state.tmp.$$"
  printf 'root=%s\nsig=%s\nquiet=%s\npkey=%s\npcounts=%s\nretired=%s\n' "$1" "$2" "$3" "$plan_key" "$total $done_n" "$retired" > "$tmp" && mv "$tmp" "$state" \
    || { rm -f "$tmp"; fail "cannot write state file"; }
}

# Purpose: print "<mtime> <path>" for every transcript and journal. No content reads.
# Usage: snapshot; needs $root. Gotchas: returns non-zero when any find or stat fails (pipefail); a missing folder is not an error.
# Finished workflows listed in $retired are pruned, so the walk does not grow with run history.
snapshot() {
  set -o pipefail
  local prune=() id
  for id in $retired; do prune+=( -path "$root/subagents/workflows/$id" -o ); done
  { if [ -d "$root/subagents" ]; then
      if [ ${#prune[@]} -gt 0 ]; then find "$root/subagents" \( "${prune[@]}" -false \) -prune -o -type f -name 'agent-*.jsonl' -print0 || return 1
      else find "$root/subagents" -type f -name 'agent-*.jsonl' -print0 || return 1; fi
    fi
    if [ -d "$root/workflows" ]; then find "$root/workflows" -maxdepth 1 -type f -name '*.json' -print0 || return 1; fi
  } | xargs -0 stat -f '%Fm %N' 2>/dev/null | sort -k2
}

old_root=""
[ -n "$plan" ] && [ -n "$state" ] || fail "usage: tick.sh <plan path> <state file>"
[ -r "$plan" ] || fail "plan not readable: $plan"

# Read the last state in one pass. A state file that does not parse counts as missing.
old_sig=""; old_quiet=0; old_pkey=""; old_pcounts=""; retired=""
if [ -f "$state" ]; then
  o_root=""; o_sig=""; o_q=""; o_pk=""; o_pc=""; o_rt=""; seen=0
  while IFS= read -r line; do
    case "$line" in
      root=*) o_root="${line#root=}"; seen=$((seen|1));;
      sig=*) o_sig="${line#sig=}"; seen=$((seen|2));;
      quiet=*) o_q="${line#quiet=}"; seen=$((seen|4));;
      pkey=*) o_pk="${line#pkey=}";;
      pcounts=*) o_pc="${line#pcounts=}";;
      retired=*) o_rt="${line#retired=}";;
    esac
  done < "$state"
  case "$o_q" in *[!0-9]*) seen=0;; esac
  if [ "$seen" -eq 7 ] && [ -n "$o_q" ]; then old_root="$o_root"; old_sig="$o_sig"; old_quiet="$o_q"; old_pkey="$o_pk"; old_pcounts="$o_pc"; retired="$o_rt"
  else echo "ERROR: bad state, reset"; fi
fi

# Find the watch root once; later ticks reuse the saved root.
root="${RUN_WATCH_ROOT:-$old_root}"
if [ -z "$root" ]; then
  [ -n "$CLAUDE_CODE_SESSION_ID" ] || fail "no session id and no RUN_WATCH_ROOT"
  for d in "$HOME"/.claude/projects/*/"$CLAUDE_CODE_SESSION_ID"; do [ -d "$d" ] && root="$d" && break; done
  [ -n "$root" ] || fail "no session folder for $CLAUDE_CODE_SESSION_ID"
fi
[ -d "$root" ] || fail "root is not a folder: $root"

# A resumed workflow keeps its old journal json but starts new agents, and each new transcript file bumps its folder mtime.
# Un-retire any workflow whose folder is newer than its journal, or whose journal is gone (RW-03). One stat call.
if [ -n "$retired" ]; then
  args=(); for id in $retired; do args+=( "$root/subagents/workflows/$id" "$root/workflows/$id.json" ); done
  retired=$(stat -f '%Fm %N' "${args[@]}" 2>/dev/null | awk -v r="$root" -v ids="$retired" '
    { t[substr($0, index($0," ")+1)]=$1 }
    END { n=split(ids, a, " "); for (i=1; i<=n; i++) { d=r"/subagents/workflows/"a[i]; j=r"/workflows/"a[i]".json"
            if ((j in t) && (d in t) && t[j]>=t[d]) printf "%s ", a[i] } }')
  retired="$(echo $retired)"
fi

# Plan checklist counts in one pass: lines like "- [ ] item" or "* [x] item", any nesting.
# The counts are cached in the state file under the plan's device, inode, nanosecond mtime and ctime, and size.
# An unchanged plan is not read again; an edit in the same second still changes the key (WASTE-05).
plan_key=$(stat -f '%d:%i-%Fm-%Fc-%z' "$plan" 2>/dev/null) || fail "cannot stat plan: $plan"
if [ -n "$plan_key" ] && [ "$plan_key" = "$old_pkey" ] && [ -n "$old_pcounts" ]; then
  read -r total done_n <<< "$old_pcounts"
else
  read -r total done_n < <(awk '/^[[:space:]]*[-*][[:space:]]+\[[ xX]\]/{t++} /^[[:space:]]*[-*][[:space:]]+\[[xX]\]/{d++} END{print t+0, d+0}' "$plan")
fi

mt=$(snapshot) || fail "cannot read transcript or journal metadata"
sig=$(printf '%s\n%s/%s\n' "$mt" "$done_n" "$total" | cksum | cut -d' ' -f1)

# A workflow runs when it has no journal json, or a transcript newer than the json. One awk pass over the snapshot.
# It also lists finished workflows (journal json exists, no newer transcript) so later ticks skip them.
read -r running newly < <(printf '%s\n' "$mt" | awk -v r="$root" '
  { m=$1; p=substr($0, index($0," ")+1)
    if (index(p, r"/subagents/workflows/")==1) { id=substr(p, length(r"/subagents/workflows/")+1); sub(/\/.*/,"",id); seen[id]=1; if (m>tr[id]) tr[id]=m }
    else if (index(p, r"/workflows/")==1 && p ~ /\.json$/) { id=substr(p, length(r"/workflows/")+1); sub(/\.json$/,"",id); js[id]=m } }
  END { for (i in seen) if (!(i in js) || tr[i]>js[i]) n++; else l=l" "i; print n+0, l }')
retired="$(echo $retired $newly)"

echo "items $done_n/$total, workflows running $running"

if [ "$total" -gt 0 ] && [ "$done_n" -eq "$total" ] && [ "$running" -eq 0 ]; then
  save_state "$root" "$sig" 0; echo "STOP all items done"; exit 0
fi
if [ "$sig" = "$old_sig" ]; then
  q=$((old_quiet+1)); save_state "$root" "$sig" "$q"
  [ "$q" -ge 3 ] && { echo "STOP no change in 3 ticks"; exit 0; }
  echo "NO-CHANGE $q"
else
  save_state "$root" "$sig" 0; echo "CHANGED"
fi
