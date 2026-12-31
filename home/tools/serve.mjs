// node tools/serve.mjs [port] : the whole site on this computer only, with the league of Mechanism behind it: / the choice of battle, /animality/ and /mechanism/ the two arenas
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build, DIR } from './site.mjs';
const OUT = path.join(import.meta.dirname, '..', 'dist'),
  port = +(process.argv[2] ?? 8800),
  site = `http://localhost:${port}`,
  TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.md': 'text/markdown; charset=utf-8',
    '.css': 'text/css',
    '.json': 'application/json',
    '.txt': 'text/plain; charset=utf-8',
    '.wasm': 'application/wasm',
    '.woff2': 'font/woff2',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
    '.mp3': 'audio/mpeg',
    '.bin': 'application/octet-stream',
  };
fs.rmSync(OUT, { recursive: true, force: true });
await build(OUT, site);
const load = (f) => import(pathToFileURL(path.join(DIR.mechanism, 'server', f))),
  { League } = await load('league.mjs'),
  { api } = await load('http.mjs'),
  league = await new League({ root: DIR.mechanism, data: path.join(DIR.mechanism, 'data'), threads: 1, log: console.log }).start(),
  answer = api(league);
const file = (q, s, u) => {
  const f = path.join(OUT, u),
    g = u.endsWith('/') ? path.join(f, 'index.html') : f;
  let st;
  try {
    st = fs.statSync(g);
  } catch {
    s.writeHead(404);
    return s.end();
  }
  if (st.isDirectory()) {
    s.writeHead(301, { location: u + '/' });
    return s.end();
  }
  const h = { 'content-type': TYPES[path.extname(g)] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'accept-ranges': 'bytes' },
    r = /^bytes=(\d*)-(\d*)$/.exec(q.headers.range ?? '');
  if (r) {
    const a = r[1] ? +r[1] : Math.max(0, st.size - +r[2]),
      b = r[1] && r[2] ? Math.min(+r[2], st.size - 1) : st.size - 1;
    if (a > b) {
      s.writeHead(416, { 'content-range': `bytes */${st.size}` });
      return s.end();
    }
    s.writeHead(206, { ...h, 'content-range': `bytes ${a}-${b}/${st.size}`, 'content-length': b - a + 1 });
    return fs.createReadStream(g, { start: a, end: b }).pipe(s);
  }
  s.writeHead(200, { ...h, 'content-length': st.size });
  fs.createReadStream(g).pipe(s);
};
http
  .createServer(async (q, s) => {
    if (q.url.startsWith('/mechanism/api/')) {
      q.url = q.url.slice('/mechanism'.length);
      if (!(await answer(q, s))) {
        s.writeHead(404);
        s.end();
      }
      return;
    }
    let u;
    try {
      u = path.posix.normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname));
    } catch {
      s.writeHead(400);
      return s.end();
    }
    file(q, s, u);
  })
  .listen(port, '127.0.0.1', () => console.log(`${site}/`));
