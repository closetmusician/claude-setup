# ABOUTME: vd voice <ids|all> [--dry-run]: makes vo/<id>.mp3 with ElevenLabs and skips lines that did not change.
# ABOUTME: Reuses tts.py (key loader, settings, API call). Env: VOICE (required for a real run), SAY, SPEED.
# ABOUTME: vo/.hashes.json holds, per id, the line hash (text, VOICE, SAY, SPEED, model) and the MP3 SHA-256 this command wrote.
# ABOUTME: A line is skipped only when the hash matches and the MP3 bytes still match. First run remakes every line.
# ABOUTME: --dry-run prints what it would make and why. It loads no key and makes no call or write.
import hashlib, json, os, sys
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from _vdio import read_json, sha256_file, write_json
import tts

HASHES = "vo/.hashes.json"

def line_hash(text, voice, say, speed):
    # Purpose: hash one line's text and every setting that changes its audio.
    # Usage: line_hash(text, voice, say, speed) -> hex string.
    # Gotchas: the tuple is JSON-encoded, so no joined-string clashes.
    return hashlib.sha256(json.dumps([text, voice, say, speed, tts.MODEL]).encode()).hexdigest()

def reason(rec, h, mp3):
    # Purpose: say why a line needs a new MP3, or None when it can be reused.
    # Usage: reason(record, hash, "vo/o1.mp3").
    # Gotchas: a record without the MP3 digest counts as "no record"; file existence alone proves nothing.
    if not isinstance(rec, dict) or not rec.get("mp3"): return "no record"
    if rec.get("hash") != h: return "text/settings changed"
    if not os.path.exists(mp3) or sha256_file(mp3) != rec["mp3"]: return "mp3 changed"
    return None

def main(argv):
    # Purpose: pick the lines, find which need audio, then make them (or print them in dry-run).
    # Usage: main(sys.argv[1:]); returns the exit code.
    # Gotchas: a failed line keeps its old MP3 and old record; hashes are written once, also after a failure.
    dry = "--dry-run" in argv
    ids = [a for a in argv if a != "--dry-run"]
    if not ids: ids = ["all"]
    if any(a.startswith("-") for a in ids):
        print("usage: vd voice <id ...|all> [--dry-run]", file=sys.stderr); return 2
    lines = json.load(open("vo-lines.json"))
    byid = {l["id"]: l for l in lines}
    if "all" in ids:
        if len(ids) > 1: print("vd voice: use 'all' alone", file=sys.stderr); return 2
        picked = [l["id"] for l in lines]
    else:
        bad = [i for i in ids if i not in byid]
        if bad: print("vd voice: unknown id " + ", ".join(bad), file=sys.stderr); return 2
        picked = list(dict.fromkeys(ids))
    voice, say, speed = tts.settings()
    if not voice and not dry: print("Set VOICE to the ElevenLabs voice ID", file=sys.stderr); return 2
    if not voice: print("note: VOICE is not set; a real run needs it", file=sys.stderr)
    hashes = read_json(HASHES, {})
    todo = []
    for i in picked:
        h = line_hash(byid[i]["text"], voice or "", say, speed)
        why = reason(hashes.get(i), h, f"vo/{i}.mp3")
        print(f"{i}: {'skip (unchanged)' if why is None else ('would make' if dry else 'make') + ' - ' + why}")
        if why: todo.append((i, h))
    if dry or not todo: return 0
    key = tts.load_key()
    os.makedirs("vo", exist_ok=True)
    code = 0
    try:
        for i, h in todo:
            try:
                data = tts.make_mp3(tts.spoken_text(byid[i]["text"], say), voice, speed, key)
            except Exception as e:
                print(f"{i}: FAILED {type(e).__name__}", file=sys.stderr); code = 1; continue
            tmp = f"vo/.{i}.mp3.tmp"
            open(tmp, "wb").write(data); os.replace(tmp, f"vo/{i}.mp3")
            hashes[i] = {"hash": h, "mp3": sha256_file(f"vo/{i}.mp3")}
            print(i, "ok")
    finally:
        current = {l["id"] for l in lines}
        write_json(HASHES, {k: v for k, v in hashes.items() if k in current}, indent=1)
    return code

sys.exit(main(sys.argv[1:]))
