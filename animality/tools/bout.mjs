// node tools/bout.mjs [seed] [seconds] [file for the picture]: one fight as text
import fs from 'node:fs';
import { getQuickJS } from 'quickjs-emscripten';
import { Fight, TICK } from '../sim/fight.mjs';
import { makeBrain } from '../sim/brain.mjs';
const dir = new URL('../creatures/', import.meta.url),
  file = (n) => JSON.parse(fs.readFileSync(new URL(n + '.json', dir))),
  src = (n) => fs.readFileSync(new URL(n + '.js', dir), 'utf8');
export const load = async (seed, names = ['orb', 'maw']) => {
  const Q = await getQuickJS();
  return new Fight({ files: names.map(file), brains: names.map((n, i) => makeBrain(Q, src(n), seed * 7 + i)), seed });
};
if (process.argv[1].endsWith('bout.mjs')) {
  const [seed = 1, sec = 120, out] = process.argv.slice(2),
    f = await load(+seed);
  const t0 = performance.now();
  let n = 0,
    max = 0;
  while (f.t < +sec && f.tick()) {
    n++;
    for (const b of f.bots) {
      const v = Math.sqrt(b.tree.v[3] ** 2 + b.tree.v[4] ** 2 + b.tree.v[5] ** 2);
      if (v > max) max = v;
      if (!Number.isFinite(v)) {
        console.log('LOST at', f.t);
        process.exit(1);
      }
    }
    if (n % 50 === 0 && process.env.V)
      console.log(
        f.t.toFixed(1),
        f.bots
          .map(
            (b) =>
              `${b.move.mode} [${[...b.tree.p].map((x) => x.toFixed(2))}] up ${b.tree.R[8].toFixed(2)} press ${b.pressure.toFixed(2)} legs ${b.move.legs.filter((l) => l.ok).length} dealt ${Math.round(b.dealt)}`
          )
          .join(' | ')
      );
  }
  for (const e of f.events) {
    if (['bodies', 'floor'].includes(e.type) || (e.type === 'blow' && e.push < 60)) continue;
    const { type, t, ...r } = e;
    console.log(t.toFixed(2).padStart(6), type.padEnd(6), JSON.stringify(r).slice(0, 170));
  }
  for (const b of f.bots) {
    console.log(
      b.file.name,
      'dealt J',
      Math.round(b.dealt),
      'limbs lost',
      b.limbs,
      'pressure',
      b.pressure.toFixed(2),
      'gear',
      b.all.map((g) => `${g.name} ${Math.round(g.hp)}/${g.full}`).join(' '),
      b.note,
      b.logs.slice(0, 5)
    );
    console.log(
      '   bites:',
      b.stats.hits
        .slice(0, 14)
        .map((h) => `${h.t}s ${h.tool} ${h.on} ${h.speed}m/s ${(h.depth * 100).toFixed(1)}cm ${h.J}J ${h.gear ?? ''}`)
        .join('; ')
    );
  }
  console.log(
    'end',
    JSON.stringify(f.over),
    'top speed',
    max.toFixed(1),
    `${((performance.now() - t0) / 1000).toFixed(1)} s for ${f.t.toFixed(0)} s`
  );
  if (out) {
    const { body } = await import('../sim/design.mjs');
    fs.writeFileSync(
      out,
      JSON.stringify({
        frames: f.frames.map((a) => [...a].map((x) => Math.round(x * 1000) / 1000)),
        bodies: f.events.filter((e) => e.type === 'bodies'),
        shapes: f.bots.map((b) => body(b.file).links.map((l) => ({ uid: l.uid, shapes: l.shapes }))),
      })
    );
  }
}
