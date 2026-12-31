// Builds a robot's body for the eye from the same blueprint the physics uses: plates, bolts, welds, motors, belts, cables, and bent metal.
import * as THREE from 'three';
import { Mesher, T, soft, lathe, rod, LOD, fine, memo } from './gfx/mesh.js';
import { MAT, LOOK } from './gfx/mat.js';
import { Batch } from './gfx/batch.js';
import { solid, carrier } from './gfx/plate.js';
const M = 0.001,
  V = (a) => new THREE.Vector3(...a),
  M4 = THREE.Matrix4,
  Q = THREE.Quaternion,
  ONE = new THREE.Vector3(1, 1, 1),
  PI = Math.PI;
const within = (o, x, y) => {
  let k = false;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++)
    if (o[i][1] > y !== o[j][1] > y && x < ((o[j][0] - o[i][0]) * (y - o[i][1])) / (o[j][1] - o[i][1]) + o[i][0]) k = !k;
  return k;
};
const onto = (p, x, y) => within(p.outline, x, y) && !p.holes.some((h) => within(h, x, y));
const turnTo = (z) => new Q().setFromUnitVectors(new THREE.Vector3(0, 0, 1), z),
  put = (at, q) => new M4().compose(at, q ?? new Q(), ONE);
const socket = {}; // a cap screw with its washer, standing on z = 0
const screw = (d) =>
  (socket[`${d}|${LOD.k}`] ??= (() => {
    const m = new Mesher(),
      r = d * 0.9,
      z = d * 0.16,
      low = LOD.k < 1,
      N = low ? 3 : 7;
    m.add(
      lathe(
        low
          ? [
              [r * 1.24, 0],
              [r * 1.2, z],
              [r * 0.9, z],
            ]
          : [
              [r * 1.24, 0],
              [r * 1.24, z * 0.8],
              [r * 1.16, z],
              [r * 0.9, z],
            ],
        28
      ),
      MAT.zinc
    );
    const o = [
      [r, z],
      [r, z + d * 0.08],
    ];
    for (let k = 1; k <= N; k++) {
      const u = k / N,
        x = 1 - 0.54 * u;
      o.push([r * x, z + d * (0.08 + 0.47 * Math.sqrt(1 - x ** 2.6))]);
    }
    m.add(lathe(o, 28), MAT.bolt);
    const top = o.at(-1)[1];
    m.add(
      lathe(
        low
          ? [
              [r * 0.46, top - d * 0.1],
              [0, top - d * 0.1],
            ]
          : [
              [r * 0.46, top],
              [r * 0.43, top - d * 0.34],
              [0, top - d * 0.34],
            ],
        6
      ),
      MAT.bolt
    );
    return m.done();
  })());
const seam = {}; // a short stretch of weld bead with its ripples, along x, filling the corner between -y and -z
const bead = (s, l) =>
  (seam[`${s}|${Math.round(l * 1e4)}|${LOD.k}`] ??= (() => {
    const m = new Mesher(),
      low = LOD.k < 1,
      n = Math.max(2, Math.round(l / (low ? 0.008 : 0.0022))),
      K = low ? 2 : 5,
      id = [];
    for (let i = 0; i <= n; i++) {
      const x = (i / n - 0.5) * l,
        w = 1 + 0.13 * Math.sin(i * 2.4) + 0.05 * Math.sin(i * 1.13);
      const row = [];
      for (let k = 0; k <= K; k++) {
        const a = ((k / K) * PI) / 2,
          y = Math.cos(a) * s * w,
          z = Math.sin(a) * s * w;
        row.push(m.v([x, y, z], [0.35 * Math.cos(i * 2.4), Math.cos(a) * 0.9, Math.sin(a) * 0.9], [x, y, z], 1, 0, MAT.weld));
      }
      id.push(row);
    }
    for (let i = 0; i < n; i++) for (let k = 0; k < K; k++) m.quad(id[i][k], id[i + 1][k], id[i + 1][k + 1], id[i][k + 1]);
    return m.done();
  })());
const hose = (pts, r) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), LOD.k < 1 ? 10 : 26, r, LOD.k < 1 ? 4 : 7);

