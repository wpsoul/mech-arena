// The robots that come with the arena, and the fingerprint that ties a result to a robot, the rules and the simulation.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
// A folder with an empty file `sparring` holds a partner for tests and for the kit: it does not fight in the league and is not shown.
export const sparring = (root, id) => {
  try {
    const dir = path.join(root, 'robots', id);
    return {
      ...JSON.parse(fs.readFileSync(path.join(dir, 'robot.json'), 'utf8')),
      brainSource: fs.readFileSync(path.join(dir, 'brain.js'), 'utf8'),
    };
  } catch {
    return null;
  }
};
export const robots = (root) =>
  fs
    .readdirSync(path.join(root, 'robots'))
    .filter((d) => fs.existsSync(path.join(root, 'robots', d, 'robot.json')) && !fs.existsSync(path.join(root, 'robots', d, 'sparring')))
    .flatMap((id) => {
      try {
        const dir = path.join(root, 'robots', id),
          bp = JSON.parse(fs.readFileSync(path.join(dir, 'robot.json'), 'utf8'));
        return [{ id, file: { ...bp, brainSource: fs.readFileSync(path.join(dir, path.basename(bp.brain ?? 'brain.js')), 'utf8') } }];
      } catch {
        return [];
      }
    })
    .sort((a, b) => (a.file.agent === 'house') - (b.file.agent === 'house') || a.id.localeCompare(b.id));
let memo;
const rules = (root) =>
  (memo ??= [
    'rules/league.json',
    'rules/materials.json',
    'rules/catalog.json',
    'rules/fasteners.json',
    'sim/fight.mjs',
    'sim/blow.mjs',
    'sim/crash.mjs',
    'sim/steel.mjs',
    'sim/steel.wasm.mjs',
    'sim/grid.mjs',
    'sim/build.mjs',
    'sim/brain.mjs',
    'sim/geometry.mjs',
    'sim/dmath.mjs',
  ]
    .map((f) => fs.readFileSync(path.join(root, f), 'utf8'))
    .join('')); // a change of rules makes old results void
export const print = (file, root) => createHash('sha256').update(JSON.stringify(file)).update(rules(root)).digest('hex').slice(0, 12);
export const homeFights = (root) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'league.json'), 'utf8')).fights;
  } catch {
    return [];
  }
}; // fights of the arena's own robots, computed beforehand
export const valid = (fights, prints) => fights.filter((f) => prints[f.a] && prints[f.a] === f.pa && prints[f.b] === f.pb);
