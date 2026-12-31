// The camera on four recorded fights (tests/paths.json, made with tools/paths.mjs): no drawing, takes a second.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Vector3 } from 'three';
import { Crew, follow } from '../web/crew.js';
const fights = JSON.parse(fs.readFileSync(new URL('./paths.json', import.meta.url))),
  V = (p, i) => new Vector3(p[i], p[i + 1], p[i + 2]);
function watch(F, mode, aspect, ahead) {
  // plays a fight as the page does: the computation runs a little ahead of the picture
  const C = new Crew(),
    T = (F.path.length - 1) / 10,
    cuts = [];
  let g = 0,
    h = 0,
    v = null,
    id = null,
    fast = 0;
  for (let t = 0; t < T; t += 1 / 60) {
    const e = Math.min(T, 0.8 + t * ahead);
    for (; h < F.hits.length && F.hits[h][0] <= e; h++) C.know(...F.hits[h]);
    for (const b of F.breaks ?? []) if (b <= e && !C.breaks.includes(b)) C.breaks.push(b);
    for (; g < F.path.length && g * 0.1 <= e; g++) C.put(V(F.path[g], 0), V(F.path[g], 3));
    const s = C.shot(mode, t, aspect);
    if (id !== s.id) {
      if (id !== null) cuts.push(t);
      id = s.id;
      v = { az: s.az, el: s.el, tan: s.tan, d: s.dist };
      continue;
    }
    const az = v.az;
    follow(v, s, 1 / 60);
    fast = Math.max(fast, Math.abs(Math.atan2(Math.sin(v.az - az), Math.cos(v.az - az))) * 60);
  }
  return { cuts, fast, T };
}
for (const [aspect, name] of [
  [1.9, 'wide'],
  [0.62, 'phone'],
])
  for (const ahead of [1.7, 1.05])
    test(`${name} picture, computing ${ahead} x as fast as it plays: no cut near a blow, few cuts, no whip`, () => {
      let n = 0,
        time = 0;
      for (const F of fights)
        for (const mode of ['auto', 'A', 'B']) {
          const { cuts, fast, T } = watch(F, mode, aspect, ahead);
          n += cuts.length;
          time += T;
          assert.ok(fast < 1.3, `${F.who} ${mode}: turns ${fast}`);
          for (const t of cuts) {
            for (const [x, e] of F.hits)
              if (e > 150) assert.ok(t <= x - 0.3 || t >= x + 0.4, `${F.who} ${mode}: cut at ${t.toFixed(2)}, blow of ${e} J at ${x}`);
            for (const [x, e] of F.hits)
              if (e > 600)
                assert.ok(t <= x - 0.8 || t >= x + 0.8, `${F.who} ${mode}: cut at ${t.toFixed(2)}, strong blow of ${e} J at ${x}`);
            const p = F.path[Math.round(t * 10)];
            assert.ok(Math.max(p[2], p[5]) < 0.4, `${F.who} ${mode}: cut at ${t.toFixed(2)} while a robot flies`);
          }
        }
      assert.ok(n < time / 8, `${n} cuts in ${time} s`);
      console.log(`${name} ${ahead}: ${n} cuts in ${time.toFixed(0)} s`);
    });
test('a restart: the picture is cut at that very moment, and nobody turns towards the new places before it', () => {
  for (let i = 0; i < fights.length; i++) {
    const a = fights[i],
      b = fights[(i + 1) % fights.length],
      T = 20,
      F = {
        who: `${a.who} then ${b.who}`,
        path: a.path.slice(0, T * 10).concat(b.path.slice(0, 200)),
        hits: a.hits.filter((h) => h[0] < T).concat(b.hits.filter((h) => h[0] < 19).map(([t, e]) => [t + T, e])),
        breaks: [T],
      };
    for (const mode of ['auto', 'A', 'B']) {
      const { cuts, fast } = watch(F, mode, 1.9, 1.7);
      assert.ok(
        cuts.some((t) => Math.abs(t - T) < 0.13),
        `${F.who} ${mode}: cuts at ${cuts.map((t) => t.toFixed(2))}`
      );
      assert.ok(fast < 1.3, `${F.who} ${mode}: turns ${fast}`);
    }
  }
});
