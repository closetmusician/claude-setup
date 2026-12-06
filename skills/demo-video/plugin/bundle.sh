#!/bin/bash
# ABOUTME: Builds a self-contained copy of the demo-video plugin for a plugin store.
# ABOUTME: The copy holds the plugin files plus skills/demo-video (SKILL.md and example/).
# ABOUTME: Usage: bundle.sh <output folder>. The output folder must not exist yet.
# ABOUTME: Copies only files that git tracks, so local drafts and caches stay out.
# ABOUTME: The canonical source stays ~/.claude/skills/demo-video; never edit the output by hand.
set -euo pipefail

# Purpose: copy the git-tracked plugin and skill files into a new folder.
# Usage: bundle.sh ~/src/diligent-marketplace/plugins/productivity/demo-video
# Gotchas: leaves out marketplace.json (local install only) and this script.
out="${1:?usage: bundle.sh <output folder>}"
[ -e "$out" ] && { echo "bundle.sh: $out already exists" >&2; exit 1; }
skill="$(cd "$(dirname "$0")/.." && pwd)"
cd "$skill"

# Plugin files go to the plugin root.
git ls-files plugin | grep -v -e '^plugin/\.claude-plugin/marketplace\.json$' -e '^plugin/bundle\.sh$' | while read -r f; do
  mkdir -p "$out/$(dirname "${f#plugin/}")"; cp -p "$f" "$out/${f#plugin/}"
done

# The skill and its scripts go to skills/demo-video.
git ls-files SKILL.md example | while read -r f; do
  mkdir -p "$out/skills/demo-video/$(dirname "$f")"; cp -p "$f" "$out/skills/demo-video/$f"
done
echo "bundle.sh: wrote $(find "$out" -type f | wc -l | tr -d ' ') files to $out"
