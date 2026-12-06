#!/usr/bin/env python3
# ABOUTME: UserPromptSubmit hook that drains bot-bus inbox messages for live AGY and CC sessions.
# ABOUTME: Resolves the active session ID from env vars or stdin hook JSON payload.
# ABOUTME: Scans aliases/*.json for inbox-mode entries matching the current session ID.
# ABOUTME: Drains unread JSONL records via bus_state locks/compaction and emits UserPromptSubmit JSON.
# ABOUTME: Fails open with exit 0 and no output when no session ID, alias, or unread messages exist.

import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

from bus_state import (
    ALIASES_DIR,
    INBOX_DIR,
    atomic_write_json,
    atomic_write_text,
    file_lock,
    finish_pending_compaction,
    target_to_inbox_key,
    truncate_file,
)


def read_stdin_payload() -> dict:
    """Read optional JSON payload from stdin when stdin is piped or redirected.

    Purpose: Extracts hook metadata such as session_id or conversation_id without blocking on TTY.
    Usage: payload = read_stdin_payload()
    Gotchas: Returns an empty dict on empty, non-JSON, or non-object stdin input.
    """
    if sys.stdin is None or sys.stdin.isatty():
        return {}
    try:
        raw = sys.stdin.read().strip()
    except OSError:
        return {}
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        return {}
    return parsed if isinstance(parsed, dict) else {}


def resolve_session_id(payload: dict) -> str:
    """Resolve the active session ID from env vars or stdin hook JSON.

    Purpose: Identifies the running AGY or Claude Code session for alias matching.
    Usage: sid = resolve_session_id(payload)
    Gotchas: Checks ANTIGRAVITY_CONVERSATION_ID, CLAUDE_CODE_SESSION_ID, then stdin keys.
    """
    candidates = (
        os.environ.get("ANTIGRAVITY_CONVERSATION_ID", ""),
        os.environ.get("CLAUDE_CODE_SESSION_ID", ""),
        payload.get("session_id", ""),
        payload.get("conversation_id", ""),
    )
    for value in candidates:
        if isinstance(value, str) and value.strip():
            return value.strip()
    return ""


def find_matching_inbox_targets(session_id: str) -> list[str]:
    """Scan aliases/*.json for inbox-mode aliases bound to session_id.

    Purpose: Discovers which <app>/<alias> inbox queues belong to the current live session.
    Usage: targets = find_matching_inbox_targets(sid)
    Gotchas: Skips corrupt or non-inbox alias files so one bad file cannot break hook execution.
    """
    if not session_id or not ALIASES_DIR.exists():
        return []
    targets: list[str] = []
    for record_path in sorted(ALIASES_DIR.glob("*.json")):
        try:
            raw = record_path.read_text(encoding="utf-8").strip()
            if not raw:
                continue
            rec = json.loads(raw)
        except (OSError, UnicodeDecodeError, json.JSONDecodeError):
            continue
        if not isinstance(rec, dict):
            continue
        if rec.get("delivery_mode") != "inbox":
            continue
        if rec.get("session_id") != session_id:
            continue
        alias_name = rec.get("alias")
        if isinstance(alias_name, str) and alias_name.strip():
            targets.append(alias_name.strip())
    return targets


def read_cursor(cursor_path: Path) -> int:
    """Read the committed byte offset from cursor_path, defaulting to 0.

    Purpose: Tracks how many bytes of <app>-<alias>.jsonl have already been consumed.
    Usage: offset = read_cursor(cursor_path)
    Gotchas: Raises ValueError if cursor_path contains empty, negative, or non-integer data.
    """
    if not cursor_path.exists():
        return 0
    raw = cursor_path.read_text(encoding="utf-8").strip()
    if not raw:
        raise ValueError(f"Empty cursor file {cursor_path}")
    offset = int(raw)
    if offset < 0:
        raise ValueError(f"Negative cursor offset in {cursor_path}: {offset}")
    return offset


def format_records(raw_chunk: bytes) -> str:
    """Parse newline-delimited JSON inbox records into [bot-bus ...] message blocks.

    Purpose: Formats unread inbox records for UserPromptSubmit context injection.
    Usage: text = format_records(new_bytes)
    Gotchas: Raises json.JSONDecodeError or KeyError on malformed lines before cursor commit.
    """
    text = raw_chunk.decode("utf-8")
    blocks: list[str] = []
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        rec = json.loads(stripped)
        task_id = rec["task_id"]
        hop = rec["hop"]
        sender = rec.get("from", "unknown")
        target = rec.get("to", "unknown")
        body = rec["body"]
        blocks.append(f"[bot-bus task_id={task_id} hop={hop}/6 from={sender} to={target}]\n{body}")
    return "\n\n".join(blocks)


def drain_target(target: str) -> str:
    """Drain unread messages for one target alias under lock and return formatted text.

    Purpose: Performs O(delta) cursor reads and compacts the inbox file when fully drained.
    Usage: text = drain_target("cc/main")
    Gotchas: Completes any pending compaction under lock before reading so no writes are lost.
    """
    inbox_key = target_to_inbox_key(target)
    jsonl_path = INBOX_DIR / f"{inbox_key}.jsonl"
    cursor_path = INBOX_DIR / f"{inbox_key}.cursor"
    compacting_path = INBOX_DIR / f"{inbox_key}.compacting"
    lock_path = INBOX_DIR / f"{inbox_key}.lock"

    with file_lock(lock_path, exclusive=True):
        finish_pending_compaction(inbox_key)
        if not jsonl_path.exists():
            return ""
        file_size = jsonl_path.stat().st_size
        offset = read_cursor(cursor_path)

        if offset > file_size:
            if file_size == 0:
                atomic_write_text(cursor_path, "0\n")
                return ""
            raise ValueError(f"Cursor offset {offset} exceeds non-empty inbox size {file_size}")

        if file_size == offset:
            return ""

        with open(jsonl_path, "rb") as inbox_file:
            inbox_file.seek(offset)
            new_bytes = inbox_file.read()
        new_offset = offset + len(new_bytes)

        formatted = format_records(new_bytes)

        atomic_write_text(cursor_path, f"{new_offset}\n")
        if new_offset == file_size:
            atomic_write_json(compacting_path, {"compacting": True})
            truncate_file(jsonl_path)
            atomic_write_text(cursor_path, "0\n")
            compacting_path.unlink(missing_ok=True)

        return formatted


def main() -> int:
    """Drain unread bot-bus inbox messages for the current live session and emit hook JSON.

    Purpose: Entrypoint for the UserPromptSubmit inbox-drain hook.
    Usage: inbox-drain.py < hook_event.json
    Gotchas: Exits 0 with no output when unmatched or empty; emits UserPromptSubmit JSON otherwise.
    """
    payload = read_stdin_payload()
    session_id = resolve_session_id(payload)
    if not session_id:
        return 0

    targets = find_matching_inbox_targets(session_id)
    if not targets:
        return 0

    chunks: list[str] = []
    for target in targets:
        try:
            drained = drain_target(target)
        except (OSError, ValueError, UnicodeDecodeError, json.JSONDecodeError, KeyError) as exc:
            sys.stderr.write(f"inbox-drain error for {target}: {exc}\n")
            continue
        if drained:
            chunks.append(drained)

    if not chunks:
        return 0

    output = {
        "hookSpecificOutput": {
            "hookEventName": "UserPromptSubmit",
            "additionalContext": "\n\n".join(chunks),
        }
    }
    sys.stdout.write(json.dumps(output, sort_keys=False) + "\n")
    sys.stdout.flush()
    return 0


if __name__ == "__main__":
    sys.exit(main())
