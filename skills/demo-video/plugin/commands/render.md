---
description: Render the next draft MP4 of a demo video (vd render)
argument-hint: '[--parts 4]  (run from the video folder)'
disable-model-invocation: true
allowed-tools: Bash
---

Run this command from the video folder and print its output. Do not add analysis.

```
D="${CLAUDE_PLUGIN_ROOT}/skills/demo-video/example"; [ -d "$D" ] || D="${CLAUDE_PLUGIN_ROOT}/../example"; [ -d "$D" ] || D="$HOME/.claude/skills/demo-video/example"; "$D/vd" render $ARGUMENTS
```
