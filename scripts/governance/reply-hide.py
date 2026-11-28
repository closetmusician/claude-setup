# ABOUTME: MessageDisplay hook for the hide-trick test. It hides assistant text on screen
# ABOUTME: for one flagged session, so a draft that a Stop gate blocks is never seen.
# ABOUTME: Flag a session: touch ~/.claude/state/reply-hide/<session_id>. Unflagged = no-op.
# ABOUTME: Display-only: the stored message and what the model sees do not change.
# ABOUTME: Partner: stop-gates-hidden.py prints the passed reply back as a systemMessage.
import json
import os
import sys

FLAG_DIR = os.path.expanduser('~/.claude/state/reply-hide')


def main():
    """Purpose: replace each streamed text delta with nothing for a flagged session.
    Usage: registered under hooks.MessageDisplay in settings.json; reads the hook payload on stdin.
    Gotchas: any error prints nothing, so Claude Code shows the original text (fail open)."""
    try:
        sid = json.loads(sys.stdin.read()).get('session_id', '')
        if sid and os.path.exists(os.path.join(FLAG_DIR, sid)):
            sys.stdout.write(json.dumps({'hookSpecificOutput': {'hookEventName': 'MessageDisplay', 'displayContent': ''}}))
    except Exception:
        pass


main()
