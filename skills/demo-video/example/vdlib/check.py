# ABOUTME: Checks a draft video and its build files; prints one line per finding and exits 1 if there is any.
# ABOUTME: Usage from a video folder: vd check [drafts/x.mp4]. Default draft = newest .mp4 in drafts/.
# ABOUTME: Reads build/timeline.json (SEGS, CALLOUTS, optional target, cut, hide), vo-lines.json, vo/*.mp3, build/mix.wav.
# ABOUTME: Needs ffmpeg and ffprobe; the hide check also needs macOS Vision through swift (skipped if swift fails).
# ABOUTME: A CALLOUT is checked against a SEG start only when it has a 4th item, the SEG id. Standard library only.
import glob, json, os, re, subprocess, sys, tempfile

BUILD = "build"
FINDINGS = []

SWIFT = r'''
import Vision
import AppKit
for p in CommandLine.arguments.dropFirst() {
  guard let img = NSImage(contentsOfFile: p), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { continue }
  let req = VNRecognizeTextRequest(); req.recognitionLevel = .accurate
  try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
  let txt = (req.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: " | ")
  print(p + "\t" + txt)
}
'''


def add(msg):
    # Purpose: record one finding line.
    # Usage: add("silence 3.2 s at 40.0 s").
    # Gotchas: main() prints all findings at the end and sets the exit code.
    FINDINGS.append(msg)


def run(cmd):
    # Purpose: run a command and return its stdout and stderr text.
    # Usage: out, err = run(["ffprobe", ...]).
    # Gotchas: never raises on a non-zero exit; callers read the text.
    r = subprocess.run(cmd, capture_output=True)
    return r.stdout.decode("utf-8", "replace"), r.stderr.decode("utf-8", "replace")


def duration(path):
    # Purpose: return the length of a media file in seconds, or 0.0 if ffprobe cannot read it.
    # Usage: duration("vo/o1.mp3").
    # Gotchas: a missing file gives 0.0.
    out, _ = run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path])
    try:
        return float(out.strip())
    except ValueError:
        return 0.0


def check_silence():
    # Purpose: report each silence longer than 2 s in build/mix.wav.
    # Usage: called by main(); threshold is -50 dB.
    # Gotchas: a silence that runs to the end of the file has no end line and is reported with its start only.
    wav = f"{BUILD}/mix.wav"
    if not os.path.exists(wav):
        return add(f"no {wav}: silence check not run")
    _, err = run(["ffmpeg", "-nostats", "-i", wav, "-af", "silencedetect=noise=-50dB:d=2", "-f", "null", "-"])
    starts = re.findall(r"silence_start: ([\d.]+)", err)
    durs = re.findall(r"silence_duration: ([\d.]+)", err)
    for i, s in enumerate(starts):
        d = f"{float(durs[i]):.1f} s" if i < len(durs) else "to the end"
        add(f"silence {d} in mix.wav at {float(s):.1f} s")


