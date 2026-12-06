#!/usr/bin/env python3
# ABOUTME: Local CLI router (bot-send) for cross-bot messaging across cc, agy, grok, and muse.
# ABOUTME: Supports --list, --register, and --to with atomic alias/task state and 6-hop loop cap.
# ABOUTME: Dispatches headless CLI turns in target cwd with BOTBUS_TASK_ID propagation.
# ABOUTME: Supports explicit delivery_mode="inbox" queueing for asynchronous inbox hooks.
# ABOUTME: Prints single-object JSON results to stdout and exits 0 (ok), 1 (error), or 2 (cap).

import argparse
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parent))

from bus_state import (
    ALIASES_DIR,
    ALIASES_FILE,
    ALIASES_LOCK,
    ALIASES_MIGRATED_MARKER,
    INBOX_DIR,
    SAFE_ID_RE,
    TASKS_DIR,
    VALID_APPS,
    VALID_MODES,
    atomic_write_json,
    atomic_write_text,
    ensure_state_dirs,
    file_lock,
    finish_pending_compaction,
    target_to_inbox_key,
)
from grokbot_adapter import send_grokbot_message

DEFAULT_TIMEOUT_SEC = 120.0
MAX_TASK_HOPS = 6
INBOX_APPS = ("agy", "cc", "muse")

CLI_BINARIES = {
    "cc": ("claude", [Path.home() / ".local" / "bin" / "claude"]),
    "agy": ("agy", [Path.home() / ".local" / "bin" / "agy"]),
    "grok": ("grok", [Path.home() / ".grok" / "bin" / "grok", Path.home() / ".local" / "bin" / "grok"]),
    "muse": ("muse", [Path.home() / ".local" / "bin" / "muse"]),
}

ADAPTER_BUILDERS = {
    "cc": lambda bin_path, sid, cwd, msg: [bin_path, "-p", msg, "--resume", sid],
    "agy": lambda bin_path, sid, cwd, msg: [
        bin_path,
        "-p",
        msg,
        "--conversation",
        sid,
        "--output-format",
        "text",
    ],
    "grok": lambda bin_path, sid, cwd, msg: [
        bin_path,
        "--always-approve",
        "-p",
        msg,
        "-r",
        sid,
        "--cwd",
        cwd,
    ],
    "muse": lambda bin_path, sid, cwd, msg: [
        bin_path,
        "exec",
        "--session-id",
        sid,
        "--workspace",
        cwd,
        msg,
    ],
}


def emit_json(payload: dict, exit_code: int) -> int:
    """Print one JSON object to stdout and return the process exit code.

    Purpose: Enforces the single-JSON-object output contract across all subcommands.
    Usage: return emit_json({"status": "error", ...}, 1)
    Gotchas: Always writes to stdout so callers parse one JSON payload regardless of exit code.
    """
    sys.stdout.write(json.dumps(payload, sort_keys=False) + "\n")
    sys.stdout.flush()
    return exit_code


def error_json(code: str, detail: str, task_id: str | None = None, to: str | None = None, exit_code: int = 1) -> int:
    """Emit a standardized error JSON payload and return exit_code.

    Purpose: Avoids duplicating error payload formatting across validation and adapter paths.
    Usage: return error_json("unknown_alias", "Alias not found", task_id=task_id, to=target)
    Gotchas: Omits task_id/to keys only when None.
    """
    payload: dict = {"status": "error", "code": code, "detail": detail}
    if task_id is not None:
        payload["task_id"] = task_id
    if to is not None:
        payload["to"] = to
    return emit_json(payload, exit_code)


