# Lists the ElevenLabs voices on the account: python3 voices.py
# Reads the key from $ELEVENLABS_API_KEY, else from Keychain, so the key never appears in the shell or in `ps`.
# Then make the same sample line in a few voices, for example:
#   VOICE=<id> OUT=samples/<name> python3 tts.py o1
import json, os, subprocess, urllib.request
# Read only the named line from ~/.claude/.env. Never `source` that file: a bad line runs as a command and prints its value.
envfile = os.path.expanduser("~/.claude/.env")
envkey = next((l.split("=", 1)[1].strip().strip("'\"") for l in open(envfile) if l.startswith("ELEVENLABS_API_KEY=")), None) if os.path.exists(envfile) else None
key = os.environ.get("ELEVENLABS_API_KEY") or envkey or subprocess.run(["security", "find-generic-password", "-s", "elevenlabs-api", "-w"], capture_output=True, text=True, check=True).stdout.strip()
r = urllib.request.Request("https://api.elevenlabs.io/v1/voices", headers={"xi-api-key": key})
for v in json.load(urllib.request.urlopen(r))["voices"]:
    l = v.get("labels") or {}
    print(f'{v["voice_id"]}  {v["name"]:<28} {l.get("gender","")}, {l.get("accent","")}, {l.get("age","")}, {l.get("description") or l.get("descriptive","")}')
