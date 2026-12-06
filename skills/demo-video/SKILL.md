---
name: demo-video
description: Use when a PM or anyone else wants a short product demo, launch or board video made from screen recordings (or recorded by Claude driving the web app in Chrome), with voice-over, subtitles, title cards and music, and has no video editor or editing skills. Also use when they share a reference video and ask for "a video like this".
---

# Product demo video

## Core idea

The video is a web page that changes with time. A script opens the page in Chrome, saves one screenshot for each frame, and ffmpeg joins the frames with the audio. Each card, caption, zoom and cut is a number in a text file, so a timing change is a one-line edit and a new render.

The human supplies the story, the recordings and the judgement. Claude does the script, voice, cuts, layout, timing and encode. The video gets good in the review loop, not in the first draft. Expect several drafts.

A complete worked example is in `example/`. It is a board video for one product, Warren.ai. Use it only for the mechanics: the render loop, the camera, the cards and the captions. Its product, story, wording, voice, times and numbers belong to that video. Do not take any of them into a new video, and do not assume the new video is about the same product, audience or flow. Copy the example, then replace all of its content.

## Who does the work

The session (Opus) keeps the decisions and the checks. The `vd` commands (section 5a) do the repeated work with no model. Name the model in every dispatch.

| Step | Who |
|---|---|
| Interview, brief, voice lines, claim check | Opus (the session) |
| Feature check on a new site | Opus, once per site. The results go into the site file (section 4a). |
| Shot list and takes | Sonnet |
| Voice, timing, plates, render, checks | `vd` commands, no model |
| Fix the faults that `vd check` finds | Haiku for exact fixes, Sonnet for new cuts |
| Look at stills before the PM sees a draft | Opus, reading only the `vd notes` and `vd check` sheets |

Any shot near a one-way door (publish, send, sign, notify, delete, anything that emails people) goes to an Opus worker or to the session. A wrong click reaches real people.

The session reads the stills itself before the PM sees a draft. It never relies only on a worker's report.

Rules for every worker brief:
- Name the model.
- List the files to read.
- State the hard rules: one-way doors, never fake a feature, never edit approved voice words, never print the key.
- State the proof the worker must return, for example still paths and frame counts.
- Set a word limit for the report.

Run independent workers in parallel, for example voice takes while recording.

A worker that fails twice on the same step goes up one tier. Do not retry the same tier a third time.

## 1. Get the inputs

The PM must give you the inputs below. Check what they already gave you. For each input that is missing, ask for it. Do not fill a gap from the example, from earlier videos or from the project folder.

Ask one question at a time, always with AskUserQuestion. Give two to four suggested answers. For an open question, such as what the product does, draft the suggestions from what the PM said and from any doc they point to. Put the best guess first. The PM can type their own answer under "Other", so do not add an "Other" option. Start work on the parts you already have.

