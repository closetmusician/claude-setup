# ABOUTME: Stop hook for the hide trick. For a flagged session it runs the reply gates one after another.
# ABOUTME: The first block wins. If none block and reply-hide.py did not already show the reply,
# ABOUTME: it prints the reply back as a systemMessage (the fallback, with Claude Code's "Stop says:" label).
# ABOUTME: Any error also prints the reply back, so a hidden reply is never lost.
# ABOUTME: Unflagged sessions: no-op. skip-if-hidden.sh stops the normal entries double-running.
import json
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from importlib import import_module
hide = import_module('reply-hide')  # shares flagged() and last_shown() with the display hook

GATES = [
    ['/Users/yklin/.claude/scripts/ste-lint.sh'],
    ['python3', '-I', os.path.expanduser('~/.claude/scripts/governance/reply-clarity-gate.py')],
    ['python3', '-I', os.path.expanduser('~/.claude/scripts/governance/doc-clarity-gate.py')],
]
TIMEOUTS = [15, 8, 300]


def block_reason(proc):
    """Purpose: read one gate's result as a block reason, or None when it lets the reply pass.
    Usage: reason = block_reason(subprocess.run(...)).
    Gotchas: a gate blocks with JSON decision=block on stdout, or with exit 2 and a stderr reason."""
    if proc.returncode == 2:
        return proc.stderr.strip() or 'blocked'
    try:
        out = json.loads(proc.stdout) if proc.stdout.strip() else {}
    except ValueError:
        return None
    return out.get('reason') or 'blocked' if out.get('decision') == 'block' else None


def main():
    """Purpose: run the gates in order for a flagged session and decide block or print-back.
    Usage: registered as one more Stop hook entry in settings.json; reads the Stop payload on stdin.
    Gotchas: a gate that times out or crashes counts as a pass, the same as when it runs alone."""
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw)
    except ValueError:
        return
    sid = payload.get('session_id', '')
    if not sid or not hide.flagged(sid):
        return
    reply = payload.get('last_assistant_message') or ''
    try:
        for cmd, limit in zip(GATES, TIMEOUTS):
            try:
                proc = subprocess.run(cmd, input=raw, capture_output=True, text=True, timeout=limit)
            except subprocess.TimeoutExpired:
                continue
            reason = block_reason(proc)
            if reason:
                sys.stdout.write(json.dumps({'decision': 'block', 'reason': reason}, ensure_ascii=False))
                return
    except Exception:
        pass
    last = hide.last_shown(sid) or {}
    if last.get('shown') is True and last.get('hash') == hide.text_hash(reply):
        return  # the display hook already showed this reply as normal text
    if reply.strip():
        sys.stdout.write(json.dumps({'systemMessage': reply}, ensure_ascii=False))


main()
