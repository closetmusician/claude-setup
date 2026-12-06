#!/usr/bin/env python3
# ABOUTME: PreToolUse hook for Write and Edit. Denies content that calls storageState( inside a setInterval.
# ABOUTME: Reads the hook JSON on stdin. Checks Write content and Edit new_string. Prints a deny decision or nothing.
# ABOUTME: Reason: storageState() opens a window per signed-in site. In a timer it took over the screen (Dec 2026).
# ABOUTME: Finds each setInterval( and scans its balanced parentheses for storageState(.
import json, sys

def interval_bodies(text):
    i = 0
    while True:
        i = text.find("setInterval(", i)
        if i < 0:
            return
        j, depth = i + len("setInterval("), 1
        while j < len(text) and depth:
            depth += {"(": 1, ")": -1}.get(text[j], 0)
            j += 1
        yield text[i:j]
        i += 1

def main():
    try:
        ti = json.load(sys.stdin).get("tool_input", {})
    except Exception:
        return
    text = (ti.get("content") or "") + "\n" + (ti.get("new_string") or "")
    if any("storageState(" in b for b in interval_bodies(text)):
        print(json.dumps({"hookSpecificOutput": {
            "hookEventName": "PreToolUse", "permissionDecision": "deny",
            "permissionDecisionReason": "Do not call storageState() inside setInterval. Save the sign-in once, after the user presses Enter."}}))

main()
