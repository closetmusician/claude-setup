# ABOUTME: vd words [ids]: runs whisper-cli on each vo/<id>.mp3 and saves word times to vo/words.json as {id: [{w, s, e}]}.
# ABOUTME: s and e are seconds from the start of that MP3. The line's `at` is not added; the stage adds it.
# ABOUTME: vo/.words-src.json records each MP3's mtime and size at transcription. A line is skipped when both still match.
# ABOUTME: Model: $WHISPER_MODEL, else the first ggml-*.bin under ~/.cache/whisper, /opt/homebrew/share/whisper-cpp, ~/.local/share/whisper, /opt/homebrew/share/whisper.cpp.
# ABOUTME: Needs whisper-cli and ffmpeg on PATH. Run from the video folder. A failed line keeps its old entry.
import json, math, os, re, subprocess, sys, tempfile
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from _vdio import read_json, write_json

WORDS, SRC = "vo/words.json", "vo/.words-src.json"
ROOTS = ["~/.cache/whisper", "/opt/homebrew/share/whisper-cpp", "~/.local/share/whisper", "/opt/homebrew/share/whisper.cpp"]

def find_model():
    # Purpose: return the whisper model path, or None.
    # Usage: find_model(). WHISPER_MODEL wins; otherwise the first ggml-*.bin in sorted order per root, roots in order.
    # Gotchas: a WHISPER_MODEL that points at a missing file returns that path; the caller reports it.
    if os.environ.get("WHISPER_MODEL"): return os.path.expanduser(os.environ["WHISPER_MODEL"])
    for r in map(os.path.expanduser, ROOTS):
        for d, dirs, files in os.walk(r):  # lazy and sorted: stops at the first match
            dirs.sort()
            for f in sorted(files):
                if f.startswith("ggml-") and f.endswith(".bin"): return os.path.join(d, f)
    return None

def parse_words(data, mp3):
    # Purpose: turn whisper JSON data into [{w, s, e}] for one MP3.
    # Usage: parse_words(json_dict, "vo/o1.mp3"). Raises ValueError on a bad word time or no words.
    # Gotchas: tokens with no letter or digit are dropped; times are seconds from the MP3 start.
    out = []
    for s in data["transcription"]:
        w = s["text"].strip()
        if not re.search(r"\w", w): continue
        a, b = s["offsets"]["from"] / 1000, s["offsets"]["to"] / 1000
        if a < 0 or b < a: raise ValueError(f"bad word time for '{w}' in {mp3}")
        out.append({"w": w, "s": round(a, 2), "e": round(b, 2)})
    if not out: raise ValueError(f"no words found in {mp3}")
    return out

def transcribe_many(ids, model):
    # Purpose: transcribe several MP3s with one whisper-cli process; return ({id: words}, {id: error text}).
    # Usage: transcribe_many(["o1", "o2"], model). An id that fails lands in the error dict; the others still return.
    # Gotchas: ffmpeg runs once per MP3; whisper loads the model once. Temp files vanish on return.
    ok, bad = {}, {}
    with tempfile.TemporaryDirectory() as d:
        ready = []
        for i in ids:
            try:
                subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f"vo/{i}.mp3", "-ar", "16000", "-ac", "1", f"{d}/{i}.wav"],
                               check=True, capture_output=True)
                ready.append(i)
            except Exception as e: bad[i] = f"{type(e).__name__}: {e}"
        if ready:
            cmd = ["whisper-cli", "-m", model, "-ml", "1", "-sow", "-np", "-oj"]
            for i in ready: cmd += ["-of", f"{d}/{i}"]
            cmd += ["-f"] + [f"{d}/{i}.wav" for i in ready]
            subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            for i in ready:
                try: ok[i] = parse_words(json.load(open(f"{d}/{i}.json")), f"vo/{i}.mp3")
                except Exception as e: bad[i] = f"{type(e).__name__}: {e}"
    return ok, bad

def valid_words(v):
    # Purpose: tell whether a cached entry is a non-empty list of {w, s, e} records.
    # Usage: valid_words(words.get(id)).
    # Gotchas: a null, empty or malformed entry (non-finite or reversed times) returns False so the line is transcribed again.
    num = lambda n: isinstance(n, (int, float)) and not isinstance(n, bool) and math.isfinite(n)
    return isinstance(v, list) and bool(v) and all(
        isinstance(x, dict) and isinstance(x.get("w"), str) and num(x.get("s")) and num(x.get("e"))
        and 0 <= x["s"] <= x["e"] for x in v)

def main(argv):
    # Purpose: transcribe the MP3s that are new or changed, then write words.json and the sidecar once each.
    # Usage: main(sys.argv[1:]); optional ids limit the run. Returns the exit code.
    # Gotchas: words.json is written before the sidecar, so a crash in between only causes a re-run, never a stale "fresh".
    if argv:  # named ids: check those paths only
        ids = argv
        bad = [i for i in ids if not os.path.isfile(f"vo/{i}.mp3")]
        have = None
    else:
        have = {f[:-4] for f in os.listdir("vo") if f.endswith(".mp3") and not f.startswith(".")} if os.path.isdir("vo") else set()
        ids, bad = sorted(have), []
    if bad: print("vd words: no vo/<id>.mp3 for " + ", ".join(bad), file=sys.stderr); return 2
    words, src = read_json(WORDS, {}), read_json(SRC, {})
    stat = {i: os.stat(f"vo/{i}.mp3") for i in ids}
    todo = [i for i in ids if not valid_words(words.get(i)) or src.get(i) != {"mtime_ns": stat[i].st_mtime_ns, "size": stat[i].st_size}]
    todoset = set(todo)
    for i in ids:
        if i not in todoset: print(f"{i}: skip (unchanged)")
    if not todo: return 0
    model = find_model()
    if not model or not os.path.exists(model):
        print(f"vd words: no whisper model. Set WHISPER_MODEL, or put a ggml-*.bin under: {', '.join(ROOTS)}", file=sys.stderr); return 1
    code = 0
    stats = {i: os.stat(f"vo/{i}.mp3") for i in todo}  # read just before transcription
    done, failed = transcribe_many(todo, model)
    for i in todo:
        if i in failed:
            print(f"{i}: FAILED {failed[i]}", file=sys.stderr); code = 1; continue
        words[i] = done[i]
        src[i] = {"mtime_ns": stats[i].st_mtime_ns, "size": stats[i].st_size}
        print(f"{i}: {len(words[i])} words")
    if have is None:
        have = {f[:-4] for f in os.listdir("vo") if f.endswith(".mp3") and not f.startswith(".")}
    write_json(WORDS, {k: words[k] for k in sorted(words) if k in have}, indent=1)
    write_json(SRC, {k: src[k] for k in sorted(src) if k in have}, indent=1)
    return code

sys.exit(main(sys.argv[1:]))
