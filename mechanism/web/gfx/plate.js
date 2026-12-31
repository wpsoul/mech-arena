// Turns a blueprint part into a solid with rounded edges, and into bent or torn metal once the impact solver has moved its cells.
import * as THREE from 'three';
import { grid } from '../../sim/grid.mjs';
import { MAT } from './mat.js';
import { LOD } from './mesh.js';
const M = 0.001;
const cut = (o, a, b, c) => {
  const r = [];
  for (let i = 0, n = o.length; i < n; i++) {
    const p = o[i],
      q = o[(i + 1) % n],
      u = a * p[0] + b * p[1] - c,
      v = a * q[0] + b * q[1] - c;
    if (u <= 0) r.push(p);
    if ((u < 0 && v > 0) || (u > 0 && v < 0)) {
      const k = u / (u - v);
      r.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]);
    }
  }
  return r;
};
const area = (o) => {
  let s = 0;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) s += o[j][0] * o[i][1] - o[i][0] * o[j][1];
  return s / 2;
};
const qv = (q, o, v) => {
  const x = q[o],
    y = q[o + 1],
    z = q[o + 2],
    w = q[o + 3],
    a = 2 * (y * v[2] - z * v[1]),
    b = 2 * (z * v[0] - x * v[2]),
    c = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * a + y * c - z * b, v[1] + w * b + z * a - x * c, v[2] + w * c + x * b - y * a];
};