function bought(m, p) {
  // catalogue parts; their axis is z
  const i = p.item,
    C = p.type === 'wheel' || p.type === 'motor' || p.type === 'tank' ? [(i.cyl[0] / 2) * M, i.cyl[1] * M] : null;
  if (p.type === 'wheel') {
    const [R, h] = C,
      tyre = [],
      A = LOD.k < 1 ? 6 : 16,
      B = LOD.k < 0.3 ? 20 : 40;
    for (let a = 0; a <= A; a++) {
      const u = (a / A) * 2 - 1,
        e = Math.abs(u);
      tyre.push([R * (0.955 + 0.03 * Math.sqrt(1 - e ** 5)), u * h * 0.47]);
    }
    m.add(
      lathe(
        [
          [R * 0.66, -h * 0.4],
          [R * 0.7, -h * 0.47],
          [R * 0.86, -h * 0.5],
          [R * 0.93, -h * 0.495],
          ...tyre,
          [R * 0.93, h * 0.495],
          [R * 0.86, h * 0.5],
          [R * 0.7, h * 0.47],
          [R * 0.66, h * 0.4],
        ],
        72
      ),
      MAT.rubber
    );
    for (let k = 0; k < B; k++)
      for (const s of [-1, 1]) {
        const g = new THREE.BoxGeometry(R * 0.035, R * 0.095, h * 0.4);
        g.rotateX(s * 0.42);
        m.add(g, MAT.rubber, new M4().makeRotationZ(((k + (s > 0 ? 0.5 : 0)) / B) * 2 * PI).multiply(T(R * 0.982, 0, s * h * 0.225)));
      }
    m.add(
      lathe(
        [
          [R * 0.55, -h * 0.4],
          [R * 0.665, -h * 0.42],
          [R * 0.665, h * 0.42],
          [R * 0.55, h * 0.4],
          [R * 0.55, -h * 0.4],
        ],
        64
      ),
      MAT.aluminium
    );
    m.add(
      lathe(
        [
          [0, -h * 0.17],
          [R * 0.56, -h * 0.17],
        ],
        40
      ),
      MAT.anodised
    );
    m.add(
      lathe(
        [
          [R * 0.56, h * 0.17],
          [0, h * 0.17],
        ],
        40
      ),
      MAT.anodised
    );
    for (let k = 0; k < 6; k++)
      for (const s of [-1, 1])
        m.add(
          soft(R * 0.42, R * 0.13, h * 0.12, 0.003),
          MAT.aluminium,
          new M4().makeRotationZ((k * PI) / 3).multiply(T(R * 0.37, 0, s * h * 0.22))
        );
    for (const s of [-1, 1]) {
      m.add(rod(R * 0.21, h * 0.2, 32, 0.002), MAT.aluminium, T(0, 0, s * h * 0.3));
      m.add(rod(R * 0.095, h * 0.1, 6), MAT.zinc, T(0, 0, s * h * 0.44));
      m.add(rod(R * 0.05, h * 0.18, 16), MAT.bolt, T(0, 0, s * h * 0.45));
      for (let k = 0; k < 6; k++) {
        const q = new M4().makeRotationZ(((k + 0.5) * PI) / 3).multiply(T(R * 0.155, 0, s * h * 0.4));
        if (s < 0) q.multiply(new M4().makeRotationX(PI));
        m.add(screw(0.005), 0, q);
      }
    }
  } else if (p.type === 'motor') {
    const [R, L] = C,
      fin = [],
      n = Math.max(5, Math.round((L * 0.6) / 0.0085));
    for (let k = 0; k < n; k++) {
      const z = (k / n - 0.5) * L * 0.62,
        d = (L * 0.62) / n;
      fin.push([R * 0.99, z], [R * 0.99, z + d * 0.42], [R * 0.88, z + d * 0.47], [R * 0.88, z + d * 0.95]);
    }
    m.add(lathe([[R * 0.88, -L * 0.32], ...fin, [R * 0.88, L * 0.32]], 56), MAT.anodised);
    for (const s of [-1, 1]) {
      m.add(
        lathe(
          [
            [0, -L * 0.095],
            [R - 0.002, -L * 0.095],
            [R, -L * 0.095 + 0.002],
            [R, L * 0.06],
            [R * 0.93, L * 0.095],
            [R * 0.45, L * 0.095],
            [R * 0.45, L * 0.075],
            [0, L * 0.075],
          ],
          56
        ),
        MAT.aluminium,
        s > 0 ? T(0, 0, L * 0.4) : T(0, 0, -L * 0.4).multiply(new M4().makeRotationX(PI))
      );
      for (let k = 0; k < 6; k++) {
        const q = new M4().makeRotationZ(((k + 0.5) * PI) / 3).multiply(T(R * 0.74, 0, s * L * 0.494));
        if (s < 0) q.multiply(new M4().makeRotationX(PI));
        m.add(screw(Math.max(0.004, R * 0.075)), 0, q);
      }
    }
    m.add(rod(R * 0.24, L * 0.08, 24), MAT.chrome, T(0, 0, L * 0.5));
    m.add(soft(R * 0.5, R * 0.42, L * 0.2, 0.003), MAT.black, T(0, R * 0.98, -L * 0.18));
    m.add(soft(R * 0.75, 0.0012, L * 0.26, 0.0004), MAT.label, new M4().makeRotationZ(1.1).multiply(T(0, -R * 0.995, 0)));
  } else if (p.type === 'tank') {
    const [R, L] = C,
      o = [],
      l = L / 2 - R * 0.75;
    for (let a = 0; a <= 12; a++) {
      const t = ((a / 12) * PI) / 2;
      o.push([R * Math.sin(t), -l - Math.cos(t) * R * 0.75 + 0.02]);
    }
    for (let a = 12; a >= 0; a--) {
      const t = ((a / 12) * PI) / 2;
      o.push([R * Math.sin(t), l + Math.cos(t) * R * 0.75 - 0.02]);
    }
    m.add(lathe(o, 48), MAT.carbon);
    m.add(rod(R * 0.3, 0.034, 6), MAT.zinc, T(0, 0, L / 2 - 0.017));
    m.add(rod(R * 0.16, 0.05, 20), MAT.copper, T(0, 0, L / 2 - 0.01));
    for (const z of [-0.28, 0.28])
      m.add(
        lathe(
          [
            [R * 1.005, z * L - 0.011],
            [R * 1.035, z * L - 0.011],
            [R * 1.035, z * L + 0.011],
            [R * 1.005, z * L + 0.011],
          ],
          48
        ),
        MAT.zinc
      );
    m.add(soft(R * 0.9, 0.001, L * 0.2, 0.0004), MAT.label, T(0, R * 1.002, 0));
  } else {
    const [x, y, z] = i.box.map((v) => v * M);
    if (p.type === 'battery') {
      m.add(soft(x, y, z, 0.006), MAT.wrap);
      for (const s of [-0.36, 0.36]) m.add(soft(x * 0.045, y * 1.012, z * 1.012, 0.003), MAT.black, T(s * x, 0, 0));
      m.add(soft(x * 0.34, y * 0.62, z * 1.006, 0.001), MAT.label);
      for (const s of [-1, 1])
        m.add(soft(0.018, 0.02, 0.014, 0.002), s > 0 ? MAT.wireHot : MAT.black, T(x * 0.5 + 0.006, s * 0.018, z * 0.2));
    } else if (p.type === 'esc') {
      m.add(soft(x, y, z * 0.5, 0.003), MAT.green, T(0, 0, -z * 0.25));
      const n = Math.max(6, Math.round(y / 0.0065));
      for (let k = 0; k < n; k++)
        m.add(new THREE.BoxGeometry(x * 0.86, (y * 0.42) / n, z * 0.48), MAT.green, T(0, ((k + 0.5) / n - 0.5) * y * 0.96, z * 0.24));
      for (const s of [-1, 1])
        for (const q of [-1, 0, 1])
          m.add(
            rod(0.0042, 0.012, 14),
            q ? MAT.copper : MAT.zinc,
            new M4().makeRotationY(PI / 2).setPosition(s * (x / 2 + 0.004), q * y * 0.26, -z * 0.25)
          );
    } else if (p.type === 'computer') {
      m.add(soft(x, y, z * 0.92, 0.004), MAT.anodised);
      m.add(soft(x * 0.9, y * 0.9, z * 0.1, 0.002), MAT.aluminium, T(0, 0, z * 0.45));
      m.add(soft(x * 0.4, y * 0.34, z * 0.03, 0.0005), MAT.label, T(-x * 0.15, 0, z * 0.5));
      m.add(soft(0.007, 0.003, 0.003, 0.0008), MAT.screen, T(x * 0.32, y * 0.25, z * 0.505));
      for (const s of [-1, 1])
        for (let k = 0; k < 3; k++)
          m.add(rod(0.006, 0.012, 16), MAT.zinc, new M4().makeRotationX(PI / 2).setPosition((k - 1) * x * 0.26, s * (y / 2 + 0.005), 0));
    } else {
      m.add(soft(x, y, z, 0.0025), MAT.zinc);
      m.add(soft(x * 0.84, y * 0.84, z * 1.02, 0.001), MAT.chrome);
    }
  }
}

