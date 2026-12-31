// All bodies together: finds where they touch and solves it. Contacts are impulses that push and hold by friction; a tool pushes no harder than the metal under it can bear, then it sinks in and the scar stays.
import { Tree } from './tree.mjs';
import { DIRS, away, level, nearest, skin } from './shape.mjs';
const F = (n) => new Float64Array(n),
  o = F(8),
  o2 = F(8),
  W3 = F(3);
export const DT = 0.0025,
  ROUNDS = 10;
const pairKey = (a, b) => (a.uid * 16 + a.s.id) * 65536 + b.uid * 16 + b.s.id,
  HARD = 4e6; // the stiffness under a steel tool
const THUD = 12000; // N s/m: two hulls of 200 kg that meet lose nearly all their speed into each other instead of bouncing off
const FIRM = 0.008; // the floor and the walls give way a little, then they are hard
const LONG = 72; // the longest way from a link to the ground: 6 + every joint of one chain
class Row {
  constructor() {
    this.ia = new Int32Array(LONG);
    this.a = F(LONG);
    this.da = F(LONG);
    this.na = 0;
    this.ib = new Int32Array(LONG);
    this.b = F(LONG);
    this.db = F(LONG);
    this.nb = 0;
  }
} // da, db: how easily each of these joints gives way
class Touch {
  constructor() {
    this.r = [new Row(), new Row(), new Row()];
    this.f = F(3);
    this.e = F(3);
    this.n = F(3);
    this.s = F(3);
    this.t = F(3);
    this.at = F(3);
  }
}
const METALS = { alu: 240e6, steel: 420e6, titanium: 560e6 },
  TUBES = { alu: 450e6, steel: 690e6, titanium: 880e6 };
const REACH = 0.11,
  WEAR = 0.12,
  BREAK = 2.4,
  OPEN = 0.075,
  CORE = 9000; // a plate: how far round a wound it is weakened, metres; the work that halves its strength, over metal x thickness squared; how many times that work breaks a piece out, and how wide; newtons a machine inside holds against a point
export function strength(link, s, tool, h) {
  // newtons with which a tool sinks in deeper
  if (s.k === 'shell') {
    const m = METALS[s.metal] * s.t;
    return tool.tool === 'spike' ? m * (1.2 * s.t + 0.9 * (tool.r1 + h * (tool.cone ?? 0.1))) : m * 0.025;
  }
  const T = link.tube ?? { t: 0.006, metal: 'steel' },
    m = TUBES[T.metal] * T.t;
  return tool.tool === 'spike' ? m * (1.2 * T.t + 0.9 * (tool.r1 + h * (tool.cone ?? 0.1))) : 3.6 * m * T.t * (1 + (0.8 * h) / T.D); // blades shear the wall
}
export const near = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2,
  tires = (s) => WEAR * METALS[s.metal] * s.t * s.t;
