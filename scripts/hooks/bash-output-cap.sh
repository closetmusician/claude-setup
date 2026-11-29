#!/bin/bash
# ABOUTME: PostToolUse hook for Bash. Saves every non-empty output under ${TMPDIR:-/tmp}/claude-bash-out/YYYY-MM-DD/.
# ABOUTME: A result over 5,000 characters is shortened for the model to head, tail, saved path and hint.
# ABOUTME: Fail-open: on any error it prints nothing, so the original result stays.
# ABOUTME: Kill switch: HARNESS_BASH_CAP=0. Wiring: qa/FEAT-TOKEN-FIXES/T-02/settings-snippet.json.
# ABOUTME: Proof of the mechanism: qa/FEAT-TOKEN-FIXES/T-02/mechanism.md. Written 2026-11-28.
[ "${HARNESS_BASH_CAP:-1}" = "0" ] && exit 0
command -v python3 >/dev/null 2>&1 || exit 0
exec python3 -I -c '
import codecs, json, os, shutil, sys, tempfile, time

LIMIT, HEAD, TAIL, CHUNK = 5000, 2000, 2000, 1 << 20
HINT = "Narrow the command, or read the file in ranges"
PRUNE_DAYS, PRUNE_EVERY = 2, 3600


def save_and_excerpt(chunks, out_dir):
    # Purpose: write the chunks to a unique file in out_dir, one pass, bounded memory.
    # Usage: returns (final_path, char_count, head_text, tail_text); the file appears
    #   under its final name only after the full write (rename marks a completed save).
    # Gotchas: counts characters with a lossy decoder, but the saved bytes are raw.
    dec = codecs.getincrementaldecoder("utf-8")("replace")
    fd, tmp = tempfile.mkstemp(prefix=".tmp-", dir=out_dir)
    total, head, tail = 0, "", ""
    try:
        with os.fdopen(fd, "wb") as f:
            for raw in chunks:
                f.write(raw)
                text = dec.decode(raw)
                total += len(text)
                if len(head) < HEAD:
                    head += text[: HEAD - len(head)]
                tail = (tail + text)[-TAIL:]
        text = dec.decode(b"", final=True)
        total += len(text)
        tail = (tail + text)[-TAIL:]
        final = os.path.join(out_dir, "out-" + os.path.basename(tmp)[5:] + ".txt")
        os.rename(tmp, final)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    return final, total, head, tail


def file_chunks(path):
    # Purpose: yield a file in 1 MiB binary pieces.
    # Usage: feed to save_and_excerpt when Claude Code already saved the full output.
    # Gotchas: raises OSError if the file is gone; the caller then leaves the result alone.
    with open(path, "rb") as f:
        while True:
            raw = f.read(CHUNK)
            if not raw:
                return
            yield raw


def prune(out_dir):
    # Purpose: delete saved outputs older than 2 days, at most once per hour.
    # Usage: called after every save. Older day folders go whole; the boundary day goes file by file.
    # Gotchas: a lock folder stops a second hook from pruning at the same time; errors are ignored.
    stamp = os.path.join(out_dir, ".last-prune")
    lock = os.path.join(out_dir, ".prune-lock")
    try:
        if time.time() - os.path.getmtime(stamp) < PRUNE_EVERY:
            return
    except OSError:
        pass
    try:
        os.mkdir(lock)
    except OSError:
        try:
            if time.time() - os.path.getmtime(lock) < 600:
                return
        except OSError:
            return
        os.utime(lock, None)
    try:
        with open(stamp, "a"):
            os.utime(stamp, None)
        cutoff = time.strftime("%Y-%m-%d", time.localtime(time.time() - PRUNE_DAYS * 86400))
        limit = time.time() - PRUNE_DAYS * 86400
        for name in os.listdir(out_dir):
            if len(name) != 10 or name[4] != "-" or name > cutoff:
                continue
            day = os.path.join(out_dir, name)
            if name < cutoff:
                shutil.rmtree(day, ignore_errors=True)
                continue
            # Boundary day: delete only the files older than exactly 2 days.
            for f in os.listdir(day):
                try:
                    if os.path.getmtime(os.path.join(day, f)) < limit:
                        os.remove(os.path.join(day, f))
                except OSError:
                    pass
    finally:
        try:
            os.rmdir(lock)
        except OSError:
            pass


def main():
    p = json.load(sys.stdin)
    resp = p.get("tool_response")
    if p.get("tool_name") != "Bash" or not isinstance(resp, dict):
        return
    saved = resp.get("persistedOutputPath")
    stdout, stderr = resp.get("stdout") or "", resp.get("stderr") or ""
    if not saved and not stdout and not stderr:
        return
    if saved:
        chunks = file_chunks(saved)
    else:
        chunks = [(stdout + (("\n" + stderr) if stderr else "")).encode("utf-8")]
    base = os.path.join(os.environ.get("TMPDIR") or "/tmp", "claude-bash-out")
    out_dir = os.path.join(base, time.strftime("%Y-%m-%d"))
    os.makedirs(out_dir, exist_ok=True)
    final, total, head, tail = save_and_excerpt(chunks, out_dir)
    if total <= LIMIT:
        # Short result: the model sees it whole; the saved copy stays for later lookup.
        try:
            prune(base)
        except Exception:
            pass
        return
    short = (head + "\n... [%d characters omitted] ...\n" % (total - len(head) - len(tail))
             + tail + "\n\nFull output (%d characters): %s\n%s" % (total, final, HINT))
    new = {k: v for k, v in resp.items() if k not in ("persistedOutputPath", "persistedOutputSize")}
    new["stdout"], new["stderr"] = short, ""
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PostToolUse", "updatedToolOutput": new}}))
    sys.stdout.flush()
    try:
        prune(base)
    except Exception:
        pass


try:
    main()
except Exception:
    pass
'
