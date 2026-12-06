---
description: Run the automatic checks on a demo video draft (vd check)
argument-hint: '[draft.mp4]  (run from the video folder)'
disable-model-invocation: true
allowed-tools: Bash
---

Run this command from the video folder and print its output. Do not add analysis. Exit status 1 means findings.

```
D="${CLAUDE_PLUGIN_ROOT}/skills/demo-video/example"; [ -d "$D" ] || D="${CLAUDE_PLUGIN_ROOT}/../example"; [ -d "$D" ] || D="$HOME/.claude/skills/demo-video/example"; "$D/vd" check $ARGUMENTS
```
