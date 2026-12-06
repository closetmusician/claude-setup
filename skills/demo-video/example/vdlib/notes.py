# ABOUTME: Turns a review-notes JSON file into one PNG sheet, one tile per note.
# ABOUTME: Each tile shows the video still at time t, the note's shapes in red, the m:ss time and the text.
# ABOUTME: Usage from a video folder: python3 vdlib/notes.py feedback/<draft>.notes.json [--out notes-sheet.png]
# ABOUTME: Needs ffmpeg on PATH, system Chrome, and Node with playwright-core (env PLAYWRIGHT_DIR, ./build/node_modules or the kit's example/build/node_modules).
# ABOUTME: Python 3 standard library only. Prints the path of the PNG it writes.
import argparse, html, json, os, subprocess, sys, tempfile

KIT_PW = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "build", "node_modules")
TILE_W = 960  # width of one still in px; the sheet has 2 columns

SHOT_JS = """
import { createRequire } from 'module';
const require = createRequire(process.argv[2] + '/');
const { chromium } = require('playwright-core');
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: %d, height: 800 }, deviceScaleFactor: 1 });
await p.goto('file://' + process.argv[3]);
await p.evaluate(() => Promise.all([...document.images].map(i => i.decode())));
await p.screenshot({ path: process.argv[4], fullPage: true });
await b.close();
""" % (2 * TILE_W + 30)


def find_playwright_dir():
    # Purpose: pick the node_modules folder that holds playwright-core.
    # Usage: called once by main(); order is env PLAYWRIGHT_DIR, ./build/node_modules, the kit's example/build/node_modules.
    # Gotchas: only checks that the folder exists; none found exits with a message naming npm i playwright-core.
    env = os.environ.get("PLAYWRIGHT_DIR")
    if env:
        return os.path.abspath(env)
    local = os.path.abspath("build/node_modules")
    if os.path.isdir(local):
        return local
    if os.path.isdir(KIT_PW):
        return KIT_PW
    sys.exit("vd: playwright-core not found. Set PLAYWRIGHT_DIR, or run: npm i playwright-core in ./build")


def extract_still(video, t, out):
    # Purpose: save one JPEG frame of the video at second t.
    # Usage: extract_still("drafts/a.mp4", 19.4, "/tmp/s0.jpg").
    # Gotchas: -ss before -i seeks fast; a t past the video end gives no file and raises an error.
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", str(t), "-i", video,
                    "-frames:v", "1", "-q:v", "2", out], check=True)
    if not os.path.exists(out):
        raise SystemExit(f"no frame at t={t}s in {video}")


def shape_svg(s):
    # Purpose: return the SVG element for one note shape (rect or oval) in 0..1 units.
    # Usage: put the result inside an <svg viewBox="0 0 1 1" preserveAspectRatio="none">.
    # Gotchas: vector-effect keeps the red line 4 px wide whatever the stretch; unknown types raise an error.
    x, y, w, h = s["x"], s["y"], s["w"], s["h"]
    style = 'fill="none" stroke="#e11" stroke-width="4" vector-effect="non-scaling-stroke"'
    if s["type"] == "rect":
        return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" {style}/>'
    if s["type"] == "oval":
        return (f'<ellipse cx="{x + w / 2}" cy="{y + h / 2}" rx="{w / 2}" ry="{h / 2}" {style}/>')
    raise SystemExit(f"unknown shape type: {s['type']}")


def tile_html(i, note, img_path):
    # Purpose: build the HTML for one tile: still, shapes, m:ss time, note text.
    # Usage: called once per note by build_page().
    # Gotchas: text is HTML-escaped; CSS line-clamp cuts the text at 4 lines.
    m, s = divmod(int(note["t"]), 60)
    shapes = "".join(shape_svg(sh) for sh in note.get("shapes", []))
    return (f'<div class="tile"><div class="pic"><img src="file://{img_path}">'
            f'<svg viewBox="0 0 1 1" preserveAspectRatio="none">{shapes}</svg></div>'
            f'<div class="cap"><b>{m}:{s:02d}</b> {html.escape(note["text"])}</div></div>')


def build_page(notes, imgs):
    # Purpose: join all tiles into one HTML page with a 2-column grid.
    # Usage: build_page(notes, list_of_jpeg_paths) returns the HTML text.
    # Gotchas: caption height is fixed at 4 lines so all tiles in a row line up.
    tiles = "".join(tile_html(i, n, p) for i, (n, p) in enumerate(zip(notes, imgs)))
    return f"""<!doctype html><meta charset="utf-8"><style>
body{{margin:0;padding:10px;background:#fff;font:20px/1.3 -apple-system,Helvetica,Arial,sans-serif;color:#111}}
.grid{{display:grid;grid-template-columns:{TILE_W}px {TILE_W}px;gap:10px}}
.pic{{position:relative;width:{TILE_W}px;line-height:0}}
.pic img{{width:100%}} .pic svg{{position:absolute;left:0;top:0;width:100%;height:100%}}
.cap{{height:104px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;padding:6px 2px}}
.cap b{{color:#e11}}
</style><div class="grid">{tiles}</div>"""


def main():
    # Purpose: read the notes file, extract stills, render the sheet PNG and print its path.
    # Usage: python3 vdlib/notes.py feedback/x.notes.json [--out notes-sheet.png], run from the video folder.
    # Gotchas: "video" in the JSON is relative to the current folder; the temp dir is deleted after the run.
    ap = argparse.ArgumentParser()
    ap.add_argument("notes_json")
    ap.add_argument("--out", default="notes-sheet.png")
    a = ap.parse_args()
    data = json.load(open(a.notes_json))
    notes = data["notes"]
    if not notes:
        raise SystemExit("no notes in file")
    out = os.path.abspath(a.out)
    with tempfile.TemporaryDirectory() as tmp:
        imgs = []
        for i, n in enumerate(notes):
            p = os.path.join(tmp, f"s{i}.jpg")
            extract_still(data["video"], n["t"], p)
            imgs.append(p)
        page, js = os.path.join(tmp, "sheet.html"), os.path.join(tmp, "shot.mjs")
        open(page, "w").write(build_page(notes, imgs))
        open(js, "w").write(SHOT_JS)
        subprocess.run(["node", js, find_playwright_dir(), page, out], check=True)
    print(out)


if __name__ == "__main__":
    main()
