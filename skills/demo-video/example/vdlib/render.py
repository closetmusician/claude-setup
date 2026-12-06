# ABOUTME: Renders the video: build_audio.py, then N parallel frame parts, then one H.264 MP4 in drafts/.
# ABOUTME: Usage (cwd = video folder): python3 render.py [--parts 4]. Env END, MUSIC, TAIL and others pass to build_audio.py.
# ABOUTME: Output is drafts/<folder name>-draft-<k>.mp4 with k = highest existing + 1. It never overwrites a draft.
# ABOUTME: Frames go to a run-specific folder build/frames-<pid>, which is removed at the end. Prints the path and length.
import math, os, re, shutil, subprocess, sys

BUILD = "build"
HERE = os.path.dirname(os.path.abspath(__file__))
RENDER_MJS = os.path.join(HERE, "..", "render.mjs")

def next_draft_numbers(drafts, name):
    """Purpose: return the highest draft number in drafts/ for this video name (0 if none).
    Usage: next_draft_numbers("drafts", "bd1") -> 3 when bd1-draft-3.mp4 is the highest.
    Gotcha: reads the saved number in drafts/.<name>-last. It scans the folder only when the folder changed
    since publish() saved it. Only exact <name>-draft-<positive int>.mp4 names count."""
    mt = os.stat(drafts).st_mtime_ns
    try:
        k, saved = open(f"{drafts}/.{name}-last").read().split()
        if int(saved) == mt: return int(k)
    except (OSError, ValueError): pass
    pat = re.compile(re.escape(name) + r"-draft-([1-9][0-9]*)\.mp4$")
    top = 0
    with os.scandir(drafts) as it:
        for e in it:
            m = pat.match(e.name)
            if m: top = max(top, int(m.group(1)))
    return top

def publish(tmp, drafts, name):
    """Purpose: give the finished temp file the next free draft name without replacing any draft.
    Usage: publish("drafts/.x.tmp.mp4", "drafts", "bd1") -> final path.
    Gotcha: os.link fails if the name exists; then the next number is tried. The saved number is only a hint."""
    k = next_draft_numbers(drafts, name) + 1
    while True:
        final = f"{drafts}/{name}-draft-{k}.mp4"
        try: os.link(tmp, final); break
        except FileExistsError: k += 1
    open(f"{drafts}/.latest", "w").write(f"{name}-draft-{k}.mp4")  # review.sh reads this name
    last = f"{drafts}/.{name}-last"
    open(last, "w").write(f"{k} 0")  # create first: it changes the folder time
    open(last, "w").write(f"{k} {os.stat(drafts).st_mtime_ns}")
    return final

def main():
    args = sys.argv[1:]
    parts = 4
    if args:
        if args[0] != "--parts" or len(args) != 2 or not args[1].isdigit() or int(args[1]) < 1: sys.exit("usage: render.py [--parts N]  (N a positive integer)")
        parts = int(args[1])
    name = os.path.basename(os.getcwd())
    subprocess.run(["python3", "build_audio.py"], cwd=BUILD, check=True)
    subprocess.run(["node", RENDER_MJS, "gen"], cwd=BUILD, check=True)
    meta = subprocess.run(["node", RENDER_MJS, "meta"], cwd=BUILD, check=True, capture_output=True, text=True).stdout.split()
    fps, end = float(meta[0]), float(meta[1])
    if not (math.isfinite(fps) and fps > 0 and math.isfinite(end) and end > 0): sys.exit(f"render: bad fps/END from render.mjs meta: {meta}")
    total = round(end * fps)
    n = min(parts, total)
    cuts = [round(total * i / n) for i in range(n + 1)]
    frames = f"frames-{os.getpid()}"
    os.makedirs("drafts", exist_ok=True)
    tmp = f"drafts/.{name}-render-{os.getpid()}.mp4"
    try:
        procs = [subprocess.Popen(["node", RENDER_MJS, "full", str(cuts[i]), str(cuts[i + 1]), frames], cwd=BUILD) for i in range(n)]
        if any([p.wait() for p in procs]): sys.exit("render: a frame worker failed")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", f"{fps:g}", "-i", f"{BUILD}/{frames}/%05d.jpg", "-i", f"{BUILD}/mix.wav",
                        "-c:v", "libx264", "-crf", "18", "-preset", "slow", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
                        "-shortest", "-movflags", "+faststart", "-f", "mp4", tmp], check=True)
        final = publish(tmp, "drafts", name)
    finally:
        shutil.rmtree(f"{BUILD}/{frames}", ignore_errors=True)
        if os.path.exists(tmp): os.remove(tmp)
    length = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", final], capture_output=True, text=True, check=True).stdout.strip()
    print(f"{final}  {float(length):.2f} s  ({total} frames, {n} parts)")

main()
