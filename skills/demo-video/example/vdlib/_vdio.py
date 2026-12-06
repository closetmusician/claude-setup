# ABOUTME: Shared file helpers for the vd commands: atomic JSON write and file SHA-256.
# ABOUTME: Files that start with an underscore are helpers; vd does not list them as commands.
# ABOUTME: Used by voice.py, words.py and time.py. Python standard library only.
# ABOUTME: Keeps one copy of the write rule: temp file in the same folder, then os.replace.
import hashlib, json, os

def write_json(path, data, indent=None, per_line=False):
    # Purpose: replace a JSON file in one step so a crash never leaves half a file.
    # Usage: write_json("vo/words.json", data). Keys keep the order of the dict; per_line=True writes a list one item per line.
    # Gotchas: the temp file sits next to the target; a failed write leaves the old file.
    tmp = f"{path}.tmp{os.getpid()}"
    with open(tmp, "w") as f:
        if per_line:  # a list written one item per line, like vo-lines.json
            f.write("[\n " + ",\n ".join(json.dumps(x, ensure_ascii=False) for x in data) + "\n]")
        else:
            json.dump(data, f, indent=indent, ensure_ascii=False)
        f.write("\n")
    os.replace(tmp, path)

def read_json(path, default):
    # Purpose: read a JSON file, or return default when it is absent.
    # Usage: read_json("vo/.hashes.json", {}).
    # Gotchas: a file that exists but is not valid JSON raises; it never counts as empty.
    return json.load(open(path)) if os.path.exists(path) else default

def sha256_file(path):
    # Purpose: return the SHA-256 hex digest of a file's bytes.
    # Usage: sha256_file("vo/o1.mp3").
    # Gotchas: reads the whole file; MP3 lines are small.
    return hashlib.sha256(open(path, "rb").read()).hexdigest()
