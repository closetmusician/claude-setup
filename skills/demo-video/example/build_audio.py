# Builds vo-track.wav, mix.wav (voice + ducked music) and captions.js from ../vo-lines.json.
# Each line in vo-lines.json has "id", "text" and "at" (start time in seconds). Lines without "at" are skipped.
# Environment:
#   MUSIC  path to the music track (optional, no music if unset)
#   END    video length in seconds (default: end of the last line + TAIL)
#   TAIL   seconds after the last line (default 4)
#   MUSIC_VOL  music level before ducking (default 0.16, set it by ear on a test mix)
import math, json, re, subprocess, os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
V = "../vo"
lines = [l for l in json.load(open("../vo-lines.json")) if "at" in l]
lines.sort(key=lambda l: l["at"])

def dur(f): return float(subprocess.run(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",f],capture_output=True,text=True).stdout)

d = {l["id"]: dur(f"{V}/{l['id']}.mp3") for l in lines}
for a, b in zip(lines, lines[1:]):
    if a["at"] + d[a["id"]] > b["at"]: print(f"warning: {a['id']} overlaps {b['id']} by {a['at']+d[a['id']]-b['at']:.2f}s")
END = float(os.environ.get("END") or round(max(l["at"] + d[l["id"]] for l in lines) + float(os.environ.get("TAIL", 4)), 2))
VOL = float(os.environ.get("MUSIC_VOL", 0.16))

def chunks(s, maxc=80):
    out=[]
    for sen in re.split(r'(?<=[.:?!])\s+', s.strip()):
        stack=[sen]
        while stack:
            c=stack.pop(0)
            if len(c)<=maxc: out.append(c); continue
            mid=len(c)//2; cut=-1
            for sep in [", ", " and ", " so ", " "]:
                idx=[m.start() for m in re.finditer(re.escape(sep), c)]
                if idx:
                    best=min(idx,key=lambda i:abs(i-mid))
                    if abs(best-mid)<len(c)*0.3: cut=best+len(sep.rstrip()) if sep==", " else best; break
            if cut<0: cut=c.rfind(" ",0,mid)
            stack[0:0]=[c[:cut].strip().rstrip(","), c[cut:].strip()]
    return out

caps=[]
for l in lines:
    t=l["at"]; a,b=t+0.05,t+d[l["id"]]-0.25
    cs=chunks(l["text"]); w=[len(c)+8 for c in cs]; tot=sum(w); x=a
    for c,wi in zip(cs,w):
        y=x+(b-a)*wi/tot; caps.append([round(x,2),round(y,2),c]); x=y
# keep each caption up until the next one if the gap is short
for i in range(len(caps)-1):
    if caps[i+1][0]-caps[i][1]<0.6: caps[i][1]=caps[i+1][0]
# render.mjs and stage.html read END from here, so the length is set in one place
open("captions.js","w").write(f"window.END={END};\nwindow.CAPS="+json.dumps(caps,ensure_ascii=False)+";")

args=["ffmpeg","-v","error","-y"]; f=[]
for i,l in enumerate(lines):
    args+=["-i",f"{V}/{l['id']}.mp3"]; f.append(f"[{i}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={int(l['at']*1000)}:all=1[a{i}]")
f.append("".join(f"[a{i}]" for i in range(len(lines)))+f"amix=inputs={len(lines)}:normalize=0,apad=whole_dur={END},atrim=0:{END}[o]")
subprocess.run(args+["-filter_complex",";".join(f),"-map","[o]","-c:a","pcm_s16le","vo-track.wav"],check=True)

LOUD="loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000"
MUS=os.environ.get("MUSIC")
if not MUS:
    subprocess.run(["ffmpeg","-v","error","-y","-i","vo-track.wav","-af",LOUD,"-c:a","pcm_s16le","mix.wav"],check=True)
else:
    # Fit the track to END. If it is too short, loop it with a crossfade: each pass skips the
    # first LOOP_SKIP seconds (the intro) and joins over XFADE seconds. Move LOOP_SKIP to a quiet bar by ear.
    M=dur(MUS); XF=float(os.environ.get("XFADE",5)); SKIP=float(os.environ.get("LOOP_SKIP",min(10,M/4)))
    if M<END+1 and M-SKIP-XF<=0: raise SystemExit(f"music loop makes no progress: M={M:.2f} LOOP_SKIP={SKIP} XFADE={XF}; need M - LOOP_SKIP - XFADE > 0")
    if M>=END+1:
        src=["-i",MUS]; fc="[0:a]aresample=48000[ml]"
    else:
        step=M-SKIP-XF
        n=1+math.ceil((END+1-M)/step)
        if n>200: raise SystemExit(f"music loop needs {n} passes for END={END}; give a longer track or a smaller LOOP_SKIP/XFADE")
        src=[]; parts=[]
        for i in range(n):
            src+=["-i",MUS]
            parts.append(f"[{i}:a]atrim={0 if i==0 else SKIP}:{M},asetpts=PTS-STARTPTS,aresample=48000[p{i}]")
        chain="[p0]"
        for i in range(1,n):
            out=f"[x{i}]" if i<n-1 else "[ml]"
            parts.append(f"{chain}[p{i}]acrossfade=d={XF}:c1=qsin:c2=qsin{out}"); chain=out
        fc=";".join(parts)
    subprocess.run(["ffmpeg","-v","error","-y",*src,"-filter_complex",fc,"-map","[ml]","-c:a","pcm_s16le","music-long.wav"],check=True)
    subprocess.run(["ffmpeg","-v","error","-y","-i","vo-track.wav","-i","music-long.wav","-filter_complex",
      f"[1:a]atrim=0:{END},afade=t=in:d=1.5,afade=t=out:st={max(0,END-4)}:d=4,volume={VOL}[m];"
      "[0:a]asplit[v][sc];[m][sc]sidechaincompress=threshold=0.02:ratio=3:attack=250:release=1000:makeup=1[md];"
      f"[v][md]amix=inputs=2:normalize=0,{LOUD}[o]","-map","[o]","-c:a","pcm_s16le","mix.wav"],check=True)
print(f"END={END}s, {len(lines)} lines, {len(caps)} captions")
for c in caps[:6]: print(c)
