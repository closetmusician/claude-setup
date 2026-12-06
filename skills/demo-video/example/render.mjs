// Saves one screenshot of stage.html per frame. Run it from the video's build/ folder. Install once there: npm i playwright-core
//   node render.mjs test <seconds> ...          still frames in test/
//   node render.mjs gen                         only writes timeline.js (run it after you edit timeline.json by hand)
//   node render.mjs meta                        prints "<FPS> <END>" and takes no screenshot
//   node render.mjs full [from] [to] [outdir]   frames <from> to <to>-1 in outdir (default frames/); vd render runs several ranges in parallel
// First it writes timeline.js from timeline.json (the player reads window.TIMELINE, which also works under file://).
// The length comes from window.END in captions.js (written by build_audio.py), the frame rate from fps in timeline.json.
// Encode afterwards, for example:
//   ffmpeg -framerate <FPS> -i frames/%05d.jpg -i mix.wav -c:v libx264 -crf 18 -preset slow -pix_fmt yuv420p -c:a aac -b:a 192k -shortest -movflags +faststart out.mp4
import fs from 'fs'; import path from 'path'; import {createRequire} from 'module';
const [,,mode,...rest]=process.argv;
let tl; try{ tl=JSON.parse(fs.readFileSync('timeline.json','utf8')); }catch(e){ throw new Error(`cannot read ${path.resolve('timeline.json')}: ${e.message}`); }
for(const k of ['fps','theme','logoHtml','cardsHtml','CARDS','REVEALS','DEMO_IN','DEMO_OUT','SEGS','CALLOUTS','STEPS']) if(tl[k]===undefined) throw new Error(`${path.resolve('timeline.json')}: missing "${k}"`);
const js='window.TIMELINE='+JSON.stringify(tl)+';\n';
if(!fs.existsSync('timeline.js')||fs.readFileSync('timeline.js','utf8')!==js){ const tmp=`timeline.js.${process.pid}.tmp`; fs.writeFileSync(tmp,js); fs.renameSync(tmp,'timeline.js'); }
if(mode==='gen') process.exit(0);
let chromium; try{ ({chromium}=createRequire(path.resolve('package.json'))('playwright-core')); }catch(e){ throw new Error('run npm i playwright-core in build/'); }
const b=await chromium.launch({channel:'chrome'});
const p=await b.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});
p.on('pageerror',e=>{ throw e; });
await p.goto('file://'+path.resolve('stage.html')); await p.evaluate(()=>document.fonts.ready);
const {FPS,END}=await p.evaluate(()=>({FPS,END:window.END}));
if(!END) throw new Error('window.END missing: run build_audio.py first');
if(mode==='meta'){ console.log(FPS,END); }
else if(mode==='test'){ fs.mkdirSync('test',{recursive:true});
  for(const t of rest){ await p.evaluate(t=>render(t),+t); await p.screenshot({path:`test/t${t}.png`}); } }
else { const out=rest[2]||'frames'; fs.mkdirSync(out,{recursive:true}); const N=Math.round(END*FPS); const s=+(rest[0]||0), e=+(rest[1]||N);
  if(!rest.length) console.log(`${N} frames at ${FPS} fps`);
  for(let f=s;f<e;f++){ await p.evaluate(t=>render(t),f/FPS); await p.screenshot({path:`${out}/${String(f).padStart(5,'0')}.jpg`,type:'jpeg',quality:92}); } }
await b.close();
