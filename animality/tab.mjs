// A browser tab with the arena in it, driven from Node: serves the page on this computer only, opens Chrome without a window, takes what the page sends back.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
export function chrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const at =
    {
      darwin: [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      ],
      win32: ['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].flatMap((v) =>
        process.env[v]
          ? [`${process.env[v]}\\Google\\Chrome\\Application\\chrome.exe`, `${process.env[v]}\\Microsoft\\Edge\\Application\\msedge.exe`]
          : []
      ),
    }[process.platform] ??
    ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].flatMap((n) =>
      (process.env.PATH ?? '').split(':').map((d) => path.join(d, n))
    );
  return at.find((p) => fs.existsSync(p));
}
const LIMITS = { first: 40000, quiet: 120000, ill: 90000 }; // ms before the job begins: a browser that asks for nothing at all, a page that falls silent, a page that says it cannot go on
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
};
export async function tab(
  job,
  files,
  { dir, query = '', size = [1600, 900], scale = 1, port = 0, host = '127.0.0.1', launch = true, onfile, next }
) {
  // job and files: what the page asks for; onfile(name, bytes): what it sends; next(): what it shall do next, for a job that goes on
  let done,
    child,
    folder,
    begun = false,
    seen = Date.now(),
    first = true,
    ill = null,
    tries = 0,
    watch,
    closed = false;
  const end = new Promise((k) => {
      done = k;
    }),
    root = path.resolve(dir),
    body = (q) =>
      new Promise((k) => {
        const b = [];
        q.on('data', (d) => b.push(d));
        q.on('end', () => k(Buffer.concat(b)));
      });
  const server = http.createServer(async (q, s) => {
    const u = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1) || 'index.html';
    seen = Date.now();
    first = false;
    if (u === 'job.json') begun = true;
    if (u === 'alive') {
      const t = new URL(q.url, 'http://x').searchParams.get('t');
      ill = t ? (ill ?? { t, at: seen }) : null;
      s.writeHead(204);
      return s.end();
    } // the page is at work on its way to the job; t: what holds it up
    if (q.method === 'POST' && /^out\/[\w.-]+$/.test(u)) {
      const d = await body(q),
        n = u.slice(4);
      s.end('ok');
      return n === 'done.json' ? done(JSON.parse(d)) : onfile?.(n, d);
    }
    if (u === 'next' && next) {
      const d = JSON.stringify(await next());
      s.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      return s.end(d);
    }
    const own =
        u === 'job.json'
          ? Buffer.from(JSON.stringify({ ...job, files: Object.keys(files) }))
          : u.startsWith('in/')
            ? files[u.slice(3)]
            : null,
      p = path.join(root, path.normalize(u));
    if (own) {
      s.writeHead(200, { 'cache-control': 'no-store' });
      return s.end(own);
    }
    if (!p.startsWith(root + path.sep) || !fs.existsSync(p) || !fs.statSync(p).isFile()) {
      s.writeHead(404);
      return s.end();
    }
    s.writeHead(200, { 'content-type': TYPES[path.extname(p)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(p).pipe(s);
  });
  await new Promise((k) => server.listen(port, host, k));
  const at = (h) => `http://${h}:${server.address().port}/?job=${job.kind}${query}`,
    by = launch && chrome();
  const quit = () => {
    const c = child,
      at = folder;
    if (!c) return;
    child = null;
    c.removeAllListeners('exit');
    try {
      process.kill(process.platform === 'win32' ? c.pid : -c.pid, 'SIGKILL');
    } catch {
      c.kill('SIGKILL');
    }
    c.unref();
    for (const p of c.stdio) p?.destroy(); // nobody waits for a busy computer: a small helper throws the browser's folder away after it is gone
    spawn(
      process.execPath,
      [
        '-e',
        "setTimeout(() => { try { require('fs').rmSync(process.argv[1], { recursive: true, force: true, maxRetries: 12, retryDelay: 150 }); } catch {} }, 400)",
        at,
      ],
      { detached: true, stdio: 'ignore', windowsHide: true }
    )
      .on('error', () => {})
      .unref();
  };
  const open = () => {
    tries++;
    first = true;
    ill = null;
    seen = Date.now();
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'animality-tab-'));
    child = spawn(
      by,
      [
        '--headless=new',
        ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
        `--user-data-dir=${folder}`,
        `--window-size=${size}`,
        `--force-device-scale-factor=${scale}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--mute-audio',
        '--ignore-gpu-blocklist',
        '--enable-gpu',
        ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
        '--remote-debugging-pipe',
        at('localhost'),
      ],
      {
        detached: process.platform !== 'win32' /* a group of its own: its helpers end with it */,
        stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
      }
    );
    for (const p of child.stdio) p?.on('error', () => {});
    child.stdio[4]?.resume();
    /* the pipe: when this program is gone, for whatever reason, the browser ends too */ child.on('exit', () => {
      if (begun || tries > 2) return done({ ok: false, error: 'The browser closed before the work was done.' });
      seen = Date.now();
      quit();
      if (!closed) open();
    });
  };
  if (by) {
    open(); // a very busy computer: a browser may open and never show the page. It is started again, three times at most
    watch = setInterval(() => {
      if (begun) return clearInterval(watch);
      const t = Date.now();
      if (ill && t - ill.at > LIMITS.ill) {
        clearInterval(watch);
        return done({ ok: false, error: ill.t });
      }
      if (t - seen < (first ? LIMITS.first : LIMITS.quiet)) return;
      if (tries > 2) {
        clearInterval(watch);
        return done({ ok: false, error: 'The browser did not open the arena. Close other work on this computer and run it again.' });
      }
      seen = Date.now();
      quit();
      if (!closed) open();
    }, 1000);
  }
  return {
    at,
    opened: !!by,
    end,
    fail: (error) => done({ ok: false, error }),
    async close() {
      closed = true;
      clearInterval(watch);
      quit();
      server.closeAllConnections?.();
      server.close();
    },
  };
}