def check_frames(draft):
    # Purpose: find white, blank or flat frames: mean brightness over 245 or near-zero variance.
    # Usage: called by main(); one ffmpeg call samples 2 frames per second as 64x36 gray bytes.
    # Gotchas: adjacent bad frames merge into one line; a fully black flat frame also counts as blank.
    w, h = 64, 36
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", draft, "-vf", f"fps=2,scale={w}:{h},format=gray",
                        "-f", "rawvideo", "-"], capture_output=True)
    raw, size, bad = r.stdout, w * h, []
    for i in range(len(raw) // size):
        px = raw[i * size:(i + 1) * size]
        mean = sum(px) / size
        var = sum((p - mean) ** 2 for p in px) / size
        if mean > 245 or var < 1.0:
            bad.append(i / 2)
    runs = []
    for t in bad:
        if runs and t - runs[-1][1] <= 0.5:
            runs[-1][1] = t
        else:
            runs.append([t, t])
    for a, b in runs:
        add(f"blank or white frame at {a:.1f}-{b + 0.5:.1f} s")


def check_timeline(tl, draft):
    # Purpose: check callout times, target length and plate counts against timeline.json.
    # Usage: called by main() with the parsed timeline and the draft path.
    # Gotchas: "target" is [min, max] seconds, or one number meaning +-1 s; CALLOUTS = [t0, t1, text, segId].
    segs = {s["id"]: s for s in tl.get("SEGS", [])}
    for c in tl.get("CALLOUTS", []):
        if len(c) > 3:
            if c[3] not in segs:
                add(f"callout \"{c[2]}\" names unknown SEG {c[3]}")
            elif abs(c[0] - segs[c[3]]["t0"]) > 0.3:
                add(f"callout \"{c[2]}\" starts {c[0]} s but SEG {c[3]} starts {segs[c[3]]['t0']} s")
    tgt = tl.get("target")
    if tgt is not None:
        lo, hi = (tgt - 1, tgt + 1) if isinstance(tgt, (int, float)) else tgt
        d = duration(draft)
        if not lo <= d <= hi:
            add(f"length {d:.1f} s is outside target {lo}-{hi} s")
    for s in segs.values():
        d = s.get("dir")
        if d:
            have = len(glob.glob(f"{BUILD}/{d}/[0-9][0-9][0-9][0-9][0-9].jpg"))
            if have != s.get("n"):
                add(f"plate {d}: timeline n={s.get('n')} but {have} files on disk")


def check_voice(tl):
    # Purpose: flag voice lines that have no time, and SEGs that no voice line covers.
    # Usage: called by main(); line length = duration of vo/<id>.mp3 (0 if the file is missing).
    # Gotchas: lines with "cut": true or listed in timeline "cut" are ignored; a SEG is covered if any line overlaps it.
    lines = json.load(open("vo-lines.json")) if os.path.exists("vo-lines.json") else []
    cut = set(tl.get("cut", []))
    live = [l for l in lines if not l.get("cut") and l["id"] not in cut]
    for l in live:
        if "at" not in l:
            add(f"voice line {l['id']} has no \"at\" and is not cut")
    spans = [(l["at"], l["at"] + duration(f"vo/{l['id']}.mp3")) for l in live if "at" in l]
    for s in tl.get("SEGS", []):
        if not any(a < s["t1"] and b > s["t0"] for a, b in spans):
            add(f"SEG {s['id']} ({s['t0']}-{s['t1']} s) has no voice line during it")


def check_hide(names, draft):
    # Purpose: find hidden names that macOS Vision can still read in the draft (1 frame per second).
    # Usage: called by main() when timeline "hide" is not empty.
    # Gotchas: any swift or Vision failure prints "hide check skipped" and adds no finding.
    with tempfile.TemporaryDirectory() as tmp:
        run(["ffmpeg", "-v", "error", "-i", draft, "-vf", "fps=1", "-q:v", "3", f"{tmp}/f%04d.jpg"])
        frames = sorted(glob.glob(f"{tmp}/f*.jpg"))
        src = os.path.join(tmp, "ocr.swift")
        open(src, "w").write(SWIFT)
        try:
            r = subprocess.run(["swift", src] + frames, capture_output=True, timeout=600)
        except (OSError, subprocess.TimeoutExpired):
            return print("hide check skipped")
        out = r.stdout.decode("utf-8", "replace")
        if r.returncode != 0 or not out.strip():
            return print("hide check skipped")
        seen = {n: [] for n in names}
        for line in out.splitlines():
            path, _, text = line.partition("\t")
            t = int(os.path.basename(path)[1:5]) - 1
            for n in names:
                if n.lower() in text.lower():
                    seen[n].append(t)
        for n, ts in seen.items():  # one line per name and run of consecutive seconds
            for i, t in enumerate(ts):
                if i == 0 or t > ts[i - 1] + 1:
                    j = i
                    while j + 1 < len(ts) and ts[j + 1] == ts[j] + 1:
                        j += 1
                    add(f"hidden name \"{n}\" readable at {t}-{ts[j]} s")


def main():
    # Purpose: pick the draft, run every check, print the findings and exit 1 if any.
    # Usage: vd check [drafts/x.mp4] from the video folder.
    # Gotchas: needs build/timeline.json; without it only silence and frame checks run.
    draft = sys.argv[1] if len(sys.argv) > 1 else max(glob.glob("drafts/*.mp4"), key=os.path.getmtime, default=None)
    if not draft or not os.path.exists(draft):
        sys.exit("check: no draft found (give a path or put an .mp4 in drafts/)")
    tlp = f"{BUILD}/timeline.json"
    tl = json.load(open(tlp)) if os.path.exists(tlp) else None
    check_silence()
    check_frames(draft)
    if tl:
        check_timeline(tl, draft)
        check_voice(tl)
    else:
        add(f"no {tlp}: timeline checks not run")
    hide = (tl or {}).get("hide") or []
    if hide:
        check_hide(hide, draft)
    for f in FINDINGS:
        print(f)
    sys.exit(1 if FINDINGS else 0)


if __name__ == "__main__":
    main()
