// ABOUTME: Records product clips by driving the real web app in Chrome, so the PM does not record by hand.
// ABOUTME: Reads shots.json: one shot per clip, each a list of steps (goto, click, type, key, hover, scroll, drag, drop, upload, close, wait, pause).
// ABOUTME: Renames words in the live page (for example an old product name) and draws a visible pointer with click rings.
// ABOUTME: Writes rec/<shot id>.webm plus rec/<shot id>.json with the time of each step, for cutting plates.
// ABOUTME: Optional step 4a of SKILL.md. Install once: npm i playwright-core. Needs the system Chrome.
//
//   node record.mjs login <url>       opens Chrome; you sign in, then press Enter here; saves the sign-in
//   The sign-in is kept in ~/.config/demo-video/auth.json (or $DEMO_AUTH) for every video and site.
//   node record.mjs <shot id> ...     records those shots (no ids: all shots)
//   Run it with the video folder as the current folder. It reads shots.json, sites/<host>.json and reset/ there.
//   Shot keys: serve, start + waitFor, site, scale, before. Local modes (serve, start, file://) use no sign-in.
//   Window: headless by default. Only if the app refuses headless Chrome, set "window": "parked" in shots.json
//   (or DEMO_WINDOW=parked): headed Chrome parked past the bottom-right screen corner. "visible" is for debugging.
import { chromium } from 'playwright-core';
import fs from 'fs'; import os from 'os'; import path from 'path'; import readline from 'readline';
import http from 'http'; import { spawn, execSync } from 'child_process';

const [,, mode, ...rest] = process.argv;
const VIEW = { width: 1920, height: 1080 };
const AUTH = process.env.DEMO_AUTH || path.join(os.homedir(), '.config/demo-video/auth.json');

/* Purpose: Chrome launch options for the recording window mode. Headless is the default and the right choice almost always.
   Usage: chromium.launch(launchOptions(mode)); mode comes from $DEMO_WINDOW, else "window" in shots.json, else "headless".
   Gotcha: use "parked" only when the app refuses headless Chrome (a 403, or "could not be loaded" in a headless probe).
   "parked" is headed Chrome pushed past the bottom-right screen corner by park(); "visible" is headed and on screen, for debugging. */
const WINDOWS = ['headless', 'parked', 'visible'];
function launchOptions(mode) {
  if (!WINDOWS.includes(mode)) throw new Error(`window must be one of ${WINDOWS.join(', ')}, not "${mode}"`);
  if (mode === 'headless') return { channel: 'chrome', headless: true };
  // macOS stops painting a covered or off-screen window; these flags keep the parked window rendering.
  const keep = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
  return { channel: 'chrome', headless: false, args: mode === 'parked' ? keep : [] };
}

/* Purpose: move a parked window so only about 1 pixel stays on the PM's screen. The page still renders at full viewport size.
   Usage: await park(page) after each new page in "parked" mode. Reads the screen size from Finder (macOS), else assumes 1512x982.
   Gotcha: Playwright sizes the window when it opens a page, so park after that. macOS keeps a sliver on screen; that is expected. */
let screenSize;
async function park(p) {
  if (!screenSize) try { const b = execSync(`osascript -e 'tell application "Finder" to get bounds of window of desktop'`).toString().split(',').map(Number); screenSize = [b[2], b[3]]; } catch { screenSize = [1512, 982]; }
  const s = await p.context().newCDPSession(p);
  const { windowId } = await s.send('Browser.getWindowForTarget');
  await s.send('Browser.setWindowBounds', { windowId, bounds: { left: screenSize[0] - 1, top: screenSize[1] - 1 } });
}

/* Purpose: save the browser sign-in to AUTH, readable only by this Mac user.
   Usage: saveAuth(ctx) once after login; saveAuth(ctx, true) after each shot to refresh the cookies.
   Gotcha: a full save calls storageState(), which opens a window per site with no open page.
   The refresh after a shot reads cookies only (no window) and keeps the saved site storage. */