function nameplate(text, dark) {
  // the robot's name as a vinyl sticker
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let s = 220;
  const font = () => {
    g.font = `900 ${s}px Archivo, sans-serif`;
  };
  try {
    g.fontStretch = 'condensed';
  } catch {
    /* older browsers */
  }
  font();
  while (g.measureText(text).width > 980 && s > 40) {
    s -= 6;
    font();
  }
  g.fillText(text, 512, 136);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.userData.dark = dark;
  return t;
}

const COAT = 0xd7d3c8;

export class Machine {
  constructor(model, team, surf, layer, foe = null, detail = { main: 1, fast: 0.4 }) {
    // surf: null in the thread that only works out shapes
    this.layer = layer;
    this.detail = detail;
    this.batch = surf ? new Batch(surf, { layer, rows: model.parts.length * 2 + 64 }) : null;
    this.model = model;
    this.surf = surf;
    this.root = this.batch?.root;
    this.slots = [];
    this.dress = model.parts.map(() => []);
    this.team = new THREE.Color(team);
    const cols = model.parts.filter((p) => p.color && !p.rotor).map((p) => p.color),
      body = model.color ?? cols[0] ?? team;
    this.paint = new THREE.Color(body);
    this.coat = null;
    const big = new Map();
    for (const p of model.parts)
      if (p.outline && !p.rotor) {
        const c = p.color ?? body,
          o = p.outline;
        big.set(
          c,
          (big.get(c) ?? 0) +
            Math.abs(
              o.reduce((s, v, i) => {
                const w = o[(i + 1) % o.length];
                return s + v[0] * w[1] - w[0] * v[1];
              }, 0)
            )
        );
      }
    const all = [...big]
      .map(([c, a]) => [new THREE.Color(c), a])
      .filter(([c]) => Math.max(c.r, c.g, c.b) > 0.06)
      .sort((a, b) => b[1] - a[1]);
    this.main = all.length ? all[0][0] : this.paint.clone();
    const near = (x, y) => y && Math.hypot(x.r - y.r, x.g - y.g, x.b - y.b) < 0.22;
    if (near(this.main, foe)) {
      this.coat = this.main;
      this.main = new THREE.Color(COAT);
      if (near(this.paint, this.coat)) this.paint.set(COAT);
    } // main: the colour most of it has. Two machines of one colour: the second one gets another coat
    const rot = new Map();
    model.rotors.forEach((r, j) => r.parts.forEach((id) => rot.set(id, j)));
    this.rotOf = model.parts.map((p) => rot.get(p.id) ?? -1);
    this.wheelOf = model.parts.map((p) => model.wheels.findIndex((w) => w.part === p.id));
    this.ramOf = model.parts.map((p) => model.rams.findIndex((r) => r.part === p.id));
    const up = (p) => new THREE.Vector3(0, 0, 1).applyQuaternion(new Q(...p.q)).z,
      tops = model.parts
        .filter((p) => p.mat && p.kind === 'plate' && this.rotOf[p.index] < 0 && up(p) ** 2 > 0.6)
        .sort((a, b) => b.at[2] + b.max[2] * 0 + (b.color ? 0 : 0) - a.at[2]);
    const size = (p) => (p.max[0] - p.min[0]) * (p.max[1] - p.min[1]),
      hi = Math.max(...model.parts.map((p) => p.max[2]));
    this.roof = tops.filter((p) => p.max[2] > hi - 60).sort((a, b) => size(b) - size(a))[0] ?? tops[0];
    this.joinery();
    this.bearings();
    if (this.roof) this.badge(up(this.roof) > 0 ? 1 : -1);
    model.parts.forEach((p, i) => this.slot(i, p));
    this.links = surf ? fine(detail.main, () => this.wiring()) : [];
  }
  dye(c) {
    const x = new THREE.Color(c),
      k = this.coat;
    return k && Math.hypot(x.r - k.r, x.g - k.g, x.b - k.b) < 0.22 ? this.main : x;
  }
  skin(p) {
    if (this.rotOf[p.index] >= 0) return MAT.tool;
    return p.color || p === this.roof ? MAT.paint : (LOOK[p.mat.look] ?? MAT.scale);
  }
  // --- bolts and welds, where the blueprint puts them
  joinery() {
    const { model } = this;
    for (const l of model.links) {
      const a = model.byId[l.a],
        b = model.byId[l.b],
        plate = (p) => p.mat && p.kind === 'plate',
        face = plate(a) ? a : plate(b) ? b : null;
      if (!face) continue;
      const other = face === a ? b : a;
      const q = new Q(...face.q),
        iq = q.clone().invert(),
        loc = (v) => new THREE.Vector3(v[0] - face.at[0], v[1] - face.at[1], v[2] - face.at[2]).applyQuaternion(iq),
        lo = [0, 1, 2].map((k) => Math.max(a.min[k], b.min[k])),
        hi = [0, 1, 2].map((k) => Math.min(a.max[k], b.max[k])),
        ext = lo.map((v, k) => Math.max(0, hi[k] - v)),
        k0 = ext.indexOf(Math.max(...ext)),
        e = [0, 0, 0];
      e[k0] = 1;
      const mid = lo.map((v, k) => (v + hi[k]) / 2),
        t = V(e).applyQuaternion(iq),
        len = ext[k0];
      if (l.type === 'bolts') {
        if (Math.abs(t.z) > 0.7) continue;
        const z = /(\d+) x M(\d+)/.exec(l.text);
        if (!z) continue;
        const n = +z[1],
          d = +z[2],
          cen = loc([0, 1, 2].map((k) => (other.min[k] + other.max[k]) / 2)),
          side = cen.z > 0 ? -1 : 1,
          c = loc(mid),
          k1 = [0, 1, 2].filter((k) => k !== k0).sort((x, y) => ext[y] - ext[x])[0],
          e1 = [0, 0, 0];
        e1[k1] = 1;
        const u = V(e1).applyQuaternion(iq),
          wide = ext[k1] > 34 && n > 3 && Math.abs(u.z) < 0.5,
          rows = wide ? 2 : 1,
          per = Math.ceil(n / rows);
        for (let i = 0; i < n; i++) {
          const r = Math.floor(i / per),
            s = ((i % per) + 0.5) / per - 0.5,
            w = wide ? (r - 0.5) * ext[k1] * 0.62 : 0,
            x = c.x + t.x * s * len * (per > 1 ? (per / (per - 0.35)) * 0.88 : 0) + u.x * w,
            y = c.y + t.y * s * len * (per > 1 ? (per / (per - 0.35)) * 0.88 : 0) + u.y * w;
          if (!onto(face, x, y)) continue;
          this.dress[face.index].push({
            g: () => screw(d * M),
            x,
            y,
            m: put(new THREE.Vector3(x * M, y * M, ((side * face.depth) / 2) * M), turnTo(new THREE.Vector3(0, 0, side))),
          });
        }
      } else if (l.type === 'weld' && plate(other)) {
        // a bead on both sides of the butting plate
        const s = Math.min(11, +(/(\d+(?:\.\d+)?) mm weld/.exec(l.text)?.[1] ?? 5) * 1.15),
          Na = new THREE.Vector3(0, 0, 1).applyQuaternion(q),
          Nb = new THREE.Vector3(0, 0, 1).applyQuaternion(new Q(...other.q)),
          dir = V(e);
        if (Math.abs(Na.dot(Nb)) > 0.5 || Math.abs(Na.dot(dir)) > 0.35 || Math.abs(Nb.dot(dir)) > 0.35) continue;
        const touch = (P, X) => {
            const v = new THREE.Vector3(X.x - P.at[0], X.y - P.at[1], X.z - P.at[2]).applyQuaternion(new Q(...P.q).invert());
            return [v.x, v.y, v.z];
          },
          C = V(mid),
          into = (P) => {
            const g = V([0, 1, 2].map((k) => (P.min[k] + P.max[k]) / 2)).sub(C);
            return g;
          },
          ga = into(face).addScaledVector(Na, -into(face).dot(Na)),
          gb = into(other).addScaledVector(Nb, -into(other).dot(Nb)),
          sb = Math.sign(gb.dot(Na)) || 1,
          n = Math.max(1, Math.round(len / 24)),
          L = len / n;
        for (const sd of [1, -1])
          for (let i = 0; i < n; i++) {
            const o = (i + 0.5) * L - len / 2,
              P = C.clone().addScaledVector(dir, o);
            const za = touch(face, P)[2],
              zb = touch(other, P)[2];
            P.addScaledVector(Na, (sb * face.depth) / 2 - za).addScaledVector(Nb, (sd * other.depth) / 2 - zb);
            const A = touch(face, P.clone().addScaledVector(Nb, sd * 2)),
              B = touch(other, P.clone().addScaledVector(Na, sb * 3));
            if (!onto(face, A[0], A[1]) || !onto(other, B[0], B[1])) continue;
            const Y = Nb.clone().multiplyScalar(sd),
              Z = Na.clone().multiplyScalar(sb),
              X = new THREE.Vector3().crossVectors(Y, Z),
              m = new M4().makeBasis(X, Y, Z).setPosition(P.multiplyScalar(M));
            m.premultiply(this.rest(face).invert());
            this.dress[face.index].push({ g: () => bead(s * M, L * M * 1.04), x: A[0], y: A[1], m });
          }
      }
    }
  }
  rest(p) {
    return new M4().compose(V(p.at).multiplyScalar(M), new Q(...p.q), ONE);
  }
  bearings() {
    // housings on the frame, a shaft and hubs on the weapon, pulleys and a belt from its motor
    const { model } = this;
    this.belts = [];
    model.rotors.forEach((r, j) => {
      const C = V(r.at),
        A = V(r.axis).normalize(),
        d = r.shaft.d,
        ends = [];
      for (const id of r.on) {
        const p = model.byId[id];
        if (!p?.mat) continue;
        const N = new THREE.Vector3(0, 0, 1).applyQuaternion(new Q(...p.q)),
          k = N.dot(A);
        if (Math.abs(k) < 0.9) continue;
        const s = V(p.at).sub(C).dot(N) / k,
          X = C.clone().addScaledVector(A, s),
          v = X.clone()
            .sub(V(p.at))
            .applyQuaternion(new Q(...p.q).invert()),
          out = Math.sign(s) * Math.sign(k) || 1;
        ends.push([s, p.depth]);
        const R = d * 0.95 * M,
          h = Math.max(12, d * 0.3) * M,
          put0 = (g, x, y, z) =>
            this.dress[p.index].push({
              g,
              x: v.x,
              y: v.y,
              m: put(new THREE.Vector3(v.x * M + x, v.y * M + y, out * ((p.depth / 2) * M + z)), turnTo(new THREE.Vector3(0, 0, out))),
            });
        put0(
          memo(() => {
            const b = new Mesher();
            b.add(
              lathe(
                [
                  [R * 1.45, 0],
                  [R * 1.45, h * 0.4],
                  [R * 1.38, h * 0.5],
                  [R * 1.06, h * 0.55],
                  [R, h],
                  [d * 0.62 * M, h],
                  [d * 0.6 * M, h * 0.8],
                  [d * 0.52 * M, h * 0.8],
                ],
                48
              ),
              MAT.aluminium
            );
            b.add(
              lathe(
                [
                  [d * 0.6 * M, h * 0.82],
                  [d * 0.5 * M, h * 0.82],
                ],
                40
              ),
              MAT.chrome
            );
            for (let i = 0; i < 6; i++) b.add(screw(0.008), 0, new M4().makeRotationZ((i * PI) / 3).multiply(T(R * 1.24, 0, h * 0.5)));
            return b.done();
          }),
          0,
          0,
          0
        );
      }
      const main = model.byId[r.parts[0]],
        inv = this.rest(main).invert(),
        zs = r.profile.map((v) => v[1]),
        w0 = Math.min(...zs),
        w1 = Math.max(...zs),
        s0 = ends.length ? Math.min(...ends.map((e) => e[0] - e[1] / 2)) - 16 : w0 - 30,
        s1 = ends.length ? Math.max(...ends.map((e) => e[0] + e[1] / 2)) + 16 : w1 + 30,
        q = turnTo(A),
        P = (s) => put(C.clone().addScaledVector(A, s).multiplyScalar(M), q);
      const inner =
          ends.length > 1
            ? [
                Math.max(...ends.filter((e) => e[0] < 0).map((e) => e[0] + e[1] / 2), -1e3),
                Math.min(...ends.filter((e) => e[0] > 0).map((e) => e[0] - e[1] / 2), 1e3),
              ]
            : [s0, s1],
        gaps = [w0 - inner[0], inner[1] - w1],
        Rin = Math.min(...r.profile.map((v) => v[0]).filter((v) => v > 0)) * 0.9;
      const shaft = memo(() => {
        const S = new Mesher();
        S.add(rod((d / 2) * M, (s1 - s0) * M, 40, 0.002), MAT.chrome, P((s0 + s1) / 2));
        [
          [-1, w0, gaps[0]],
          [1, w1, gaps[1]],
        ].forEach(([s, z, gap]) => {
          if (gap < 5) return;
          const f = Math.min(12, gap * 0.4),
            Rf = Math.min(Rin, d * 1.35);
          S.add(rod(Rf * M, f * M, 48, 0.0015), MAT.aluminium, P(z + (s * f) / 2));
          if (gap > 14) {
            S.add(rod(d * 0.72 * M, (gap - f - 2) * M, 40), MAT.anodised, P(z + s * (f + (gap - f - 2) / 2)));
            for (let i = 0; i < 8; i++)
              S.add(
                screw(0.008),
                0,
                put(
                  C.clone()
                    .addScaledVector(A, z + s * f)
                    .multiplyScalar(M),
                  turnTo(A.clone().multiplyScalar(s))
                ).multiply(new M4().makeRotationZ((i * PI) / 4).multiply(T(((Rf + d * 0.72) / 2) * M, 0, 0)))
              );
          }
        });
        return S.done();
      });
      this.dress[main.index].push({ g: shaft, x: 0, y: 0, hub: true, m: inv });
      const mp = r.drive && model.byId[r.drive];
      if (mp) {
        const Am = new THREE.Vector3(0, 0, 1).applyQuaternion(new Q(...mp.q)),
          Cm = V(mp.at),
          off = Cm.clone().sub(C),
          side = off.clone().addScaledVector(A, -off.dot(A));
        if (Math.abs(Am.dot(A)) > 0.95 && side.length() > 60) {
          const gap = Math.max(gaps[0], gaps[1]),
            s = gaps[1] >= gaps[0] ? 1 : -1,
            w = Math.max(5, Math.min(22, gap * 0.45)),
            z = (s > 0 ? w1 : w0) + s * Math.min(gap - w / 2 - 1.5, 13 + w / 2),
            r1 = Math.min(38, mp.item.cyl[0] * 0.3),
            r2 = Math.min(Rin, Math.max(r1, d * 0.85));
          this.belts.push({ j, C, A, Cm: Cm.clone().addScaledVector(A, -off.dot(A)), z, w, r1, r2, motor: mp });
        }
      }
    });
  }
  badge(s) {
    // the name on the roof and a light bar in the team's colour
    const p = this.roof,
      taken = this.dress[p.index].map((d) => [d.x, d.y, 16]),
      free = (cx, cy, a, b) => taken.every(([x, y, r]) => Math.abs(x - cx) > a + r || Math.abs(y - cy) > b + r),
      xs = p.outline.map((v) => v[0]),
      ys = p.outline.map((v) => v[1]),
      x0 = Math.min(...xs),
      x1 = Math.max(...xs),
      y0 = Math.min(...ys),
      y1 = Math.max(...ys),
      long = x1 - x0 >= y1 - y0,
      fits = (cx, cy, a, b) => {
        for (let i = -4; i <= 4; i++) for (let j = -2; j <= 2; j++) if (!onto(p, cx + (a * i) / 4, cy + (b * j) / 2)) return false;
        return true;
      };
    let best = null;
    const up = turnTo(new THREE.Vector3(0, 0, s));
    for (const [fx, fy] of [
      [0.07, 0.5],
      [0.12, 0.5],
      [0.93, 0.5],
      [0.2, 0.5],
      [0.8, 0.5],
      [0.3, 0.5],
    ]) {
      const x = x0 + (x1 - x0) * fx,
        y = y0 + (y1 - y0) * fy;
      if (!fits(x, y, 12, 62) || !free(x, y, 12, 60)) continue;
      taken.push([x, y, 66]);
      this.dress[p.index].push({
        g: memo(() => {
          const b = new Mesher();
          b.add(soft(0.024, 0.12, 0.012, 0.003), MAT.anodised, T(0, 0, 0.006));
          b.add(soft(0.012, 0.106, 0.006, 0.002), MAT.screen, T(0, 0, 0.013));
          return b.done();
        }),
        x,
        y,
        m: put(new THREE.Vector3(x * M, y * M, ((s * p.depth) / 2) * M), up),
      });
      break;
    }
    for (let w = Math.max(x1 - x0, y1 - y0) * 0.44; w > 50 && !best; w *= 0.9)
      for (let i = -8; i <= 8 && !best; i++)
        for (let j = -8; j <= 8 && !best; j++) {
          const cx = (x0 + x1) / 2 + ((i >> 1) * (i & 1 ? -1 : 1) * (x1 - x0)) / 9,
            cy = (y0 + y1) / 2 + ((j >> 1) * (j & 1 ? -1 : 1) * (y1 - y0)) / 9;
          if (
            long ? fits(cx, cy, w, w / 4 + 6) && free(cx, cy, w * 0.9, w / 5) : fits(cx, cy, w / 4 + 6, w) && free(cx, cy, w / 5, w * 0.9)
          )
            best = [cx, cy, w];
        }
    if (best) this.name = { at: new THREE.Vector4(best[0] * M, best[1] * M, best[2] * M, long ? s : 2 * s) };
  }
  wiring() {
    // cables between battery, controllers, motors and computer; belts
    const { model } = this,
      out = [],
      P = (p, dz = 0) =>
        V(p.at)
          .add(new THREE.Vector3(0, 0, dz))
          .multiplyScalar(M),
      near = (p, list) => list.slice().sort((a, b) => V(a.at).distanceTo(V(p.at)) - V(b.at).distanceTo(V(p.at)))[0],
      of = (t) => model.parts.filter((p) => p.type === t),
      packs = of('battery'),
      escs = of('esc'),
      run = (a, b, r, mat, k) => {
        const A = P(a),
          B = P(b),
          mid = A.clone().lerp(B, 0.5),
          side = new THREE.Vector3(B.y - A.y, A.x - B.x, 0).normalize().multiplyScalar(0.012 * k);
        mid.z += 0.012;
        const m = new Mesher();
        m.add(
          hose(
            [A.clone().add(side), A.clone().lerp(B, 0.25).add(side), mid.add(side), A.clone().lerp(B, 0.75).add(side), B.clone().add(side)],
            r
          ),
          mat
        );
        return m;
      };
    const add = (g, a, b, more = {}) => {
      const mesh = this.piece(g.arrays(), 0x222222);
      out.push({ mesh, a: a.index, b: b.index, ...more });
    };
    for (const e of escs) {
      const b = near(e, packs),
        m = near(e, of('motor'));
      if (b) for (const k of [-0.6, 0.6]) add(run(b, e, 0.004, k > 0 ? MAT.wireHot : MAT.wire, k), b, e);
      if (m) for (const k of [-1, 0, 1]) add(run(e, m, 0.0034, MAT.wire, k), e, m);
    }
    const pc = of('computer')[0];
    if (pc) for (const e of escs) add(run(pc, e, 0.0018, MAT.wire, 0.4), pc, e);
    for (const b of this.belts) {
      const m = new Mesher(),
        A = b.A,
        X = b.C.clone().sub(b.Cm),
        L = X.length();
      X.normalize();
      const Y = new THREE.Vector3().crossVectors(A, X),
        a = Math.asin(Math.max(-1, Math.min(1, (b.r2 - b.r1) / L))),
        ring = [],
        t = 4.5,
        O = b.Cm.clone().addScaledVector(A, b.z);
      for (let i = 0; i <= 20; i++) {
        const f = PI / 2 + a + ((PI - 2 * a) * i) / 20;
        ring.push([Math.cos(f) * b.r1, Math.sin(f) * b.r1, Math.cos(f), Math.sin(f)]);
      }
      for (let i = 0; i <= 24; i++) {
        const f = -PI / 2 - a + ((PI + 2 * a) * i) / 24;
        ring.push([L + Math.cos(f) * b.r2, Math.sin(f) * b.r2, Math.cos(f), Math.sin(f)]);
      }
      const at = (k, r, s) => {
          const c = ring[k % ring.length],
            x = c[0] + c[2] * r,
            y = c[1] + c[3] * r;
          return [O.x + X.x * x + Y.x * y + A.x * s, O.y + X.y * x + Y.y * y + A.y * s, O.z + X.z * x + Y.z * y + A.z * s].map(
            (v) => v * M
          );
        },
        nor = (k, q, s) => {
          const c = ring[k % ring.length];
          return [
            X.x * c[2] * q + Y.x * c[3] * q + A.x * s,
            X.y * c[2] * q + Y.y * c[3] * q + A.y * s,
            X.z * c[2] * q + Y.z * c[3] * q + A.z * s,
          ];
        },
        sec = [
          [0, -b.w / 2, t, -b.w / 2, 0, -1],
          [t, -b.w / 2, t, b.w / 2, 1, 0],
          [t, b.w / 2, 0, b.w / 2, 0, 1],
          [0, b.w / 2, 0, -b.w / 2, -1, 0],
        ];
      for (let k = 0; k < ring.length; k++)
        for (const [r0, s0, r1, s1, nr, ns] of sec) {
          const v = [
            [k, r0, s0],
            [k + 1, r0, s0],
            [k + 1, r1, s1],
            [k, r1, s1],
          ].map(([i, r, s]) => {
            const p = at(i, r, s);
            return m.v(p, nor(i, nr, ns), p, 0.004, 0, MAT.rubber);
          });
          m.quad(v[0], v[1], v[2], v[3]);
        }
      const q = turnTo(A),
        pul = (C, r) => {
          m.add(rod((r - 0.3) * M, b.w * M, 40, 0.001), MAT.anodised, put(C.clone().addScaledVector(A, b.z).multiplyScalar(M), q));
          for (const s of [-1, 1])
            m.add(
              rod((r + t + 1.5) * M, 2 * M, 40, 0.0004),
              MAT.aluminium,
              put(
                C.clone()
                  .addScaledVector(A, b.z + s * (b.w / 2 + 1.4))
                  .multiplyScalar(M),
                q
              )
            );
        };
      pul(b.Cm, b.r1);
      const run0 = V(b.motor.at).sub(b.Cm).dot(A),
        far = b.z - run0;
      m.add(
        rod(9 * M, Math.abs(far) * M + 0.01, 20),
        MAT.chrome,
        put(
          b.Cm.clone()
            .addScaledVector(A, run0 + far / 2)
            .multiplyScalar(M),
          q
        )
      );
      add(m, b.motor, model.byId[model.rotors[b.j].parts[0]], { belt: b.j });
    }
    return out;
  }
  piece(g, tint) {
    const lin = (c) => {
        const k = new THREE.Color(c);
        return new THREE.Vector3(k.r, k.g, k.b);
      },
      n = this.batch.pieces.length + this.layer * 40;
    return this.batch.add(g, {
      paint: lin(tint),
      primer: lin(0x8a8f94),
      seed: (n * 6.18034) % 10,
      glow: new THREE.Vector3(this.team.r, this.team.g, this.team.b).multiplyScalar(7),
    });
  }
  // --- one drawn piece; torn-off pieces get their own later
  slot(i, p) {
    const s = {
      i,
      p,
      shapes: [],
      cur: -1,
      local: this.rest(p),
      cuts: [],
      tint: p.type === 'battery' ? 0x20489c : p.color ? this.dye(p.color) : p === this.roof ? this.paint : 0x777777,
      dq: new Q(),
      at: V(p.at).multiplyScalar(M),
      made: new Map(),
      asked: null,
    };
    this.slots[i] = s;
    if (!this.batch) return s;
    if (p.type === 'ram') {
      const r = (p.item.dia / 2) * M,
        L = p.item.closed * M,
        b = new Mesher(),
        c = new Mesher();
      fine(this.detail.main, () => {
        b.add(
          lathe(
            [
              [0, 0.02],
              [r * 1.12, 0.02],
              [r * 1.12, 0.05],
              [r, 0.052],
              [r, L - 0.075],
              [r * 1.12, L - 0.073],
              [r * 1.12, L - 0.035],
              [r * 0.5, L - 0.03],
            ],
            40
          ),
          MAT.aluminium
        );
        for (let k = 0; k < 4; k++)
          b.add(rod(r * 0.09, L - 0.06, 10), MAT.bolt, new M4().makeRotationZ(((k + 0.5) * PI) / 2).multiply(T(r * 1.02, 0, L / 2 - 0.01)));
        b.add(rod(r * 0.55, 0.045, 24), MAT.zinc, new M4().makeRotationX(PI / 2));
        c.add(rod(r * 0.42, 1, 28), MAT.chrome, T(0, 0, 0.5));
      });
      s.mesh = this.piece(b.arrays(), 0x777777);
      s.rod = this.piece(c.arrays(), 0x777777);
      return s;
    }
    s.whole = i < this.model.parts.length ? this.build(p, null) : null;
    s.mesh = this.piece(s.whole?.main, s.tint);
    if (s.whole?.fast) this.batch.quick(s.mesh, s.whole.fast, this.detail.main < 1 ? 6 : 12);
    if (this.name && p === this.roof) {
      const c = new THREE.Color(s.tint),
        dark = c.r * 0.3 + c.g * 0.6 + c.b * 0.1 > 0.32,
        o = this.batch.own;
      o.tName.value ??= nameplate(this.model.name.toUpperCase(), dark);
      o.nameBox.value.copy(this.name.at);
      o.nameInk.value.setScalar(dark ? 0.018 : 0.75);
      s.mesh.named = true;
    }
    return s;
  }
  build(p, st) {
    // the shape of a part, st: how the impact solver left it; parts that turn also get a light one for when they are only a blur
    const make = () => {
      const m = new Mesher(),
        car = st?.cells ? carrier(p, st) : null;
      if (p.type) bought(m, p);
      else solid(m, p, this.skin(p), car);
      for (const d of this.dress[p.index]) {
        if (!car) {
          m.add(d.g(), 0, d.m);
          continue;
        }
        const k = d.hub ? st.own[0] : car.home(d.x, d.y, 0);
        if (k < 0) continue;
        m.add(d.g(), 0, d.m, 1, car.rigid(k));
      }
      return m.arrays();
    };
    return {
      main: fine(this.detail.main, make),
      fast: this.rotOf[p.index] >= 0 || p.type === 'wheel' ? fine(this.detail.fast, make) : null,
    };
  }
  shape(e) {
    // a new state of a piece, in the order of the fight
    const s = this.slots[e.i] ?? this.slot(e.i, this.model.parts[e.base]);
    if (e.i >= this.model.parts.length) s.born ??= e.frame;
    s.shapes.push(e);
    return s;
  }
  wear(s, k, g) {
    // the piece takes this state: its place in the body and its shape change together
    const st = k < 0 ? null : s.shapes[k],
      bent = !!st?.cells,
      was = s.bent;
    s.cur = k;
    s.bent = bent;
    s.dirty = true;
    for (const q of s.made.keys()) if (q <= k) s.made.delete(q);
    const a0 = V(s.p.at).multiplyScalar(M),
      q0 = new Q(...s.p.q);
    if (st?.hub) {
      s.at.set(...st.hub);
      s.dq.set(...st.hub.slice(3));
    } else if (st) {
      s.at.set(...st.at);
      s.dq.set(...st.q).multiply(q0.clone().invert());
    } else {
      s.at.copy(a0);
      s.dq.identity();
    }
    s.local = bent ? new M4() : st ? new M4().compose(s.at, new Q(...st.q), ONE) : this.rest(s.p);
    if (s.rod || (!bent && !was)) return;
    g ??= bent ? this.build(s.p, st) : (s.whole ??= this.build(s.p, null));
    this.batch.put(s.mesh, g.main);
    if (g.fast) this.batch.quick(s.mesh, g.fast, this.detail.main < 1 ? 6 : 12);
  }
  settle(frame, ahead = frame, ask = null) {
    // shows every piece as it was at this frame. ask: a thread that works out bent shapes, called a little ahead of time
    const at = (s, f) => {
      let k = -1;
      for (let i = s.cur >= 0 && s.shapes[s.cur].frame <= f ? s.cur : 0; i < s.shapes.length && s.shapes[i].frame <= f; i++) k = i;
      return k;
    };
    for (const s of this.slots) {
      if (!s) continue;
      const k = at(s, frame);
      if (k !== s.cur) {
        const st = k < 0 ? null : s.shapes[k];
        if (!ask || !st?.cells) this.wear(s, k);
        else {
          let b = -1;
          for (const q of s.made.keys()) if (q <= k && q > b) b = q;
          if (b >= 0 && (b > s.cur || k < s.cur)) this.wear(s, b, s.made.get(b));
        }
      }
      if (!ask || s.asked !== null) continue;
      const w = s.cur > k ? k : Math.max(k, at(s, ahead));
      if (w >= 0 && w !== s.cur && s.shapes[w].cells && !s.made.has(w)) {
        s.asked = w;
        ask(s, w, s.shapes[w]);
      }
    }
  }
  // where a line fixed to a piece has moved: shafts and axles follow bent frames
  axis(s, at, dir) {
    const a0 = V(s.p.at).multiplyScalar(M);
    return [at.clone().sub(a0).applyQuaternion(s.dq).add(s.at), dir.clone().applyQuaternion(s.dq)];
  }
  dispose() {
    this.batch.dispose();
  }
}
