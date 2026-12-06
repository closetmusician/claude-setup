# demo-video plugin

This plugin adds the demo-video skill, three commands and two safety hooks.

Commands:
- `/demo-video:review <video folder>` starts the review page (runs `example/review.sh`).
- `/demo-video:render` renders the next draft (runs `example/vd render`). Run it from the video folder.
- `/demo-video:check` runs the automatic checks (runs `example/vd check`). Run it from the video folder.

Hooks:
- Bash: denies a command that sources or `set -a`-loads a `.env` file.
- Write and Edit: denies content that calls `storageState(` inside a `setInterval`.

The commands look for the scripts in `skills/demo-video/example` inside the plugin first. Then they try `../example` and `~/.claude/skills/demo-video/example`.

## Install from the Diligent plugin store

Run these commands in Terminal. Skip the first one if you added the store before.

```
claude plugin marketplace add DiligentCorp/diligent-marketplace
claude plugin install demo-video@diligent-shared-marketplace
```

Start a new Claude Code session. Check that the install worked:

```
claude plugin details demo-video@diligent-shared-marketplace
```

The output must list the `demo-video` skill, the commands `check, render, review` and one PreToolUse hook.

To remove it: `claude plugin uninstall demo-video@diligent-shared-marketplace`.

## Install from a local folder (the skill owner)

The source lives in `~/.claude/skills/demo-video`. Install it from there:

```
claude plugin marketplace add ~/.claude/skills/demo-video/plugin
claude plugin install demo-video@demo-video
```

To try it for one session only, without an install: `claude --plugin-dir ~/.claude/skills/demo-video/plugin`.

To publish a new version, raise `version` in `.claude-plugin/plugin.json`. Then run `plugin/bundle.sh <store clone>/plugins/productivity/demo-video` and open a pull request on the store.

## Make a video

1. Make an empty folder for the video, for example `videos/<name>`. Start Claude Code in your project.
2. Say what you want, for example "Make a 90-second demo video of the new agenda builder for the board". Claude asks for the inputs one at a time: subject, audience and length, story, how firm the claims are, recordings, brand, music and voice.
3. Approve the five-line brief. Then Claude writes the voice lines, makes voice samples, and records or cuts the clips.
4. Claude renders a draft. Run `/demo-video:check` in the video folder to catch timing and layout faults.
5. Run `/demo-video:review <video folder>`. Open the `localhost` link it prints.
6. In the review page:
   - On the **Notes** tab, pause the video, draw a box or an oval on a problem, and type or dictate a note.
   - On the **Script** tab, edit, add, delete or move the voice lines.
   - Click **Apply**. The page saves the script and copies one prompt. Paste the prompt into Claude Code.
7. Claude fixes the notes and the script, then renders the next draft. Repeat steps 4 to 7 until the video is right.
8. When you are done, run `review.sh stop <video folder>` to stop the review server.

One-time setup for the voice: store the ElevenLabs key in Keychain. Never paste the key into chat.

```
security add-generic-password -s elevenlabs-api -a "$USER" -w
```
