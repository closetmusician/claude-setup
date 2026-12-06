#!/usr/bin/env python3
# ABOUTME: Stop hook gate enforcing the /run-watch 7-column table and 3 summary lines.
# ABOUTME: Fires only on manual /run-watch invocations and /run-watch cron ticks.
# ABOUTME: Ignores minor 1-line updates (agent/workflow completions, idle notices).
# ABOUTME: Fail-open on errors; respects stop_hook_active and HARNESS_RUN_WATCH_GATE=0.
# ABOUTME: Wired in ~/.claude/settings.json and agy-cc-hook-bridge.py stop chain.

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path
from typing import Any

COMPLETION_MARKERS = (
    "finished with result:",
    "has gone idle",
    "background command is still running",
)

TABLE_COLUMNS = (
    "item",
    "agent",
    "state",
    "done",
    "left",
    "eta",
)

SUMMARY_MARKERS = (
    ("Total time left", "total time left"),
    ("Speed-ups", "speed-ups"),
    ("Changes since the last check", "changes since the last check"),
)


def extract_text(content: Any) -> str:
    """
    Purpose: Flatten a Claude/AGY message content payload into plain text.
    Usage: text = extract_text(entry.get("message", {}).get("content"))
    Gotchas: Handles both string content and list-of-blocks content; ignores non-text blocks.
    """
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for block in content:
            if isinstance(block, dict) and block.get("type") == "text":
                parts.append(str(block.get("text") or ""))
            elif isinstance(block, str):
                parts.append(block)
        return "\n".join(parts)
    return ""


def has_subagent_dispatch(content: Any) -> bool:
    """
    Purpose: Detect whether an assistant turn launched a subagent to fetch run-watch status.
    Usage: if has_subagent_dispatch(msg_content): return 0
    Gotchas: Avoids blocking short intermediate 'Checking status...' replies while a subagent runs.
    """
    if not isinstance(content, list):
        return False
    for block in content:
        if isinstance(block, dict) and block.get("type") == "tool_use":
            name = str(block.get("name") or "")
            if name in {"invoke_subagent", "Agent", "Task"}:
                return True
    return False


def read_tail_entries(transcript_path: Path, max_lines: int = 80) -> list[dict[str, Any]]:
    """
    Purpose: Parse the last max_lines JSON objects from a JSONL transcript.
    Usage: entries = read_tail_entries(Path(transcript_path))
    Gotchas: Skips malformed lines silently so the hook stays fail-open.
    """
    lines = transcript_path.read_text(encoding="utf-8", errors="replace").splitlines()[-max_lines:]
    entries: list[dict[str, Any]] = []
    for raw in lines:
        raw = raw.strip()
        if not raw:
            continue
        try:
            obj = json.loads(raw)
        except ValueError:
            continue
        if isinstance(obj, dict):
            entries.append(obj)
    return entries


def is_run_watch_trigger(prompt_text: str) -> bool:
    """
    Purpose: Decide whether the triggering user/cron message is a /run-watch invocation.
    Usage: if not is_run_watch_trigger(last_user): return 0
    Gotchas: Ignores completion/idle notices and long meta-discussions about /run-watch rules.
    """
    low = prompt_text.strip().lower()
    if not low:
        return False
    if any(marker in low for marker in COMPLETION_MARKERS):
        return False
    if low.startswith("/run-watch"):
        return True
    if "run-watch/tick.sh" in low:
        return True
    if re.search(r"\brun\s+(a\s+)?/?run-watch\b", low):
        return True
    if "run-watch" in low and "(iteration " in low:
        return True
    if len(low) <= 120 and "/run-watch" in low:
        return True
    return False


def missing_run_watch_parts(reply_text: str) -> list[str]:
    """
    Purpose: Check an assistant reply for the 7-column /run-watch table and 3 summary lines.
    Usage: faults = missing_run_watch_parts(last_assistant)
    Gotchas: Checks pipe-delimited header + separator row and case-insensitive summary headings.
    """
    faults: list[str] = []
    lines = reply_text.splitlines()
    has_table = False
    for idx, line in enumerate(lines):
        low_line = line.lower()
        if "|" in low_line and all(col in low_line for col in TABLE_COLUMNS) and ("do or don" in low_line):
            if idx + 1 < len(lines) and re.match(r"^\s*\|?\s*:?-{3,}", lines[idx + 1]):
                has_table = True
                break
    if not has_table:
        faults.append(
            "7-column table header (`| Item | Agent | State | Done | Left | Do or don't, and what it means | ETA |`)"
        )

    low_reply = reply_text.lower()
    for label, needle in SUMMARY_MARKERS:
        if needle not in low_reply:
            faults.append(f"`{label}` summary line")
    return faults


def main() -> int:
    """
    Purpose: Run the Stop-hook format gate for /run-watch replies.
    Usage: Invoked by Claude Code Stop hooks and agy-cc-hook-bridge.py with JSON on stdin.
    Gotchas: Always exits 0; emits {\"decision\":\"block\",\"reason\":...} on violation.
    """
    if os.environ.get("HARNESS_RUN_WATCH_GATE", "1") == "0":
        return 0
    try:
        payload = json.loads(sys.stdin.read() or "{}")
    except ValueError:
        return 0
    if not isinstance(payload, dict) or payload.get("stop_hook_active") is True:
        return 0

    transcript_raw = str(payload.get("transcript_path") or "")
    if not transcript_raw:
        return 0
    transcript_path = Path(transcript_raw)
    if not transcript_path.is_file():
        return 0

    try:
        entries = read_tail_entries(transcript_path)
    except OSError:
        return 0

    last_user = ""
    last_assistant = ""
    last_assistant_content: Any = None
    for entry in entries:
        etype = entry.get("type")
        msg = entry.get("message")
        content = msg.get("content") if isinstance(msg, dict) else entry.get("content")
        if etype == "user":
            text = extract_text(content).strip()
            if text:
                last_user = text
        elif etype == "assistant":
            last_assistant_content = content
            text = extract_text(content).strip()
            if text:
                last_assistant = text

    if not last_assistant and payload.get("last_assistant_message"):
        last_assistant = str(payload["last_assistant_message"]).strip()

    if not last_user or not last_assistant:
        return 0
    if has_subagent_dispatch(last_assistant_content):
        return 0
    if not is_run_watch_trigger(last_user):
        return 0

    faults = missing_run_watch_parts(last_assistant)
    if not faults:
        return 0

    reason = (
        "run-watch-format-gate: /run-watch replies must use the full format from "
        "~/.claude/skills/run-watch/SKILL.md. Missing: " + "; ".join(faults) + "."
    )
    print(json.dumps({"decision": "block", "reason": reason}))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception:
        raise SystemExit(0)
