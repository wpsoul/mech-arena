// The skeleton of a design as a plain .glb: every shape in its place, in metres, named by its part. An agent that models the body itself builds over it.
import { level } from './shape.mjs';
import { posed, poseOf } from './model.mjs';
import { writeGlb } from './glb.mjs';
const unit = (v) => {
    const l = Math.hypot(...v) || 1;
    return v.map((x) => x / l);
  },
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function grid(at, rows, cols) {
  // a closed skin from places on a ball: row 0 and the last row are its poles
  const P = [],
    I = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c < cols; c++) P.push(...at((Math.PI * r) / rows, (2 * Math.PI * c) / cols));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const a = r * cols + c,
        b = r * cols + ((c + 1) % cols),
        d = a + cols,
        e = b + cols;
      if (r) I.push(a, d, b);
      if (r < rows - 1) I.push(b, d, e);
    }
  return { P, I };
}
const shell = (s) =>
  grid(
    (u, v) => {
      const d = [Math.sin(u) * Math.cos(v), Math.sin(u) * Math.sin(v), Math.cos(u)];
      let lo = 0,
        hi = 2;
      for (let i = 0; i < 26; i++) {
        const m = (lo + hi) / 2;
        if (level(s, s.at[0] + d[0] * m, s.at[1] + d[1] * m, s.at[2] + d[2] * m) < 1) lo = m;
        else hi = m;
      }
      return d.map((x, k) => s.at[k] + x * lo);
    },
    16,
    24
  );
const tube = (s) => {
  const w = unit(s.b.map((x, k) => x - s.a[k])),
    x = unit(cross(Math.abs(w[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], w)),
    y = cross(w, x);
  return grid(
    (u, v) => {
      const far = u < Math.PI / 2,
        c = far ? s.b : s.a,
        r = far ? s.r1 : s.r0;
      return [0, 1, 2].map((k) => c[k] + r * (Math.cos(u) * w[k] + Math.sin(u) * (Math.cos(v) * x[k] + Math.sin(v) * y[k])));
    },
    9,
    16
  );
};
export function bones(file, body) {
  // { glb, places: [{ name, joint, axis }] }: x forward, y left, z up
  const F = posed(body, poseOf(file)),
    parts = [],
    places = [];
  body.links.forEach((l, i) => {
    const { R, t } = F[i],
      world = (p, o = t) => [0, 1, 2].map((r) => o[r] + R[3 * r] * p[0] + R[3 * r + 1] * p[1] + R[3 * r + 2] * p[2]),
      P = [],
      I = [],
      M = l.shapes.some((s) => s.tool && s.tool !== 'foot') ? 1 : 0;
    for (const s of l.shapes) {
      const g = s.k === 'shell' ? shell({ ky: 0, kz: 0, arch: 0, sq: 0.5, ...s }) : tube(s),
        n = P.length / 3;
      for (let k = 0; k < g.P.length; k += 3) P.push(...world(g.P.slice(k, k + 3)));
      for (const q of g.I) I.push(q + n);
    }
    const N = new Float32Array(P.length);
    for (let k = 0; k < I.length; k += 3) {
      const [a, b, c] = [I[k], I[k + 1], I[k + 2]].map((q) => P.slice(3 * q, 3 * q + 3)),
        n = cross(
          b.map((x, j) => x - a[j]),
          c.map((x, j) => x - a[j])
        );
      for (const q of [I[k], I[k + 1], I[k + 2]]) for (let j = 0; j < 3; j++) N[3 * q + j] += n[j];
    }
    for (let k = 0; k < N.length; k += 3) {
      const h = Math.hypot(N[k], N[k + 1], N[k + 2]) || 1;
      for (let j = 0; j < 3; j++) N[k + j] /= h;
    }
    parts.push({ name: l.name, P: Float32Array.from(P), N, U: new Float32Array((P.length / 3) * 2), I: Uint32Array.from(I), mat: M });
    places.push({
      name: l.name,
      joint: t.map((x) => +x.toFixed(3)),
      axis: l.parent < 0 ? null : world(l.axis, [0, 0, 0]).map((x) => +x.toFixed(2)),
    });
  });
  const plain = (name, color) => ({ name, color, rough: 0.7, metal: 0, light: null, c: -1, m: -1, n: -1, o: -1 });
  return {
    glb: writeGlb({
      parts,
      mats: [plain('part', [0.6, 0.62, 0.65]), plain('part with a weapon', [0.9, 0.45, 0.15])],
      images: [],
      raw: true,
    }),
    places,
  };
}
