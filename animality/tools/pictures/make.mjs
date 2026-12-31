// node tools/pictures/make.mjs <folder with a cut robot: robot.json raw.glb model.glb> <second robot> [out] : pictures of the upload page, web/img/*.webp
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { build } from 'esbuild';
const root = path.join(import.meta.dirname, '../..'),
  dist = path.join(root, 'dist'),
  [a, b] = process.argv.slice(2),
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pictures-'));
await build({
  entryPoints: [path.join(import.meta.dirname, 'page.js')],
  bundle: true,
  format: 'esm',
  outfile: path.join(tmp, 'pictures.js'),
  logLevel: 'error',
});
const IN = {
    'robot.json': `${a}/robot.json`,
    'raw.glb': `${a}/raw.glb`,
    'model.glb': `${a}/model.glb`,
    'o.json': `${b}/robot.json`,
    'o.glb': `${b}/raw.glb`,
  },
  T = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.wasm': 'application/wasm',
    '.json': 'application/json',
    '.webp': 'image/webp',
  };
let end;
const done = new Promise((k) => {
  end = k;
});
const s = http
  .createServer((q, r) => {
    const u = new URL(q.url, 'http://x').pathname.slice(1) || 'index.html';
    if (q.method === 'POST') {
      const L = [];
      q.on('data', (d) => L.push(d));
      return q.on('end', () => {
        r.end();
        const d = Buffer.concat(L),
          n = path.basename(u);
        if (n === 'done') return end(d.toString());
        fs.writeFileSync(path.join(tmp, n), d);
      });
    }
    const f = u === 'pictures.js' ? path.join(tmp, u) : u.startsWith('in/') ? IN[u.slice(3)] : path.join(dist, u);
    if (!f || !fs.existsSync(f)) {
      r.writeHead(404);
      return r.end();
    }
    r.writeHead(200, { 'content-type': T[path.extname(f)] ?? 'application/octet-stream' });
    let d = fs.readFileSync(f);
    if (u === 'index.html') d = d.toString().replace('</body>', '<script type="module" src="pictures.js"></script></body>');
    r.end(d);
  })
  .listen(0, '127.0.0.1', () => {
    const c = spawn(
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        [
          '--headless=new',
          '--use-angle=metal',
          `--user-data-dir=${tmp}/tab`,
          '--window-size=1500,1300',
          '--no-first-run',
          '--mute-audio',
          `http://localhost:${s.address().port}/?lite=0`,
        ],
        { stdio: 'ignore' }
      ),
      late = setTimeout(() => end('too late'), 110000);
    done.then((m) => {
      clearTimeout(late);
      console.log(m);
      c.kill();
      s.closeAllConnections();
      s.close();
      for (const n of ['step1', 'step2', 'step3', 'own', 'orb', 'maw']) {
        const p = path.join(tmp, `${n}.png`);
        if (fs.existsSync(p))
          execFileSync('cwebp', ['-quiet', '-q', '82', '-resize', '640', '480', p, '-o', path.join(root, 'web/img', `${n}.webp`)]);
      }
      setTimeout(() => fs.rmSync(tmp, { recursive: true, force: true }), 1500);
    });
  });
