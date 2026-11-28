# ABOUTME: Stop hook for the hide-trick test. For a flagged session it runs the reply gates
# ABOUTME: one after another. The first block wins. If none block, it prints the reply back
# ABOUTME: as a systemMessage, because reply-hide.py hid it on screen.
# ABOUTME: Any error also prints the reply back, so a hidden reply is never lost.
# ABOUTME: Unflagged sessions: no-op. skip-if-hidden.sh stops the normal entries double-running.
import json
import os
import subprocess
import sys

FLAG_DIR = os.path.expanduser('~/.claude/state/reply-hide')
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
    if not sid or not os.path.exists(os.path.join(FLAG_DIR, sid)):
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
    if reply.strip():
        sys.stdout.write(json.dumps({'systemMessage': reply}, ensure_ascii=False))


main()