def migrate_export_aliases_once() -> None:
    """Import entries from aliases.json into per-alias index files once, if not yet migrated.

    Purpose: Avoids scanning aliases.json on every lookup or list while preserving pre-index entries.
    Usage: migrate_export_aliases_once()
    Gotchas: Fast-paths on ALIASES_MIGRATED_MARKER or missing aliases.json; existing index files win.
    """
    if ALIASES_MIGRATED_MARKER.exists() or not ALIASES_FILE.exists():
        return
    with file_lock(ALIASES_LOCK, exclusive=True):
        if ALIASES_MIGRATED_MARKER.exists() or not ALIASES_FILE.exists():
            return
        raw = ALIASES_FILE.read_text(encoding="utf-8").strip()
        if raw:
            data = json.loads(raw)
            if not isinstance(data, dict):
                raise ValueError("aliases.json must contain a JSON object")
            for alias_name, entry in data.items():
                if not isinstance(alias_name, str) or not isinstance(entry, dict):
                    continue
                try:
                    parse_target_name(alias_name)
                    key = target_to_inbox_key(alias_name)
                except ValueError:
                    continue
                record_path = ALIASES_DIR / f"{key}.json"
                lock_path = ALIASES_DIR / f"{key}.lock"
                with file_lock(lock_path, exclusive=True):
                    if not record_path.exists():
                        atomic_write_json(record_path, {"alias": alias_name, **entry})
        atomic_write_text(ALIASES_MIGRATED_MARKER, "1\n")


def load_aliases() -> dict:
    """Load all registered aliases from the authoritative per-alias index directory.

    Purpose: Builds the full sorted alias map for --list and explicit aliases.json export.
    Usage: aliases = load_aliases()
    Gotchas: Runs one-time export migration if needed; does not re-read aliases.json afterwards.
    """
    migrate_export_aliases_once()
    aliases: dict = {}
    if ALIASES_DIR.exists():
        for record_path in ALIASES_DIR.glob("*.json"):
            raw = record_path.read_text(encoding="utf-8").strip()
            if not raw:
                continue
            rec = json.loads(raw)
            if isinstance(rec, dict) and isinstance(rec.get("alias"), str):
                alias_name = rec["alias"]
                aliases[alias_name] = {k: v for k, v in rec.items() if k != "alias"}
    return aliases


def load_alias(target: str) -> dict | None:
    """Load a single alias entry in O(1) from the per-alias index.

    Purpose: Avoids scanning the alias registry on both hits and misses during --to calls.
    Usage: entry = load_alias("cc/main")
    Gotchas: Returns None immediately when the per-alias index file does not exist.
    """
    try:
        parse_target_name(target)
        key = target_to_inbox_key(target)
    except ValueError:
        return None
    migrate_export_aliases_once()
    record_path = ALIASES_DIR / f"{key}.json"
    if not record_path.exists():
        return None
    lock_path = ALIASES_DIR / f"{key}.lock"
    with file_lock(lock_path, exclusive=False):
        if not record_path.exists():
            return None
        raw = record_path.read_text(encoding="utf-8").strip()
        if not raw:
            return None
        rec = json.loads(raw)
        if not isinstance(rec, dict):
            raise ValueError(f"Alias index {record_path} must contain a JSON object")
        if rec.get("alias") != target:
            return None
        return {k: v for k, v in rec.items() if k != "alias"}


def parse_target_name(target: str) -> tuple[str, str]:
    """Parse and validate an '<app>/<alias>' identifier.

    Purpose: Ensures target names match supported apps and contain no unsafe path characters.
    Usage: app, alias = parse_target_name("agy/costdown")
    Gotchas: Raises ValueError if format is invalid or app is not in VALID_APPS.
    """
    parts = target.strip().split("/")
    if len(parts) != 2:
        raise ValueError(f"Target must be <app>/<alias>, got {target!r}")
    app, alias = parts
    if app not in VALID_APPS:
        raise ValueError(f"Unsupported app {app!r}; expected one of {VALID_APPS}")
    if not alias or not SAFE_ID_RE.match(alias) or ".." in alias:
        raise ValueError(f"Invalid alias name {alias!r}")
    return app, alias


def resolve_cli_binary(app: str) -> str | None:
    """Locate the executable CLI path for a supported bot app.

    Purpose: Finds claude, agy, grok, or muse via PATH or known install locations.
    Usage: bin_path = resolve_cli_binary("grok")
    Gotchas: Returns None if no executable binary is found.
    """
    cmd_name, fallbacks = CLI_BINARIES[app]
    found = shutil.which(cmd_name)
    if found:
        return found
    for candidate in fallbacks:
        if candidate.is_file() and os.access(candidate, os.X_OK):
            return str(candidate)
    return None