async function saveAuth(ctx, cookiesOnly = false) {
  const dir = path.dirname(AUTH);
  fs.mkdirSync(dir, { recursive: true }); fs.chmodSync(dir, 0o700);
  const state = cookiesOnly
    ? { cookies: await ctx.cookies(), origins: fs.existsSync(AUTH) ? JSON.parse(fs.readFileSync(AUTH, 'utf8')).origins ?? [] : [] }
    : await ctx.storageState();
  // Write a private temp file, then rename it, so the cookies are never readable by others, even briefly.
  const tmp = `${AUTH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
  fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, AUTH);
}

/* Purpose: one-time sign-in, because most products need SSO or MFA that a script must not handle.
   Usage: node record.mjs login https://app.example.com
   Gotcha: the file holds session cookies for every site signed in so far. A new login adds to it.
   Save only once, after Enter. storageState() opens a temporary window for each signed-in site with no open page.
   Saving on a timer or on page loads opens and closes windows while the PM types, which steals the keyboard. */
async function login(url) {
  const b = await chromium.launch({ channel: 'chrome', headless: false });
  const ctx = await b.newContext({ viewport: VIEW, storageState: fs.existsSync(AUTH) ? AUTH : undefined });
  await (await ctx.newPage()).goto(url);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  await new Promise(r => { rl.question('Sign in in the Chrome window, then press Enter here. Do not close Chrome first. ', r); b.on('disconnected', r); });
  rl.close();
  if (b.isConnected()) { await saveAuth(ctx); await b.close(); console.log(`saved ${AUTH}`); }
  else console.log('Chrome was closed before Enter, so this sign-in was not saved. Run login again, and press Enter before you close Chrome.');
  process.exit(0);
}

/* Purpose: code that runs inside every page before the app's own code. It renames words and draws the pointer.
   Usage: passed to context.addInitScript with the rename map from shots.json.
   Gotcha: a rename changes only what the viewer sees. The PM must still confirm that every claim on screen is true. */
function pageSetup(rename) {
  // Names are plain text, not patterns, so "A.B" matches only "A.B". Matching ignores case.
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pairs = Object.entries(rename || {}).map(([from, to]) => [new RegExp(esc(from), 'gi'), to]);
  const fix = s => pairs.reduce((t, [re, to]) => t.replace(re, to), s);
  // Remember what we wrote, so that our own change does not trigger a second rename.
  // Without this, a rule such as "Old" -> "Old New" grows without end and freezes the page.
  const wrote = new WeakMap();
  // window.__vdOrig keeps the text the app wrote (text node -> string, element -> {attribute: string}), for the click guard.
  const orig = window.__vdOrig = new WeakMap();
  const fixText = t => {
    if (wrote.get(t) === t.nodeValue) return;
    const v = fix(t.nodeValue); if (v !== t.nodeValue) { orig.set(t, t.nodeValue); t.nodeValue = v; } else orig.delete(t);
    wrote.set(t, v);
  };
  const fixNode = n => {
    if (n.nodeType === 3) return fixText(n);
    if (n.nodeType !== 1) return;
    for (const el of [n, ...n.querySelectorAll('[placeholder],[title],[aria-label],[alt]')]) {
      const done = wrote.get(el) || {}; wrote.set(el, done);
      for (const a of ['placeholder', 'title', 'aria-label', 'alt']) {
        const v = el.getAttribute(a); if (!v || done[a] === v) continue;
        done[a] = fix(v);
        const o = orig.get(el) || {}; orig.set(el, o);
        if (done[a] !== v) { o[a] = v; el.setAttribute(a, done[a]); } else delete o[a];
      }
    }
    const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); let t;
    while ((t = w.nextNode())) fixText(t);
  };
  // Watch a root (the page or a shadow root) and rename text each time the app changes it.
  const watch = r => {
    if (r.nodeType === 11) [...r.childNodes].forEach(fixNode);
    new MutationObserver(ms => ms.forEach(m => {
      if (m.type === 'characterData') fixNode(m.target);
      else if (m.type === 'attributes') fixNode(m.target);
      else m.addedNodes.forEach(fixNode);
    })).observe(r, { subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['placeholder', 'title', 'aria-label', 'alt'] });
  };
  // Apps in a shadow DOM hide their text from the page observer, so watch each shadow root as the app makes it.
  const roots = []; let started = false;
  if (pairs.length) {
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (o) { const r = attach.call(this, o); if (started) queueMicrotask(() => watch(r)); else roots.push(r); return r; };
  }
  const start = () => {
    started = true;
    // Rename text now, then again each time the app changes the page.
    if (pairs.length) {
      fixNode(document.body); document.title = fix(document.title);
      watch(document.documentElement);
      roots.forEach(watch);
    }
    // A recorded browser has no pointer, so draw one that follows the mouse, with a ring on each click.
    const dot = document.createElement('div');
    dot.style.cssText = 'position:fixed;left:-50px;top:-50px;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;' +
      'background:rgba(40,46,55,.55);border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);z-index:2147483647;pointer-events:none';
    document.documentElement.appendChild(dot);
    addEventListener('mousemove', e => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', e => {
      const r = document.createElement('div');
      r.style.cssText = `position:fixed;left:${e.clientX}px;top:${e.clientY}px;width:16px;height:16px;margin:-8px 0 0 -8px;` +
        'border-radius:50%;border:3px solid #EE312E;z-index:2147483646;pointer-events:none;transition:all .45s ease-out';
      document.documentElement.appendChild(r);
      requestAnimationFrame(() => { r.style.transform = 'scale(3.2)'; r.style.opacity = '0'; });
      setTimeout(() => r.remove(), 500);
    }, true);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start); else start();
}

/* Purpose: find the element a step names. Repeated test ids are common, so a step can pick one.
   Usage: target(page, step). Step fields: sel (any Playwright selector), nth (0-based), has (text the element must contain).
   Gotcha: with no nth, the first match wins. Check the contact sheet to see that it was the right one. */
function target(p, s) {
  let el = p.locator(s.sel);
  if (s.has) el = el.filter({ hasText: s.has });
  return s.nth != null ? el.nth(s.nth) : el.first();
}

/* Purpose: move the real mouse slowly to the centre of an element, so the viewer can follow it.
   Usage: await glide(page, step) before a click or hover. Returns the point it stopped at.
   Gotcha: it scrolls the element into view first. It fails if another element (an overlay) covers that point. */
async function glide(p, s) {
  const el = target(p, s);
  await el.waitFor({ state: 'visible', timeout: 30000 });
  await el.scrollIntoViewIfNeeded();
  // A wrong click on a shared demo site can send email, so check what is really under the pointer.
  // Panels slide in, so retry for about 2 s. Inside a shadow DOM the check asks the element's own shadow root. Inside an iframe the check is skipped (frame points differ).
  for (let k = 0; ; k++) {
    const b = await el.boundingBox();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await p.mouse.move(x, y, { steps: k ? 5 : 25 });
    await p.waitForTimeout(350);
    const hit = await el.evaluate((e, [x, y]) => { if (window !== window.top) return true; const r = e.getRootNode(); const h = (r.elementFromPoint ? r : document).elementFromPoint(x, y); return !h || e === h || e.contains(h) || h.contains(e); }, [x, y]);
    if (hit) return { x, y };
    if (k === 5) throw new Error('another element covers the target at the pointer');
  }
}

const ONE_WAY_DOOR = /publish|notify|send|remind|sign|docusign|delete/i;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const norm = t => t.replace(/\s+/g, ' ').trim();

/* Purpose: load sites/<name>.json once per run. Absent files are remembered too.
   Usage: loadSite(name) returns { selectors, pages, found, notFound, oneWayDoors } or null.
   Gotcha: a bad name or an empty one-way-door entry is an error that names the file. */
const siteCache = new Map();
function loadSite(name) {
  if (!name) return null;
  if (!siteCache.has(name)) {
    const f = `sites/${name}.json`;
    let site = null;
    if (!/^[\w.-]+$/.test(name) || name.includes('..')) throw new Error(`bad site name "${name}"`);
    if (fs.existsSync(f)) {
      site = JSON.parse(fs.readFileSync(f, 'utf8'));
      site.oneWayDoors ??= []; site.selectors ??= {};
      if (site.oneWayDoors.some(e => typeof e !== 'string' || !e.trim())) throw new Error(`${f}: an empty oneWayDoors entry would match every button`);
    }
    siteCache.set(name, site);
  }
  return siteCache.get(name);
}

/* Purpose: serve one folder on a free local port, for shots of a static page.
   Usage: await staticServer('./mockup') returns { url, close }.
   Gotcha: it answers GET only and refuses paths outside the folder. */
async function staticServer(dir) {
  const root = path.resolve(dir);
  const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2' };
  const srv = http.createServer((req, res) => {
    let f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!f.startsWith(root + path.sep) && f !== root) { res.writeHead(403).end(); return; }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': types[f.split('.').pop()] ?? 'application/octet-stream' }).end(fs.readFileSync(f));
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}/`, close: () => new Promise(r => srv.close(r)) };
}

