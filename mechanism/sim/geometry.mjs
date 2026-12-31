// Every made part is a prism: a flat outline (mm) pulled out along its local Z.
import { sin, cos, PI, qrot, qmul, qaxis, matq, add } from './dmath.mjs';

export const area = (p) => {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
};
export const perimeter = (p) => {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length];
    s += Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2);
  }
  return s;
};
export const circle = (d, n = 28, cx = 0, cy = 0) =>
  Array.from({ length: n }, (_, i) => [cx + (d / 2) * cos((2 * PI * i) / n), cy + (d / 2) * sin((2 * PI * i) / n)]);
export const rect = (w, h) => [
  [-w / 2, -h / 2],
  [w / 2, -h / 2],
  [w / 2, h / 2],
  [-w / 2, h / 2],
];

// Area integrals of a polygon about the origin: area, first and second moments.
function moments(p) {
  let A = 0,
    X = 0,
    Y = 0,
    XX = 0,
    YY = 0,
    XY = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i],
      [x1, y1] = p[(i + 1) % p.length],
      c = x0 * y1 - x1 * y0;
    A += c / 2;
    X += ((x0 + x1) * c) / 6;
    Y += ((y0 + y1) * c) / 6;
    XX += ((x0 * x0 + x0 * x1 + x1 * x1) * c) / 12;
    YY += ((y0 * y0 + y0 * y1 + y1 * y1) * c) / 12;
    XY += ((x0 * y1 + 2 * x0 * y0 + 2 * x1 * y1 + x1 * y0) * c) / 24;
  }
  return [A, X, Y, XX, YY, XY];
}
// Volume (m3), centre (m) and inertia per unit density about the centre, all in the part's own frame.
export function prismMass(outline, holes, depth) {
  let m = moments(outline);
  if (m[0] < 0) m = m.map((v) => -v);
  for (const h of holes) {
    let k = moments(h);
    if (k[0] < 0) k = k.map((v) => -v);
    m = m.map((v, i) => v - k[i]);
  }
  const [A, X, Y, XX, YY, XY] = m,
    cx = X / A,
    cy = Y / A,
    h = depth;
  const vol = A * h * 1e-9,
    xx = (XX - A * cx * cx) * h * 1e-15,
    yy = (YY - A * cy * cy) * h * 1e-15,
    xy = (XY - A * cx * cy) * h * 1e-15,
    zz = ((A * h * h * h) / 12) * 1e-15;
  return { vol, com: [cx / 1000, cy / 1000, 0], inertia: [yy + zz, -xy, 0, -xy, xx + zz, 0, 0, 0, xx + yy] };
}

const crossZ = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const inTri = (p, a, b, c) => crossZ(a, b, p) >= -1e-9 && crossZ(b, c, p) >= -1e-9 && crossZ(c, a, p) >= -1e-9;
export function selfCrosses(p) {
  const n = p.length,
    cut = (a, b, c, d) => crossZ(a, b, c) * crossZ(a, b, d) < -1e-9 && crossZ(c, d, a) * crossZ(c, d, b) < -1e-9;
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) if ((j + 1) % n !== i && cut(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) return true;
  return false;
}
// Splits an outline into convex pieces (ear clipping, then joining neighbours while the result stays convex).
export function convexPieces(poly) {
  let p = poly.slice();
  if (area(p) < 0) p.reverse();
  p = p.filter((v, i) => {
    const w = p[(i + 1) % p.length];
    return Math.abs(v[0] - w[0]) + Math.abs(v[1] - w[1]) > 1e-6;
  });
  const isConvex = (q) => q.every((_, i) => crossZ(q[i], q[(i + 1) % q.length], q[(i + 2) % q.length]) > -1e-6);
  if (isConvex(p)) return [p];
  const tris = [],
    v = p.slice();
  let guard = 0;
  while (v.length > 3 && guard++ < 5000) {
    let done = false;
    for (let i = 0; i < v.length; i++) {
      const a = v[(i + v.length - 1) % v.length],
        b = v[i],
        c = v[(i + 1) % v.length],
        k = crossZ(a, b, c);
      if (k < -1e-9) continue;
      if (k > 1e-9 && v.some((q) => q !== a && q !== b && q !== c && inTri(q, a, b, c))) continue;
      if (k > 1e-9) tris.push([a, b, c]);
      v.splice(i, 1);
      done = true;
      break;
    }
    if (!done) return null;
  }
  tris.push(v);
  const pieces = tris;
  for (let changed = true; changed;) {
    changed = false;
    outer: for (let i = 0; i < pieces.length; i++)
      for (let j = i + 1; j < pieces.length; j++) {
        const P = pieces[i],
          Q = pieces[j];
        for (let a = 0; a < P.length; a++)
          for (let b = 0; b < Q.length; b++) {
            if (P[a] !== Q[(b + 1) % Q.length] || P[(a + 1) % P.length] !== Q[b]) continue;
            const M = [];
            for (let k = 1; k <= P.length; k++) M.push(P[(a + k) % P.length]);
            for (let k = 2; k < Q.length; k++) M.push(Q[(b + k) % Q.length]);
            if (!isConvex(M)) continue;
            pieces[i] = M;
            pieces.splice(j, 1);
            changed = true;
            break outer;
          }
      }
  }
  return pieces;
}

