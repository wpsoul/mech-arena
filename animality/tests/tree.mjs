// Is the motion right? Momentum in free flight, energy of a swinging chain, the force in a hanging joint, a stack at rest.
import assert from 'node:assert';
import { Tree } from '../sim/tree.mjs';
import { World, DT } from '../sim/world.mjs';
const link = (parent, at, axis, m, c, x) => ({
  uid: 0,
  parent,
  at,
  axis,
  m,
  c,
  I: [0.002 + m * 0.01, 0.002 + m * 0.02, 0.002 + m * 0.015, 0.001, 0, 0],
  kp: 0,
  kd: 0,
  top: 0,
  lo: -99,
  hi: 99,
  arm: 0.01,
  drag: 0,
  shapes: [],
  ...x,
});
const mom = (t) => {
  t.kin();
  t.speeds();
  const M = [0, 0, 0],
    L = [0, 0, 0];
  let E = 0;
  for (let i = 0; i < t.n; i++) {
    const c = t.world(i, [...t.c.subarray(3 * i, 3 * i + 3)]),
      v = t.speed(i, c),
      m = t.m[i],
      w = [...t.V.subarray(6 * i, 6 * i + 3)],
      l = t.ldir(i, w),
      I = t.I.subarray(6 * i),
      h = [I[0] * l[0] + I[3] * l[1] + I[4] * l[2], I[3] * l[0] + I[1] * l[1] + I[5] * l[2], I[4] * l[0] + I[5] * l[1] + I[2] * l[2]],
      H = t.dir(i, h);
    for (let k = 0; k < 3; k++) M[k] += m * v[k];
    L[0] += c[1] * m * v[2] - c[2] * m * v[1] + H[0];
    L[1] += c[2] * m * v[0] - c[0] * m * v[2] + H[1];
    L[2] += c[0] * m * v[1] - c[1] * m * v[0] + H[2];
    E += 0.5 * m * (v[0] ** 2 + v[1] ** 2 + v[2] ** 2) + 0.5 * (w[0] * H[0] + w[1] * H[1] + w[2] * H[2]) + 9.81 * m * c[2];
  }
  return { M, L, E };
};
const s3 = Math.sqrt(1 / 3),
  t = new Tree([
    link(-1, [0, 0, 0], [0, 0, 1], 5, [0.02, 0, 0]),
    link(0, [0.2, 0, 0], [0, 1, 0], 2, [0.15, 0, 0], { arm: 0 }),
    link(1, [0.3, 0, 0], [s3, s3, s3], 1, [0.1, 0.05, 0], { arm: 0 }),
    link(0, [-0.2, 0.1, 0], [1, 0, 0], 1.5, [0, 0.2, 0], { arm: 0 }),
  ]);
t.p[2] = 50;
t.v.set([1, 2, -1, 0.5, 0.2, 3, 4, -5, 6]);
const a = mom(t),
  dt = 0.0005;
for (let k = 0; k < 1000; k++) {
  t.open(dt);
  t.close(dt);
}
const b = mom(t);
console.log(
  'free flight, half a second: push',
  b.M.map((x, i) => (x - a.M[i] - (i === 2 ? -9.81 * t.mass * 0.5 : 0)).toExponential(1)).join(' '),
  'energy',
  a.E.toFixed(3),
  '->',
  b.E.toFixed(3)
);
assert(Math.abs(b.E - a.E) < 0.004 * Math.abs(a.E));
assert(Math.abs(b.M[0] - a.M[0]) < 0.02);
// a chain hanging from a heavy base that stands on the floor: the load of the joint is the weight below it
const w = new World({ half: 6, chamfer: 3 }),
  cap = (x) => ({ id: 0, k: 'cap', a: [-x, 0, 0], b: [x, 0, 0], r0: 0.05, r1: 0.05 }),
  base = link(-1, [0, 0, 0], [0, 0, 1], 200, [0, 0, 0], {
    shapes: [{ id: 0, k: 'shell', at: [0, 0, 0], a: 0.5, b: 0.4, up: 0.2, down: 0.2, ky: 0, kz: 0, arch: 0, sq: 1 }],
  });
const u = w.add(
  new Tree([base, link(0, [0.7, 0, 0.5], [0, 1, 0], 10, [0.3, 0, 0], { kp: 4000, kd: 100, top: 9000, vmax: 20, lo: -3, hi: 3 })]),
  0
);
u.p[2] = 0.22;
for (let k = 0; k < 2400; k++) {
  w.step();
  if (process.argv[2] && k % 200 < 2)
    console.log(
      k,
      'z',
      u.p[2].toFixed(5),
      'tilt',
      u.o[0].toFixed(5),
      u.o[1].toFixed(5),
      'v',
      [...u.v].map((x) => x.toFixed(4)).join(' '),
      'touch',
      w.list.length,
      w.list.map((c) => c.f[0].toFixed(2)).join(' ')
    );
}
console.log(
  'at rest: height',
  u.p[2].toFixed(4),
  'speed',
  Math.max(...u.v).toExponential(1),
  'joint load N',
  u.load[6 + 5].toFixed(2),
  'moment',
  u.load[7].toFixed(2),
  'should be',
  (98.1).toFixed(2),
  (-9.81 * 10 * 0.3 * Math.cos(u.q[1])).toFixed(2),
  'motor',
  u.torque[1].toFixed(2)
);
assert(Math.abs(u.load[11] - 98.1) < 0.5);
assert(Math.abs(u.p[2] - 0.2) < 0.007);
const [p, q] = u.split(1);
console.log('split', p.n, q.n, p.mass, q.mass);
