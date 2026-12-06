#!/usr/bin/env python3
# ABOUTME: PreToolUse hook for Bash. Denies a command that sources or set -a loads any .env file.
# ABOUTME: Reads the hook JSON on stdin. Prints a deny decision on stdout and exits 0, or prints nothing to allow.
# ABOUTME: Matches: source X.env, . X.env, set -a followed by . or source of any file ending in .env.
# ABOUTME: Reason: a key file loaded into a shell leaks its keys to the log and to the model (5 Dec 2026).
import json, re, sys

# source or "." as a command word, then a path whose last part is .env or ends in .env (also .env.local).
SOURCE_ENV = re.compile(r"(?:^|[;&|(\n]|&&|\|\|)\s*(?:source|\.)\s+[\"']?[^\s;&|\"']*\.env(?:\.[\w-]+)?[\"']?(?=\s|;|&|\||\)|$)")
SET_A_LOAD = re.compile(r"set\s+-a\b[^\n]*?(?:source|\.)\s+[\"']?[^\s;&|\"']*\.env", re.S)

def main():
    try:
        cmd = json.load(sys.stdin).get("tool_input", {}).get("command", "") or ""
    except Exception:
        return
    if SOURCE_ENV.search(cmd) or SET_A_LOAD.search(cmd):
        print(json.dumps({"hookSpecificOutput": {
            "hookEventName": "PreToolUse", "permissionDecision": "deny",
            "permissionDecisionReason": "Do not load a .env file into a shell. Read only the one key you need, for example with the vd voice key loader or Keychain."}}))

main()
