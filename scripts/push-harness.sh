#!/usr/bin/env bash
# ABOUTME: "Push" for the ~/.claude repo. Sends committed main to all three remotes.
# ABOUTME: 1) diligent: a sync-<stamp> branch plus a PR (main there is protected). 2) personal: full main.
# ABOUTME: 3) origin (PUBLIC): the secret-free snapshot from scripts/public-snapshot.sh, never main itself.
# ABOUTME: Usage: bash scripts/push-harness.sh [--dry-run]. Run only when the owner says "push".
# ABOUTME: .githooks/pre-push blocks private history to origin as a backstop.

set -euo pipefail

# Purpose: one command for the owner's three-remote push rule (memory: push-target-closetmusician).
# Usage: --dry-run prints each push and PR command but sends nothing.
# Gotchas: pushes committed main only; uncommitted work stays local. Never force-pushes. Never merges the PR.
DRY=0; [[ "${1:-}" == "--dry-run" ]] && DRY=1
REPO="$(git -C "$(dirname "${BASH_SOURCE[0]}")/.." rev-parse --show-toplevel)"
cd "$REPO"
run() { if (( DRY )); then echo "DRY: $*"; else "$@"; fi; }

[[ "$(git rev-parse --abbrev-ref HEAD)" == "main" ]] || { echo "push-harness: check out main first" >&2; exit 2; }
git fetch -q --multiple diligent origin personal

# Gate: secret-scan the COMMITTED copy of every file changed since the company copy.
# The working tree can differ from main, so extract the files from main into a temp dir.
changed=()
while IFS= read -r f; do changed+=("$f"); done < <(git diff --name-only --diff-filter=ACMR diligent/main..main)
if (( ${#changed[@]} )); then
  scan="$(mktemp -d)"
  git archive main -- "${changed[@]}" | tar -x -C "$scan"
  ( cd "$scan" && bash "$REPO/scripts/secret-scan.sh" "${changed[@]}" ) \
    || { echo "push-harness: secret scan failed; nothing pushed" >&2; exit 1; }
  rm -rf "$scan"
fi

# 1) Company copy: branch plus PR. The owner or a reviewer merges it.
# Skip when diligent/main already holds main: gh refuses an empty PR, and set -e would stop steps 2 and 3.
branch="(none, diligent already in sync)"
if ! git merge-base --is-ancestor main diligent/main; then
  branch="sync-$(date +%Y-%m-%d-%H%M)"
  run git push diligent "main:${branch}"
  run gh pr create -R DiligentCorp/claude-setup -B main -H "$branch" \
    --title "Sync harness main $(git rev-parse --short main)" --body "Sync of private main. Secret scan passed."
fi

# 2) Private personal copy: full main, fast-forward only.
run git push personal main

# 3) Public copy: snapshot into a temporary worktree, then fast-forward origin/main.
pub="$(mktemp -d)/claude-setup-public"
git worktree add -q -B public-main "$pub" origin/main
trap 'git worktree remove --force "$pub" >/dev/null 2>&1 || true' EXIT
bash scripts/public-snapshot.sh "$REPO" main "$pub"
run git push origin public-main:main
echo "push-harness: done (branch ${branch})."
