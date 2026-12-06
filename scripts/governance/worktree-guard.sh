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
  CLAIMS_DIR="$CLAIMS" TARGET_SID="$SID" perl -e '
    use Fcntl qw(:flock);
    my ($claims, $sid) = @ENV{qw(CLAIMS_DIR TARGET_SID)};
    my $sid_file = "$claims/.sid-keys/$sid";
    exit 0 unless -f $sid_file;
    open my $sfh, "<", $sid_file or exit 0;
    my @keys = map { chomp; $_ } <$sfh>;
    close $sfh;
    for my $key (@keys) {
      next if !defined $key || $key eq "" || $key =~ /[\/\.]/;
      my $dir = "$claims/$key";
      next unless -d $dir;
      unlink "$dir/$sid";
      my $idx = "$dir/.active-index";
      next unless -f $idx;
      open my $lck, ">", "$dir/.lock" or next;
      flock($lck, LOCK_EX);
      if (open my $in, "<", $idx) {
        my @keep;
        while (<$in>) {
          chomp;
          my ($s) = split /\t/, $_, 2;
          push @keep, "$_\n" if defined $s && $s ne "" && $s ne $sid;
        }
        close $in;
        my $tmp = "$idx.tmp.$$";
        if (open my $out, ">", $tmp) {
          print $out @keep;
          close $out;
          rename $tmp, $idx;
        }
      }
      close $lck;
    }
    unlink $sid_file;
  ' 2>/dev/null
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

# Purpose: record this session in a bounded active-claim index and evict expired claims.
# Gotchas: first-seen time decides who keeps the checkout; a heartbeat older than LIVE_MIN is evicted.
KEY="$(printf '%s' "$TOP" | shasum | cut -c1-16)"
DIR="$CLAIMS/$KEY"
mkdir -p "$DIR" 2>/dev/null || exit 0
printf '%s\n' "$TOP" > "$DIR/.path"
MAX_ACTIVE="${HARNESS_WORKTREE_MAX_ACTIVE:-256}"
OWNER="$(CLAIMS_DIR="$CLAIMS" KEY="$KEY" DIR="$DIR" SID="$SID" MODE="$MODE" LIVE_MIN="$LIVE_MIN" MAX_ACTIVE="$MAX_ACTIVE" perl -MTime::HiRes=time -e '
  use Fcntl qw(:flock);
  my ($claims_root, $key, $dir, $sid, $mode, $live_min, $max_active) = @ENV{qw(CLAIMS_DIR KEY DIR SID MODE LIVE_MIN MAX_ACTIVE)};
  my $now = int(time() * 1e6);
  my $live_us = $live_min * 60 * 1_000_000;
  my $cutoff_s = time() - ($live_min * 60);
  my $idx = "$dir/.active-index";

  open my $lck, ">", "$dir/.lock" or exit 0;
  flock($lck, LOCK_EX);

  my %claims;
  if (-f $idx) {
    if (open my $in, "<", $idx) {
      while (<$in>) {
        chomp;
        my ($s, $first, $hb) = split /\t/, $_;
        next unless defined $s && $s ne "" && defined $first && $first =~ /^[0-9]+$/ && defined $hb && $hb =~ /^[0-9]+$/;
        next if ($now - $hb) >= $live_us;
        $claims{$s} = [$first, $hb];
      }
      close $in;
    }
  } else {
    # One-time migration from per-file claims: import live files and unlink expired files.
    if (opendir my $dh, $dir) {
      for my $name (readdir $dh) {
        next if $name =~ /^\./;
        my $p = "$dir/$name";
        next unless -f $p;
        my @st = stat($p);
        if (@st && $st[9] > $cutoff_s) {
          if (open my $fh, "<", $p) {
            my $first = <$fh>;
            close $fh;
            $first = "" unless defined $first;
            chomp $first;
            if ($first =~ /^[0-9]+$/) {
              $claims{$name} = [$first, int($st[9] * 1e6)];
              next;
            }
          }
        }
        unlink $p;
      }
      closedir $dh;
    }
  }

  my $mine;
  if ($mode eq "notice") {
    $mine = $now;
  } else {
    if (exists $claims{$sid}) {
      $claims{$sid}[1] = $now;
    } else {
      $claims{$sid} = [$now, $now];
    }
    $mine = $claims{$sid}[0];
  }

  my ($min_sid, $min_first);
  for my $c (keys %claims) {
    my $f = $claims{$c}[0];
    if (!defined $min_sid || $f < $min_first || ($f == $min_first && $c lt $min_sid)) {
      $min_sid = $c;
      $min_first = $f;
    }
  }
  my $owner = (defined $min_sid && $min_sid ne $sid && ($mode eq "notice" || $min_first < $mine || ($min_first == $mine && $min_sid lt $sid))) ? $min_sid : "";

  # Do not retain denied claimants in the active-claim index.
  if ($owner ne "" && $mode ne "notice") {
    delete $claims{$sid};
  }

  # Enforce bounded active-claim index size while always preserving the minimum (first_seen, SID) owner.
  if (scalar(keys %claims) > $max_active) {
    my %keep;
    $keep{$min_sid} = 1 if defined $min_sid && exists $claims{$min_sid};
    $keep{$sid} = 1 if $owner eq "" && exists $claims{$sid};
    my @sorted = sort { $claims{$b}[1] <=> $claims{$a}[1] } grep { !$keep{$_} } keys %claims;
    my $slots = $max_active - scalar(keys %keep);
    if ($slots > 0) {
      my $end = $slots - 1;
      $end = $#sorted if $end > $#sorted;
      $keep{$_} = 1 for @sorted[0 .. $end];
    }
    for my $k (keys %claims) {
      delete $claims{$k} unless $keep{$k};
    }
  }

  my $tmp = "$idx.tmp.$$";
  if (open my $out, ">", $tmp) {
    for my $s (keys %claims) {
      print $out "$s\t$claims{$s}[0]\t$claims{$s}[1]\n";
    }
    close $out;
    rename $tmp, $idx;
  }
  close $lck;

  if ($mode ne "notice" && $owner eq "" && exists $claims{$sid}) {
    my $sk_dir = "$claims_root/.sid-keys";
    mkdir $sk_dir unless -d $sk_dir;
    my $sk_file = "$sk_dir/$sid";
    my $seen = 0;
    if (open my $in, "<", $sk_file) {
      while (<$in>) { chomp; if ($_ eq $key) { $seen = 1; last } }
      close $in;
    }
    if (!$seen && open my $out, ">>", $sk_file) {
      print $out "$key\n";
      close $out;
    }
  }
  print $owner if $owner ne "";
' 2>/dev/null)"
[[ -z "$OWNER" ]] && exit 0

MSG="Another Claude session (id ${OWNER:0:8}) is working in ${TOP}. Two sessions in one checkout share one git index, so one session's commit can take the other's files. Move to your own worktree first: call EnterWorktree, or run \`git -C ${TOP} worktree add <path> -b <branch>\` and work there. Before you merge back, message the other session (SendMessage). Kill switch: HARNESS_WORKTREE_GUARD=0."

if [[ "$MODE" == "notice" ]]; then
  printf '[Worktree] %s\n' "$MSG"
  exit 0
fi
jq -cn --arg r "worktree-guard: BLOCKED. $MSG" \
  '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:$r}}'
exit 0
