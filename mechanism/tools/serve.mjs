// Builds the page and serves it on this computer, with the league behind it.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { robots, print, homeFights, valid } from '../server/files.mjs';
import { kit } from './kit.mjs';
import { League } from '../server/league.mjs';
import { api, listen } from '../server/http.mjs';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { admit } from '../sim/entry.mjs';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.md': 'text/markdown; charset=utf-8',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};
export async function make(root, out, { live = false, agents = false } = {}) {
  // the page as files; live: with a league behind it; agents: SKILL.md and arena.mjs lie beside it
  const web = path.join(root, 'web'),
    nm = path.join(root, 'node_modules');
  fs.mkdirSync(out, { recursive: true });
  const built = await build({
    entryPoints: ['boot', 'app', 'worker', 'smith'].map((n) => path.join(web, `${n}.js`)),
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
  const want = new Set(),
    files = [],
    O = Object.fromEntries(Object.entries(built.metafile.outputs).map(([k, v]) => [path.basename(k), v])),
    take = (n) => {
      if (want.has(n)) return;
      want.add(n);
      files.push([n, O[n].bytes]);
      for (const i of O[n].imports) if (i.kind === 'import-statement') take(path.basename(i.path));
    };
  take('app.js');
  take('worker.js'); // what the page needs before it can start, with sizes
  fs.writeFileSync(
    path.join(out, 'index.html'),
    fs
      .readFileSync(path.join(web, 'index.html'), 'utf8')
      .replace('<html ', `<html ${live ? 'data-live ' : ''}${agents ? 'data-kit ' : ''}data-files='${JSON.stringify(files)}' `)
  );
  fs.copyFileSync(path.join(web, 'style.css'), path.join(out, 'style.css'));
  fs.cpSync(path.join(web, 'img'), path.join(out, 'img'), { recursive: true });
  fs.cpSync(path.join(web, 'sound'), path.join(out, 'sound'), { recursive: true });
  fs.copyFileSync(path.join(nm, '@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2'), path.join(out, 'archivo.woff2'));
  fs.copyFileSync(
    path.join(nm, '@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm'),
    path.join(out, 'emscripten-module.wasm')
  );
  await RAPIER.init();
  const list = robots(root).filter(
      (r) => admit(r.file, RAPIER).ok
    ) /* a robot that the rules refuse cannot fight, so nobody may choose it */,
    pr = Object.fromEntries(list.map((r) => [r.id, print(r.file, root)]));
  fs.writeFileSync(
    path.join(out, 'robots.json'),
    JSON.stringify(
      list.map((r) => (fs.existsSync(path.join(web, 'img/robots', `${r.id}.webp`)) ? { ...r, picture: `img/robots/${r.id}.webp` } : r))
    )
  );
  fs.writeFileSync(path.join(out, 'league.json'), JSON.stringify(valid(homeFights(root), pr)));
}
export async function serve(
  root,
  port,
  { data = path.join(root, 'data'), threads = 1, site = `http://localhost:${port}`, seconds, out = path.join(root, 'dist') } = {}
) {
  fs.rmSync(out, { recursive: true, force: true });
  await make(root, out, { live: true });
  await kit(root, out, site);
  const league = await new League({ root, data, threads, seconds, log: console.log }).start(),
    answer = api(league);
  await listen(async (q, s) => {
    if (await answer(q, s)) return;
    let u;
    try {
      u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    } catch {
      s.writeHead(400);
      return s.end();
    }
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
  }, port);
  console.log(`http://localhost:${port}/`);
}
