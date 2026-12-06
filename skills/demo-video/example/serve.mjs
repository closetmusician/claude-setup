// ABOUTME: Static server for one video folder, with HTTP Range support so video streams and seeks.
// ABOUTME: POST /notes?video=<path> writes <folder>/feedback/<basename>.notes.json.
// ABOUTME: POST /script writes a new vo-lines.<ts>.json and never overwrites a file. Every GET sends X-Folder (the absolute folder path).
// ABOUTME: Usage: node serve.mjs <folder> [port=8765]. Node only, no npm packages.
// ABOUTME: Started by review.sh; binds to 127.0.0.1 only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || '.');
const port = +process.argv[3] || 8765;
const last = new Map(); // last body written per notes file; an identical POST skips the disk write
const types = { '.html': 'text/html', '.mp4': 'video/mp4', '.json': 'application/json', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.md': 'text/plain', '.txt': 'text/plain' };

/* Purpose: YYYYMMDD-HHMMSS for the local time now.
   Usage: stamp() gives "20261205-143007". */
function stamp() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

/* Purpose: write a new file named <dir>/<prefix><ts><suffix>, never replacing an existing one.
   Usage: writeNew('', 'vo-lines.', '.json', text) returns the file name used.
   Gotcha: a second save in the same second gets "-2", "-3", ... before the suffix. */
function writeNew(dir, prefix, suffix, text) {
  fs.mkdirSync(path.join(root, dir), { recursive: true });
  const ts = stamp();
  for (let i = 1; ; i++) {
    const name = prefix + ts + (i > 1 ? '-' + i : '') + suffix;
    try { fs.writeFileSync(path.join(root, dir, name), text, { flag: 'wx' }); return name; }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}

/* Purpose: handle POST /script: save the body as a new vo-lines.<ts>.json.
   Usage: called from handle() with the request and response.
   Gotcha: the body must be valid JSON, else 400. */
function saveScript(req, res) {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    try {
      JSON.parse(body);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ name: writeNew('', 'vo-lines.', '.json', body) }));
    } catch (e) { res.writeHead(400).end('bad json'); }
  });
}

/* Purpose: answer one request: save notes (POST) or send a file with Range support (GET).
   Usage: passed to http.createServer.
   Gotcha: any path with ".." gets 400; paths outside the folder get 403. */
function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const rel = decodeURIComponent(url.pathname);
  if (req.method === 'POST' && rel === '/script') { saveScript(req, res); return; }
  if (req.method === 'POST' && rel === '/notes') {
    const video = url.searchParams.get('video') || '';
    if (!video || video.split(/[\\/]/).includes('..')) { res.writeHead(400).end('bad video'); return; }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        JSON.parse(body);
        const out = path.join(root, 'feedback', path.basename(video) + '.notes.json');
        fs.mkdirSync(path.join(root, 'feedback'), { recursive: true });
        if (last.get(out) !== body) { fs.writeFileSync(out, body); last.set(out, body); }
        res.writeHead(204).end();
      } catch (e) { res.writeHead(400).end('bad json'); }
    });
    return;
  }
  if (rel.split('/').includes('..')) { res.writeHead(400).end('bad path'); return; }
  const file = path.join(root, rel === '/' ? 'review.html' : rel);
  if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404).end('not found'); return; }
    const head = { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', 'X-Folder': encodeURI(root) };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (!m) { res.writeHead(200, { ...head, 'Content-Length': st.size }); fs.createReadStream(file).pipe(res); return; }
    const start = m[1] === '' ? Math.max(st.size - +m[2], 0) : +m[1];
    const end = m[1] === '' || m[2] === '' ? st.size - 1 : Math.min(+m[2], st.size - 1);
    if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }).end(); return; }
    res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
    fs.createReadStream(file, { start, end }).pipe(res);
  });
}

http.createServer(handle).listen(port, '127.0.0.1', () => console.log('review server: http://localhost:' + port + ' serving ' + root));
