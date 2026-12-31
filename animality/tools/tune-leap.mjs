// A small random search for a leap that arrives where it was sent, level. node tools/tune-leap.mjs seed seconds creature
import fs from 'node:fs';
import { make } from '../tests/walk.mjs';
import { World, DT } from '../sim/world.mjs';
import { LEAP } from '../sim/walk.mjs';
const f = JSON.parse(fs.readFileSync(new URL(`../creatures/${process.argv[4]}.json`, import.meta.url)));
let r = +process.argv[2] * 7919;
const rnd = () => {
  r = (r * 1103515245 + 12345) % 2147483648;
  return r / 2147483648;
};
const start = (() => {
  const w = new World({ half: 60, chamfer: 3 });
  return w;
})();
const one = (d, y, z, T, vx, ahead, say) => {
  const w = new World({ half: 60, chamfer: 3 }),
    b = make(w, f, 0, 0, 0, 0),
    t = b.tree,
    m = b.move;
  m.cmd.x = ahead;
  m.cmd.y = vx;
  for (const L of t.links) if (L.limb === 'jaw') m.set(L.uid, -0.8, 12);
  /* at a run and with the jaw open, as in a fight */ for (let e = 0; e < 0.35 / DT; e++) {
    if (e % 2 === 0) m.run(2 * DT);
    w.step();
  }
  const y0 = t.p[1],
    x0 = t.p[0];
  d += x0;
  m.jump([d, y + y0, z], T);
  let least = 1;
  let fly = 0,
    cost = 0,
    off = 0,
    top = 0;
  for (let e = 0; e < 1.3 / DT; e++) {
    if (e % 2 === 0) m.run(2 * DT);
    if (m.leap?.phase === 'fly' && !fly) {
      fly = w.t;
      off = m.C[2];
    }
    if (m.C) top = Math.max(top, m.C[2]);
    w.step();
    least = Math.min(least, t.R[8]);
    if (fly && !cost && w.t - fly > T * 0.92) {
      const c = m.C,
        miss = Math.sqrt((c[0] - d) ** 2 + (c[1] - y - y0) ** 2 + ((c[2] - z - 0.05) * 1.2) ** 2),
        nose = Math.asin(Math.max(-1, Math.min(1, t.R[2]))),
        roll = Math.asin(Math.max(-1, Math.min(1, t.R[5])));
      if (say)
        console.log(
          d,
          y,
          z,
          'off at',
          off.toFixed(2),
          'top',
          top.toFixed(2),
          'miss',
          miss.toFixed(2),
          'nose',
          (nose * 57).toFixed(0),
          'roll',
          (roll * 57).toFixed(0),
          'after',
          (fly - 0.35).toFixed(2)
        );
      cost = miss + Math.abs(nose + 0.1) * 0.8 + Math.abs(roll) * 0.8 + fly * 0.5 + Math.max(0, top - Math.max(off, z) - 0.26) * 4;
    }
  }
  if (say) console.log('   least up', least.toFixed(2), 'at the end', t.R[8].toFixed(2), m.mode);
  return cost ? cost + (1 - t.R[8]) + 2 * Math.max(0, 0.9 - least) : 4;
}; // the last part: does it stand on its feet afterwards?
const cases =
    process.argv[4] === 'orb'
      ? [
          [1.3, 0, 0.88, 0.42, 0, 0],
          [1.6, 0.2, 0.88, 0.42, 1.5, 0],
          [1.9, -0.2, 0.88, 0.43, -1.5, 0],
          [2.2, 0, 0.85, 0.46, 0, 0],
        ]
      : [
          [0.6, 0, 0.72, 0.36, 0, 1],
          [1.1, 0, 0.62, 0.36, 0, 2.4],
          [1.5, 0.1, 0.62, 0.4, 0.8, 2],
          [1.9, -0.1, 0.62, 0.44, -0.8, 2.6],
        ],
  base = f.spring ?? [...LEAP],
  wide = [0.8, 0.25, 0.25, 60, 0.4, 0.03, 0.07];
const score = (p, say) => {
  f.spring = p;
  let s = 0;
  for (const c of cases) {
    s += one(...c, say);
    if (s > best[0]) return 99;
  }
  return s;
};
let best = [99, base];
const t0 = performance.now();
let n = 0;
while (performance.now() - t0 < +process.argv[3] * 1000) {
  const p = n ? best[1].map((x, i) => x + (rnd() - 0.5) * 2 * wide[i] * (n < 25 ? 1 : 0.4)) : base.slice();
  p[5] = Math.max(0.012, p[5]);
  const s = score(p);
  n++;
  if (s < best[0]) best = [s, p];
}
best[0] += 1e-6;
console.log(best[0].toFixed(2), best[1].map((x) => x.toFixed(3)).join(','), n, 'tries');
const b = best[1];
best = [99, b];
if (process.argv[5]) score(b, true);
