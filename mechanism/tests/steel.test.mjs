// The translated inner loops of the impact solver do the same sums as the plain ones, bit for bit, and are up to date.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { Crash } from '../sim/crash.mjs';
import { LAYOUT } from '../sim/steel.mjs';
import { CODE } from '../sim/steel.wasm.mjs';
import { translate } from '../tools/steel.mjs';
const root = path.join(import.meta.dirname, '..');
test('sim/steel.wasm.mjs was made from the present sim/steel.mjs', () =>
  assert.equal(
    Buffer.from(translate(fs.readFileSync(path.join(root, 'sim/steel.mjs'), 'utf8'))).toString('base64'),
    CODE,
    'run node tools/steel.mjs'
  ));
test('plain and translated loops give the same bits', () => {
  let s = 7;
  const rnd = () => {
      s = (s * 48271) % 2147483647;
      return s / 2147483647;
    },
    near = (a) => (rnd() - 0.5) * a,
    made = [true, false].map((plain) => {
      s = 7;
      const C = new Crash(plain),
        W = 9,
        H = 8;
      for (let i = 0; i < W * H; i++) {
        const m = 0.05 + 0.1 * rnd(),
          j = 4e-5;
        C.node(
          m,
          [1 / j, 0, 0, 0, 1 / j, 0, 0, 0, 1 / j],
          [(i % W) * 0.04, Math.floor(i / W) * 0.04, 0.02 + 0.01 * rnd()],
          [near(2), near(2), -1 - rnd()],
          [near(9), near(9), near(9)],
          [0.01, 0.01, -0.02],
          i,
          [j, 0, 0, 0, j, 0, 0, 0, j],
          i % 7 === 0
        );
        if (i % 11 === 3) C.tyre[i] = 3e6;
      }
      const rotor = C.node(
        4,
        [80, 0, 0, 0, 80, 0, 0, 0, 40],
        [0.16, -0.12, 0.08],
        [0, 3, 0],
        [0, 0, 600],
        [0, 0, -0.05],
        'rotor',
        [0.0125, 0, 0, 0, 0.0125, 0, 0, 0, 0.025],
        true,
        { u: [0, 0, 1], Ja: 0.025, Jt: 0.0125 }
      );
      const joint = (a, b, n, o = {}) => {
        const k = 4e7,
          cap = 9000 + 9000 * rnd();
        C.bond(
          a,
          b,
          [0, 1, 2].map((q) => (C.x[a * 3 + q] + C.x[b * 3 + q]) / 2),
          n,
          [0, 0, 1],
          {
            k: [k, k * 0.4, k * 0.3, k * 1e-4, k * 1e-4, k * 2e-4],
            cap: [cap, cap, cap * 0.6, cap * 0.01, cap * 0.01, cap * 0.02],
            work: 4 + 9 * rnd(),
            hard: 0.4 * rnd(),
            ...o,
          },
          null,
          0,
          rnd() < 0.2
        );
      };
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          if (x + 1 < W) joint(i, i + 1, [1, 0, 0]);
          if (y + 1 < H) joint(i, i + W, [0, 1, 0]);
        }
      joint(0, rotor, [0, 0, 1]);
      joint(8, rotor, [0, 0, 1]);
      const r = C.run(
        {
          r: rotor,
          first: 4,
          targets: [2, 3, 4, 5, 6],
          at: [0.16, -0.01, 0.03],
          dir: [-1, 0, 0],
          out: [0, 1, 0],
          R: 0.11,
          w: 20,
          b: 6,
          u: 1200,
          L: 0.05,
          H: 12,
          R2: 0,
        },
        { floor: true, max: 0.004 }
      );
      return { C, r };
    }),
    [a, b] = made;
  assert.deepEqual(a.r, b.r);
  assert.ok(a.r.steps > 400 && a.r.bent > 1, `the blow has to bend something: ${JSON.stringify(a.r)}`);
  let torn = 0;
  for (let i = 0; i < a.C.m; i++) torn += 1 - a.C.on[i];
  assert.ok(torn > 0, 'and to tear something');
  for (const k in LAYOUT)
    for (let i = 0; i < a.C[k].length; i++) if (!Object.is(a.C[k][i], b.C[k][i])) assert.fail(`${k}[${i}]: ${a.C[k][i]} and ${b.C[k][i]}`);
});
