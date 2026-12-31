// What a robot rests on besides its shapes: the points of its visible body that reach out of them. So nothing that is seen sinks into the floor or the walls.
import { DIRS } from './shape.mjs';
import { off } from './model.mjs';
const OUT = 0.012,
  FOOT = 0.03,
  APART = 0.02,
  MOST = 28,
  O = [0, 0, 0, 0],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function footing(link, P) {
  // P: the vertices of the part in the axes of its link, [x, y, z, x, y, z, ...]; a list of points, or null
  const n = P.length / 3,
    d = link.dir,
    cap = link.shapes[0],
    long = d && cap?.k === 'cap' ? Math.sqrt(dot(cap.b, cap.b)) : 0,
    best = new Set(),
    far = (dir, a, b) => {
      let m = -1e9,
        w = -1;
      for (let i = 0; i < n; i++) {
        const p = [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
        if (a !== undefined) {
          const s = dot(p, d);
          if (s < a || s > b) continue;
        }
        const v = dot(p, dir);
        if (v > m + 1e-6) {
          m = v;
          w = i;
        }
      }
      if (w >= 0) best.add(w);
    };
  for (const q of DIRS) far(q);
  if (long) {
    const u = Math.abs(d[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0],
      x = [u[1] * d[2] - u[2] * d[1], u[2] * d[0] - u[0] * d[2], u[0] * d[1] - u[1] * d[0]],
      l = 1 / Math.sqrt(dot(x, x)),
      X = x.map((v) => v * l),
      Y = [d[1] * X[2] - d[2] * X[1], d[2] * X[0] - d[0] * X[2], d[0] * X[1] - d[1] * X[0]],
      N = Math.max(1, Math.min(8, Math.round(long / 0.06))),
      h = Math.SQRT1_2;
    for (let k = 0; k < N; k++)
      for (const [a, b] of [
        [1, 0],
        [h, h],
        [0, 1],
        [-h, h],
        [-1, 0],
        [-h, -h],
        [0, -1],
        [h, -h],
      ])
        far(
          X.map((v, i) => a * v + b * Y[i]),
          (long * k) / N,
          (long * (k + 1)) / N
        );
  } // a tube may be cut anywhere: each length of it has points of its own
  const list = [...best]
      .map((i) => {
        const p = [P[3 * i], P[3 * i + 1], P[3 * i + 2]].map((v) => Math.round(v * 1000) / 1000);
        return { i, p, o: Math.round(off(link, p, O) * 1e4) / 1e4 };
      })
      .filter(({ p, o }) => o > (link.kind === 'tibia' && dot(p, d) > long - 0.06 ? FOOT : OUT))
      .sort((a, b) => b.o - a.o || a.i - b.i),
    keep = []; // the foot itself stays where the walk puts it
  const D = list.map(() => 1e9);
  for (let w = 0; list.length && keep.length < MOST && D[w] > APART * APART;) {
    const c = list[w].p;
    keep.push(c);
    w = 0;
    for (let i = 0; i < list.length; i++) {
      const q = list[i].p,
        d = (c[0] - q[0]) * (c[0] - q[0]) + (c[1] - q[1]) * (c[1] - q[1]) + (c[2] - q[2]) * (c[2] - q[2]);
      if (d < D[i]) D[i] = d;
      if (D[i] > D[w]) w = i;
    }
  }
  /* spread as far apart as they go */ return keep.length ? keep : null;
}
export function floorOf(glb, body) {
  const o = {};
  for (const l of body.links) {
    const P = [];
    for (const p of glb.prims) if (p.names.includes(l.name)) for (const v of p.P) P.push(v);
    const f = P.length && l.shapes.length ? footing(l, P) : null;
    if (f) o[l.name] = f;
  }
  return o;
}
