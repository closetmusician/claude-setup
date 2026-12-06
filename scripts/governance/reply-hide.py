# ABOUTME: MessageDisplay hook for the hide trick. For a flagged session it holds each message back,
# ABOUTME: runs the fast gates (style lint, reply gate preview) at its end, then shows it as normal text or hides it.
# ABOUTME: Flag a session: touch ~/.claude/state/reply-hide/<session_id>; ALL flags attended sessions.
# ABOUTME: Display-only: the stored message and what the model sees do not change. Spec: docs/plans/harness/reply-hide-display-spec.md.
# ABOUTME: Partner: stop-gates-hidden.py imports flagged() and last_shown() and prints the fallback.
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time

FLAG_DIR = os.path.expanduser('~/.claude/state/reply-hide')
BUF_DIR = os.path.join(FLAG_DIR, 'buf')
LAST_DIR = os.path.join(FLAG_DIR, 'last')
LINT = os.path.expanduser('~/.claude/scripts/ste-lint.sh')
GATE = os.path.expanduser('~/.claude/scripts/governance/reply-clarity-gate.py')
LINT_S, GATE_S = 2, 6  # seconds; settings.json gives the hook 10
emitted = False  # set once this batch's output is printed


def flagged(sid):
    """Purpose: true when this session must hide its replies on screen.
    Usage: flagged(session_id) -> bool.
    Gotchas: the ALL file counts only for attended sessions; claude -p would print nothing."""
    if os.path.exists(os.path.join(FLAG_DIR, sid)):
        return True
    attended = os.environ.get('CLAUDE_CODE_SESSION_ATTENDED') == '1'
    return attended and os.path.exists(os.path.join(FLAG_DIR, 'ALL'))


def text_hash(text):
    """Purpose: the key that ties a displayed message to the Stop event's last_assistant_message.
    Usage: text_hash(full_text) -> hex string.
    Gotchas: strips outer whitespace, because the final batch may or may not end with a newline."""
    return hashlib.sha256(text.strip().encode()).hexdigest()


def safe(name):
    """Purpose: turn a session or message id into a safe file name.
    Usage: os.path.join(BUF_DIR, safe(sid) + '_' + safe(mid)).
    Gotchas: ids are UUIDs today; anything else is replaced, never trusted as a path."""
    return re.sub(r'[^A-Za-z0-9_-]', '_', str(name))[:80]


def last_shown(sid):
    """Purpose: read the record of the latest message the display hook finished.
    Usage: rec = last_shown(sid) -> {'hash': ..., 'shown': bool} or None.
    Gotchas: None on any read error, so the Stop fallback prints (a duplicate beats a lost reply)."""
    try:
        with open(os.path.join(LAST_DIR, safe(sid))) as fh:
            return json.load(fh)
    except Exception:
        return None


def lint_passes(text):
    """Purpose: run ste-lint.sh on one text without touching its real once-per-reply markers.
    Usage: ok = lint_passes(full_text).
    Gotchas: builds a one-row transcript in a temp folder; any error, timeout or block means False."""
    with tempfile.TemporaryDirectory() as tmp:
        tr = os.path.join(tmp, 't.jsonl')
        with open(tr, 'w') as fh:
            fh.write(json.dumps({'type': 'assistant', 'uuid': 'preview',
                                 'message': {'content': [{'type': 'text', 'text': text}]}}) + '\n')
        payload = json.dumps({'transcript_path': tr, 'stop_hook_active': False})
        env = dict(os.environ, STE_SEEN_DIR=os.path.join(tmp, 'seen'))
        try:
            p = subprocess.run([LINT], input=payload, capture_output=True, text=True, timeout=LINT_S, env=env)
        except Exception:
            return False
        return p.returncode == 0 and '"block"' not in p.stdout


def gate_passes(payload, text):
    """Purpose: ask the reply gate, in read-only preview mode, whether it would send this text back.
    Usage: ok = gate_passes(display_payload, full_text).
    Gotchas: only an explicit {"preview": "pass"} counts; empty output, a timeout or an error means False.
    If the gate is switched off (HARNESS_REPLY_CLARITY=0), it cannot block at Stop, so this passes."""
    if os.environ.get('HARNESS_REPLY_CLARITY') == '0':
        return True
    stop = json.dumps({'session_id': payload.get('session_id'), 'transcript_path': payload.get('transcript_path'),
                       'last_assistant_message': text, 'stop_hook_active': False})
    env = dict(os.environ, HARNESS_REPLY_GATE='preview')
    try:
        p = subprocess.run(['python3', '-I', GATE], input=stop, capture_output=True, text=True, timeout=GATE_S, env=env)
        return p.returncode == 0 and json.loads(p.stdout.strip()) == {'preview': 'pass'}
    except Exception:
        return False


def emit(content):
    """Purpose: print the MessageDisplay replacement for this batch.
    Usage: emit('') hides the batch; emit(full_text) shows the whole message in its place.
    Gotchas: flushes, so the 'last' record is written only after the output has left the process."""
    global emitted
    sys.stdout.write(json.dumps({'hookSpecificOutput': {'hookEventName': 'MessageDisplay', 'displayContent': content}}))
    sys.stdout.flush()
    emitted = True


def finish(payload, sid, buf):
    """Purpose: handle the final batch: join the message, run both fast gates, show or hide it, record the result.
    Usage: finish(payload, sid, buffer_path).
    Gotchas: the record is overwritten per message, so Stop always compares against the latest one."""
    try:
        with open(buf) as fh:
            text = fh.read()
    except FileNotFoundError:
        text = ''
    text += payload.get('delta') or ''
    show = bool(text.strip()) and lint_passes(text) and gate_passes(payload, text)
    emit(text if show else '')
    os.makedirs(LAST_DIR, exist_ok=True)
    tmp = os.path.join(LAST_DIR, safe(sid) + '.tmp')
    with open(tmp, 'w') as fh:
        json.dump({'hash': text_hash(text), 'shown': show, 'time': time.time()}, fh)
    os.replace(tmp, os.path.join(LAST_DIR, safe(sid)))
    for name in [buf] + [os.path.join(BUF_DIR, n) for n in os.listdir(BUF_DIR)]:
        try:
            if name == buf or time.time() - os.path.getmtime(name) > 86400:
                os.remove(name)
        except OSError:
            pass


def main():
    """Purpose: MessageDisplay entry. Non-final batches are saved and hidden; the final batch goes to finish().
    Usage: registered under hooks.MessageDisplay in settings.json; reads the hook payload on stdin.
    Gotchas: unflagged sessions print nothing (original text shows). After the first output for a flagged
    session, an error hides the batch, because showing only a tail of a held-back message would mislead."""
    try:
        payload = json.loads(sys.stdin.read())
        sid = payload.get('session_id', '')
        if not sid or not flagged(sid):
            return
    except Exception:
        return
    try:
        os.makedirs(BUF_DIR, exist_ok=True)
        buf = os.path.join(BUF_DIR, safe(sid) + '_' + safe(payload.get('message_id', 'none')))
        if payload.get('final'):
            finish(payload, sid, buf)
            return
        with open(buf, 'a') as fh:
            fh.write(payload.get('delta') or '')
        emit('')
    except Exception:
        if not emitted:
            emit('')


if __name__ == '__main__':
    main()
