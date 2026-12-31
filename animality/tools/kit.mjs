// Animality for other people's agents: SKILL.md and one file, animality.mjs, that needs nothing but Node.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
export async function kit(root, out, site, page = site) {
  // page: where the files of the arena's page lie, when they have a folder of their own
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8'),
    skill = read('SKILL.md').replaceAll('https://arena.greenlightdash.pro/animality', site),
    files = { 'SKILL.md': skill },
    robots = {};
  for (const r of ['orb', 'maw']) {
    robots[r] = { 'robot.json': read(`creatures/${r}.json`), 'program.js': read(`creatures/${r}.js`) };
    for (const [n, t] of Object.entries(robots[r])) files[`robots/${r}/${n}`] = t;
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
    },
  };
  await build({
    entryPoints: [path.join(root, 'animality.mjs')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    minify: true,
    legalComments: 'none',
    logLevel: 'error',
    outfile: path.join(out, 'animality.mjs'),
    loader: { '.wasm': 'binary' },
    plugins: [quick],
    define: { __KIT__: JSON.stringify({ site, page, files, robots }) },
  });
  fs.writeFileSync(path.join(out, 'SKILL.md'), skill);
}
