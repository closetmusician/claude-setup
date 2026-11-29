#!/usr/bin/env bash
# ABOUTME: SessionStart drop-in: warns when another live Claude session works in the same checkout.
# ABOUTME: The warning tells this session to use its own worktree before it edits anything.
# ABOUTME: Logic lives in scripts/governance/worktree-guard.sh (notice mode). Reads HOOK_STDIN_JSON.
# ABOUTME: Fail-open: any error prints nothing.
# ABOUTME: Kill switch: HARNESS_WORKTREE_GUARD=0.

bash "$HOME/.claude/scripts/governance/worktree-guard.sh" notice 2>/dev/null || true
