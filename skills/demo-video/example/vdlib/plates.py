# ABOUTME: Cuts recorded clips into numbered JPEG plates and writes each plate dir's frame count into timeline.json.
# ABOUTME: Recipes live in build/timeline.json under CUTS: id -> {"parts": [[clip, start s, end s, speed]], "blur": {"<part index>": [[x, y, w, h, from s, to s|null]]}}.
# ABOUTME: Clip names are record/rec/<clip>.webm and output is build/plates/<id>/00001.jpg. Frame rate is timeline.json "fps".
# ABOUTME: Usage (cwd = video folder): python3 plates.py [ids]   cut and count; python3 plates.py --count   count only.
# ABOUTME: Counts go to every SEG whose "dir" is plates/<id>; the timeline.js companion is refreshed through render.mjs gen.
import json, os, re, shutil, subprocess, sys

BUILD = "build"
TL = f"{BUILD}/timeline.json"
FRAME = re.compile(r"^(\d{5})\.jpg$")

def part_filter(i, a, b, sp, boxes, fps):
    """Purpose: build one ffmpeg filter chain for one part: blur boxes, trim, speed, frame rate.
    Usage: called per part; the chains are joined with concat.
    Gotcha: blur times are clip seconds, so the boxes are applied before the trim resets the clock."""
    chain = f"[{i}:v]"
    if boxes:
        chain += "split=%d[base%d]" % (len(boxes) + 1, i) + "".join(f"[s{i}_{k}]" for k in range(len(boxes))) + ";"
        cur = f"[base{i}]"
        for k, (x, y, w, h, t0, t1) in enumerate(boxes):
            t1 = b if t1 is None else t1
            chain += f"[s{i}_{k}]crop={w}:{h}:{x}:{y},boxblur={min(18, h // 4 - 1)}:3[bl{i}_{k}];"  # radius must fit the half-size chroma plane
            chain += f"{cur}[bl{i}_{k}]overlay={x}:{y}:enable='between(t,{t0},{t1})'[o{i}_{k}];"
            cur = f"[o{i}_{k}]"
        chain += cur
    return chain + f"trim={a}:{b},setpts=(PTS-STARTPTS)/{sp},fps={fps},scale=1920:1080,setsar=1[p{i}]"

def cut(seg_id, recipe, fps):
    """Purpose: write build/plates/<id>/00001.jpg ... from the recipe, replacing only that folder.
    Usage: cut("A", {"parts": [["p1", 10, 22, 1.25]]}, 30). Run with cwd = video folder.
    Gotcha: Playwright webm has a variable frame rate; fps= makes it constant before concat."""
    parts = recipe["parts"]; blur = recipe.get("blur", {})
    out = f"{BUILD}/plates/{seg_id}"
    shutil.rmtree(out, ignore_errors=True); os.makedirs(out)
    inputs = [x for c, *_ in parts for x in ("-i", f"record/rec/{c}.webm")]
    fc = ";".join(part_filter(i, a, b, sp, blur.get(str(i), []), fps) for i, (c, a, b, sp) in enumerate(parts))
    fc += ";" + "".join(f"[p{i}]" for i in range(len(parts))) + f"concat=n={len(parts)}:v=1:a=0[v]"
    subprocess.run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", fc, "-map", "[v]", "-q:v", "2", f"{out}/%05d.jpg"], check=True)

def count_dir(d):
    """Purpose: count the numbered JPEG frames directly in d, or exit with the reason.
    Usage: count_dir("build/plates/B"). One streaming scan.
    Gotcha: frames must run 00001..N with no gap; an empty or missing folder is an error, never 0."""
    if not os.path.isdir(d): sys.exit(f"plates: missing folder {d}")
    nums = []
    with os.scandir(d) as it:
        for e in it:
            m = FRAME.match(e.name)
            if m and e.is_file(): nums.append(int(m.group(1)))
    if not nums: sys.exit(f"plates: no frames in {d}")
    if max(nums) != len(nums) or min(nums) != 1: sys.exit(f"plates: frame numbers in {d} have a gap ({len(nums)} files, last {max(nums)})")
    return len(nums)

def set_counts(text, counts):
    """Purpose: put each count in the "n" of the SEG with that dir.
    Usage: set_counts(timeline text, {"plates/B": 179}). Returns the new timeline text.
    Gotcha: parses the JSON and writes it once, so braces inside labels cannot hide a SEG."""
    tl = json.loads(text)
    for s in tl["SEGS"]:
        if s.get("dir") in counts: s["n"] = counts[s["dir"]]
    return json.dumps(tl, indent=1, ensure_ascii=False) + "\n"

def main():
    args = sys.argv[1:]
    count_only = "--count" in args
    ids = [a for a in args if a != "--count"]
    text = open(TL).read(); tl = json.loads(text)
    fps = tl["fps"]; cuts = tl.get("CUTS", {})
    counts = {}
    if not count_only:
        for i in ids or cuts:
            if i not in cuts: sys.exit(f"plates: no recipe {i} in CUTS of {TL}")
            cut(i, cuts[i], fps)
            counts[f"plates/{i}"] = count_dir(f"{BUILD}/plates/{i}")
            print(f"{i}: n={counts[f'plates/{i}']} frames, {counts[f'plates/{i}'] / fps:.2f} s")
    for d in sorted({s["dir"] for s in tl["SEGS"] if "dir" in s} - set(counts)):
        counts[d] = count_dir(f"{BUILD}/{d}")
    new = set_counts(text, counts)
    json.loads(new)
    if new != text:
        tmp = f"{TL}.{os.getpid()}.tmp"
        open(tmp, "w").write(new); os.replace(tmp, TL)
    if count_only: print(", ".join(f"{d}={n}" for d, n in counts.items()))
    render_mjs = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "render.mjs")
    subprocess.run(["node", render_mjs, "gen"], cwd=BUILD, check=True)

main()
