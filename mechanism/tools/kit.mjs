// The arena for other people's agents: SKILL.md and one file, arena.mjs, that needs nothing but Node.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
export async function kit(root, out, site) {
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8'),
    skill = read('SKILL.md').replaceAll('https://arena.greenlightdash.pro/mechanism', site),
    files = { 'SKILL.md': skill },
    robots = {};
  for (const f of fs.readdirSync(path.join(root, 'rules'))) files[`rules/${f}`] = read(`rules/${f}`);
  for (const r of ['anvil', 'shovel', 'grip', 'strider']) {
    for (const f of ['robot.json', 'brain.js']) files[`robots/${r}/${f}`] = read(`robots/${r}/${f}`);
    robots[r] = { blueprint: JSON.parse(files[`robots/${r}/robot.json`]), brain: files[`robots/${r}/brain.js`] };
  }
  const quick = {
    name: 'quickjs',
    setup(b) {
      b.onResolve({ filter: /^quickjs-emscripten$/ }, () => ({ path: 'quick', namespace: 'kit' }));
      b.onLoad({ filter: /.*/, namespace: 'kit' }, () => ({
        resolveDir: root,
        contents:
          "import { newQuickJSWASMModuleFromVariant, newVariant } from 'quickjs-emscripten-core'; import V from '@jitl/quickjs-wasmfile-release-sync'; import wasm from '@jitl/quickjs-wasmfile-release-sync/wasm'; export const newQuickJSWASMModule = () => newQuickJSWASMModuleFromVariant(newVariant(V, { wasmBinary: wasm }));",
      }));
      b.onResolve({ filter: /tools\/(league|serve)\.mjs$/ }, (a) => ({ path: a.path, external: true }));
    },
  };
  await build({
    entryPoints: [path.join(root, 'arena.mjs')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    minify: true,
    legalComments: 'none',
    logLevel: 'error',
    outfile: path.join(out, 'arena.mjs'),
    loader: { '.wasm': 'binary' },
    plugins: [quick],
    define: { __KIT__: JSON.stringify({ site, files, robots }) },
  });
  fs.writeFileSync(path.join(out, 'SKILL.md'), skill);
}