/* Purpose: run a dev server command, wait until waitFor answers with a final 2xx, and stop it after the shot.
   Usage: const app = await startApp(cmd, waitFor); ... await app.close();
   Gotcha: the command runs in its own process group, and close() kills the whole group. A 4xx or 5xx is not ready. 60 s limit. */
async function startApp(cmd, waitFor) {
  const child = spawn('sh', ['-c', cmd], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', exited = null;
  for (const st of [child.stdout, child.stderr]) st.on('data', d => { out = (out + d).slice(-4000); });
  child.on('exit', c => { exited = c ?? 'signal'; });
  const close = async () => {
    for (const sig of ['SIGTERM', 'SIGKILL']) {
      try { process.kill(-child.pid, sig); } catch { return; }
      await new Promise(r => setTimeout(r, 1500));
    }
  };
  const deadline = Date.now() + 60000;
  let last = 'no answer';
  while (Date.now() < deadline) {
    if (exited !== null) { await close(); throw new Error(`start command exited (${exited}) before ${waitFor} answered. Last output:\n${out}`); }
    try {
      const r = await fetch(waitFor, { signal: AbortSignal.timeout(2000) });
      if (r.ok) return { close };
      last = `HTTP ${r.status}`;
    } catch (e) { last = e.message; }
    await new Promise(r => setTimeout(r, 500));
  }
  await close();
  throw new Error(`${waitFor} did not answer within 60 s (last: ${last})`);
}

/* Purpose: refuse a press on a one-way-door control (publish, send, delete and so on).
   Usage: await guardPress(handle, step, ctx) before mouse.down. handle is a locator or a JSHandle of the element.
   Gotcha: it reads the nearest button, link or label of the target. It compares the text as the viewer sees it
   and again with each rename undone. A failed read refuses. A control with no text passes, unless a site file names it by selector. */
async function guardPress(h, s, g) {
  const where = `shot ${g.shot.id}, step ${g.i + 1} (${s.do} ${s.sel ?? s.key ?? ''})`;
  const sites = [...new Set([g.shotSite, siteFor(g.p)].filter(Boolean))];
  const entries = sites.flatMap(site => site.oneWayDoors);
  // Each @name resolves in the site file that lists it, so two files that reuse a name cannot swap selectors.
  const selNames = sites.flatMap(site => site.oneWayDoors.filter(e => e.startsWith('@')).map(e => [e, site.selectors[e.slice(1)]])).filter(([, sel]) => sel);
  const words = entries.filter(e => !e.startsWith('@')).map(e => new RegExp(esc(e.trim()), 'i'));
  let info;
  try {
    info = await h.evaluate((e, a) => {
      const up = e.closest('button,a,[role=button],[role=link],[role=menuitem],input,summary,label') || e;
      const els = [up];
      // Enter in a text field submits its form, so the form's submit buttons count too.
      if (a.enter && up.form && !/^(button|submit|reset)$/.test(up.type || '')) els.push(...up.form.querySelectorAll('button:not([type=button]):not([type=reset]),input[type=submit]'));
      // The text the app wrote before the rename feature changed it, so a rename cannot hide a word.
      const was = window.__vdOrig;
      const origText = x => { const w = document.createTreeWalker(x, NodeFilter.SHOW_TEXT); let t, r = ''; while ((t = w.nextNode())) r += (was?.get(t) ?? t.nodeValue) + ' '; return r; };
      const origAttr = (x, k) => was?.get(x)?.[k] ?? x.getAttribute(k);
      const texts = els.flatMap(x => [x.innerText, origText(x), x.getAttribute('aria-label'), origAttr(x, 'aria-label'),
        ...(x.getAttribute('aria-labelledby') || '').split(/\s+/).flatMap(id => { const l = document.getElementById(id); return l ? [l.innerText, origText(l)] : []; }),
        x.title, origAttr(x, 'title'), /^(button|submit|reset)$/.test(x.type || '') && x.tagName === 'INPUT' ? x.value : '',
        ...[...x.querySelectorAll('img')].flatMap(i => [i.alt, origAttr(i, 'alt')])]);
      const matched = a.sels.filter(([, sel]) => els.some(x => x.matches(sel) || x.closest(sel))).map(([n]) => n);
      return { texts: texts.filter(Boolean), matched };
    }, { enter: g.enter, sels: selNames.map(([n, sel]) => [n, sel]) });
  } catch (e) { throw refusal(`${where}: cannot read the control text (${e.message.split('\n')[0]}), so it is refused.`); }
  const pairs = Object.entries(g.rename || {});
  const hit = [];
  // The texts include the original words, so a rename that erases or changes a label cannot hide it; allow matches the same text.
  for (const raw of [...new Set(info.texts.map(norm).filter(Boolean))]) {
    const variants = [raw];
    for (const [from, to] of pairs) if (to) variants.push(raw.replace(new RegExp(esc(to), 'gi'), from));
    const rule = variants.map(v => ONE_WAY_DOOR.test(v) ? String(ONE_WAY_DOOR) : words.find(w => w.test(v))?.toString()).find(Boolean);
    if (rule) hit.push([raw, rule]);
  }
  for (const n of info.matched) hit.push([n, `site selector ${n}`]);
  if (!info.texts.length && !info.matched.length) g.log.guard = 'no text';
  if (!hit.length) return;
  if (s.allow != null && hit.some(([t]) => t === norm(String(s.allow)))) { g.log.guard = `allowed ${s.allow}`; return; }
  const [t, rule] = hit[0];
  throw refusal(`REFUSED ${where}: "${t}" matches ${rule}. Add "allow": "${t}" to permit it.`);
}
/* Purpose: the site file for the page's current host, or null (no host, no file). Used by the guard at press time. */
function siteFor(p) {
  let host = '';
  try { host = new URL(p.url()).hostname.toLowerCase(); } catch {}
  return loadSite(host);
}
const refusal = m => Object.assign(new Error(m), { refused: true });

/* Purpose: wait until the app shows real content after a step, instead of a fixed pause.
   Usage: add "until": "<selector>" to any step. The recorder also waits for the network to go quiet.
   Gotcha: a page that polls never goes quiet, so the network wait gives up after 5 s and moves on. */
async function settle(p, s) {
  await p.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  if (s.until) await p.locator(s.until).first().waitFor({ state: 'visible', timeout: s.ms ?? 60000 });
}

/* Purpose: record one shot as one clip, and log when each step starts.
   Usage: called for each shot id. Steps run in order. "pause" holds still, so the voice has time.
   Gotcha: the video starts when the page opens. Cut the plate after the first page load, as SKILL.md says.
   A page that the app opens in a new tab gets its own clip, rec/<id>.p2.webm, and the next steps act on it. */
async function record(b, cfg, shot, tmp) {
  // Shot keys override the file-level keys of the same name.
  const o = k => shot[k] ?? cfg[k];
  const mode = [o('serve') && 'serve', o('start') && 'start'].filter(Boolean);
  if (mode.length > 1) throw new Error(`shot ${shot.id}: use only one of serve and start`);
  if (o('start') && !o('waitFor')) throw new Error(`shot ${shot.id}: start needs waitFor`);
  const scale = o('scale') ?? 1;
  if (typeof scale !== 'number' || !(scale >= 1 && scale <= 4)) throw new Error(`shot ${shot.id}: scale must be a number from 1 to 4, got ${JSON.stringify(scale)}`);
  const local = mode.length > 0 || shot.steps.some(s => s.do === 'goto' && /^file:/i.test(s.url));
  // Site file: the shot's name, then the file's name, then the host of the first goto. Chosen once.
  let app = null, base = '';
  try {
    if (o('serve')) { app = await staticServer(o('serve')); base = app.url; }
    else if (o('start')) { app = await startApp(o('start'), o('waitFor')); base = o('waitFor'); }
    const abs = u => { if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return u; if (!base) throw new Error('relative goto needs serve or start'); return new URL(u, base).href; };
    const first = shot.steps.find(s => s.do === 'goto');
    let siteName = o('site');
    if (!siteName && first) try { siteName = new URL(abs(first.url)).hostname.toLowerCase() || null; } catch { siteName = null; }
    const shotSite = loadSite(siteName);
    // Steps with @name selectors become real selectors now, so a bad name stops the run before any recording.
    const at = (s, k, i) => {
      if (typeof s[k] !== 'string' || !s[k].startsWith('@')) return s[k];
      const v = shotSite?.selectors?.[s[k].slice(1)];
      if (!v) throw refusal(`shot ${shot.id}, step ${i + 1}: selector ${s[k]} is not in the site file${siteName ? ` sites/${siteName}.json` : ' (no site file for this shot)'}`);
      return v;
    };
    const steps = shot.steps.map((s, i) => ({ ...s, ...Object.fromEntries(['sel', 'to', 'until'].filter(k => s[k] != null).map(k => [k, at(s, k, i)])) }));
    if (shot.before) {
      // The reset runs after the app is ready and before the video opens, so it can reach the app and stays out of the clip.
      // Async spawn keeps this process free to answer the reset's own requests to the static server.
      const kid = spawn('node', [shot.before], { stdio: 'inherit',
        env: { PATH: process.env.PATH, HOME: process.env.HOME, DEMO_BASE_URL: base, DEMO_SHOT_ID: shot.id } });
      const res = await new Promise(r => {
        const to = setTimeout(() => { kid.kill('SIGKILL'); r('timeout after 60 s'); }, 60000);
        kid.on('error', e => { clearTimeout(to); r(e.message); });
        kid.on('exit', (c, sig) => { clearTimeout(to); r(c === 0 ? null : `exit ${c ?? sig}`); });
      });
      if (res) throw new Error(`shot ${shot.id}: before script ${shot.before} failed (${res})`);
    }
    await recordSteps(b, cfg, shot, { steps, abs, local, scale, shotSite, tmp });
  } finally { await app?.close(); }
}

async function recordSteps(b, cfg, shot, { steps: stepList, abs, local, scale, shotSite, tmp }) {
  const size = { width: VIEW.width * scale, height: VIEW.height * scale };
  const ctx = await b.newContext({
    viewport: VIEW, deviceScaleFactor: scale,
    storageState: !local && fs.existsSync(AUTH) ? AUTH : undefined,
    recordVideo: { dir: tmp, size },
  });
  await ctx.addInitScript(pageSetup, cfg.rename);
  // opened: every tab in order, for the videos. stack: open tabs, the last one is driven.
  const opened = [await ctx.newPage()], stack = [opened[0]];
  if (cfg.window === 'parked') await park(opened[0]);
  let p = opened[0];
  const t0 = Date.now(); const log = [];
  // Follow new tabs (for example Word for the web), so their video is kept and the next steps drive them.
  ctx.on('page', np => { if (cfg.window === 'parked') park(np).catch(() => {}); opened.push(np); stack.push(np); p = np; log.push({ t: (Date.now() - t0) / 1000, do: 'newpage', clip: `p${opened.length}` }); });
  for (const [i, s] of stepList.entries()) try {
    const entry = { t: (Date.now() - t0) / 1000, ...s }; log.push(entry);
    // Every press on a target goes through the guard first. press() runs it after the pointer arrives.
    const guard = (h, enter = false) => guardPress(h, s, { shot, i, p, shotSite, rename: cfg.rename, log: entry, enter });
    const press = async () => { await guard(target(p, s)); await p.mouse.down(); await p.mouse.up(); };
    if (s.do === 'goto') await p.goto(abs(s.url), { waitUntil: 'load', timeout: 90000 });  // some apps poll forever and never go network-quiet; use "until" for content
    else if (s.do === 'click') { await glide(p, s); await press(); }
    else if (s.do === 'hover') await glide(p, s);
    else if (s.do === 'type') {
      // Click into the field, select what is there, then type. "keep": true types after the existing text.
      // With no "sel", it types at the current caret, for example after a click and an End key.
      if (s.sel) { await glide(p, s); await press(); if (!s.keep) await p.keyboard.press('ControlOrMeta+a'); }
      await p.keyboard.type(s.text, { delay: s.delay ?? 60 });
    }
    else if (s.do === 'key') {
      // Enter and Space press the focused control, so the guard reads it. With no focused control there is nothing to read.
      if (/(^|\+)(Enter| |Space)$/.test(s.key)) {
        const h = await p.evaluateHandle(() => document.activeElement);
        if (!(await h.evaluate(e => !e || e === document.body || e === document.documentElement))) await guard(h, /Enter$/.test(s.key));
      }
      await p.keyboard.press(s.key);
    }
    else if (s.do === 'scroll') {
      // Many small wheel steps look like a hand on a mouse wheel. One big step jumps.
      const n = 12, dy = s.dy ?? 400;
      for (let k = 0; k < n; k++) { await p.mouse.wheel(0, dy / n); await p.waitForTimeout(45); }
      await p.waitForTimeout(400);
    }
    else if (s.do === 'drag') {
      // Mouse down, many small moves, mouse up. Drag libraries ignore a single jump. Target: "to" selector or dx/dy.
      const a = await glide(p, s); await guard(target(p, s));
      const tb = s.to ? await p.locator(s.to).first().boundingBox() : null;
      const ex = tb ? tb.x + tb.width / 2 : a.x + (s.dx ?? 0), ey = tb ? tb.y + tb.height / 2 : a.y + (s.dy ?? 0);
      await p.mouse.down(); await p.waitForTimeout(200);
      for (let k = 1; k <= 25; k++) { await p.mouse.move(a.x + (ex - a.x) * k / 25, a.y + (ey - a.y) * k / 25); await p.waitForTimeout(30); }
      await p.waitForTimeout(250); await p.mouse.up();
    }
    else if (s.do === 'drop') {
      // Drag a file chip with the pointer from the right edge onto an element, then drop a real File on it.
      // The page sees dragenter, dragover and drop events that carry the file, as a real drag would.
      const bytes = fs.readFileSync(s.file), name = path.basename(s.file);
      const mime = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }[name.split('.').pop().toLowerCase()] ?? '';
      const dt = await p.evaluateHandle(([b64, name, mime]) => {
        const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        const d = new DataTransfer(); d.items.add(new File([u], name, { type: mime })); return d;
      }, [bytes.toString('base64'), name, mime]);
      const el = target(p, s); await el.waitFor({ state: 'visible', timeout: 30000 }); await el.scrollIntoViewIfNeeded();
      const bb = await el.boundingBox(), ex = bb.x + bb.width * (s.fx ?? 0.5), ey = bb.y + bb.height / 2;
      const sx = VIEW.width - 24, sy = Math.min(ey + 180, VIEW.height - 40);
      await p.evaluate(label => {
        const c = document.createElement('div'); c.id = '__chip';
        c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483645;pointer-events:none;display:flex;align-items:center;gap:10px;padding:10px 16px 10px 12px;' +
          'background:#fff;border:1px solid #d5d8de;border-radius:10px;box-shadow:0 8px 22px rgba(0,0,0,.28);font:600 17px Inter,system-ui,sans-serif;color:#282E37;white-space:nowrap';
        c.innerHTML = '<span style="width:28px;height:28px;border-radius:5px;background:#2B579A;color:#fff;font:700 17px sans-serif;display:flex;align-items:center;justify-content:center">W</span>' + label;
        document.documentElement.appendChild(c);
        addEventListener('mousemove', e => { c.style.transform = `translate(${e.clientX + 16}px,${e.clientY + 12}px)`; }, true);
      }, name);
      await p.mouse.move(sx, sy); await p.waitForTimeout(900);
      for (let k = 1; k <= 50; k++) { await p.mouse.move(sx + (ex - sx) * k / 50, sy + (ey - sy) * k / 50); await p.waitForTimeout(24); }
      await el.dispatchEvent('dragenter', { dataTransfer: dt }); await p.waitForTimeout(500);
      await el.dispatchEvent('dragover', { dataTransfer: dt }); await p.waitForTimeout(700);
      await el.dispatchEvent('drop', { dataTransfer: dt });
      await p.evaluate(() => document.getElementById('__chip')?.remove());
    }
    else if (s.do === 'upload') {
      // Click the control that opens the file chooser, then give it the file. A file input gets the file directly.
      if (await target(p, s).evaluate(e => e.tagName === 'INPUT' && e.type === 'file')) { await guard(target(p, s)); await target(p, s).setInputFiles(s.file); }
      else {
        await glide(p, s); await guard(target(p, s));
        const chooser = p.waitForEvent('filechooser', { timeout: 15000 });
        await p.mouse.down(); await p.mouse.up();
        await (await chooser).setFiles(s.file);
      }
    }
    else if (s.do === 'close') { await p.close(); stack.pop(); p = stack[stack.length - 1]; await p.bringToFront(); }
    else if (s.do === 'wait') await target(p, s).waitFor({ state: 'visible', timeout: s.ms ?? 120000 });
    else if (s.do === 'pause') await p.waitForTimeout(s.ms ?? 1000);
    else throw new Error(`unknown step "${s.do}"`);
    if (s.do !== 'pause' && s.do !== 'close') await settle(p, s);
    await p.waitForTimeout(s.after ?? 500);
  } catch (e) {
    // Name the shot and the step, so only that shot needs a new take.
    await b.close();
    if (e.refused) throw e;
    throw new Error(`shot ${shot.id}, step ${i + 1} (${s.do} ${s.sel ?? s.url ?? ''}): ${e.message.split('\n')[0]}`);
  }
  if (!local) await saveAuth(ctx, true);
  await ctx.close();
  // Closed tabs keep their video too. Clip 1 is rec/<id>.webm, later tabs are rec/<id>.p2.webm and so on.
  for (const [k, pg] of opened.entries()) fs.renameSync(await pg.video().path(), k ? `rec/${shot.id}.p${k + 1}.webm` : `rec/${shot.id}.webm`);
  fs.writeFileSync(`rec/${shot.id}.json`, JSON.stringify(log, null, 1));
  console.log(`rec/${shot.id}.webm  ${((Date.now() - t0) / 1000).toFixed(1)} s  (${opened.length} clip${opened.length > 1 ? 's' : ''})`);
}

