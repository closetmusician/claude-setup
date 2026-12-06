#!/usr/bin/env python3
# ABOUTME: O(delta) inbox drain hook for bot-bus aliases configured with delivery_mode="inbox".
# ABOUTME: Reads only unread bytes from <target_key>.jsonl using a persisted byte-offset .cursor.
# ABOUTME: Commits .cursor (and compaction) before flushing formatted prompt context to stdout.
# ABOUTME: Compacts (truncates) .jsonl and resets .cursor to 0 once EOF is reached under lock.
# ABOUTME: Wired only for bots/aliases that opt into inbox delivery mode (e.g. muse/review).

import argparse
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

from bus_state import (
    INBOX_DIR,
    atomic_write_json,
    atomic_write_text,
    file_lock,
    finish_pending_compaction,
    target_to_inbox_key,
    truncate_file,
)


def read_cursor(cursor_path: Path) -> int:
    """Read the committed byte offset from cursor_path, defaulting to 0.

    Purpose: Tracks how many bytes of <target_key>.jsonl have already been consumed.
    Usage: offset = read_cursor(cursor_path)
    Gotchas: Raises ValueError if cursor_path contains non-integer or negative data.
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
    """Parse newline-delimited JSON inbox records and format them for prompt injection.

    Purpose: Injects [bot-bus task_id=<id> hop=<n>/6] headers and sender metadata into context.
    Usage: text = format_records(new_bytes)
    Gotchas: Raises json.JSONDecodeError or KeyError on malformed lines before any stdout output.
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
    if not blocks:
        return ""
    return "\n\n".join(blocks) + "\n"


def drain_inbox(target: str) -> int:
    """Drain new inbox messages for target under an exclusive lock using O(delta) cursor reads.

    Purpose: Prints unread messages to stdout and compacts the inbox file when fully drained.
    Usage: return drain_inbox("muse/review")
    Gotchas: Completes any pending compaction under lock before reading so interrupted compaction never loses or replays writes.
    """
    inbox_key = target_to_inbox_key(target)
    jsonl_path = INBOX_DIR / f"{inbox_key}.jsonl"
    cursor_path = INBOX_DIR / f"{inbox_key}.cursor"
    compacting_path = INBOX_DIR / f"{inbox_key}.compacting"
    lock_path = INBOX_DIR / f"{inbox_key}.lock"

    with file_lock(lock_path, exclusive=True):
        finish_pending_compaction(inbox_key)
        if not jsonl_path.exists():
            return 0
        file_size = jsonl_path.stat().st_size
        offset = read_cursor(cursor_path)

        if offset > file_size:
            if file_size == 0:
                atomic_write_text(cursor_path, "0\n")
                return 0
            raise ValueError(f"Cursor offset {offset} exceeds non-empty inbox size {file_size}")

        if file_size == offset:
            return 0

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

        if formatted:
            sys.stdout.write(formatted)
            sys.stdout.flush()
    return 0


def main() -> int:
    """Parse --target (or BOTBUS_INBOX_TARGET) and drain unread inbox records.

    Purpose: Hook entrypoint for inbox-mode bot-bus aliases.
    Usage: muse-inbox-hook.py --target muse/review
    Gotchas: Exits 0 with no output when no unread messages exist; exits 1 on parse/I/O error.
    """
    parser = argparse.ArgumentParser(description="Drain unread bot-bus inbox messages for a target alias.")
    parser.add_argument(
        "--target",
        default=os.environ.get("BOTBUS_INBOX_TARGET", ""),
        help="Target <app/alias> (or set BOTBUS_INBOX_TARGET).",
    )
    args = parser.parse_args()
    if not args.target.strip():
        sys.stderr.write("error: --target or BOTBUS_INBOX_TARGET is required\n")
        return 1
    try:
        return drain_inbox(args.target.strip())
    except (OSError, ValueError, UnicodeDecodeError, json.JSONDecodeError, KeyError) as exc:
        sys.stderr.write(f"error: {exc}\n")
        return 1


if __name__ == "__main__":
    sys.exit(main())
