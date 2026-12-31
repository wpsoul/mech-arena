// node tools/forge.mjs <new folder> [site] : the arena as a Forge project, in which an agent looks at its own robot and measures it
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { make } from './serve.mjs';
const root = path.join(import.meta.dirname, '..'),
  out = path.resolve(process.argv[2]),
  site = process.argv[3],
  scene = path.join(out, 'scene'),
  forge = (...a) => execFileSync(process.execPath, [process.env.FORGE_CLI, ...a], { encoding: 'utf8' });
if (!fs.existsSync(out)) forge('init', out);
const tmp = path.join(out, '..', `.page-${process.pid}`);
await make(root, tmp, site, { guests: false });
fs.rmSync(path.join(tmp, 'animality-arena.glforge'), { force: true });
/* the finished project of last time does not belong into the new one */ fs.rmSync(path.join(scene, 'arena'), {
  recursive: true,
  force: true,
});
fs.cpSync(tmp, path.join(scene, 'arena'), { recursive: true });
fs.rmSync(tmp, { recursive: true, force: true });
for (const n of ['animality.mjs', 'SKILL.md']) fs.renameSync(path.join(scene, 'arena', n), path.join(scene, n));
fs.rmSync(path.join(scene, 'arena', 'img'), { recursive: true, force: true });
for (const n of ['render.mjs', 'forge.json', 'moves.js', 'PROJECT_NOTES.md'])
  if (fs.existsSync(path.join(root, 'forge', n))) fs.copyFileSync(path.join(root, 'forge', n), path.join(scene, n));
fs.copyFileSync(path.join(root, 'tab.mjs'), path.join(scene, 'tab.mjs'));
fs.copyFileSync(path.join(root, 'CREDITS.md'), path.join(scene, 'CREDITS.md'));
const mine = path.join(scene, 'robots', 'mine');
if (!fs.existsSync(mine)) {
  fs.mkdirSync(mine, { recursive: true });
  fs.writeFileSync(
    path.join(mine, 'robot.json'),
    fs.readFileSync(path.join(root, 'creatures/orb.json'), 'utf8').replace('"name": "Orb"', '"name": "My robot"')
  );
  fs.copyFileSync(path.join(root, 'creatures/orb.js'), path.join(mine, 'program.js'));
}
const S = JSON.parse(forge('inspect', out, '--json'));
if (!S.state.objectTakes?.length)
  forge(
    'edit',
    out,
    JSON.stringify({
      take: {
        action: 'create',
        name: 'Show',
        fields: [
          { item: 'scene', path: 'values.show' },
          { item: 'scene', path: 'values.seed' },
        ],
        variants: [
          ['Moves', 5],
          ['Fight with Orb', 7],
          ['Fight with Maw', 5],
          ['Speed', 5],
        ].map(([name, seed]) => ({
          name,
          set: { 'values.show': name, 'values.seed': seed },
        })) /* each fight begins with a number worth seeing */,
      },
    }),
    '--stamp',
    S.stamp
  );
const d = JSON.parse(forge('inspect', out, '--json'));
console.log(
  d.compatibility.ready ? 'ready' : d.compatibility.reasons,
  d.state.objectTakes.map((t) => `${t.name}: ${t.variants.map((v) => v.name).join(', ')}`).join('\n')
);