// Which robot axes the outline's two coordinates run along.
const PLANES = {
  xy: matq([1, 0, 0, 0, 1, 0, 0, 0, 1]),
  xz: matq([1, 0, 0, 0, 0, -1, 0, 1, 0]),
  yz: matq([0, 0, 1, 1, 0, 0, 0, 1, 0]),
};
const AXIS_PLANE = { x: 'yz', y: 'xz', z: 'xy' };
const RAD = PI / 180;
export function partRotation(p) {
  let q = PLANES[p.plane || AXIS_PLANE[p.axis] || 'xy'];
  if (p.rot) {
    const [x, y, z] = p.rot;
    q = qmul(qmul(qmul(qaxis([0, 0, 1], z * RAD), qaxis([0, 1, 0], y * RAD)), qaxis([1, 0, 0], x * RAD)), q);
  }
  return q;
}
// World corner points (mm) of a part's convex pieces.
export function pieceCorners(part) {
  return part.pieces.map((poly) => {
    const out = [];
    for (const z of [-part.depth / 2, part.depth / 2]) for (const [x, y] of poly) out.push(add(part.at, qrot(part.q, [x, y, z])));
    return out;
  });
}
export function outlineCorners(part) {
  const out = [];
  for (const z of [-part.depth / 2, part.depth / 2]) for (const [x, y] of part.outline) out.push(add(part.at, qrot(part.q, [x, y, z])));
  return out;
}
export function hull2(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    half = (l) => {
      const h = [];
      for (const q of l) {
        while (h.length > 1 && crossZ(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
        h.push(q);
      }
      h.pop();
      return h;
    };
  return half(p).concat(half(p.reverse()));
}

// --- two parts in the same place ------------------------------------------------------------------------------------
// The physics engine reports 0 for two equal boxes lying in each other, so depth is measured here: separating axes over convex prisms (mm).
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  unit3 = (a) => {
    const l = Math.sqrt(dot3(a, a));
    return l < 1e-9 ? null : [a[0] / l, a[1] / l, a[2] / l];
  };
export function solidOf(poly, depth, at, turn) {
  // turn: a vector of the part -> a vector of the robot
  const n = poly.length,
    z = turn([0, 0, 1]),
    v = [-depth / 2, depth / 2].flatMap((h) =>
      poly.map(([x, y]) => {
        const q = turn([x, y, h]);
        return [q[0] + at[0], q[1] + at[1], q[2] + at[2]];
      })
    ),
    normals = [z],
    edges = [z];
  for (let i = 0; i < n; i++) {
    const a = poly[i],
      b = poly[(i + 1) % n],
      e = unit3(turn([b[0] - a[0], b[1] - a[1], 0]));
    if (!e) continue;
    edges.push(e);
    normals.push(unit3(turn([b[1] - a[1], a[0] - b[0], 0])));
  }
  return { v, n, normals, edges };
}
export function depthOf(A, B, enough) {
  // how far one has to move to be free of the other; stops as soon as it is `enough` or less
  let best = 1e9;
  const along = (k) => {
    let a0 = 1e18,
      a1 = -1e18,
      b0 = 1e18,
      b1 = -1e18;
    for (const p of A.v) {
      const d = dot3(p, k);
      if (d < a0) a0 = d;
      if (d > a1) a1 = d;
    }
    for (const p of B.v) {
      const d = dot3(p, k);
      if (d < b0) b0 = d;
      if (d > b1) b1 = d;
    }
    best = Math.min(best, a1 - b0, b1 - a0);
    return best <= enough;
  };
  for (const k of A.normals) if (along(k)) return best;
  for (const k of B.normals) if (along(k)) return best;
  for (const a of A.edges)
    for (const b of B.edges) {
      const k = unit3(cross3(a, b));
      if (k && along(k)) return best;
    }
  return best;
}
export function sharedVolume(A, B) {
  // mm3 that belong to both: A cut by every face of B
  const n = A.n,
    idx = (i, h) => A.v[h * n + (i % n)];
  let faces = [Array.from({ length: n }, (_, i) => idx(n - 1 - i, 0)), Array.from({ length: n }, (_, i) => idx(i, 1))];
  for (let i = 0; i < n; i++) faces.push([idx(i, 0), idx(i + 1, 0), idx(i + 1, 1), idx(i, 1)]);
  const planes = B.normals.map((k, i) => [k, Math.max(...B.v.map((p) => dot3(p, k)))]);
  planes.push([B.normals[0].map((x) => -x), Math.max(...B.v.map((p) => -dot3(p, B.normals[0])))]);
  for (const [k, d] of planes) {
    const over = (p) => {
      const x = dot3(p, k) - d;
      return Math.abs(x) < 1e-6 ? 0 : x;
    };
    if (!faces.some((f) => f.some((p) => over(p) > 0))) continue; // nothing of it lies beyond this face
    const next = [],
      cap = [];
    for (const f of faces) {
      const out = [];
      for (let i = 0; i < f.length; i++) {
        const p = f[i],
          q = f[(i + 1) % f.length],
          a = over(p),
          b = over(q);
        if (a <= 0) out.push(p);
        if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
          const t = a / (a - b),
            x = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
          out.push(x);
          cap.push(x);
        } else if (a === 0) cap.push(p);
      }
      if (out.length > 2) next.push(out);
    }
    if (!next.length) return 0;
    if (cap.length > 2) {
      const c = [0, 1, 2].map((j) => cap.reduce((s, p) => s + p[j], 0) / cap.length),
        u = unit3(cap.map((p) => [p[0] - c[0], p[1] - c[1], p[2] - c[2]]).reduce((a, b) => (dot3(a, a) > dot3(b, b) ? a : b)));
      if (u) {
        const w = cross3(k, u),
          ang = (p) => {
            const r = [p[0] - c[0], p[1] - c[1], p[2] - c[2]],
              x = dot3(r, u),
              y = dot3(r, w),
              l = Math.abs(x) + Math.abs(y) || 1;
            return y >= 0 ? 1 - x / l : 3 + x / l;
          };
        next.push(cap.slice().sort((p, q) => ang(p) - ang(q)));
      }
    }
    faces = next;
  }
  const o = faces[0][0];
  let vol = 0;
  for (const f of faces)
    for (let i = 1; i + 1 < f.length; i++) {
      const a = [f[0][0] - o[0], f[0][1] - o[1], f[0][2] - o[2]],
        b = [f[i][0] - o[0], f[i][1] - o[1], f[i][2] - o[2]],
        c = [f[i + 1][0] - o[0], f[i + 1][1] - o[1], f[i + 1][2] - o[2]];
      vol += dot3(a, cross3(b, c)) / 6;
    }
  return Math.abs(vol);
}
