# ABOUTME: Shared state paths, file locking, and atomic file writes for bot-bus.
# ABOUTME: Used by bot-send.py and muse-inbox-hook.py so lock and write logic is not duplicated.
# ABOUTME: All state lives under ~/.claude/state/bot-bus/ (aliases, tasks, inbox).
# ABOUTME: Locking uses fcntl.flock; writes use same-directory temp files + os.replace.
# ABOUTME: Keeps symlinked CLI entrypoints working by resolving paths from HOME.

from contextlib import contextmanager
import fcntl
import json
import os
from pathlib import Path
import re
import tempfile
from typing import Iterator

STATE_DIR = Path.home() / ".claude" / "state" / "bot-bus"
ALIASES_FILE = STATE_DIR / "aliases.json"
ALIASES_DIR = STATE_DIR / "aliases"
ALIASES_MIGRATED_MARKER = ALIASES_DIR / ".migrated"
ALIASES_LOCK = STATE_DIR / "aliases.lock"
TASKS_DIR = STATE_DIR / "tasks"
INBOX_DIR = STATE_DIR / "inbox"

VALID_APPS = ("cc", "agy", "grok", "grokbot", "muse")
VALID_MODES = ("headless", "inbox")
SAFE_ID_RE = re.compile(r"^[A-Za-z0-9._-]+$")


def ensure_state_dirs() -> None:
    """Create bot-bus state, tasks, and inbox directories if missing.

    Purpose: Guarantees parent directories exist before lock or state writes.
    Usage: Call at startup of state-mutating commands.
    Gotchas: Uses mode 0o755 default; does not touch existing files.
    """
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    ALIASES_DIR.mkdir(parents=True, exist_ok=True)
    TASKS_DIR.mkdir(parents=True, exist_ok=True)
    INBOX_DIR.mkdir(parents=True, exist_ok=True)


@contextmanager
def file_lock(lock_path: Path, exclusive: bool = True) -> Iterator[None]:
    """Acquire an fcntl.flock lock on lock_path for the duration of a with-block.

    Purpose: Serializes concurrent readers/writers on aliases, tasks, or inbox queues.
    Usage: with file_lock(ALIASES_LOCK, exclusive=True): ...
    Gotchas: Creates lock_path and its parent directory if missing; never unlinks lock_path.
    """
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    mode = fcntl.LOCK_EX if exclusive else fcntl.LOCK_SH
    with open(lock_path, "a+", encoding="utf-8") as lock_file:
        fcntl.flock(lock_file.fileno(), mode)
        try:
            yield
        finally:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)


def atomic_write_text(target: Path, content: str) -> None:
    """Atomically write UTF-8 text to target via a same-directory temp file and os.replace.

    Purpose: Prevents partial or corrupted JSON/cursor files on concurrent reads or crashes.
    Usage: atomic_write_text(ALIASES_FILE, json.dumps(data, indent=2) + "\\n")
    Gotchas: Temp file is created in target.parent so os.replace is atomic on POSIX.
    """
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{target.name}.", dir=str(target.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as tmp_file:
            tmp_file.write(content)
            tmp_file.flush()
            os.fsync(tmp_file.fileno())
        os.replace(tmp_name, target)
    except BaseException:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise


def atomic_write_json(target: Path, data: dict) -> None:
    """Serialize a dict as formatted JSON and write it atomically to target.

    Purpose: Standardizes sorted, newline-terminated JSON state persistence.
    Usage: atomic_write_json(ALIASES_FILE, aliases)
    Gotchas: Caller must hold the corresponding file_lock when doing read-modify-write.
    """
    atomic_write_text(target, json.dumps(data, indent=2, sort_keys=True) + "\n")


def target_to_inbox_key(target: str) -> str:
    """Convert an <app/alias> target string into a filesystem-safe inbox key.

    Purpose: Maps e.g. 'muse/review' to 'muse-review' for .jsonl/.cursor/.lock filenames.
    Usage: key = target_to_inbox_key("muse/review")
    Gotchas: Replaces '/' with '-'; rejects empty or unsafe segments.
    """
    cleaned = target.strip().replace("/", "-")
    if not cleaned or not SAFE_ID_RE.match(cleaned) or ".." in cleaned:
        raise ValueError(f"Invalid inbox target key: {target!r}")
    return cleaned


def truncate_file(path: Path) -> None:
    """Truncate path to 0 bytes and fsync if it exists and is non-empty.

    Purpose: Shared helper for inbox compaction recovery in appenders and drainers.
    Usage: truncate_file(jsonl_path)
    Gotchas: Caller must hold the inbox exclusive lock before calling.
    """
    if not path.exists():
        return
    if path.stat().st_size > 0:
        with open(path, "r+b") as target_file:
            target_file.truncate(0)
            target_file.flush()
            os.fsync(target_file.fileno())


def finish_pending_compaction(inbox_key: str) -> bool:
    """Complete any interrupted inbox compaction under the caller's exclusive lock.

    Purpose: Ensures appenders and drainers never observe a half-compacted inbox queue.
    Usage: finish_pending_compaction(inbox_key)
    Gotchas: Caller must hold INBOX_DIR/<inbox_key>.lock exclusively.
    """
    jsonl_path = INBOX_DIR / f"{inbox_key}.jsonl"
    cursor_path = INBOX_DIR / f"{inbox_key}.cursor"
    compacting_path = INBOX_DIR / f"{inbox_key}.compacting"
    if not compacting_path.exists():
        return False
    truncate_file(jsonl_path)
    atomic_write_text(cursor_path, "0\n")
    compacting_path.unlink(missing_ok=True)
    return True