if (mode === 'login') await login(rest[0]);
else {
  const cfg = JSON.parse(fs.readFileSync('shots.json', 'utf8'));
  cfg.window = process.env.DEMO_WINDOW ?? cfg.window ?? 'headless';
  const ids = [mode, ...rest].filter(Boolean);
  const byId = new Map(cfg.shots.map(s => [s.id, s]));
  const missing = ids.filter(id => !byId.has(id));
  if (missing.length) throw new Error('unknown shot id in: ' + missing.join(' '));
  const shots = ids.length ? ids.map(id => byId.get(id)) : cfg.shots;
  // Only this run's temporary folder is removed at the end, so other runs in the same folder keep their files.
  const tmp = `rec/tmp/${process.pid}-${Date.now()}`;
  fs.mkdirSync(tmp, { recursive: true });
  let b;
  try {
    b = await chromium.launch(launchOptions(cfg.window));
    for (const s of shots) await record(b, cfg, s, tmp);
  } catch (e) {
    // A refusal is an expected stop: print the message alone and exit non-zero.
    if (!e.refused) throw e;
    console.error(e.message); process.exitCode = 1;
  } finally {
    await b?.close().catch(() => {});
    fs.rmSync(tmp, { recursive: true, force: true });
    try { fs.rmdirSync('rec/tmp'); } catch {}
  }
}
