# ABOUTME: Turns a draft video and a list of times into one contact-sheet PNG, with the time under each still.
# ABOUTME: Usage from a video folder: vd stills drafts/x.mp4 12.5 40 1:05 [--out stills-sheet.png]
# ABOUTME: Times are seconds or m:ss. The time text is drawn by HTML in Chrome, so ffmpeg needs no drawtext.
# ABOUTME: Needs ffmpeg, system Chrome and Node with playwright-core (found by notes.py). Standard library only.
# ABOUTME: Prints the path of the PNG it writes.
import os, subprocess, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from notes import extract_still, find_playwright_dir

TILE_W = 640  # width of one still in px
COLS = 3

SHOT_JS = """
import { createRequire } from 'module';
const require = createRequire(process.argv[2] + '/');
const { chromium } = require('playwright-core');
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: %d, height: 400 }, deviceScaleFactor: 1 });
await p.goto('file://' + process.argv[3]);
await p.evaluate(() => Promise.all([...document.images].map(i => i.decode())));
await p.screenshot({ path: process.argv[4], fullPage: true });
await b.close();
""" % (COLS * TILE_W + (COLS + 1) * 10)


def parse_time(s):
    # Purpose: turn "12.5" or "1:05.5" into seconds.
    # Usage: parse_time("1:05") returns 65.0.
    # Gotchas: a bad text raises ValueError, which main() reports as a usage error.
    m, _, sec = s.rpartition(":")
    return (int(m) * 60 if m else 0) + float(sec)


def label(t):
    # Purpose: format seconds as m:ss.s for the caption under a still.
    # Usage: label(65.5) returns "1:05.5".
    # Gotchas: rounds to one decimal.
    return f"{int(t // 60)}:{t % 60:04.1f}"


def main():
    # Purpose: extract one frame per time, build the HTML grid, screenshot it and print the PNG path.
    # Usage: vd stills drafts/x.mp4 t1 t2 ... [--out file.png]; default output stills-sheet.png in the video folder.
    # Gotchas: a time past the video end gives no frame and stops with an error; the temp folder is deleted after the run.
    args = sys.argv[1:]
    out = "stills-sheet.png"
    if "--out" in args:
        i = args.index("--out"); out = args[i + 1]; del args[i:i + 2]
    if len(args) < 2:
        sys.exit("usage: vd stills <draft.mp4> <t1> <t2> ... [--out file.png]")
    video, times = args[0], args[1:]
    try:
        secs = [parse_time(t) for t in times]
    except ValueError:
        sys.exit("stills: times must be seconds or m:ss")
    out = os.path.abspath(out)
    with tempfile.TemporaryDirectory() as tmp:
        tiles = ""
        for i, t in enumerate(secs):
            p = os.path.join(tmp, f"s{i}.jpg")
            extract_still(video, t, p)
            if not os.path.exists(p):
                sys.exit(f"stills: no frame at {t} s (past the end of {video}?)")
            tiles += f'<figure><img src="{p}"><figcaption>{label(t)}</figcaption></figure>'
        page, js = os.path.join(tmp, "sheet.html"), os.path.join(tmp, "shot.mjs")
        open(page, "w").write(f"""<!doctype html><meta charset="utf-8"><style>
body{{margin:0;padding:10px;background:#fff;font:26px -apple-system,Helvetica,Arial,sans-serif;color:#111}}
.grid{{display:grid;grid-template-columns:repeat({COLS},{TILE_W}px);gap:10px}}
figure{{margin:0}} img{{width:100%;display:block}} figcaption{{text-align:center;font-weight:700;padding:4px}}
</style><div class="grid">{tiles}</div>""")
        open(js, "w").write(SHOT_JS)
        subprocess.run(["node", js, find_playwright_dir(), page, out], check=True)
    print(out)


if __name__ == "__main__":
    main()
