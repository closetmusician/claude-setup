# ABOUTME: vd time [--gap 0.35] [--from <id>]: sets `at` of every line that already has one, from the MP3 lengths.
# ABOUTME: Each unpinned line starts at the previous timed line's start + its MP3 length + gap. The first timed line keeps its `at`.
# ABOUTME: A line with "pin": true keeps its `at`; if the chain runs past it, it prints a WARN and keeps the pin.
# ABOUTME: Lines without `at` stay without it. Writes vo-lines.json in place, key order kept, only when a time changes.
# ABOUTME: Needs ffprobe. A missing MP3 or failed probe stops the run with exit 1 and writes nothing.
import math, json, os, subprocess, sys
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from _vdio import write_json

def duration(mp3):
    # Purpose: return the length of one MP3 in seconds.
    # Usage: duration("vo/o1.mp3"). Raises when the file is missing or ffprobe gives no positive number.
    # Gotchas: one ffprobe call per file; the caller calls it once per line.
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3],
                       capture_output=True, text=True, check=True)
    d = float(r.stdout.strip())
    if not (math.isfinite(d) and d > 0): raise ValueError(f"bad duration for {mp3}")
    return d

def main(argv):
    # Purpose: compute the new `at` values for the selected lines, print old and new, write once.
    # Usage: main(sys.argv[1:]); returns the exit code (0 ok, 1 media error, 2 bad arguments).
    # Gotchas: times are rounded to 2 decimals and chained from the unrounded previous start.
    gap, start, a = 0.35, None, list(argv)
    try:
        while a:
            k = a.pop(0)
            if k == "--gap": gap = float(a.pop(0))
            elif k == "--from": start = a.pop(0)
            else: raise ValueError(k)
        if not (math.isfinite(gap) and gap >= 0): raise ValueError("gap")
    except (ValueError, IndexError):
        print("usage: vd time [--gap 0.35] [--from <id>]", file=sys.stderr); return 2
    lines = json.load(open("vo-lines.json"))
    timed = [l for l in lines if "at" in l]
    if start is not None and start not in [l["id"] for l in timed]:
        print(f"vd time: --from id '{start}' is unknown or has no `at`", file=sys.stderr); return 2
    # With --from, earlier lines keep their `at`; the start line chains from its timed predecessor.
    begin = 0 if start is None else [l["id"] for l in timed].index(start)
    new = {}
    prev_at = timed[begin - 1]["at"] if begin > 0 else None
    prev_dur = None
    try:
        if begin > 0: prev_dur = duration(f"vo/{timed[begin - 1]['id']}.mp3")
        for n, l in enumerate(timed[begin:], begin):
            dur = duration(f"vo/{l['id']}.mp3")
            if prev_at is None:
                at = l["at"]
            else:
                at = prev_at + prev_dur + gap
                if l.get("pin") is True:
                    if at > l["at"]:
                        print(f"WARN overlap {timed[n - 1]['id']} -> {l['id']} {at - l['at']:.2f}s")
                    at = l["at"]
                else:
                    at = round(at, 2)
            if not math.isfinite(at): raise ValueError(f"bad time for {l['id']}")
            new[l["id"]] = at
            prev_at, prev_dur = at, dur
    except (OSError, subprocess.CalledProcessError, ValueError) as e:
        print(f"vd time: cannot read an MP3 length ({type(e).__name__}: {e}). Nothing written.", file=sys.stderr); return 1
    changed = False
    for l in lines:
        if l["id"] in new:
            old, at = l["at"], new[l["id"]]
            mark = "" if old == at else "  changed"
            print(f"{l['id']}: {old} -> {at}{mark}")
            if old != at: l["at"] = at; changed = True
    if changed: write_json("vo-lines.json", lines, per_line=True)
    else: print("no change")
    return 0

sys.exit(main(sys.argv[1:]))