def resolve_task_id(explicit_task_id: str | None) -> str:
    """Resolve task_id from --task-id, BOTBUS_TASK_ID, or generate a new task-<hex> ID.

    Purpose: Preserves task correlation across multi-bot hops.
    Usage: task_id = resolve_task_id(args.task_id)
    Gotchas: Raises ValueError if an explicit or env task_id contains unsafe path characters.
    """
    candidate = (explicit_task_id or os.environ.get("BOTBUS_TASK_ID") or "").strip()
    if not candidate:
        return f"task-{uuid.uuid4().hex[:12]}"
    if not SAFE_ID_RE.match(candidate) or ".." in candidate:
        raise ValueError(f"Invalid task_id {candidate!r}")
    return candidate


def resolve_timeout(explicit_timeout: float | int | str | None) -> float:
    """Resolve subprocess timeout from --timeout, BOTBUS_TIMEOUT, or DEFAULT_TIMEOUT_SEC.

    Purpose: Gives callers and environments control over adapter turn timeouts.
    Usage: timeout = resolve_timeout(args.timeout)
    Gotchas: Raises ValueError if timeout is non-numeric, non-finite, or <= 0.
    """
    if explicit_timeout is not None:
        if isinstance(explicit_timeout, bool):
            raise ValueError(f"Timeout must be a finite number > 0, got {explicit_timeout!r}")
        val = float(explicit_timeout)
    else:
        env_timeout = os.environ.get("BOTBUS_TIMEOUT", "").strip()
        val = float(env_timeout) if env_timeout else DEFAULT_TIMEOUT_SEC
    if not math.isfinite(val) or val <= 0:
        raise ValueError(f"Timeout must be a finite number > 0, got {val}")
    return val


def reserve_task_hop(task_id: str) -> int | None:
    """Atomically check and increment the hop counter for task_id under an exclusive lock.

    Purpose: Enforces the 6-delivery loop cap across concurrent bot-send invocations.
    Usage: hop = reserve_task_hop(task_id); if hop is None: return loop_cap_error
    Gotchas: Returns None when count >= MAX_TASK_HOPS; raises ValueError on corrupt task state without modifying the file.
    """
    task_file = TASKS_DIR / f"{task_id}.json"
    task_lock = TASKS_DIR / f"{task_id}.lock"
    with file_lock(task_lock, exclusive=True):
        count = 0
        if task_file.exists():
            raw = task_file.read_text(encoding="utf-8").strip()
            if not raw:
                raise ValueError(f"Task state file {task_file} is empty")
            data = json.loads(raw)
            if not isinstance(data, dict):
                raise ValueError(f"Task state file {task_file} must contain a JSON object")
            if "count" not in data:
                raise ValueError(f"Task state file {task_file} is missing 'count'")
            raw_count = data["count"]
            if not isinstance(raw_count, int) or isinstance(raw_count, bool) or raw_count < 0:
                raise ValueError(f"Task state file {task_file} has invalid 'count': {raw_count!r}")
            count = raw_count
        if count >= MAX_TASK_HOPS:
            return None
        next_hop = count + 1
        atomic_write_json(
            task_file,
            {
                "task_id": task_id,
                "count": next_hop,
                "max": MAX_TASK_HOPS,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            },
        )
        return next_hop


