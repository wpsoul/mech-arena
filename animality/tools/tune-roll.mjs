// A small random search for the roll-over that works for both creatures from any start. node tools/tune-roll.mjs seed seconds creature
import fs from 'node:fs';
import { make } from '../tests/walk.mjs';
import { World, DT } from '../sim/world.mjs';
import { ROLL } from '../sim/walk.mjs';
const START = { orb: [0.52, 0.72, 1.8, 0.2, -0.24, -0.8, -2.4, 1.3, -1.0, -1.5, 0.8], maw: [...ROLL] };
const files = [process.argv[4]].map((n) => JSON.parse(fs.readFileSync(new URL(`../creatures/${n}.json`, import.meta.url))));
let r = +process.argv[2] * 7919;
const rnd = () => {
  r = (r * 1103515245 + 12345) % 2147483648;
  return r / 2147483648;
};
const one = (f, way, cut, spin = 0) => {
  const w = new World({ half: 60, chamfer: 3 }),
    b = make(w, f, 0, 0, 0, 0),
    t = b.tree;
  t.p[2] = 0.45;
  const a = (3.14 + way) / 2;
  t.o.set([Math.sin(a), 0, 0, Math.cos(a)]);
  t.v[0] = spin;
  t.kin();
  t.speeds();
  let top = -1;
  if (cut) for (const l of b.move.legs) if (cut.includes(l.name)) l.ok = false;
  let up = 0;
  for (let e = 0; e < 3.4 / DT; e++) {
    if (e % 2 === 0) b.move.run(2 * DT);
    w.step();
    top = Math.max(top, t.R[8]);
    up = t.R[8] > 0.9 ? up + DT : 0;
    if (up > 0.25) return e * DT;
  }
  return 5 + 2 * (1 - top);
};
const base = files[0].rolling ?? START[process.argv[4]],
  wide = [0.25, 0.3, 0.4, 0.2, 0.35, 0.8, 1.0, 0.8, 1.0, 0.8, 0.8];
let best = [99, base];
const t0 = performance.now(),
  score = (p) => {
    files[0].rolling = p;
    let s = 0;
    for (const f of files)
      for (const [way, cut, q] of [
        [0, null],
        [0.4, process.argv[4] === 'orb' ? ['l1', 'r3'] : null],
        [-0.4, null],
        [0.1, null, 1.5],
      ]) {
        s += one(f, ...[way, cut], q);
        if (s > best[0]) return 99;
      }
    return s;
  };
let n = 0;
while (performance.now() - t0 < +process.argv[3] * 1000) {
  const from = n < 30 ? base : best[1],
    k = n < 30 ? 0.6 : 0.3,
    p = n ? from.map((x, i) => x + (rnd() - 0.5) * 2 * wide[i] * k) : base.slice(),
    s = score(p);
  n++;
  if (s < best[0]) best = [s, p];
}
console.log(best[0].toFixed(1), best[1].map((x) => x.toFixed(2)).join(','), n, 'tries');