export function worn(link, s, at) {
  let J = 0;
  for (const c of link.scars ?? [])
    if (c.id === s.id && c.J) {
      const d = near(c.at, at) / (REACH * REACH);
      if (d < 1) J += c.J * (1 - d);
    }
  return J / tires(s);
} // the work that went into a plate round a place: holes, cracks and dents that lie close together
const hole = (link, s, at) => link.holes?.find((q) => q.id === s.id && near(q.at, at) < q.r * q.r);
export const inside = (link, p) => {
  for (const g of link.gear ?? [])
    if (Math.abs(p[0] - g.at[0]) < g.half[0] && Math.abs(p[1] - g.at[1]) < g.half[1] && Math.abs(p[2] - g.at[2]) < g.half[2]) return g;
  return null;
};
export class World {
  constructor({ half, chamfer }) {
    const H = half,
      Q = Math.SQRT1_2,
      D = (2 * H - chamfer) * Q;
    this.planes = [
      [0, 0, 1, 0],
      ...[
        [1, 0, H],
        [Q, Q, D],
        [0, 1, H],
        [-Q, Q, D],
        [-1, 0, H],
        [-Q, -Q, D],
        [0, -1, H],
        [Q, -Q, D],
      ].map(([x, y, d]) => [-x, -y, 0, -d]),
    ];
    this.half = half;
    this.trees = [];
    this.pool = [];
    this.list = [];
    this.old = new Map();
    this.t = 0;
    this.stuck = new Map();
    this.cuts = new Map();
    this.grips = new Map();
  }
  add(tree, team) {
    tree.team = team;
    tree.shapes = [];
    tree.links.forEach((l, i) =>
      (l.shapes ?? []).forEach((s) => {
        const g = { s, link: i, uid: l.uid, w: F(8), mid: F(3), rad: 0, pts: null };
        if (s.k === 'shell') {
          g.pts = DIRS.map((d) => skin(s, d));
          g.wp = g.pts.map(() => F(3));
          const m = [0, 1, 2].map((k) => g.pts.reduce((a, p) => a + p[k], 0) / g.pts.length);
          g.m = m;
          g.rad = Math.max(...g.pts.map((p) => Math.sqrt((p[0] - m[0]) ** 2 + (p[1] - m[1]) ** 2 + (p[2] - m[2]) ** 2))) + 0.02;
        } else {
          g.m = [0, 1, 2].map((k) => (s.a[k] + s.b[k]) / 2);
          g.rad = Math.sqrt((s.a[0] - s.b[0]) ** 2 + (s.a[1] - s.b[1]) ** 2 + (s.a[2] - s.b[2]) ** 2) / 2 + Math.max(s.r0, s.r1);
        }
        tree.shapes.push(g);
      })
    );
    tree.rests = [];
    tree.links.forEach((l, i) => {
      if (!l.floor) return;
      let pts = l.floor;
      if (l.cut) {
        const [a, b] = l.cut,
          d = l.dir,
          o = l.of === undefined ? 0 : a;
        pts = pts
          .filter((p) => {
            const s = p[0] * d[0] + p[1] * d[1] + p[2] * d[2];
            return s >= a && s <= b;
          })
          .map((p) => p.map((v, k) => v - o * d[k]));
      }
      if (!pts.length) return;
      const m = [0, 1, 2].map((k) => pts.reduce((a, p) => a + p[k], 0) / pts.length),
        S = l.shapes ?? [];
      tree.rests.push({
        s: { id: 14, slide: S.find((z) => z.slide)?.slide },
        link: i,
        uid: l.uid,
        pts,
        m,
        mid: F(3),
        rad: Math.max(...pts.map((p) => Math.sqrt((p[0] - m[0]) ** 2 + (p[1] - m[1]) ** 2 + (p[2] - m[2]) ** 2))) + 0.02,
      });
    });
    tree.still = 0;
    tree.asleep = false;
    tree.selves = null;
    if (tree.coils) {
      this.place(tree);
      const far = (i, j) => {
          let n = 0;
          while (i !== j) {
            if (i > j) i = tree.parent[i];
            else j = tree.parent[j];
            n++;
          }
          return n;
        },
        S = tree.shapes;
      tree.selves = [];
      for (let i = 0; i < S.length; i++)
        for (let j = i + 1; j < S.length; j++) {
          const a = S[i],
            b = S[j],
            r = 0.7 * (a.rad + b.rad);
          if (
            !tree.links[a.link].leg &&
            !tree.links[b.link].leg &&
            far(a.link, b.link) > 2 &&
            (a.mid[0] - b.mid[0]) ** 2 + (a.mid[1] - b.mid[1]) ** 2 + (a.mid[2] - b.mid[2]) ** 2 > r * r
          )
            tree.selves.push([i, j]);
        }
    }
    /* a long body can lie on itself */ this.trees.push(tree);
    return tree;
  }
  swap(tree, list) {
    // a body came apart: everything that was tied to it finds the piece it now belongs to
    const i = this.trees.indexOf(tree),
      parts = list.map((x) => x[0]),
      own = (uid) => parts.find((z) => z.links.some((l) => l.uid === uid));
    this.trees.splice(i, 1);
    for (const [t, team] of list) this.add(t, team);
    for (const m of [this.stuck, this.cuts])
      for (const [k, w] of m)
        if (w.T === tree || w.V === tree) {
          const T = w.T === tree ? own(w.g.uid) : w.T,
            V = w.V === tree ? own(w.u.uid) : w.V,
            g = T?.shapes.find((z) => z.uid === w.g.uid && z.s.id === w.g.s.id),
            u = V?.shapes.find((z) => z.uid === w.u.uid && z.s.id === w.u.s.id);
          if (!g || !u) m.delete(k);
          else Object.assign(w, { T, V, g, u });
        }
    for (const [k, g] of this.grips)
      if (g.A === tree || g.B === tree) {
        g.A = g.A === tree ? own(g.ua) : g.A;
        g.B = g.B === tree ? own(g.ub) : g.B;
        if (!g.A || !g.B || g.A.limb || g.A === g.B) this.grips.delete(k);
      }
    this.place();
  }
  grip(A, g, r, B, u, at, max) {
    this.grips.set(g.uid + A.team * 5000, {
      A,
      ua: g.uid,
      B,
      ub: u.uid,
      la: A.local(g.link, at),
      lb: B.local(u.link, at),
      max,
      r,
      load: 0,
      tired: 0,
      t: this.t,
    });
  }
  gripping() {
    for (const [k, g] of this.grips) {
      const i = g.A.links.findIndex((l) => l.uid === g.ua),
        j = g.B.links.findIndex((l) => l.uid === g.ub);
      if (i < 0 || j < 0 || g.tired > 0.012) {
        g.gone = true;
        this.grips.delete(k);
        this.slip?.(g);
        continue;
      }
      const a = g.A.world(i, g.la),
        b = g.B.world(j, g.lb),
        e = [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
        c = this.touch(
          g.A,
          { link: i, uid: g.ua, s: { id: 9 } },
          g.B,
          { link: j, uid: g.ub, s: { id: 9 } },
          50,
          a[0],
          a[1],
          a[2],
          0,
          0,
          1,
          0,
          1,
          1,
          0,
          1e9
        );
      const n = [c.n, c.s, c.t].map((d) => ((e[0] * d[0] + e[1] * d[1] + e[2] * d[2]) * 0.15) / DT);
      c.pin = g;
      c.soft = 2e-6 / DT / DT;
      c.bias = n[0];
      c.b1 = n[1];
      c.b2 = n[2];
      for (let k = 0; k < 3; k++) c.e[k] = 1 / (1 / c.e[k] + (k ? c.soft : 0));
    }
  }
  place(only) {
    for (const t of only ? [only] : this.trees)
      for (const g of t.shapes) {
        const s = g.s,
          k = g.link;
        t.world(k, g.m, g.mid);
        if (s.k === 'shell') {
          g.T = t;
          g.due = true;
        } else {
          const { R, P, p } = t,
            r = 9 * k,
            q = 3 * k;
          for (let d = 0; d < 3; d++) {
            g.w[d] = p[d] + P[q + d] + R[r + d] * s.a[0] + R[r + 3 + d] * s.a[1] + R[r + 6 + d] * s.a[2];
            g.w[3 + d] = p[d] + P[q + d] + R[r + d] * s.b[0] + R[r + 3 + d] * s.b[1] + R[r + 6 + d] * s.b[2];
          }
          g.w[6] = s.r0;
          g.w[7] = s.r1;
        }
      }
  }
  points(g) {
    if (g.due) {
      g.due = false;
      const { T, link, pts, wp } = g;
      for (let i = 0; i < pts.length; i++) T.world(link, pts[i], wp[i]);
    }
    return g.wp;
  } // the skin of a shell, only when something is near it
  // --- one contact: the normal points to A
  touch(A, ga, B, gb, slot, x, y, z, nx, ny, nz, depth, K, C, mu, top) {
    const c = this.pool[this.list.length] ?? (this.pool[this.list.length] = new Touch()),
      { n, s, t, at } = c;
    this.list.push(c);
    c.A = A;
    c.B = B;
    c.ga = ga;
    c.gb = gb;
    c.pin = null;
    c.key = ((ga.uid * 16 + ga.s.id) * 4096 + (gb ? gb.uid * 16 + gb.s.id : 4095)) * 1024 + slot;
    n[0] = nx;
    n[1] = ny;
    n[2] = nz;
    at[0] = x;
    at[1] = y;
    at[2] = z;
    c.depth = depth;
    c.mu = mu;
    c.top = top * DT;
    c.f.fill(0);
    c.slide = null;
    const W = this.along;
    if (W && W[0] * W[0] + W[1] * W[1] > 0.05) {
      s[0] = W[0];
      s[1] = W[1];
      s[2] = 0;
      c.slide = ga.s.slide;
    } else if (ny * ny + nz * nz < 0.25) {
      s[0] = nz;
      s[1] = 0;
      s[2] = -nx;
    } else {
      s[0] = 0;
      s[1] = -nz;
      s[2] = ny;
    }
    const l = 1 / Math.sqrt(s[0] * s[0] + s[1] * s[1] + s[2] * s[2]);
    s[0] *= l;
    s[1] *= l;
    s[2] *= l;
    t[0] = ny * s[2] - nz * s[1];
    t[1] = nz * s[0] - nx * s[2];
    t[2] = nx * s[1] - ny * s[0];
    if (depth > 0) {
      if (!B && depth > 0.008) {
        const h = (depth - 0.008) / FIRM,
          k = 1 + h * h;
        K *= k;
        C *= k;
      }
      const g = DT * K + C;
      c.bias = (-K * depth) / g;
      c.soft = 1 / (DT * g);
    } else {
      c.bias = -depth / DT;
      c.soft = 0;
    }
    for (let k = 0; k < 3; k++) {
      const d = k === 0 ? n : k === 1 ? s : t,
        r = c.r[k];
      let e = this.part(r, A, ga.link, x, y, z, d, 1, B === A ? gb.link : -1);
      r.nb = 0;
      if (B && B !== A) e += this.side(r.ib, r.b, r.db, B, gb.link, x, y, z, d, -1, r, 'nb');
      c.e[k] = 1 / (e + (k === 0 ? c.soft : 0) + 1e-9);
    }
    c.v0 = this.rel(c.r[0], A, B);
    const was = this.old.get(c.key);
    if (was)
      for (let k = 0; k < 3; k++) {
        const f = 0.85 * was[k];
        c.f[k] = f;
        this.give(c.r[k], A, B, f);
      }
    return c;
  }
  part(r, T, link, x, y, z, d, sign, own) {
    // own: the contact is between two links of the same body
    if (own < 0) return this.side(r.ia, r.a, r.da, T, link, x, y, z, d, sign, r, 'na');
    const { acc, p, path, H, nv } = T,
      px = x - p[0],
      py = y - p[1],
      pz = z - p[2];
    T.row(link, px, py, pz, d[0], d[1], d[2], 1);
    T.row(own, px, py, pz, d[0], d[1], d[2], -1);
    const a = path[link],
      b = path[own];
    let i = 0,
      j = 0,
      n = 0,
      e = 0;
    while (i < a.length || j < b.length) {
      const u = i < a.length ? a[i] : -1,
        v = j < b.length ? b[j] : -1,
        m = u > v ? u : v;
      if (u === m) i++;
      if (v === m) j++;
      r.ia[n++] = m;
    }
    for (let k = 0; k < n; k++) {
      const q = r.ia[k],
        y0 = acc[q];
      if (y0 === 0) continue;
      const I = nv * q;
      for (let w = T.dofp[q]; w >= 0; w = T.dofp[w]) acc[w] -= H[I + w] * y0;
    }
    for (let k = 0; k < n; k++) {
      const q = r.ia[k],
        y0 = (r.a[k] = acc[q]),
        h = (r.da[k] = H[nv * q + q]);
      e += y0 * y0 * h;
      acc[q] = 0;
    }
    r.na = n;
    return e;
  }
  side(idx, val, dia, T, link, x, y, z, d, sign, r, cnt) {
    const { acc, p, path, H, nv, dofp } = T;
    T.row(link, x - p[0], y - p[1], z - p[2], d[0], d[1], d[2], sign);
    const a = path[link],
      n = a.length;
    let e = 0;
    for (let k = 0; k < n; k++) {
      const q = a[k],
        y0 = acc[q],
        I = nv * q;
      if (y0 !== 0) for (let w = dofp[q]; w >= 0; w = dofp[w]) acc[w] -= H[I + w] * y0;
      const h = H[I + q];
      idx[k] = q;
      val[k] = y0;
      dia[k] = h;
      e += y0 * y0 * h;
      acc[q] = 0;
    }
    r[cnt] = n;
    return e;
  }
  rel(r, A, B) {
    let v = 0;
    const u = A.u,
      { ia, a, na, ib, b, nb } = r;
    for (let k = 0; k < na; k++) v += a[k] * u[ia[k]];
    if (nb) {
      const w = B.u;
      for (let k = 0; k < nb; k++) v += b[k] * w[ib[k]];
    }
    return v;
  }
  give(r, A, B, f) {
    if (f === 0) return;
    const u = A.u,
      { ia, a, da, na, ib, b, db, nb } = r;
    for (let k = 0; k < na; k++) u[ia[k]] += f * a[k] * da[k];
    if (nb) {
      const w = B.u;
      for (let k = 0; k < nb; k++) w[ib[k]] += f * b[k] * db[k];
    }
  }
  round() {
    for (const c of this.list) {
      const { A, B, f, e, r } = c,
        old = f[0];
      if (c.pin) {
        const q = [0, 0, 0];
        let h = 0;
        for (let k = 0; k < 3; k++) {
          q[k] = f[k] - (this.rel(r[k], A, B) + (k === 0 ? c.bias : k === 1 ? c.b1 : c.b2) + c.soft * f[k]) * e[k];
          h += q[k] * q[k];
        }
        const m = c.pin.max * DT,
          k0 = h > m * m ? m / Math.sqrt(h) : 1;
        for (let k = 0; k < 3; k++) {
          this.give(r[k], A, B, q[k] * k0 - f[k]);
          f[k] = q[k] * k0;
        }
        continue;
      }
      let p = old - (this.rel(r[0], A, B) + c.bias + c.soft * old) * e[0];
      p = p < 0 ? 0 : p > c.top ? c.top : p;
      f[0] = p;
      this.give(r[0], A, B, p - old);
      if (c.slide) {
        const [ahead, back, side] = c.slide;
        let a = f[1] - this.rel(r[1], A, B) * e[1],
          b = f[2] - this.rel(r[2], A, B) * e[2];
        a = a < -ahead * p ? -ahead * p : a > back * p ? back * p : a;
        b = b < -side * p ? -side * p : b > side * p ? side * p : b;
        this.give(r[1], A, B, a - f[1]);
        this.give(r[2], A, B, b - f[2]);
        f[1] = a;
        f[2] = b;
        continue;
      }
      let a = f[1] - this.rel(r[1], A, B) * e[1],
        b = f[2] - this.rel(r[2], A, B) * e[2];
      const m = c.mu * p,
        h = a * a + b * b;
      if (h > m * m) {
        const k = m / Math.sqrt(h);
        a *= k;
        b *= k;
      }
      this.give(r[1], A, B, a - f[1]);
      this.give(r[2], A, B, b - f[2]);
      f[1] = a;
      f[2] = b;
    }
  }
  // --- who touches whom
  ground(t) {
    const P = this.planes,
      near =
        Math.abs(t.p[0]) > this.half - 2.2 || Math.abs(t.p[1]) > this.half - 2.2 || Math.abs(t.p[0]) + Math.abs(t.p[1]) > this.half * 1.2
          ? 9
          : 1;
    for (const g of t.shapes)
      for (let k = 0; k < near; k++) {
        const [nx, ny, nz, d] = P[k],
          m = nx * g.mid[0] + ny * g.mid[1] + nz * g.mid[2] - d;
        if (m > g.rad + 0.02) continue;
        this.along = !k && g.s.slide ? t.dir(g.link, [1, 0, 0]) : null;
        /* scales lie along the body: easy ahead, hard back */ const mu = k ? 0.35 : (g.s.grip ?? 0.45);
        if (g.pts && !k) {
          const { R, P, p } = t,
            r = 9 * g.link,
            z0 = p[2] + P[3 * g.link + 2],
            a = R[r + 2],
            b = R[r + 5],
            c = R[r + 8];
          for (let i = 0; i < g.pts.length; i++) {
            const l = g.pts[i],
              z = z0 + a * l[0] + b * l[1] + c * l[2];
            if (z < 0.012) {
              const w = t.world(g.link, l, g.wp[i]);
              this.touch(t, g, null, null, 16 * i, w[0], w[1], w[2], 0, 0, 1, -w[2], 250000, THUD, mu, 1e9);
            }
          }
        } else if (g.pts) {
          const S = this.points(g);
          for (let i = 0; i < S.length; i++) {
            const w = S[i],
              e = d - (nx * w[0] + ny * w[1] + nz * w[2]);
            if (e > -0.012) this.touch(t, g, null, null, 16 * i + k, w[0], w[1], w[2], nx, ny, nz, e, 250000, THUD, mu, 1e9);
          }
        } else
          for (let e = 0; e < 2; e++) {
            const w = g.w,
              r = w[6 + e],
              x = w[3 * e],
              y = w[3 * e + 1],
              z = w[3 * e + 2],
              h = r + d - (nx * x + ny * y + nz * z);
            if (h > -0.012)
              this.touch(
                t,
                g,
                null,
                null,
                2 * k + e,
                x - r * nx,
                y - r * ny,
                z - r * nz,
                nx,
                ny,
                nz,
                h,
                200000,
                3500,
                !e && g.s.foot && !k ? 0.45 : mu,
                1e9
              );
          }
      }
    for (const g of t.rests) {
      t.world(g.link, g.m, g.mid);
      for (let k = 0; k < near; k++) {
        const [nx, ny, nz, d] = P[k];
        if (nx * g.mid[0] + ny * g.mid[1] + nz * g.mid[2] - d > g.rad) continue;
        this.along = !k && g.s.slide ? t.dir(g.link, [1, 0, 0]) : null;
        for (let i = 0; i < g.pts.length; i++) {
          const w = t.world(g.link, g.pts[i], W3),
            e = d - (nx * w[0] + ny * w[1] + nz * w[2]);
          if (e > -0.012) this.touch(t, g, null, null, 16 * i + k, w[0], w[1], w[2], nx, ny, nz, e, 200000, 3500, k ? 0.35 : 0.45, 1e9);
        }
      }
    } // the visible body, where it is wider than its shapes
  }
  meet(A, B) {
    const dx = A.p[0] - B.p[0],
      dy = A.p[1] - B.p[1];
    if (dx * dx + dy * dy > 36) return;
    for (const a of A.shapes) for (const b of B.shapes) this.pair(A, a, B, b);
  }
  pair(A, a, B, b) {
    if (this.stuck.size && A !== B && (this.stuck.has(pairKey(a, b)) || this.stuck.has(pairKey(b, a)))) return;
    const x = a.mid[0] - b.mid[0],
      y = a.mid[1] - b.mid[1],
      z = a.mid[2] - b.mid[2],
      R = a.rad + b.rad + 0.03;
    if (x * x + y * y + z * z > R * R) return;
    const own = A === B;
    if (!a.pts && !b.pts) {
      nearest(a.w, b.w, o);
      const ra = a.w[6] + o[0] * (a.w[7] - a.w[6]),
        rb = b.w[6] + o[1] * (b.w[7] - b.w[6]);
      let D = o[2],
        nx = o[3] / D,
        ny = o[4] / D,
        nz = o[5] / D;
      const cut = !own && this.cuts.size ? (this.cuts.get(pairKey(a, b)) ?? this.cuts.get(pairKey(b, a))) : null;
      if (cut) {
        const N = cut.V.dir(cut.u.link, cut.scar.n),
          k = cut.T === A ? 1 : -1;
        nx = k * N[0];
        ny = k * N[1];
        nz = k * N[2];
        D = o[3] * nx + o[4] * ny + o[5] * nz;
      }
      const d = ra + rb - D;
      if (d < -0.02 || !(o[2] > 1e-6 || cut)) return;
      const m = ra - d / 2,
        w = a.w,
        p = o[0],
        q = o[1];
      this.meets(
        A,
        a,
        B,
        b,
        0,
        w[0] + p * (w[3] - w[0]) - m * nx,
        w[1] + p * (w[4] - w[1]) - m * ny,
        w[2] + p * (w[5] - w[2]) - m * nz,
        nx,
        ny,
        nz,
        d,
        p,
        q
      );
      return;
    }
    if (a.pts && b.pts) {
      let n = 0;
      for (const [S, s, T, u, sg] of [
        [A, a, B, b, 1],
        [B, b, A, a, -1],
      ])
        for (let i = 0, W = this.points(s); i < W.length && n < 4; i++) {
          const w = W[i],
            l = T.local(u.link, w);
          if (level(u.s, l[0], l[1], l[2]) > 1.05) continue;
          away(u.s, l[0], l[1], l[2], o);
          if (o[0] > 0.005) continue;
          const N = T.dir(u.link, [o[1], o[2], o[3]]),
            d = -o[0];
          this.meets(A, a, B, b, i + (sg > 0 ? 0 : 64), w[0], w[1], w[2], sg * N[0], sg * N[1], sg * N[2], d, 0, 0);
          n++;
        }
      return;
    }
    const flip = !!a.pts,
      S = flip ? A : B,
      s = flip ? a : b,
      c = flip ? b : a,
      w = c.w,
      p = S.local(s.link, [w[0], w[1], w[2]]),
      q = S.local(s.link, [w[3], w[4], w[5]]),
      at = (t) => level(s.s, p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), p[2] + t * (q[2] - p[2]));
    let lo = 0,
      hi = 1;
    for (let k = 0; k < 9; k++) {
      const u = lo + (hi - lo) * 0.382,
        v = lo + (hi - lo) * 0.618;
      if (at(u) < at(v)) hi = v;
      else lo = u;
    }
    let t = (lo + hi) / 2,
      g = at(t);
    if (at(1) <= g) {
      t = 1;
    } else if (at(0) < g) t = 0;
    const l = [0, 1, 2].map((k) => p[k] + t * (q[k] - p[k]));
    away(s.s, l[0], l[1], l[2], o);
    const r = w[6] + t * (w[7] - w[6]),
      d = r - o[0];
    if (d < -0.02) return;
    const N = S.dir(s.link, [o[1], o[2], o[3]]),
      e = r - Math.max(0, d) / 2,
      sg = flip ? -1 : 1,
      W = [0, 1, 2].map((k) => w[k] + t * (w[3 + k] - w[k]) - e * N[k]);
    this.meets(A, a, B, b, 1, W[0], W[1], W[2], sg * N[0], sg * N[1], sg * N[2], d, flip ? 0 : t, flip ? t : 0);
  }
  meets(A, a, B, b, slot, x, y, z, nx, ny, nz, d, p, q) {
    // two robots: which one is the tool, and what gives way
    let mu = 0.4;
    if (A !== B)
      for (const [T, g, V, u, s] of [
        [A, a, B, b, 1],
        [B, b, A, a, -1],
      ]) {
        const t = g.s.tool;
        if (!t) continue;
        if (t === 'foot') {
          mu = T.bot?.move.mode === 'cling' ? 1.5 : 0.8;
          continue;
        }
        if (u.s.tool && u.s.tool !== 'foot') continue;
        this.bite(T, g, V, u, s, slot, x, y, z, nx, ny, nz, d, u === b ? q : p, A, a, B, b);
        return;
      }
    this.touch(A, a, B, b, slot, x, y, z, nx, ny, nz, d, 400000, THUD, mu, 1e9);
  }
  bite(T, g, V, u, s, slot, x, y, z, nx, ny, nz, d, along, A, a, B, b) {
    // a steel tool on armour or on a limb
    const key = pairKey(g, u),
      link = V.links[u.link],
      shell = u.s.k === 'shell';
    let w = this.cuts.get(key);
    if (!w) {
      // a new place, or an old scar again
      const at = V.local(u.link, [x, y, z]),
        n = V.ldir(u.link, [s * nx, s * ny, s * nz]);
      link.scars ??= [];
      let scar = link.scars.find(
        (c) =>
          c.id === u.s.id &&
          c.kind === g.s.tool &&
          (c.at[0] - at[0]) ** 2 + (c.at[1] - at[1]) ** 2 + (c.at[2] - at[2]) ** 2 < 0.0009 &&
          c.n[0] * n[0] + c.n[1] * n[1] + c.n[2] * n[2] > 0.6
      );
      w = {
        T,
        g,
        V,
        u,
        scar: scar ?? { id: u.s.id, kind: g.s.tool, at, n, h: 0, r: g.s.r1, x: along, len: 0, t: this.t },
        fresh: !scar,
        last: this.t,
      };
    }
    w.last = this.t;
    const { scar } = w,
      top = this.holds(w, link, scar.at);
    let e = d - scar.h;
    if (e * HARD > top) {
      const grow = Math.min(e - top / HARD, 0.03);
      if (w.fresh) {
        link.scars.push(scar);
        w.fresh = false;
      }
      this.cuts.set(key, w);
      scar.h += grow;
      scar.r = g.s.tool === 'spike' ? g.s.r1 + scar.h * (g.s.cone ?? 0.1) : 0.02;
      this.wound?.(w, grow, top, [x, y, z]);
      this.spend(w, grow * top);
      e = top / HARD;
      if (shell && g.s.tool === 'spike' && scar.h > 0.012) {
        this.cuts.delete(key);
        this.stuck.set(key, w);
        scar.s0 ??= scar.at.slice();
        scar.s1 ??= scar.at.slice();
      }
    }
    if (e > -0.02) this.touch(A, a, B, b, slot, x, y, z, nx, ny, nz, e, HARD, 9000, scar.h > 0.004 ? 1.4 : 0.5, top);
  }
  holds(w, link, at, tip) {
    // newtons: the plate, as much as is left of it there, and the machine behind it
    const { g, u, scar } = w,
      s = u.s,
      top = strength(link, s, g.s, scar.h);
    if (s.k !== 'shell') return top;
    const G = tip && inside(link, tip);
    return top * (hole(link, s, at) ? 0.12 : Math.max(0.25, 1 / (1 + worn(link, s, at)))) + (G ? (G.hp > 0 ? CORE : CORE / 3) : 0);
  }
  spend(w, J) {
    // work that went into a plate; too much of it round one place, and a piece breaks out
    const { u, V, scar } = w,
      link = V.links[u.link],
      s = u.s;
    if (s.k !== 'shell') return;
    scar.J = (scar.J ?? 0) + J;
    const at = scar.s1 ?? scar.at;
    if (worn(link, s, at) < BREAK || hole(link, s, at)) return;
    const q = { id: s.id, at: at.slice(), n: scar.n.slice(), r: OPEN, t: this.t };
    (link.holes ??= []).push(q);
    for (const c of link.scars) if (c.id === s.id && c.J && near(c.at, at) < REACH * REACH) c.J = 0;
    this.broke?.(w, q);
  }
  held(key, w) {
    // a spike that sits in a hole: it can go deeper, come out the way it came, or tear the hole wider
    const { T, g, V, u, scar } = w,
      a = g.w,
      N = V.dir(u.link, scar.n),
      c = w.c ?? 0,
      E = V.world(
        u.link,
        [0, 1, 2].map((i) => scar.s0[i] + (scar.s1[i] - scar.s0[i]) * c)
      ),
      link = V.links[u.link],
      tx = a[3],
      ty = a[4],
      tz = a[5],
      D = (E[0] - tx) * N[0] + (E[1] - ty) * N[1] + (E[2] - tz) * N[2];
    if (D < 0.002) {
      this.stuck.delete(key);
      return;
    }
    w.last = this.t;
    w.deep = D;
    const inn = V.local(u.link, [tx, ty, tz]),
      open = hole(link, u.s, scar.s1);
    let top = this.holds(w, link, scar.s1, inn),
      e = D - scar.h;
    if (e * HARD > top) {
      const grow = Math.min(e - top / HARD, 0.03);
      scar.h += grow;
      scar.r = Math.max(scar.r, g.s.r1 + scar.h * (g.s.cone ?? 0.1));
      this.wound?.(w, grow, top, [tx, ty, tz]);
      this.spend(w, grow * top);
      e = top / HARD;
    }
    if (e > -0.02) this.touch(T, g, V, u, 40, tx, ty, tz, N[0], N[1], N[2], e, HARD, 9000, 0.3, top);
    if (open) return; /* nothing is left round it that could hold it */
    const dx = a[3] - a[0],
      dy = a[4] - a[1],
      dz = a[5] - a[2],
      dn = dx * N[0] + dy * N[1] + dz * N[2];
    if (dn > -0.2 * Math.sqrt(dx * dx + dy * dy + dz * dz)) {
      this.stuck.delete(key);
      return;
    }
    /* it lies along the plate: nothing holds it any more */ let t =
      dn < -1e-4 ? ((E[0] - a[0]) * N[0] + (E[1] - a[1]) * N[1] + (E[2] - a[2]) * N[2]) / dn : 1;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = a[0] + t * dx,
      py = a[1] + t * dy,
      pz = a[2] + t * dz;
    let ox = px - E[0],
      oy = py - E[1],
      oz = pz - E[2];
    const on = ox * N[0] + oy * N[1] + oz * N[2];
    ox -= on * N[0];
    oy -= on * N[1];
    oz -= on * N[2];
    {
      const q = V.dir(u.link, [scar.s1[0] - scar.s0[0], scar.s1[1] - scar.s0[1], scar.s1[2] - scar.s0[2]]),
        z = q[0] * q[0] + q[1] * q[1] + q[2] * q[2];
      if (z > 1e-6) {
        let m = c + (ox * q[0] + oy * q[1] + oz * q[2]) / z;
        m = m < 0 ? 0 : m > 1 ? 1 : m;
        ox -= (m - c) * q[0];
        oy -= (m - c) * q[1];
        oz -= (m - c) * q[2];
        w.c = m;
      }
    }
    const l = Math.sqrt(ox * ox + oy * oy + oz * oz),
      free = 0.003;
    if (l < free * 0.5) return;
    let k = l - free;
    const M = METALS[u.s.metal ?? 'alu'],
      tear = M * (u.s.t ?? 0.004) * (a[6] + t * (a[7] - a[6])) * 2.6 * Math.max(0.25, 1 / (1 + worn(link, u.s, scar.s1)));
    ox /= l;
    oy /= l;
    oz /= l;
    if (k > 0.06) {
      this.stuck.delete(key);
      return;
    }
    const vt = T.speed(g.link, [px, py, pz]),
      vu = V.speed(u.link, [px, py, pz]),
      way = ((vt[0] - vu[0]) * ox + (vt[1] - vu[1]) * oy + (vt[2] - vu[2]) * oz) * DT;
    if (k * HARD > tear && way > 0) {
      const grow = Math.min(k - tear / HARD, 0.03, way),
        m = /* a hole gets no longer than the spike has moved */ V.ldir(u.link, [ox * grow, oy * grow, oz * grow]);
      const f = w.c ?? 0,
        L = scar.s0.some((v, i) => Math.abs(v - scar.s1[i]) > 1e-3);
      if (L && f < 0.02) for (let i = 0; i < 3; i++) scar.s0[i] += m[i];
      else {
        if (L && f < 0.98) {
          const k0 = scar.s0.slice();
          for (let i = 0; i < 3; i++) scar.s0[i] = scar.s1[i] = k0[i] + (scar.s1[i] - k0[i]) * f;
        }
        for (let i = 0; i < 3; i++) scar.s1[i] += m[i];
        w.c = 1;
      }
      scar.len += grow;
      this.wound?.(w, grow, tear, [px, py, pz], true);
      this.spend(w, grow * tear);
      k = tear / HARD;
    }
    this.touch(T, g, V, u, 41, px, py, pz, -ox, -oy, -oz, Math.min(k, 0.006), HARD, 9000, 0.35, tear);
  }
  step() {
    this.t += DT;
    this.list.length = 0;
    const live = this.trees.filter((t) => !t.asleep);
    for (const t of live) {
      t.open(DT);
      this.place(t);
    }
    for (const t of live) this.ground(t);
    this.along = null;
    for (let i = 0; i < this.trees.length; i++)
      for (let j = i + 1; j < this.trees.length; j++) {
        const A = this.trees[i],
          B = this.trees[j];
        if ((A.asleep && B.asleep) || (A.limb && B.limb) || A.asleep || B.asleep) continue;
        this.meet(A, B);
      }
    for (const t of live) if (t.selves) for (const [a, b] of t.selves) this.pair(t, t.shapes[a], t, t.shapes[b]);
    for (const [k, w] of this.stuck) {
      if (!live.includes(w.T) || !this.trees.includes(w.V)) {
        this.stuck.delete(k);
        continue;
      }
      this.held(k, w);
    }
    this.gripping();
    for (const [k, w] of this.cuts) if (this.t - w.last > 0.02) this.cuts.delete(k);
    for (let k = 0; k < ROUNDS; k++) this.round();
    this.old.clear();
    for (const c of this.list) {
      const { A, B, f, n, s, t, at } = c;
      if (c.pin) {
        const h = Math.sqrt(f[0] * f[0] + f[1] * f[1] + f[2] * f[2]) / DT;
        c.pin.load = h;
        c.pin.tired = h > 0.97 * c.pin.max ? c.pin.tired + DT : 0;
      }
      if (f[0] > 0 || c.pin) this.old.set(c.key, [f[0], f[1], f[2]]);
      const x = n[0] * f[0] + s[0] * f[1] + t[0] * f[2],
        y = n[1] * f[0] + s[1] * f[1] + t[1] * f[2],
        z = n[2] * f[0] + s[2] * f[1] + t[2] * f[2];
      c.F = [x, y, z];
      for (const [T, g, k] of [
        [A, c.ga, 1],
        [B, c.gb, -1],
      ]) {
        if (!T) continue;
        const h = 6 * g.link,
          px = at[0] - T.p[0],
          py = at[1] - T.p[1],
          pz = at[2] - T.p[2],
          H = T.hit;
        H[h] += k * (py * z - pz * y);
        H[h + 1] += k * (pz * x - px * z);
        H[h + 2] += k * (px * y - py * x);
        H[h + 3] += k * x;
        H[h + 4] += k * y;
        H[h + 5] += k * z;
      }
    }
    for (const t of live) {
      t.close(DT);
      t.loads(DT);
      if (t.limb) {
        const w = Math.sqrt(t.v[0] * t.v[0] + t.v[1] * t.v[1] + t.v[2] * t.v[2]),
          k = w > 40 ? 40 / w : 1 - 0.8 * DT;
        for (let i = 0; i < 3; i++) t.v[i] *= k;
        let e = 0;
        for (let i = 0; i < t.nv; i++) e += t.v[i] * t.v[i];
        t.still = e < 0.02 ? t.still + DT : 0;
        if (t.still > 0.6) {
          t.asleep = true;
          t.v.fill(0);
        }
      }
    }
  }
}