function rims(p, b) {
  // each loop runs with the metal on its left; `inn` is the edge of the flat face, `out` the true outline
  const tidy = (o) =>
    o.filter((v, i) => {
      const u = o[(i + o.length - 1) % o.length];
      return Math.hypot(v[0] - u[0], v[1] - u[1]) > 0.02;
    });
  return [p.outline, ...p.holes].map((o, h) => {
    let out = tidy(o);
    if (area(out) > 0 === !!h) out = out.slice().reverse();
    const n = out.length,
      nor = out.map((v, i) => {
        const w = out[(i + 1) % n],
          l = Math.hypot(w[0] - v[0], w[1] - v[1]);
        return [(w[1] - v[1]) / l, -(w[0] - v[0]) / l];
      });
    const inn = [],
      sm = [];
    for (let i = 0; i < n; i++) {
      const a = nor[(i + n - 1) % n],
        c = nor[i],
        d = a[0] * c[0] + a[1] * c[1],
        k = b / Math.max(0.35, 1 + d);
      inn.push([out[i][0] - (a[0] + c[0]) * k, out[i][1] - (a[1] + c[1]) * k]);
      const l = Math.hypot(a[0] + c[0], a[1] + c[1]);
      sm.push(d > 0.8 ? [(a[0] + c[0]) / l, (a[1] + c[1]) / l] : null);
    }
    return { out, inn, nor, sm };
  });
}
function sheet(p, fine) {
  // the flat face cut into small convex pieces, each belonging to one cell
  const low = LOD.k < 1,
    key = (fine ? 'fineNet' : 'flatNet') + (low ? 'Low' : '');
  if (p[key]) return p[key];
  const b = Math.min(1.3, p.depth * 0.16),
    L = rims(p, b),
    T = THREE.ShapeUtils.triangulateShape(
      L[0].inn.map((v) => new THREE.Vector2(...v)),
      L.slice(1).map((l) => l.inn.map((v) => new THREE.Vector2(...v)))
    ),
    all = L.flatMap((l) => l.inn),
    tris = T.map((t) => t.map((i) => all[i]))
      .map((t) => (area(t) < 0 ? t.reverse() : t))
      .filter((t) => area(t) > 1e-4);
  const xs = all.map((v) => v[0]),
    ys = all.map((v) => v[1]),
    x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys),
    g = grid(p),
    S = fine ? Math.max(9, g.h * (low ? 1 : 0.5)) : low ? 90 : Math.max(28, Math.min(48, (x1 - x0 + y1 - y0) / 14)),
    nx = Math.max(1, Math.round((x1 - x0) / S)),
    ny = Math.max(1, Math.round((y1 - y0) / S)),
    dx = (x1 - x0) / nx,
    dy = (y1 - y0) / ny;
  const pts = [],
    hash = new Map(),
    id = (v) => {
      const X = Math.round(v[0] * 12),
        Y = Math.round(v[1] * 12);
      for (let a = -1; a < 2; a++)
        for (let c = -1; c < 2; c++) {
          const k = hash.get((X + a) * 1e6 + Y + c);
          if (k !== undefined && Math.abs(pts[k][0] - v[0]) < 0.08 && Math.abs(pts[k][1] - v[1]) < 0.08) return k;
        }
      hash.set(X * 1e6 + Y, pts.length);
      pts.push(v.slice());
      return pts.length - 1;
    };
  const polys = [],
    cells = fine
      ? g.cells.map((c, k) => {
          let o = [
            [x0 - 1, y0 - 1],
            [x1 + 1, y0 - 1],
            [x1 + 1, y1 + 1],
            [x0 - 1, y1 + 1],
          ];
          g.cells.forEach((d, j) => {
            if (j === k) return;
            const u = d.sx - c.sx,
              v = d.sy - c.sy;
            if (u * u + v * v > g.h * g.h * 16) return;
            o = cut(o, u, v, (d.sx * d.sx + d.sy * d.sy - c.sx * c.sx - c.sy * c.sy) / 2);
          });
          return o;
        })
      : [
          [
            [x0 - 1, y0 - 1],
            [x1 + 1, y0 - 1],
            [x1 + 1, y1 + 1],
            [x0 - 1, y1 + 1],
          ],
        ];
  const bb = tris.map((t) => [
    Math.min(t[0][0], t[1][0], t[2][0]),
    Math.max(t[0][0], t[1][0], t[2][0]),
    Math.min(t[0][1], t[1][1], t[2][1]),
    Math.max(t[0][1], t[1][1], t[2][1]),
  ]);
  cells.forEach((c, k) => {
    if (c.length < 3) return;
    const u0 = Math.min(...c.map((v) => v[0])),
      u1 = Math.max(...c.map((v) => v[0])),
      v0 = Math.min(...c.map((v) => v[1])),
      v1 = Math.max(...c.map((v) => v[1]));
    for (let i = Math.max(0, Math.floor((u0 - x0) / dx)); i < nx && x0 + i * dx < u1; i++)
      for (let j = Math.max(0, Math.floor((v0 - y0) / dy)); j < ny && y0 + j * dy < v1; j++) {
        const a0 = i ? x0 + i * dx : x0 - 2,
          a1 = i < nx - 1 ? x0 + (i + 1) * dx : x1 + 2,
          b0 = j ? y0 + j * dy : y0 - 2,
          b1 = j < ny - 1 ? y0 + (j + 1) * dy : y1 + 2;
        let o = cut(cut(cut(cut(c, -1, 0, -a0), 1, 0, a1), 0, -1, -b0), 0, 1, b1);
        if (o.length < 3) continue;
        tris.forEach((t, q) => {
          const B = bb[q];
          if (B[1] < a0 || B[0] > a1 || B[3] < b0 || B[2] > b1) return;
          let r = o;
          for (let e = 0; e < 3 && r.length > 2; e++) {
            const A = t[e],
              D = t[(e + 1) % 3],
              ex = D[0] - A[0],
              ey = D[1] - A[1];
            r = cut(r, ey, -ex, ey * A[0] - ex * A[1]);
          }
          if (r.length < 3 || Math.abs(area(r)) < 0.02) return;
          const ids = r.map(id).filter((v, n, w) => v !== w[(n + w.length - 1) % w.length]);
          if (ids.length > 2) polys.push({ k, ids });
        });
      }
  });
  const edges = new Map();
  polys.forEach((o, n) => {
    for (let i = 0; i < o.ids.length; i++) edges.set(o.ids[i] * 65536 + o.ids[(i + 1) % o.ids.length], n);
  });
  const segs = L.flatMap((l) => l.inn.map((a, i) => [a, l.inn[(i + 1) % l.inn.length]])),
    dist = pts.map((v) => {
      let d = 1e9;
      for (const [a, c] of segs) {
        const ux = c[0] - a[0],
          uy = c[1] - a[1],
          k = Math.max(0, Math.min(1, ((v[0] - a[0]) * ux + (v[1] - a[1]) * uy) / (ux * ux + uy * uy || 1)));
        d = Math.min(d, Math.hypot(v[0] - a[0] - ux * k, v[1] - a[1] - uy * k));
      }
      return d;
    });
  const rim = new Map(); // where an outer edge of the face lies on the outline
  polys.forEach((o) => {
    for (let i = 0; i < o.ids.length; i++) {
      const a = o.ids[i],
        c = o.ids[(i + 1) % o.ids.length];
      if (edges.has(c * 65536 + a)) continue;
      const A = pts[a],
        C = pts[c];
      let best = null,
        bd = 0.25;
      for (const l of L)
        for (let s = 0; s < l.inn.length; s++) {
          const P = l.inn[s],
            Q = l.inn[(s + 1) % l.inn.length],
            ux = Q[0] - P[0],
            uy = Q[1] - P[1],
            ll = ux * ux + uy * uy;
          if (ll < 1e-6) continue;
          const on = (v) => {
              const k = Math.max(0, Math.min(1, ((v[0] - P[0]) * ux + (v[1] - P[1]) * uy) / ll));
              return [k, Math.hypot(v[0] - P[0] - ux * k, v[1] - P[1] - uy * k)];
            },
            x = on(A),
            y = on(C),
            d = Math.max(x[1], y[1]);
          if (d < bd) {
            bd = d;
            best = { l, s, a: x[0], c: y[0] };
          }
        }
      if (!best) continue;
      const { l, s } = best,
        n = l.nor[s],
        e = (s + 1) % l.inn.length,
        na = l.sm[s] ?? n,
        nc = l.sm[e] ?? n,
        at = (k) => ({
          x: l.out[s][0] + (l.out[e][0] - l.out[s][0]) * k,
          y: l.out[s][1] + (l.out[e][1] - l.out[s][1]) * k,
          n: [na[0] + (nc[0] - na[0]) * k, na[1] + (nc[1] - na[1]) * k],
        });
      rim.set(a * 65536 + c, [at(best.a), at(best.c)]);
    }
  });
  if (fine)
    pts.forEach((v, i) => {
      if (dist[i] > 3) {
        const h = Math.sin(i * 127.1 + p.index * 31.7) * 43758.5,
          q = h - Math.floor(h),
          r = Math.sin(i * 311.7 + p.index * 7.3) * 24634.6,
          w = r - Math.floor(r);
        v[0] += (q - 0.5) * S * 0.34;
        v[1] += (w - 0.5) * S * 0.34;
      }
    }); // torn edges come out ragged
  return (p[key] = { pts, polys, edges, dist, rim, b, L });
}
// How a point of the unbent part moves with its cells. st: { own, cells (7 numbers each), off (broken bonds) }
export function carrier(p, st) {
  const g = grid(p),
    slot = new Map(st.own.map((k, n) => [k, n * 7])),
    off = new Set(st.off),
    near = g.cells.map(() => []),
    C = st.cells,
    beam = g.mode === 'beam';
  g.bonds.forEach((b, i) => {
    if (off.has(i) || !slot.has(b.a) || !slot.has(b.b)) return;
    near[b.a].push(b.b);
    near[b.b].push(b.a);
  });
  const linked = (a, b) => a === b || near[a].includes(b),
    R = Math.max(12, (g.h || 40) * 0.75),
    memo = new Map();
  const d = (k, x, y, z) => {
    const c = g.cells[k];
    return beam ? Math.abs(z - c.z) : Math.hypot(x - (c.sx ?? c.x), y - (c.sy ?? c.y));
  };
  const pos = g.cells.map((c) => [c.sx ?? c.x, c.sy ?? c.y]),
    round = new Map(),
    few = (k, r) => {
      // the cells that can matter to a point r away from the middle of cell k
      const K = k * 64 + Math.min(63, Math.ceil(r / 8));
      let l = round.get(K);
      if (l) return l;
      const lim = 2 * Math.ceil(r / 8) * 8 + R + 1;
      l = beam ? st.own : st.own.filter((j) => Math.hypot(pos[j][0] - pos[k][0], pos[j][1] - pos[k][1]) <= lim);
      round.set(K, l);
      return l;
    };
  const mix = (k, x, y, z) => {
    const key = `${k}|${Math.round(x * 4)}|${Math.round(y * 4)}|${beam ? Math.round(z * 4) : 0}`;
    let w = memo.get(key);
    if (w) return w;
    const L = few(k, d(k, x, y, z)),
      D = L.map((j) => d(j, x, y, z));
    let lo = 1e9;
    for (const q of D) if (q < lo) lo = q;
    const S = [];
    for (let i = 0; i < L.length; i++) if (D[i] < lo + R) S.push([L[i], (1 - (D[i] - lo) / R) ** 2]);
    const seen = new Set([k]),
      go = [k];
    while (go.length) {
      const a = go.pop();
      for (const [j] of S)
        if (!seen.has(j) && near[a].includes(j)) {
          seen.add(j);
          go.push(j);
        }
    }
    w = S.filter(([j]) => seen.has(j));
    if (!w.length) w = [[k, 1]];
    const s = w.reduce((q, v) => q + v[1], 0);
    w = w.map(([j, v]) => [j, v / s]);
    memo.set(key, w);
    return w;
  };
  const move = (k, x, y, z, n) => {
    const P = [0, 0, 0],
      N = [0, 0, 0];
    for (const [j, w] of mix(k, x, y, z)) {
      const o = slot.get(j),
        c = g.cells[j],
        a = qv(C, o + 3, [(x - c.x) * M, (y - c.y) * M, (z - c.z) * M]),
        m = qv(C, o + 3, n);
      for (let i = 0; i < 3; i++) {
        P[i] += w * (C[o + i] + a[i]);
        N[i] += w * m[i];
      }
    }
    const l = Math.hypot(...N) || 1;
    return [P, N.map((v) => v / l)];
  };
  const home = (x, y, z) => {
    let b = -1,
      q = 1e9;
    g.cells.forEach((_, k) => {
      const v = d(k, x, y, z);
      if (v < q) {
        q = v;
        b = k;
      }
    });
    return slot.has(b) ? b : -1;
  };
  return {
    move,
    home,
    has: (k) => slot.has(k),
    linked,
    rigid: (k) => (v, n) => {
      const o = slot.get(k),
        c = g.cells[k],
        a = qv(C, o + 3, [v[0] - c.x * M, v[1] - c.y * M, v[2] - c.z * M]);
      return [[C[o] + a[0], C[o + 1] + a[1], C[o + 2] + a[2]], qv(C, o + 3, n)];
    },
  };
}
export function solid(m, p, skin, car = null) {
  // adds the part to the mesher; without a carrier in the part's own frame, with one in the frame of the body
  const g = grid(p),
    h = p.depth / 2,
    put = (k, x, y, z, n, e, side, mat) => {
      let P = [x * M, y * M, z * M],
        N = n;
      const r = P;
      if (car) [P, N] = car.move(k, x, y, z, n);
      return m.v(P, N, r, e * M, side, mat);
    };
  if (car && g.mode === 'beam') return beam(m, p, g, skin, car, put);
  const S = sheet(p, !!car),
    { pts, b } = S,
    tall = p.depth > 24;
  for (const o of S.polys) {
    if (car && !car.has(o.k)) continue;
    const k = o.k;
    for (const s of [1, -1]) {
      const ids = o.ids.map((i) => put(k, pts[i][0], pts[i][1], s * h, [0, 0, s], S.dist[i], 0, skin));
      for (let i = 1; i + 1 < ids.length; i++) s > 0 ? m.tri(ids[0], ids[i], ids[i + 1]) : m.tri(ids[0], ids[i + 1], ids[i]);
    }
    for (let i = 0; i < o.ids.length; i++) {
      const a = o.ids[i],
        c = o.ids[(i + 1) % o.ids.length],
        key = a * 65536 + c,
        r = S.rim.get(key),
        A = pts[a],
        C = pts[c];
      if (r) {
        const [u, v] = r,
          q = 0.7071,
          row = (z, e, nz) => [
            put(k, u.x, u.y, z, [u.n[0] * (nz ? q : 1), u.n[1] * (nz ? q : 1), nz * q], e, 1, skin),
            put(k, v.x, v.y, z, [v.n[0] * (nz ? q : 1), v.n[1] * (nz ? q : 1), nz * q], e, 1, skin),
          ],
          cap = (s) => [
            put(k, A[0], A[1], s * h, [u.n[0] * q, u.n[1] * q, s * q], 0, 1, skin),
            put(k, C[0], C[1], s * h, [v.n[0] * q, v.n[1] * q, s * q], 0, 1, skin),
          ];
        const t = cap(1),
          t2 = row(h - b, 0, 1),
          d = cap(-1),
          d2 = row(-h + b, 0, -1);
        m.quad(t[1], t[0], t2[0], t2[1]);
        m.quad(d[0], d[1], d2[1], d2[0]);
        const zs = tall ? [h - b, h - b - 9, -h + b + 9, -h + b] : [h - b, -h + b],
          es = tall ? [0, 9, 9, 0] : [0.5, 0.5];
        for (let z = 0; z + 1 < zs.length; z++) {
          const x = row(zs[z], es[z], 0),
            y = row(zs[z + 1], es[z + 1], 0);
          m.quad(x[1], x[0], y[0], y[1]);
        }
      } else if (car) {
        const nb = S.edges.get(c * 65536 + a),
          j = nb === undefined ? -1 : S.polys[nb].k;
        if (j < 0 || j === k || (car.has(j) && car.linked(k, j))) continue;
        const l = Math.hypot(C[0] - A[0], C[1] - A[1]) || 1,
          n = [(C[1] - A[1]) / l, -(C[0] - A[0]) / l, 0];
        const w = [
          put(k, A[0], A[1], h, n, 0, 1, MAT.torn),
          put(k, C[0], C[1], h, n, 0, 1, MAT.torn),
          put(k, C[0], C[1], -h, n, 0, 1, MAT.torn),
          put(k, A[0], A[1], -h, n, 0, 1, MAT.torn),
        ];
        m.quad(w[1], w[0], w[3], w[2]);
      }
    }
  }
}
function beam(m, p, g, skin, car, put) {
  // a bar or a tube, slice by slice
  const L = rims(p, 0.001),
    n = g.cells.length,
    s = g.h,
    h = p.depth / 2,
    T = THREE.ShapeUtils.triangulateShape(
      L[0].out.map((v) => new THREE.Vector2(...v)),
      L.slice(1).map((l) => l.out.map((v) => new THREE.Vector2(...v)))
    ),
    all = L.flatMap((l) => l.out);
  for (let k = 0; k < n; k++) {
    if (!car.has(k)) continue;
    const z0 = -h + k * s,
      joined = (j) => j >= 0 && j < n && car.has(j) && car.linked(k, j);
    for (const l of L)
      for (let i = 0; i < l.out.length; i++) {
        const j = (i + 1) % l.out.length,
          a = l.out[i],
          c = l.out[j],
          na = l.sm[i] ?? l.nor[i],
          nc = l.sm[j] ?? l.nor[i];
        for (let q = 0; q < 2; q++) {
          const u = z0 + (q * s) / 2,
            v = u + s / 2,
            w = [
              put(k, a[0], a[1], u, [...na, 0], 6, 1, skin),
              put(k, c[0], c[1], u, [...nc, 0], 6, 1, skin),
              put(k, c[0], c[1], v, [...nc, 0], 6, 1, skin),
              put(k, a[0], a[1], v, [...na, 0], 6, 1, skin),
            ];
          m.quad(...w);
        }
      }
    for (const d of [-1, 1])
      if (!joined(k + d)) {
        const z = d < 0 ? z0 : z0 + s,
          end = k + d < 0 || k + d >= n,
          ids = all.map((v) => put(k, v[0], v[1], z, [0, 0, d], 2, 0, end ? skin : MAT.torn));
        for (const t of T) d > 0 ? m.tri(ids[t[0]], ids[t[1]], ids[t[2]]) : m.tri(ids[t[0]], ids[t[2]], ids[t[1]]);
      }
  }
}