def enqueue_inbox_message(target: str, sender: str, task_id: str, hop: int, message: str) -> str:
    """Append one message record to the target's JSONL inbox under an exclusive lock.

    Purpose: Delivers messages asynchronously for aliases configured with delivery_mode="inbox".
    Usage: msg_id = enqueue_inbox_message(target, sender, task_id, hop, message)
    Gotchas: Only called when entry.delivery_mode == "inbox"; never used as a failure fallback.
    """
    inbox_key = target_to_inbox_key(target)
    jsonl_path = INBOX_DIR / f"{inbox_key}.jsonl"
    lock_path = INBOX_DIR / f"{inbox_key}.lock"
    msg_id = f"msg-{uuid.uuid4().hex[:12]}"
    record = {
        "msg_id": msg_id,
        "task_id": task_id,
        "hop": hop,
        "from": sender,
        "to": target,
        "body": message,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    with file_lock(lock_path, exclusive=True):
        finish_pending_compaction(inbox_key)
        jsonl_path.parent.mkdir(parents=True, exist_ok=True)
        with open(jsonl_path, "a", encoding="utf-8") as inbox_file:
            inbox_file.write(json.dumps(record, sort_keys=False) + "\n")
            inbox_file.flush()
            os.fsync(inbox_file.fileno())
    return msg_id


def cmd_list(export: bool = False) -> int:
    """Handle --list by printing all registered aliases sorted by key, exporting aliases.json only on --export.

    Purpose: Lets bots and humans discover available <app/alias> targets without redundant export rewrites.
    Usage: return cmd_list(export=args.export)
    Gotchas: Returns {"aliases": {}} if no aliases have been registered yet.
    """
    try:
        aliases = load_aliases()
        sorted_aliases = {k: aliases[k] for k in sorted(aliases.keys())}
        if export:
            with file_lock(ALIASES_LOCK, exclusive=True):
                atomic_write_json(ALIASES_FILE, sorted_aliases)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        return error_json("aliases_read_failed", str(exc))
    return emit_json({"aliases": sorted_aliases}, 0)


def cmd_register(target: str, session_id: str, cwd: str | None, mode: str) -> int:
    """Handle --register by validating inputs and atomically writing the per-alias index entry.

    Purpose: Maps a friendly <app/alias> name to {app, session_id, cwd, delivery_mode} in O(1).
    Usage: return cmd_register("agy/costdown", "<uuid>", "/path/to/repo", "headless")
    Gotchas: Replaces any existing per-alias index file with the same <app/alias> key.
    """
    try:
        app, _ = parse_target_name(target)
    except ValueError as exc:
        return error_json("invalid_alias", str(exc), to=target)

    cleaned_sid = session_id.strip() if isinstance(session_id, str) else ""
    if not cleaned_sid:
        return error_json("invalid_session_id", "session_id must be non-empty", to=target)

    if mode not in VALID_MODES:
        return error_json("invalid_mode", f"mode must be one of {VALID_MODES}", to=target)
    if mode == "inbox" and app not in INBOX_APPS:
        return error_json(
            "unsupported_mode",
            f"delivery_mode='inbox' is only supported for {INBOX_APPS}, got {app!r}",
            to=target,
        )

    resolved_cwd = os.path.abspath(os.path.expanduser(cwd or os.getcwd()))
    ensure_state_dirs()
    entry = {
        "app": app,
        "session_id": cleaned_sid,
        "cwd": resolved_cwd,
        "delivery_mode": mode,
    }
    try:
        key = target_to_inbox_key(target)
        record_path = ALIASES_DIR / f"{key}.json"
        lock_path = ALIASES_DIR / f"{key}.lock"
        with file_lock(lock_path, exclusive=True):
            atomic_write_json(record_path, {"alias": target, **entry})
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        return error_json("register_failed", str(exc), to=target)

    return emit_json({"status": "registered", "alias": target, "entry": entry}, 0)


def resolve_sender(raw_from: str | None) -> str | None:
    """Resolve optional sender <app/alias> from --from or non-empty BOTBUS_FROM.

    Purpose: Determines caller identity without defaulting to an unroutable placeholder.
    Usage: sender = resolve_sender(raw_from)
    Gotchas: Returns None when absent; raises ValueError if explicit --from is empty or syntax is invalid.
    """
    if raw_from is not None:
        candidate = raw_from.strip()
        if not candidate:
            raise ValueError("Sender (--from) must be <app>/<alias>, got empty string")
    else:
        candidate = os.environ.get("BOTBUS_FROM", "").strip()
        if not candidate:
            return None
    parse_target_name(candidate)
    return candidate


def cmd_to(
    target: str,
    message: str | None,
    raw_task_id: str | None,
    raw_timeout: float | str | None,
    raw_from: str | None = None,
) -> int:
    """Handle --to by validating target, sender, and reserving a hop before delivering the message.

    Purpose: Routes a message to a headless bot subprocess or an explicit inbox queue.
    Usage: return cmd_to("grok/research", "Summarize X", None, None, "cc/main")
    Gotchas: Validates alias, sender, session_id, cwd, and CLI binary before reserving a task hop.
    """
    try:
        task_id = resolve_task_id(raw_task_id)
    except ValueError as exc:
        return error_json("invalid_task_id", str(exc), to=target)

    if message is None or not message.strip():
        return error_json("empty_message", "Message must be non-empty", task_id=task_id, to=target)

    try:
        timeout_sec = resolve_timeout(raw_timeout)
    except ValueError as exc:
        return error_json("invalid_timeout", str(exc), task_id=task_id, to=target)

    try:
        parse_target_name(target)
    except ValueError as exc:
        return error_json("invalid_alias", str(exc), task_id=task_id, to=target)

    try:
        sender = resolve_sender(raw_from)
    except ValueError as exc:
        return error_json("invalid_sender", str(exc), task_id=task_id, to=target)

    if sender is not None:
        try:
            sender_entry = load_alias(sender)
        except (OSError, ValueError, json.JSONDecodeError) as exc:
            return error_json("aliases_read_failed", str(exc), task_id=task_id, to=target)
        if sender_entry is None:
            return error_json("unknown_sender", f"Sender alias {sender!r} is not registered", task_id=task_id, to=target)

    if sender is not None and sender == target:
        entry = sender_entry
    else:
        try:
            entry = load_alias(target)
        except (OSError, ValueError, json.JSONDecodeError) as exc:
            return error_json("aliases_read_failed", str(exc), task_id=task_id, to=target)

    if entry is None:
        return error_json("unknown_alias", f"Alias {target!r} is not registered", task_id=task_id, to=target)
    if not isinstance(entry, dict):
        return error_json("invalid_alias_entry", f"Alias {target!r} entry must be an object", task_id=task_id, to=target)

    raw_app = entry.get("app")
    raw_sid = entry.get("session_id")
    raw_cwd = entry.get("cwd")
    raw_mode = entry.get("delivery_mode", "headless")

    app = raw_app.strip() if isinstance(raw_app, str) else ""
    session_id = raw_sid.strip() if isinstance(raw_sid, str) else ""
    cwd = raw_cwd.strip() if isinstance(raw_cwd, str) else ""
    delivery_mode = raw_mode.strip() if isinstance(raw_mode, str) else ""

    if app not in VALID_APPS:
        return error_json("invalid_app", f"Unsupported app {app!r} in alias {target!r}", task_id=task_id, to=target)
    if not session_id:
        return error_json("missing_session_id", f"Alias {target!r} has empty or invalid session_id", task_id=task_id, to=target)
    if not cwd or not os.path.isdir(cwd):
        return error_json("invalid_cwd", f"Working directory does not exist: {cwd!r}", task_id=task_id, to=target)
    if delivery_mode not in VALID_MODES:
        return error_json(
            "invalid_delivery_mode",
            f"Unsupported delivery_mode {delivery_mode!r}",
            task_id=task_id,
            to=target,
        )
    if delivery_mode == "inbox" and app not in INBOX_APPS:
        return error_json(
            "unsupported_delivery_mode",
            f"delivery_mode='inbox' is only supported for {INBOX_APPS}, got {app!r}",
            task_id=task_id,
            to=target,
        )

    if delivery_mode == "inbox" and sender is None:
        return error_json(
            "missing_sender",
            "Sender (--from or BOTBUS_FROM) is required for inbox delivery",
            task_id=task_id,
            to=target,
        )

    bin_path: str | None = None
    if delivery_mode == "headless" and app != "grokbot":
        bin_path = resolve_cli_binary(app)
        if not bin_path:
            return error_json(
                "missing_cli",
                f"CLI binary for {app!r} not found in PATH or standard locations",
                task_id=task_id,
                to=target,
            )

    ensure_state_dirs()
    try:
        hop = reserve_task_hop(task_id)
    except (OSError, ValueError, json.JSONDecodeError, UnicodeDecodeError) as exc:
        return error_json("invalid_task_state", str(exc), task_id=task_id, to=target)
    if hop is None:
        return emit_json(
            {
                "status": "error",
                "code": "loop_cap_exceeded",
                "task_id": task_id,
                "count": MAX_TASK_HOPS,
                "max": MAX_TASK_HOPS,
            },
            2,
        )

    if delivery_mode == "inbox":
        assert sender is not None
        try:
            msg_id = enqueue_inbox_message(target, sender, task_id, hop, message)
        except (OSError, ValueError) as exc:
            return error_json("inbox_write_failed", str(exc), task_id=task_id, to=target)
        return emit_json(
            {
                "status": "queued",
                "task_id": task_id,
                "hop": hop,
                "to": target,
                "from": sender,
                "msg_id": msg_id,
                "reply": None,
            },
            0,
        )

    if sender:
        header = f"[bot-bus task_id={task_id} hop={hop}/{MAX_TASK_HOPS} from={sender} to={target}]"
    else:
        header = f"[bot-bus task_id={task_id} hop={hop}/{MAX_TASK_HOPS} to={target}]"
    tagged_msg = f"{header}\n{message}"
    if app == "grokbot":
        try:
            reply = send_grokbot_message(session_id, tagged_msg, timeout=timeout_sec)
        except TimeoutError:
            return error_json(
                "timeout",
                f"{app} adapter timed out after {timeout_sec}s",
                task_id=task_id,
                to=target,
            )
        except Exception as exc:
            return error_json("adapter_failed", str(exc), task_id=task_id, to=target)
        return emit_json(
            {
                "status": "replied",
                "task_id": task_id,
                "hop": hop,
                "to": target,
                "reply": reply,
            },
            0,
        )

    cmd = ADAPTER_BUILDERS[app](bin_path, session_id, cwd, tagged_msg)
    env = os.environ.copy()
    env["BOTBUS_TASK_ID"] = task_id
    env["BOTBUS_FROM"] = target

    try:
        proc = subprocess.run(
            cmd,
            cwd=cwd,
            env=env,
            capture_output=True,
            text=True,
            timeout=timeout_sec,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return error_json(
            "timeout",
            f"{app} adapter timed out after {timeout_sec}s",
            task_id=task_id,
            to=target,
        )
    except OSError as exc:
        return error_json("exec_failed", str(exc), task_id=task_id, to=target)

    if proc.returncode != 0:
        err_detail = (proc.stderr or proc.stdout or "").strip()
        if len(err_detail) > 500:
            err_detail = err_detail[:500] + "..."
        return error_json(
            "adapter_failed",
            f"{app} exited with code {proc.returncode}: {err_detail}",
            task_id=task_id,
            to=target,
        )

    return emit_json(
        {
            "status": "replied",
            "task_id": task_id,
            "hop": hop,
            "to": target,
            "reply": proc.stdout.strip(),
        },
        0,
    )


def build_parser() -> argparse.ArgumentParser:
    """Build the CLI argument parser for bot-send.

    Purpose: Defines --list, --register, and --to subcommands and their flags.
    Usage: parser = build_parser(); args = parser.parse_args()
    Gotchas: Uses a mutually exclusive group for --list, --register, and --to.
    """
    parser = argparse.ArgumentParser(
        prog="bot-send",
        description="Send tasks and replies between named local AI bot sessions (cc, agy, grok, muse).",
    )
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--list", action="store_true", help="Print registered aliases as JSON.")
    mode.add_argument(
        "--register",
        nargs=2,
        metavar=("APP/ALIAS", "SESSION_ID"),
        help="Register or update an <app/alias> entry in aliases.json.",
    )
    mode.add_argument(
        "--to",
        metavar="APP/ALIAS",
        help="Send a message to a registered <app/alias> target.",
    )
    parser.add_argument("message", nargs="?", help="Message body when using --to.")
    parser.add_argument("--cwd", help="Working directory for --register (defaults to current directory).")
    parser.add_argument(
        "--mode",
        choices=VALID_MODES,
        default="headless",
        help="Delivery mode for --register (default: headless).",
    )
    parser.add_argument("--from", dest="sender", help="Sender <app/alias> (overrides BOTBUS_FROM).")
    parser.add_argument("--task-id", help="Task correlation ID (overrides BOTBUS_TASK_ID).")
    parser.add_argument("--timeout", help="Subprocess timeout in seconds (default: 120).")
    parser.add_argument("--hop", type=int, help="Optional caller hop hint (server-side cap is authoritative).")
    parser.add_argument(
        "--export",
        action="store_true",
        help="When used with --list, also write the full snapshot to aliases.json.",
    )
    return parser


def main() -> int:
    """Parse CLI arguments and dispatch the requested bot-send subcommand.

    Purpose: Entrypoint for bot-send CLI.
    Usage: sys.exit(main())
    Gotchas: Returns 0 on success, 1 on error, and 2 when the 6-hop loop cap is exceeded.
    """
    parser = build_parser()
    args = parser.parse_args()
    if args.list:
        return cmd_list(export=args.export)
    if args.register:
        return cmd_register(args.register[0], args.register[1], args.cwd, args.mode)
    return cmd_to(args.to, args.message, args.task_id, args.timeout, args.sender)


if __name__ == "__main__":
    sys.exit(main())
