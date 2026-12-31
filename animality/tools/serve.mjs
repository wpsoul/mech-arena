// node tools/serve.mjs [port] : builds the page into dist/ and shows it on this computer only
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { kit } from './kit.mjs';
import { admit } from '../sim/entry.mjs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript',
    '.md': 'text/markdown; charset=utf-8',
    '.css': 'text/css',
    '.json': 'application/json',
    '.wasm': 'application/wasm',
    '.woff2': 'font/woff2',
    '.bin': 'application/octet-stream',
    '.webp': 'image/webp',
    '.mp3': 'audio/mpeg',
  },
  HOME = ['orb', 'maw'],
  GUESTS = 'guests';
export async function make(root, out, site = 'http://localhost:8799/creatures', { guests = true, tools = true } = {}) {
  const web = path.join(root, 'web');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const built = await build({
    entryPoints: ['boot', 'app', 'worker', 'prepare'].map((n) => path.join(web, `${n}.js`)),
    bundle: true,
    splitting: true,
    metafile: true,
    chunkNames: 'part-[hash]',
    external: ['./app.js'],
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    outdir: out,
    minify: true,
    logLevel: 'error',
    define: { 'import.meta.url': 'import.meta.url' },
  });
  const O = Object.fromEntries(Object.entries(built.metafile.outputs).map(([k, v]) => [path.basename(k), v])),
    want = new Set(),
    files = [],
    take = (n) => {
      if (want.has(n)) return;
      want.add(n);
      files.push([n, O[n].bytes]);
      for (const i of O[n].imports) if (i.kind === 'import-statement') take(path.basename(i.path));
    };
  take('app.js');
  take('worker.js');
  for (const [a, b] of [
    ['node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2', 'archivo.woff2'],
    ['node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm', 'emscripten-module.wasm'],
    ['web/style.css', 'style.css'],
    ['CREDITS.md', 'CREDITS.md'],
  ]) {
    fs.copyFileSync(path.join(root, a), path.join(out, b));
    if (/wasm/.test(b)) files.push([b, fs.statSync(path.join(out, b)).size]);
  }
  fs.cpSync(path.join(web, 'img'), path.join(out, 'img'), { recursive: true });
  fs.cpSync(path.join(web, 'skins'), path.join(out, 'skins'), { recursive: true });
  fs.cpSync(path.join(web, 'sound'), path.join(out, 'sound'), { recursive: true });
  fs.writeFileSync(
    path.join(out, 'index.html'),
    fs.readFileSync(path.join(web, 'index.html'), 'utf8').replace('<html ', `<html data-files='${JSON.stringify(files)}' `)
  );
  const dir = path.join(root, 'creatures');
  const face = (id) => (fs.existsSync(path.join(web, 'img', 'robots', `${id}.webp`)) ? { picture: `img/robots/${id}.webp` } : {}),
    list = HOME.map((id) => ({
      id,
      ...face(id),
      file: { ...JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`))), program: fs.readFileSync(path.join(dir, `${id}.js`), 'utf8') },
    }));
  if (guests && fs.existsSync(path.join(root, GUESTS)))
    for (const id of fs.readdirSync(path.join(root, GUESTS)).sort()) {
      // robots that agents have built: the page fetches their models when somebody chooses them
      const from = path.join(root, GUESTS, id);
      if (!fs.existsSync(path.join(from, 'robot.json'))) continue;
      const { file, errors } = admit(
        Object.fromEntries(
          ['robot.json', 'program.js', 'model.glb', 'model-lite.glb'].map((n) => [n, new Uint8Array(fs.readFileSync(path.join(from, n)))])
        )
      );
      if (errors.length) throw new Error(`${id}: ${errors.join(' ')}`);
      const { own, ...f } = file;
      list.push({ id, ...face(id), models: `robots/${id}`, file: f });
      fs.mkdirSync(path.join(out, 'robots', id), { recursive: true });
      for (const n of ['model.glb', 'model-lite.glb']) fs.copyFileSync(path.join(from, n), path.join(out, 'robots', id, n));
    }
  fs.writeFileSync(path.join(out, 'robots.json'), JSON.stringify(list));
  fs.writeFileSync(path.join(out, 'files.json'), JSON.stringify(listed(out)));
  if (tools) {
    await kit(root, out, site);
    const g = path.join(root, 'forge', 'animality-arena.glforge');
    if (fs.existsSync(g)) fs.copyFileSync(g, path.join(out, 'animality-arena.glforge'));
  } // the kit fetches these files when it needs the arena
}
export function listed(out) {
  const list = {},
    walk = (d) => {
      for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, f.name);
        if (d === out && f.name === 'robots') continue;
        /* an agent's own page needs only Orb and Maw */ if (f.isDirectory()) walk(p);
        else
          list[path.relative(out, p).split(path.sep).join('/')] = [
            fs.statSync(p).size,
            crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 16),
          ];
      }
    };
  walk(out);
  return list;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.join(import.meta.dirname, '..'),
    out = path.join(root, 'dist'),
    port = +(process.argv[2] ?? 8799);
  await make(root, out);
  http
    .createServer((q, s) => {
      let u;
      try {
        u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
      } catch {
        s.writeHead(400);
        return s.end();
      }
      if (u === '/creatures') {
        s.writeHead(301, { location: '/creatures/' });
        return s.end();
      }
      u = u.replace(/^\/creatures\//, '/');
      const f = path.join(out, path.normalize(u === '/' ? '/index.html' : u));
      if (!f.startsWith(out + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) {
        s.writeHead(404);
        return s.end();
      }
      s.writeHead(200, {
        'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      });
      fs.createReadStream(f).pipe(s);
    })
    .listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}/creatures/`));
}
