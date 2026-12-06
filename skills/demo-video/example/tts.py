# Makes one MP3 per voice line: python3 tts.py o1 o2 ...  (run from the folder with vo-lines.json)
# Reads the ElevenLabs key from $ELEVENLABS_API_KEY, else from Keychain, so the key never appears in the shell or in `ps`.
# VOICE (required): ElevenLabs voice ID the PM chose.
# SAY (optional): written=spoken pairs split by ";", for example "Acme.ai=Acme AI;SEC=S E C".
# SPEED (optional, default 1.0): try 1.05 to 1.1 if the video runs long, and let the PM judge.
# Keep the same VOICE, SAY and SPEED for every line of one video, so a retake sounds like the rest.
# vdlib/voice.py imports load_key, spoken_text and make_mp3 from this file; importing it loads no key.
import json, os, subprocess, sys, urllib.request
MODEL = "eleven_multilingual_v2"

def settings():
    # Purpose: read VOICE, SAY and SPEED from the environment. Usage: voice, say, speed = settings().
    # Gotchas: VOICE may be empty; the caller decides whether that is fatal.
    say = [p.split("=", 1) for p in os.environ.get("SAY", "").split(";") if "=" in p]
    return os.environ.get("VOICE"), say, float(os.environ.get("SPEED", 1.0))

def load_key():
    # Purpose: return the ElevenLabs key. Usage: key = load_key() only when a real call is needed.
    # Gotchas: reads only the named line from ~/.claude/.env. Never `source` that file: a bad line runs as a command and prints its value.
    envfile = os.path.expanduser("~/.claude/.env")
    envkey = next((l.split("=", 1)[1].strip().strip("'\"") for l in open(envfile) if l.startswith("ELEVENLABS_API_KEY=")), None) if os.path.exists(envfile) else None
    return os.environ.get("ELEVENLABS_API_KEY") or envkey or subprocess.run(["security", "find-generic-password", "-s", "elevenlabs-api", "-w"], capture_output=True, text=True, check=True).stdout.strip()

def spoken_text(text, say):
    # Purpose: apply the SAY pronunciation pairs to one line. Usage: spoken_text(text, say).
    # Gotchas: pairs apply in order, as plain string replacement.
    for a, b in say: text = text.replace(a, b)
    return text

def make_mp3(text, voice, speed, key):
    # Purpose: call ElevenLabs once and return the MP3 bytes. Usage: make_mp3(spoken, voice, speed, key).
    # Gotchas: spends API credit; pass text already run through spoken_text.
    body = json.dumps({"text": text, "model_id": MODEL,
        "voice_settings": {"stability": 0.5, "similarity_boost": 0.75, "style": 0, "use_speaker_boost": True, "speed": speed}}).encode()
    r = urllib.request.Request(f"https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_128", body,
        {"xi-api-key": key, "Content-Type": "application/json"})
    return urllib.request.urlopen(r).read()

if __name__ == "__main__":
    voice, say, speed = settings()
    voice or sys.exit("Set VOICE to the ElevenLabs voice ID")
    key = load_key()
    out = os.environ.get("OUT", "vo")
    os.makedirs(out, exist_ok=True)
    lines = {l["id"]: l["text"] for l in json.load(open("vo-lines.json"))}
    for i in sys.argv[1:]:
        open(f"{out}/{i}.mp3", "wb").write(make_mp3(spoken_text(lines[i], say), voice, speed, key)); print(i, "ok")
