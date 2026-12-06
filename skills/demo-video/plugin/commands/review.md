---
description: Start the review server for a demo video folder and open the review page
argument-hint: '<video folder> [draft.mp4]'
disable-model-invocation: true
allowed-tools: Bash
---

Run this command and print its output. Do not add analysis.

```
D="${CLAUDE_PLUGIN_ROOT}/skills/demo-video/example"; [ -d "$D" ] || D="${CLAUDE_PLUGIN_ROOT}/../example"; [ -d "$D" ] || D="$HOME/.claude/skills/demo-video/example"; "$D/review.sh" $ARGUMENTS
```