| Input | Why it matters | Suggested answers |
|---|---|---|
| What the video shows | The subject. Ask for the product or feature name and what it does. | Draft two to four one-line descriptions from what you know. They are suggestions for the PM to pick or correct, not facts. |
| Audience and length | Sets tone, length and how much to claim | Board or leadership, customers, sales, internal team. Then: under 30 seconds, 1 to 2 minutes, 2 to 3 minutes. |
| The story or script | The order of the scenes. Claude can turn notes into voice lines. | I will send a script or doc, I have a list of steps, nothing yet (then ask for the story in a few sentences) |
| How firm the claims are | Avoids promises | It works today, it is a prototype ("We're building"), it is a plan ("We're planning") |
| Screen recordings | The product footage | I will record the clips (see the tips below). Claude records them in Chrome (step 4a, web apps only). |
| Brand | Colours, font, logo | Diligent (default), a product brand, another brand. See [Brand](#brand). |
| Music | Mood | See [Music](#music) |
| Voice | How the voice says the product name, and which voice | Offer the name as written and one spoken form. Make samples in a few voices (section 2). |

When you have the first four, write a brief of five lines or fewer: the audience and length, the one message, the scenes in order, and what is live and what is planned. Get a yes from the PM before you write voice lines.

### Recording tips to give the PM

- Record each step as a separate clip with macOS Cmd+Shift+5. Do not talk.
- Use the real product, with realistic data and names that you are allowed to show.
- Move the mouse slowly, and pause before and after each click.
- Make the important clicks visible, because the voice can refer to them.
- Close pop-ups and side panels before you record.
- Record more than you need. Waits and typing are cut or sped up later.
- Use the same window size for clips that must join as one shot.

### Brand

Most videos are for Diligent, so Diligent branding is the default. Ask the PM which brand to use:

- **Diligent (default).** Use the values below. Before the first draft, look in Glean for newer guidance. Search for "Diligent brand guidelines", the Marketing skill "diligent-brand-guidelines", and the current "DIL_PPT_Template_Standard" PowerPoint template. If the newer guidance differs, use it and tell the PM.
- **A product brand**, for example a launch one-pager from Marketing. Ask the PM for the file, and ask what to take from it. Often that is only the colours and the font. Keep the Diligent logo in the corner unless the PM says otherwise.
- **A different brand**, for example a customer or partner. Ask for the logo SVG, the colours and the font. Do not guess them.

Diligent defaults, from the Marketing brand skill and the 2026 PowerPoint template (checked 4 Dec 2026):

| Use | Value |
|---|---|
| Accent, highlights, number circles | Diligent Red `#EE312E` |
| Red scale | Red 2 `#D3222A`, Red 3 `#AF292E`, Red 4 `#921A1D`, Red 5 `#5F091D` |
| Dark text, dark cards and bands | Gray 5 `#282E37` |
| Light surfaces | Gray 1 `#F3F3F3` |
| Dividers, quiet text | Gray 2 `#DADADA`, Gray 3 `#A0A2A5` |
| Font | Avenir Next LT Pro, with Demi for headings. macOS has Avenir Next built in. Fall back to Avenir, Proxima Nova, then Arial. |
| Logo | The themable inline SVG in `logoHtml` of `example/timeline.json`. The red paths of the "D" keep their colours. The wordmark is Gray 5 on light surfaces and Gray 1 on dark ones. Do not redraw, recolour, crop or stretch it. |

Other fonts appear in Glean, but they are not the current brand for video. Atlas, the product design system, uses Source Sans Pro for product screens. An older Academy style guide names Plus Jakarta Sans.

Brand rules for the video:
- Use red only for accents. Body text is Gray 5 on light backgrounds and white on dark ones.
- Do not use em dashes in any text on screen.
- The `theme` values (CSS variables) in `example/timeline.json` are placeholders. Change them to the brand values.

### Music

Look for music on Pixabay Music (pixabay.com/music). Its licence lets you use a track in commercial work for free, without credit.

- Search with words such as "corporate ambient", "calm technology", "inspiring background" or "minimal piano".
- Choose a track with no vocals and no strong beat. Under a voice, a steady and calm track is best.
- Claude cannot download from Pixabay. Ask the PM to download a few tracks and send them. Claude then checks the length and loudness of each, and makes a short test mix with the voice.
- `build_audio.py` reads the length of the track. If the track is longer than the video, it trims it and fades it out. If it is shorter, it loops it with a crossfade. Each loop skips the first `LOOP_SKIP` seconds, so that the intro does not play again. Listen to the join, and move `LOOP_SKIP` to a quiet bar if you hear it.
- The PM sets the music level by ear on the test mix, because Claude cannot listen. The voice must be clear, and the music must be barely noticeable under it. Duck the music under the voice with a sidechain compressor, as `build_audio.py` does.
- Before you publish outside Diligent, for example on YouTube, read the licence note on the track page. Some tracks are registered with Content ID.

## 2. Check the tools

Install only what is missing. Tell the PM what each tool is for in one line.

- `ffmpeg` (`brew install ffmpeg`) cuts, crops and speeds up the clips, mixes the audio and encodes the MP4. Some builds have no `drawtext` filter, which is one more reason to put all text in HTML.
- `whisper-cpp` (`brew install whisper-cpp`) gives a start time for each word of the voice. It needs a model file. `ggml-base.en.bin` from huggingface.co/ggerganov/whisper.cpp is enough.
- Node and `playwright-core` drive the system Chrome (`channel:'chrome'`). Run `npm i playwright-core` once in the `build/` folder, next to `render.mjs`.
- Python 3 needs only its standard library.
- ElevenLabs:
  - The PM needs a paid plan. The free plan does not allow commercial use.
  - Make the same sample lines in a few voices, and let the PM choose. `python3 voices.py` lists the voices on the account. `VOICE=<id> OUT=samples/<name> python3 tts.py <line id>` makes a sample. Do not reuse the voice of the example or of an earlier video without asking.
  - Use `example/tts.py` for all lines. It sends the same model, voice and settings each time, so a new take of one line sounds like the others.
  - If the ElevenLabs MCP is connected, you can use it to browse voices. The script is still better for the final lines, because its settings stay the same.
- Keep the API key in Keychain. Never print it, never write it to a file and never ask for it in chat. A secret prompt in the app does not work here, because it passes the key only to app tools. The PM runs this once in their own Terminal:
  ```
  security add-generic-password -s elevenlabs-api -a "$USER" -w
  ```
  `tts.py` then reads the key from Keychain itself:
  ```
  VOICE=<voice id> SAY="<written name>=<spoken name>" SPEED=1.0 python3 tts.py <line ids>
  ```

## 3. Write the voice lines first

- Write the lines from the brief and the PM's script, not from the example.
- Check each feature a line claims on the real site before you write the line. Open the site, try the feature, and record the result in the site file under `found` or `notFound` (section 4a). Never write a voice line for a feature in `notFound`. Three approved lines once named features the demo site did not have (drag a meeting to a new date, copy a meeting, jump to the next signature). The voice was made twice and the video ran short.
- Put one line per idea in `vo-lines.json`, with an `id`, the `text` and `at`, the start time in seconds. One line usually covers one screen or one card. Do not set `at` by hand. Give the first line its `at`, then run `vd time`. Each later line starts after the previous one ends, plus a gap (`--gap`, default 0.35 s). A line with `"pin": true` keeps its `at`.
- Write for the ear. Use short sentences. Talk to the viewer, for example "Imagine you're the head of finance at a large company."
- Say plans as plans: "We're planning...". Do not promise dates.
- Spell the product name as the voice must say it. `tts.py` replaces it in the text that goes to the API, so the captions keep the written form.
- `vd voice <ids|all>` makes the MP3s with `tts.py`. It skips a line whose text and voice settings did not change. `vd voice --dry-run` shows what it would make. `vd words` runs whisper on each MP3 and saves the word times to `vo/words.json`. Whisper times accurate to about 0.3 s are enough for reveals. The same check by hand, for one line:
  ```
  ffmpeg -v error -y -i vo/<id>.mp3 -ar 16000 -ac 1 /tmp/<id>.wav
  whisper-cli -m <model file> -f /tmp/<id>.wav -ml 1 -np
  ```
  Run it after each new line. It catches wrong words.
- Try a slightly faster voice speed if the video runs long, and let the PM judge whether it still sounds natural.
- The voice lines set the length of the video. `build_audio.py` ends the video four seconds after the last line, or at `END` if you set it. For a short video, set `END` yourself. If it is longer than the target, cut words before you speed anything up.

## 4. Cut the recordings into plates

A plate is one cut clip for one scene, saved as numbered JPEGs (or one PNG for a still).

- Make a contact sheet of each clip first, so that you can see the whole clip in one image:
  ```
  ffmpeg -i clip.mov -vf "fps=2,scale=480:-1,tile=4x3" -frames:v 1 sheet.png
  ```
- Use `trim` to cut, `setpts` to speed up, `tpad=stop_mode=clone` to hold a frame while the voice finishes, and `concat` to join the parts. Make each plate as long as the voice lines that play over it.
- Use one shared crop string for all clips of the same window. A crop that differs by a few pixels shows as a jump.
- Cut before anything the PM must not show, for example an overlay or a text selection, and start the next part after it.
- Export plates at the frame rate of the render. `stage.html` reads them as `plates/<dir>/00001.jpg`, `00002.jpg` and so on, numbered from 1:
  ```
  mkdir -p plates/A && ffmpeg -i clip.mov -vf "crop=<w>:<h>:<x>:<y>,trim=<start>:<end>,setpts=PTS-STARTPTS,fps=30" -q:v 2 plates/A/%05d.jpg
  ```
- Do not count the frames or set `n` by hand. Write the recipe for each plate under `CUTS` in `timeline.json` (clip, start, end, speed, blur boxes). Then run `vd plates`. It cuts the plates and writes the frame count `n` into every SEG that uses the plate. `vd plates --count` only recounts. A wrong `n` shows a grey frame at a cut.

## 4a. Optional: record the clips for the PM

Use this step only when the PM picks it in section 1. It replaces the manual recording for products that run in a web browser. Desktop and phone apps still need manual recording.

`example/record.mjs` opens the system Chrome with Playwright. It follows a shot list, `shots.json`, and saves one video for each shot. `example/shots.json` shows the format only. Write a new shot list for each video.

1. **Ask the PM for access.** Get the start URL, an account with demo data, and the names you may show. Prefer a demo or dev environment over production.
2. **Sign in once.** The PM runs `node record.mjs login <url>` in their own Terminal, signs in, and presses Enter. Never ask for a password. The sign-in is kept in `~/.config/demo-video/auth.json` (or the path in `DEMO_AUTH`). Only the PM's Mac user account can read it. It is reused for every video and site. Do not delete it, and do not ask the PM to sign in again unless a shot lands on a sign-in page. The recorder saves the session again after each shot, which keeps it fresh. The site still ends sessions on its own schedule; then the PM runs `login` once more. A new login adds to the file and keeps the other sites.
3. **Write the shot list.** Make one shot for each voice line that shows the product. Steps are `goto`, `click`, `hover`, `type`, `key`, `scroll`, `drag`, `drop`, `upload`, `close`, `wait` (for an element) and `pause`. Find the selectors by looking at the page with the browse skill or Playwright. Add a `pause` where the voice needs time.
   - **Pick one of many.** Test ids often repeat. Add `"nth": 2` (counted from 0) or `"has": "<text>"` to a step. Any Playwright selector works, for example `.row:has-text('Sandbox') [role=switch]`.
   - **Wait for content.** Add `"until": "<selector>"` to any step. The recorder waits for the network to go quiet (5 s at most), then for that element. This avoids grey loading bars in the clip.
   - **Click safety.** Before each click, the recorder checks that the target is really under the pointer, and retries for about 2 s while panels slide in. A covered target stops the shot with an error.
   - **Selectors by name.** A step can write `"sel": "@name"` (also in `to` and `until`). The recorder reads the name from the site file (next item). An unknown name stops the run before any recording.
   - **type.** It clicks the field, selects the old text and types. `"keep": true` types after the old text. With no `sel` it types at the caret, for example after a `click` and `{"do": "key", "key": "End"}`.
   - **scroll.** It scrolls `dy` pixels in 12 small wheel steps, which looks like a hand on a mouse wheel. Not yet used in a real shot (Dec 2026).
   - **drag.** Mouse down on `sel`, 25 small moves, mouse up on the `to` selector (or `dx`/`dy`). Drag libraries ignore one big jump. Not fully proven (Dec 2026): in its one test the app started a drag, but on the wrong row, and nothing moved. Check the result in a still.
   - **drop.** Draws a small file chip that follows the pointer from the right edge onto `sel`, then sends dragenter, dragover and drop events that hold a real `File` built from `file` (the path). Use it when the app has a drop zone. Proven (Dec 2026) on a book-builder tab row: the app opened its Upload panel with the file queued, and the take then clicked Upload. Give the File its real MIME type (the recorder does), or the app may reject it.
   - **upload.** `sel` is the control that opens the file chooser, or a file input. `file` is the path. The recorder never opens a real file dialog.
   - **New tabs.** When the app opens a tab (for example Word for the web), the next steps drive that tab. Its video is `rec/<id>.p2.webm`. The `.json` log has a `newpage` entry with the time. `close` closes the tab and goes back to the one before.
   - **Shared demo sites.** Change only objects you created, and log each one. Some apps save a draft on their own (one approval form did after its document upload). Check the list after each take, and delete or log what appeared.
4. **Keep what you learn in a site file.** Save one file for each site at `sites/<host>.json`. The host is lower case with no port. A shot can name another file with `"site"`. `example/sites/example.json` shows the format. Keys:
   - `selectors`: names for selectors, used as `@name`.
   - `pages`: useful URLs.
   - `found`: features you tried and found. `notFound`: features the site does not have. Check these before you write a voice line (section 3).
   - `oneWayDoors`: controls the recorder must never press. See the click guard below.
5. **Rename words, if the PM asks.** `rename` changes words in the live page as soon as they appear, for example an old product name. It also changes placeholders and tooltips. Matching ignores case. Use it for names and labels only. Do not use it to show a feature the product does not have. Every screen still goes to the PM for the claim check in section 6.
6. **Record.** Run `node record.mjs` for all shots, or `node record.mjs s1 s3` for some. Each shot gives `rec/<id>.webm` and `rec/<id>.json`. The JSON holds the start time of each step, which tells you where to cut.
   - **Window mode.** Chrome runs headless by default, so nothing shows on the PM's screen. Use headless for almost every video.
   - **Shadow DOM.** Some apps draw their screens inside a shadow DOM. The recorder handles this: `rename` and the click check both reach inside shadow roots.
   - **Page open.** `goto` waits for the page `load` event, up to 90 s. Add `until` to wait for the real content, because some apps keep polling the network.
   - **Fallback: parked.** Use it only when the app refuses headless Chrome. The signs are a 403 from the app's host, or an app panel that says "could not be loaded" in a headless probe but loads in a normal browser. Set `"window": "parked"` in `shots.json`, or run `DEMO_WINDOW=parked node record.mjs`. The recorder then opens a normal Chrome window and moves it past the bottom-right corner of the screen. About 1 pixel stays visible, and the page still records at full size.
   - `"window": "visible"` shows the window on screen. Use it only to debug a shot with the PM watching.
7. **Check the clips.** Make a contact sheet of each clip (section 4) and look at it. Check for the pointer, the click rings, the renamed words, a pop-up, or a loading screen. Show the sheets to the PM before you cut plates.
8. **Cut plates as usual.** Section 4 works on the `.webm` files without change. Speed up the waits for AI answers. Do not cut them out, because the viewer must see that the answer takes time.

### The click guard

The recorder checks every press before it happens. A press is a click, a drag start, a drop or an Enter that submits a form. The guard reads the text of the nearest button, link or label, the aria label, the title and the image alt text. It also checks the text as it was before any `rename`, so a rename cannot hide a word.

- The built-in deny list is: publish, notify, send, remind, sign, docusign, delete. Matching ignores case and matches part of a word.
- A site file adds more in `oneWayDoors`. A text entry blocks any control whose text contains it. An entry `"@name"` blocks a selector from `selectors`.
- A blocked press stops the shot with `REFUSED` and the text that matched. The step log keeps the result.
- To allow one press, add `"allow": "<exact button text>"` to that step. For a selector entry, use `"allow": "@name"`. Allow a press only when the PM agreed and the action cannot reach real people.
- A control with no text passes, unless a site file names it by selector. Add such a control to `oneWayDoors` by selector.

### Run a script before a shot

A shot can have `"before": "reset/<name>.mjs"`. The recorder runs `node reset/<name>.mjs` in the video folder after the app is ready and before the video opens. The reset is not in the clip. The script gets `DEMO_BASE_URL` (empty for a remote site) and `DEMO_SHOT_ID`. A non-zero exit, or 60 s with no end, stops the shot. See `example/reset/README`. Never put keys in a reset script. Never point a reset at a shared live site.

### Record a local app or page

Add one of these keys to a shot. A local shot uses no saved sign-in.

| Key | What it does |
|---|---|
| `"serve": "./app"` | Starts a small static server (127.0.0.1, free port) for that folder. Steps use relative URLs, for example `{"do": "goto", "url": "/"}`. |
| `"start": "npm run dev"` with `"waitFor": "http://localhost:5173"` | Starts the dev server, waits up to 60 s for a final 2xx answer, records the shot, then stops it. |
| a `file://` URL in `goto` | Opens a plain page straight from disk. |
| `"scale": 2` | Records at twice the pixel density, for close zoom-ins. Local pages only in practice. The clip is larger. |

### Mock-up pages

A feature that does not exist yet needs a mock-up. Build it as a small local web page, for example in `example/mockup/index.html`, and record it with `"serve": "./mockup"`. Then it moves and clicks like the real product. Rules:
- The page says "Coming soon" on screen. Use a visible element such as `[data-test=coming-soon]`.
- The voice says "Coming soon" or "We're planning". The mock-up never shows as a live feature.
- Add the mock-up shot to the claim check (section 6).

Limits of the recorder:
- The video is about 25 frames per second, in a compressed format. It is sharp enough for a plate with no zoom. For a deep zoom, ask the PM to record that one shot by hand.
- A script makes no real pointer. `record.mjs` draws a grey dot with a red ring on each click. Change its look in `pageSetup()` if the brand needs it.
- AI answers in the product change on each run. Record again until the answer suits the voice line, or change the line.
- If a step fails, the error names the shot and the step. Fix the selector and record only that shot again.

## 5. Build the stage and render

The video has two files with different jobs. `build/timeline.json` is the content: every time, label, card, camera keyframe and brand value. Edit this file for each video. `build/stage.html` is the player: fixed code that reads the content and draws each frame. Do not edit `stage.html` for a new video. `node render.mjs gen` (and `vd render`) writes `timeline.js` from `timeline.json`. `timeline.js` is generated. Never edit it by hand, because the next run replaces it.

`timeline.json` holds these lists. `stage.html` plays them:

- `CARDS` and `REVEALS`: the title cards, and when each line on a card appears
- `DEMO_IN` and `DEMO_OUT`: when the dark intro fades to the screen, and when the closing cards fade back in
- `SEGS`: which plate plays when, with camera keyframes `[t, cx, cy, w]` for zoom and pan. The screen on the stage is 1460 x 826 pixels. `cx` and `cy` are the centre of the view in plate pixels. `w` is the plate width in view, so the height in view is `w*826/1460`. A smaller `w` zooms in. Parts outside the plate show the segment `bg` colour.
- `CALLOUTS`: short labels under the screen
- `captions.js`, which `build_audio.py` writes from `vo-lines.json`, the same list as the audio, so the captions and the voice cannot drift apart. It also holds `END`, the video length.
- `theme` (CSS variables, including `--logo-on-dark` and `--logo-on-light`), `logoHtml` (the logo SVG), `cardsHtml`, `fps`, `STEPS` (step names) and `CUTS` (plate recipes for `vd plates`).

Segment times are absolute. Camera, `bgAt` and `labelAt` times are relative to the segment start. If you shift the timeline, shift only the absolute numbers.

Set each reveal to the start time of the word from whisper, plus the `at` of the line. Whisper times are accurate to about 0.3 seconds, so check the stills. Do not time reveals by eye. They always lag the voice.

Steps:

1. `node render.mjs test <seconds> ...` saves still frames to `test/`. Check them before each full render.
2. `MUSIC=<track> vd render` does the rest. It runs `build_audio.py` (places the voice lines at their `at` times, ducks the music, sets the loudness, writes the captions). Then it renders the frames in 4 parallel parts (`--parts N` changes this). Then it encodes the MP4 to `drafts/<folder>-draft-<k>.mp4`, with `k` one higher than any existing draft. It never overwrites a draft.
3. Run `vd check` on the draft. Fix what it reports before the PM sees the draft.


### Change these when you copy the example

Use this layout, because `build_audio.py` reads `../vo` and `../vo-lines.json`. Run `tts.py` from `my-video/`, `record.mjs` from `record/`, and `render.mjs` from `build/`.

```
my-video/
  vo-lines.json   tts.py   vo/   review.html
  record/         record.mjs  shots.json  rec/  node_modules/   (only for step 4a)
  build/          stage.html  render.mjs  build_audio.py  plates/  node_modules/
```

| What | Where |
|---|---|
| Voice lines and start times | `text` and `at` in `vo-lines.json` |
| Length | Comes from the last line. Set `END` or `TAIL` for `build_audio.py` to change it. |
| Frame rate | `fps` in `timeline.json`, and the plate export |
| Intro and closing fades | `DEMO_IN` and `DEMO_OUT` in `timeline.json` |
| Music | `MUSIC`, `MUSIC_VOL`, `LOOP_SKIP` and `XFADE` for `build_audio.py` |
| Voice, spoken names and speed | `VOICE`, `SAY` and `SPEED` for `tts.py` |
| Plates | `dir`, `pw` and `ph` in `SEGS` (plate size in pixels). `vd plates` sets `n`. |
| Brand | `theme`, `cardsHtml` and `logoHtml` in `timeline.json`. Check the fixed hex colours in `cardsHtml` and the logo colours (`--logo-on-dark`, `--logo-on-light`). |
| Text on screen | Cards, step names (`STEPS`), screen labels and `CALLOUTS`, all in `timeline.json` |

`render.mjs test` takes times in seconds. `render.mjs full` takes frame numbers.

### If the PM has no recordings yet

- Ask whether the feature works in an environment they can record, for example dev, a prototype or Figma.
- Write the voice lines and build the title cards first. Then give the PM a shot list, with one clip for each voice line that shows the product.
- If the product runs in a browser, offer step 4a: Claude records the clips itself.

## 5a. The `vd` commands

`example/vd` runs one command file from `example/vdlib/`. Run it from the video folder (the folder with `vo-lines.json`, `vo/` and `build/`). With no arguments it lists the commands. The commands need no model.

| Command | What it does |
|---|---|
| `vd voice <ids\|all> [--dry-run]` | Makes `vo/<id>.mp3` with ElevenLabs. Skips a line whose text and settings did not change. Needs `VOICE`. |
| `vd words [ids]` | Runs whisper on each MP3. Saves word times to `vo/words.json`. Skips unchanged MP3s. |
| `vd time [--gap 0.35] [--from <id>]` | Sets `at` of each timed line from the MP3 lengths. A line with `"pin": true` keeps its `at`. |
| `vd plates [ids]` | Cuts plates from the `CUTS` recipes. Writes `n` into the SEGs. `--count` only recounts. |
| `vd render [--parts 4]` | Builds audio, renders frames in parallel, encodes the next draft in `drafts/`. |
| `vd stills <draft.mp4> <t1> <t2> ...` | Makes one contact sheet PNG. The time is printed under each still. Prints the path. |
| `vd notes <feedback/draft.notes.json>` | Makes one sheet with a still for each review note, with the PM's box or oval drawn on it. |
| `vd check [draft.mp4]` | Prints one line for each fault. Exit status 1 if any. |

`vd check` looks for: silence over 2 s in `mix.wav`; a white, blank or spinner-like frame; a label whose time differs from its SEG start by more than 0.3 s; a length outside `target` in `timeline.json`; a voice line with no `at` that is not marked `"cut": true` (or listed in `cut`); a SEG with no voice line; a plate `n` that differs from the files; and names from the `hide` list that are still readable. The `hide` check uses macOS text detection. If it cannot run, it prints "hide check skipped" and does not fail.

`vd stills` and `vd check` are new (Dec 2026). If `vd` does not list them, the install is old. Update the skill.

## 5b. The plugin

`plugin/` is a Claude Code plugin. It holds no copy of the scripts. It points at `example/` by path.

- Commands: `/demo-video:review <folder>` runs `review.sh`. `/demo-video:render` runs `vd render`. `/demo-video:check` runs `vd check`. Each runs the script and needs no model reasoning.
- Hook 1 (Bash): denies a command that sources or `set -a`-loads a `.env` file.
- Hook 2 (Write and Edit): denies content that calls `storageState(` inside a `setInterval`.
- Install: see `plugin/README.md`.

## 6. Run the review loop

- Save each draft with a new number. Never overwrite a draft.
- The PM reviews each draft in `review.html`. Run `example/review.sh <folder>` for the video folder. The script copies `review.html` and `serve.mjs` into the folder.
- The script prints two links. The `localhost` link supports dictation. The `file://` link needs no server.
- Over the `localhost` link, the page saves the notes to `feedback/<draft>.notes.json` by itself. Run `review.sh stop <folder>` to end the server.
- In the page, the PM plays the draft at any speed, types or dictates a note at a time, and draws a box or an oval on the problem. "Copy notes" gives Markdown with the times and the box positions (0 to 1 of the frame).
- For each note, render stills at that time and around it, so that you see the problem. Run `vd notes feedback/<draft>.notes.json` for one sheet of all notes, and `vd stills` for the times around a note. Find the cause, fix it, and check the stills again before the full render.
- The review page has a Script tab. It shows the voice lines as plain text boxes in playback order, with the start time beside each box. The PM edits, adds, deletes or moves lines out of the video. Save writes `vo-lines.<timestamp>.json` next to `vo-lines.json`.
- The Apply button saves the script, then copies one prompt to the clipboard. The prompt holds the folder, the draft, the script file name and all notes as Markdown.
- The PM pastes that prompt into Claude Code. Handle the notes and the script edits together, in one pass. If the browser blocks the clipboard, the page shows the prompt in a box for a manual copy.
- If the PM sends feedback in chat instead, ask for a timestamp and a screenshot, for example "at 1:07 the crop changes".
- When a change needs more time, re-time the voice cues and shift the timeline. Do not speed the voice up to make it fit.
- Report what changed in each draft, in a short list, with the new length.
- Before the last draft, ask the PM to check every claim about the product and about plans. For a video that customers will see, ask who must sign off.
- If the video plays on a webinar platform, also export the captions as an SRT file from the caption list.

## What made the example work

- A reference video set the style, so the PM and Claude agreed on the look before any work started.
- The PM recorded clean clips again when the first ones were poor. Good footage matters more than any effect.
- The voice set the timing, and whisper made the sync exact.
- The PM gave precise feedback by timestamp. Each round fixed real problems, for example a stutter, a bad crop or a missing click.
- The PM decided the wording and how firm the claims were. Claude kept the voice, cards and captions consistent with each other.

## Common mistakes

| Mistake | What you see | Fix |
|---|---|---|
| Frame count `n` differs from the files | A grey or odd frame at a cut | Run `vd plates` (or `vd plates --count`). Do not type `n`. |
| Two clips with different crops | The picture jumps at the cut | One shared crop string |
| Reveals timed by eye | Lines and ticks lag the voice | Use whisper word times |
| Numbers copied from the example | Cuts, music or fades in the wrong place | Work out each value from the new video |
| Content assumed from the example or an earlier video | The draft is about the wrong product or story | Ask the PM for the missing inputs (section 1) |
| The voice reads punctuation in a name | For example "dot" in a product name | Replace the name in the text for TTS only |
| A new take of one line | That line sounds different | Same model, voice and settings. Listen again. |
| Page load in the clip | A blank or white flash | Start the plate after the load |
| Too many claims about the future in the intro | Sounds like a promise | Put plans in the closing, say "planning" |
| A voice line for a feature the site lacks | The video is shorter than planned | Check each feature on the site first (section 3) |
| `source` of a `.env` file in a worker shell | Keys in the log and in the model's context | Use the key loaders. The plugin hook denies it. |
| zsh glob with no match | The command stops | Clear folders with `rm -rf dir && mkdir dir` |
| An app that refuses headless Chrome | 403, or "could not be loaded", in a headless probe | Set `"window": "parked"` for this video only (section 4a, step 6) |
| A generated file that needs scripts | A calculator or chart shows inputs but no results in the recorder | Check the console for "sandboxed ... allow-scripts", then ask the PM to open the same file in their own Chrome. Feature flags can differ between browsers. Until it works on screen, do not show the file open or claim "interactive" |
