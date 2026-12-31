// The look of a creature: the parts of its model on the links of its body. When a leg is cut through, its parts are cut there too.
import * as THREE from 'three';
import { Batch, CUTS } from './gfx/batch.js';
import { MAT } from './gfx/mat.js';
import { Mesher, lathe } from './gfx/mesh.js';
import { build } from '../sim/design.mjs';
import { part, brace } from './skin.js';
const V3 = THREE.Vector3,
  M4 = THREE.Matrix4,
  Q = THREE.Quaternion,
  Z = new V3(0, 0, 1),
  ONE = new V3(1, 1, 1);
const TR = new THREE.Triangle(),
  HIT = new V3(),
  E1 = new V3(),
  E2 = new V3(),
  HH = new V3(),
  DD = new V3(),
  SS = new V3(),
  QQ = new V3(),
  flat = (x, n) => {
    const y = x.clone().addScaledVector(n, -x.dot(n));
    return y.lengthSq() > 1e-4 ? y.normalize() : x;
  };
const middles = (g) => {
  const I = g.index,
    P = g.position,
    o = new Float32Array((I.length / 3) * 4);
  for (let i = 0, j = 0; j < I.length; i += 4, j += 3) {
    let r = 0;
    for (let q = 0; q < 3; q++) o[i + q] = (P[I[j] * 3 + q] + P[I[j + 1] * 3 + q] + P[I[j + 2] * 3 + q]) / 3;
    for (let k = 0; k < 3; k++)
      r = Math.max(r, Math.hypot(P[I[j + k] * 3] - o[i], P[I[j + k] * 3 + 1] - o[i + 1], P[I[j + k] * 3 + 2] - o[i + 2]));
    o[i + 3] = r;
  }
  return o;
}; // the middle and the radius of every triangle
export const lin = (c) => {
  const k = new THREE.Color(c);
  return new V3(k.r, k.g, k.b);
};
export class Creature {
  constructor(file, surf, side, skin) {
    this.file = file;
    this.side = side;
    this.body = build(file);
    this.skin = skin;
    this.links = new Map(this.body.links.map((l) => [l.uid, l]));
    this.dir = new Map(this.body.links.map((l) => [l.uid, l.dir]));
    const u = (value) => ({ value }),
      own = !file.paint;
    this.main = own ? skin.own.clone() : lin(file.paint);
    this.root = new THREE.Group();
    this.root.matrixAutoUpdate = false;
    this.bare = new Batch(surf, { rows: 32 });
    this.flesh = new Batch(surf, {
      rows: 160,
      defines: { SKIN: 1 },
      extra: { skC: u(skin.maps.c), skM: u(skin.maps.m), skN: u(skin.maps.n), skL: u(skin.lum) },
    });
    this.batches = [this.flesh, this.bare];
    for (const b of this.batches) this.root.add(b.root);
    this.look = { paint: this.main, primer: new V3(own ? 0 : 1, 0, 0) };
    this.list = [];
    this.made = [];
    this.mats = new Map();
    this.olds = new Map();
    this.home = new Map(); // where every link is when all joints are at zero
    const F = [],
      uid = (n) => this.body.name[n];
    for (const l of this.body.links) {
      const p = l.parent < 0 ? new V3() : F[l.parent].clone().add(new V3(...l.at));
      F.push(p);
      this.home.set(l.uid, new M4().makeTranslation(p));
    }
    skin.parts.forEach((p, i) => {
      const light = p.kind === 'light',
        glow = !light
          ? undefined
          : p.glow
            ? p.glow.clone()
            : p.eye
              ? skin.body === 'eight'
                ? new V3(14, 0.7, 0.35)
                : new V3(7, 4.2, 1.2)
              : new V3(1.5, 1.35, 1.1),
        s = p.strut,
        k = uid(p.link);
      this.add(
        {
          uid: k,
          kind: p.kind,
          seed: side * 5 + i * 1.37,
          glow,
          eye: !!p.eye,
          strut: s && {
            a: [uid(s.a[0]), new V3(...s.a[1])],
            b: [uid(s.b[0]), new V3(...s.b[1])],
            low: s.low,
            hang: brace(
              this.home.get(uid(s.a[0])),
              new V3(...s.a[1]),
              this.home.get(uid(s.b[0])),
              new V3(...s.b[1]),
              s.low,
              new M4()
            ).premultiply(this.home.get(k).clone().invert()),
          },
        },
        p.geo,
        light ? this.bare : this.flesh
      );
    });
    if (skin.body === 'own') this.hinges();
    this.first = this.list.length;
  }
  hinges() {
    // a drum in every joint of a model that was cut there: it closes the hole and is what the joint turns on
    for (const l of this.body.links) {
      if (l.parent < 0 || !l.shapes[0] || l.kind === 'coxa') continue;
      const c = l.shapes[0],
        r = c.k === 'cap' ? c.r0 : 0.05,
        m = new Mesher(),
        F = new M4().compose(new V3(), new Q().setFromUnitVectors(Z, new V3(...l.axis).normalize()), ONE),
        w = r * 0.86;
      m.add(
        lathe(
          [
            [0, -w],
            [r * 0.5, -w],
            [r * 0.5, -w * 0.86],
            [r * 0.86, -w * 0.86],
            [r * 0.92, -w * 0.78],
            [r * 0.92, w * 0.78],
            [r * 0.86, w * 0.86],
            [r * 0.5, w * 0.86],
            [r * 0.5, w],
            [0, w],
          ],
          this.skin.triangles > 20000 ? 36 : 20
        ),
        MAT.titanium,
        F
      );
      this.add({ uid: l.uid, kind: 'hinge', seed: l.uid }, m.arrays(), this.bare);
    }
  }
  add(o, geo, batch) {
    const piece = batch.add(geo, {
      ...this.look,
      seed: o.seed,
      glow: o.glow,
      ...(batch === this.bare ? { paint: this.main, primer: lin(0x24262a) } : {}),
    });
    const q = { from: -1, to: Infinity, cuts: [], shown: 0, ...o, geo, batch, piece, base: o.glow?.clone() };
    this.list.push(q);
    return q;
  }
  wipe() {
    for (const p of this.list.splice(this.first)) p.batch.remove(p.piece);
    for (const p of this.list) {
      p.to = Infinity;
      p.cuts = [];
      p.shown = 0;
      p.piece.nCut = 0;
      p.piece.age = 0;
      if (p.strut0) p.strut = p.strut0;
    }
    this.dir = new Map(this.body.links.map((l) => [l.uid, l.dir]));
    this.known = null;
  }
  bodies(t, list) {
    // a new list of bodies: something has come off
    for (const b of list)
      if (b.team === this.side)
        for (const l of b.links) {
          if (l.of === undefined || this.dir.has(l.uid)) continue;
          const d = this.dir.get(l.of),
            x = l.cut[0],
            v = new V3(...d);
          this.dir.set(l.uid, d);
          for (const p of this.list.slice()) {
            if (p.to < Infinity) continue;
            if (p.strut) {
              const s = p.strut,
                move = (e) => (e[0] === l.of && e[1].dot(v) > x ? [l.uid, e[1].clone().addScaledVector(v, -x)] : e),
                a = move(s.a),
                c = move(s.b);
              if (a !== s.a || c !== s.b) {
                p.strut0 ??= s;
                p.strut = { ...s, a, b: c };
                p.later = { t, was: s };
              }
              continue;
            }
            if (p.uid !== l.of) continue;
            const [A, B] = part(p.geo, d, x);
            if (!B) continue;
            p.to = t;
            for (const [g, k] of [
              [A, l.of],
              [B, l.uid],
            ])
              if (g) {
                const q = this.add({ uid: k, kind: p.kind, seed: p.seed, glow: p.base, eye: p.eye, from: t }, g, p.batch);
                q.cuts = p.cuts.map((c) => (k === l.uid ? { ...c, at: c.at.clone().addScaledVector(v, -x) } : c));
              }
          }
          const link = this.links.get(l.of) ?? this.links.get(this.root0(l.of)),
            r = (link?.tube?.D ?? 0.1) / 2;
          for (const [k, s, z] of [
            [l.of, 1, x],
            [l.uid, -1, 0],
          ]) {
            const m = new Mesher(),
              F = new M4().compose(v.clone().multiplyScalar(z), new Q().setFromUnitVectors(Z, v.clone().multiplyScalar(s)), ONE);
            m.add(
              lathe(
                [
                  [r * 0.45, -0.05],
                  [r * 0.78, -0.03],
                  [r * 0.84, 0.004],
                  [r * 0.93, 0.007],
                  [r * 0.99, -0.004],
                  [r * 1.0, -0.03],
                ],
                40
              ),
              MAT.torn,
              F
            );
            this.add({ uid: k, kind: 'stump', seed: t, from: t }, m.arrays(), this.bare);
          }
        }
  }
  root0(uid) {
    return uid;
  }
  onto(t, uid, at, n) {
    // the place on the visible shell over a place on the shape that the fight is reckoned with: looked for from outside inwards
    const P0 = n ? at.clone().addScaledVector(n, 0.26) : null;
    let far = 0.42,
      best = 0.16,
      hit = null,
      near = null;
    for (const p of this.list) {
      if (p.uid !== uid || (t < Infinity ? p.to <= t : p.to < Infinity) || p.kind === 'light' || p.kind === 'stump' || p.strut) continue;
      const g = p.geo,
        c = (g.mid ??= middles(g)),
        I = g.index,
        N = g.normal;
      for (let i = 0, j = 0; j < I.length; i += 4, j += 3) {
        const dx = c[i] - at.x,
          dy = c[i + 1] - at.y,
          dz = c[i + 2] - at.z,
          r = c[i + 3],
          dd = dx * dx + dy * dy + dz * dz;
        let on = 0,
          ray = false;
        if (n && !(dd > (0.3 + r) ** 2)) {
          on = dx * n.x + dy * n.y + dz * n.z;
          ray = dd - on * on <= r * r;
        }
        const close = !hit && dd <= (best + r) ** 2;
        if (!ray && !close) continue;
        const a = I[j] * 3,
          b = I[j + 1] * 3,
          d = I[j + 2] * 3;
        TR.a.fromArray(g.position, a);
        TR.b.fromArray(g.position, b);
        TR.c.fromArray(g.position, d);
        const put = () => ({
          p,
          at: HIT.clone(),
          n: new V3(N[a] + N[b] + N[d], N[a + 1] + N[b + 1] + N[d + 1], N[a + 2] + N[b + 2] + N[d + 2]).normalize(),
        });
        if (ray) {
          E1.subVectors(TR.b, TR.a);
          E2.subVectors(TR.c, TR.a);
          const h = HH.crossVectors(DD.copy(n).negate(), E2),
            det = E1.dot(h);
          if (Math.abs(det) > 1e-12) {
            const s = SS.subVectors(P0, TR.a),
              u = s.dot(h) / det;
            if (u >= -0.001 && u <= 1.001) {
              const q = QQ.crossVectors(s, E1),
                v = DD.dot(q) / det,
                l = E2.dot(q) / det;
              if (v >= -0.001 && u + v <= 1.001 && l > 0 && l < far) {
                far = l;
                HIT.copy(P0).addScaledVector(DD, l);
                hit = put();
                continue;
              }
            }
          }
        }
        if (close) {
          const l = TR.closestPointToPoint(at, HIT).distanceTo(at);
          if (l < best) {
            best = l;
            near = put();
          }
        }
      }
    }
    const o = hit ?? near;
    if (o && n && o.n.dot(n) < 0) o.n.negate();
    return o;
  }
  scar(t, uid, at, n, x, L, w) {
    const h = this.onto(t, uid, at, n);
    if (!h) return;
    h.p.cuts.push({ t, to: Infinity, at: h.at, x: flat(x.clone(), h.n), L, w });
  }
  open(t, uid, at, n, r) {
    // a piece of armour is gone: the same hole on every piece of the model that lies there
    const x = flat(new V3(Math.sin(t * 91), Math.cos(t * 57), Math.sin(t * 33)).normalize(), n).normalize(),
      y = new V3().crossVectors(n, x),
      mid = this.onto(t, uid, at, n),
      P = new Set();
    if (!mid) return;
    P.add(mid.p);
    for (let k = 0; k < 8; k++) {
      const h = this.onto(
        t,
        uid,
        at
          .clone()
          .addScaledVector(x, 0.75 * r * Math.cos(k * 0.785))
          .addScaledVector(y, 0.75 * r * Math.sin(k * 0.785)),
        n
      );
      if (h) P.add(h.p);
    }
    for (const p of P) p.cuts.push({ t, to: Infinity, at: mid.at, x: flat(x.clone(), mid.n), L: r * 1.3, w: r });
  }
  tear(t, uid, a, b, n, id) {
    // a slit from a to b: a chain of short cuts that lies on the shell
    const key = `${uid} ${id}`;
    const l = a.distanceTo(b);
    if (l < 0.02) return;
    for (const p of this.list)
      for (const c of p.cuts)
        if (
          c.key === key &&
          c.to === Infinity &&
          (c.a.distanceTo(a) < 0.004 || c.b.distanceTo(b) < 0.004) &&
          l > c.a.distanceTo(c.b) - 0.01
        )
          c.to = t; // the same slit, longer; a slit that turned leaves its old part open
    const N = Math.min(7, Math.max(1, Math.round(l / 0.075))),
      side = new V3()
        .subVectors(b, a)
        .cross(n ?? Z)
        .normalize(),
      H = [];
    for (let i = 0; i <= N; i++) {
      const at = a.clone().lerp(b, i / N);
      if (i && i < N) at.addScaledVector(side, 0.009 * Math.sin(i * 47.3 + a.x * 311 + a.y * 97));
      H.push(this.onto(t, uid, at, n));
    }
    for (let i = 0; i < N; i++) {
      const p = H[i],
        q = H[i + 1];
      if (!p || !q || p.at.distanceTo(q.at) > (2.4 * l) / N + 0.02) continue;
      const x = q.at.clone().sub(p.at),
        d = x.length();
      if (d < 0.004) continue;
      x.divideScalar(d);
      const mid = p.at.clone().lerp(q.at, 0.5),
        h = this.onto(t, uid, mid, n) ?? p;
      for (const P of new Set([h.p, p.p, q.p]))
        P.cuts.push({
          t,
          to: Infinity,
          key,
          a,
          b,
          at: h.at,
          x: flat(x.clone(), h.n),
          L: (d / 2 + 0.006) * (i > 0 && i < N - 1 ? -1 : 1),
          w: 0.008 + Math.min(0.01, l * 0.024),
        });
    }
  }
  place(t, mats, key) {
    // mats: uid -> matrix, null when the link is gone; key: which matrix of the piece is filled
    for (const p of this.list) {
      const q = p.piece;
      if (key === 'matrix') q.visible = t >= p.from && t < p.to;
      if (!q.visible) continue;
      if (p.strut) {
        const s = p.later && t < p.later.t ? p.later.was : p.strut,
          a = mats.get(s.a[0]),
          b = mats.get(s.b[0]),
          own = s.low ? a : b;
        if (!own) {
          q.visible = false;
          continue;
        }
        if (a && b && this.known(s.a[0], s.b[0])) brace(a, s.a[1], b, s.b[1], s.low, q[key]);
        else q[key].copy(own).multiply(s.hang);
      } else {
        const m = mats.get(p.uid);
        if (!m) q.visible = false;
        else q[key].copy(m);
      }
    }
  }
  wear(t) {
    for (const p of this.list) {
      if (!p.cuts.length) continue;
      let n = 0;
      for (const c of p.cuts) n += (c.t <= t) + (c.to <= t) * 1000;
      if (n === p.shown) continue;
      p.shown = n;
      const on = p.cuts.filter((c) => c.t <= t && c.to > t);
      if (on.length > CUTS) on.sort((a, b) => b.w * Math.abs(b.L) - a.w * Math.abs(a.L));
      p.batch.cuts(p.piece, on.slice(0, CUTS));
      p.piece.age = Math.min(1, on.length / 14);
    }
  }
  lights(k) {
    for (const p of this.list) if (p.base) p.piece.glow.copy(p.base).multiplyScalar(k);
  }
  dispose() {
    for (const b of this.batches) b.dispose();
  }
}
