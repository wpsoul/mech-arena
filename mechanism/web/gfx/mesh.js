// Puts many small shapes with their materials into one geometry.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
export const LOD = { k: 1 }; // how fine round shapes are cut: 1 is full detail, less is for phones and for parts that are only seen as a blur
export const fine = (k, f) => {
  const old = LOD.k;
  LOD.k = k;
  try {
    return f();
  } finally {
    LOD.k = old;
  }
};
export const memo = (f) => {
  const c = {};
  return () => (c[LOD.k] ??= f());
}; // a shape, made once for every degree of detail
const seg = (n) => (LOD.k >= 1 || n <= 8 ? n : Math.max(7, Math.round(n * LOD.k)));
export class Mesher {
  constructor() {
    this.p = [];
    this.n = [];
    this.r = [];
    this.w = [];
    this.m = [];
    this.i = [];
  }
  v(p, n, r, e, side, mat) {
    this.p.push(p[0], p[1], p[2]);
    this.n.push(n[0], n[1], n[2]);
    this.r.push(r[0], r[1], r[2]);
    this.w.push(e, side);
    this.m.push(mat);
    return this.p.length / 3 - 1;
  }
  tri(a, b, c) {
    this.i.push(a, b, c);
  }
  quad(a, b, c, d) {
    this.i.push(a, b, c, a, c, d);
  }
  add(g, mat, m = null, edge = 1, carry = null) {
    // any three.js shape; carry: moves a point of the finished part, for bent metal
    if (m) {
      g = g.clone();
      g.applyMatrix4(m);
    }
    const P = g.attributes.position,
      N = g.attributes.normal,
      K = g.attributes.mat,
      o = this.p.length / 3;
    for (let i = 0; i < P.count; i++) {
      let p = [P.getX(i), P.getY(i), P.getZ(i)],
        n = [N.getX(i), N.getY(i), N.getZ(i)],
        r = p;
      if (carry) {
        r = p;
        [p, n] = carry(p, n);
      }
      this.v(p, n, r, edge, 0, K ? K.getX(i) : mat);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.i.push(o + g.index.getX(i));
    else for (let i = 0; i < P.count; i++) this.i.push(o + i);
    return this;
  }
  get empty() {
    return !this.i.length;
  }
  arrays() {
    const n = this.p.length / 3;
    return {
      n,
      position: new Float32Array(this.p),
      normal: new Float32Array(this.n),
      rest: new Float32Array(this.r),
      wear: new Float32Array(this.w),
      mat: new Float32Array(this.m),
      index: new Uint32Array(this.i),
    };
  } // for a Batch
  done() {
    const g = new THREE.BufferGeometry(),
      f = (a, k) => new THREE.BufferAttribute(new Float32Array(a), k);
    g.setAttribute('position', f(this.p, 3));
    g.setAttribute('normal', f(this.n, 3));
    g.setAttribute('rest', f(this.r, 3));
    g.setAttribute('wear', f(this.w, 2));
    g.setAttribute('mat', f(this.m, 1));
    g.setIndex(
      this.p.length / 3 > 65535
        ? new THREE.BufferAttribute(new Uint32Array(this.i), 1)
        : new THREE.BufferAttribute(new Uint16Array(this.i), 1)
    );
    g.computeBoundingSphere();
    return g;
  }
}
export const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
export const soft = (x, y, z, b = 0.002) => {
  // a box with rounded edges
  if (LOD.k < 1) return new THREE.BoxGeometry(x, y, z);
  b = Math.min(b, x * 0.3, y * 0.3, z * 0.3);
  const g = new THREE.BoxGeometry(x, y, z, 3, 3, 3),
    P = g.attributes.position,
    N = g.attributes.normal,
    h = [x / 2, y / 2, z / 2],
    q = new THREE.Vector3(),
    c = new THREE.Vector3(),
    snap = (v, k) => (Math.abs(v) > h[k] - 1e-6 ? Math.sign(v) * h[k] : Math.sign(v) * (h[k] - b));
  for (let i = 0; i < P.count; i++) {
    q.set(snap(P.getX(i), 0), snap(P.getY(i), 1), snap(P.getZ(i), 2));
    c.set(
      Math.max(-h[0] + b, Math.min(h[0] - b, q.x)),
      Math.max(-h[1] + b, Math.min(h[1] - b, q.y)),
      Math.max(-h[2] + b, Math.min(h[2] - b, q.z))
    );
    q.sub(c);
    const l = q.length();
    if (l > 1e-7) {
      q.multiplyScalar(1 / l);
      N.setXYZ(i, q.x, q.y, q.z);
      P.setXYZ(i, c.x + q.x * b, c.y + q.y * b, c.z + q.z * b);
    }
  }
  return g;
};
export const lathe = (pts, n = 48) => {
  // [radius, z] around z; corners stay crisp because each stretch has its own normals
  n = seg(n);
  const g = new THREE.BufferGeometry(),
    P = [],
    N = [],
    I = [];
  for (let k = 0; k + 1 < pts.length; k++) {
    const [r0, z0] = pts[k],
      [r1, z1] = pts[k + 1],
      dr = r1 - r0,
      dz = z1 - z0,
      l = Math.hypot(dr, dz);
    if (l < 1e-7) continue;
    const nr = dz / l,
      nz = -dr / l,
      o = P.length / 3;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * 2 * Math.PI,
        c = Math.cos(a),
        s = Math.sin(a);
      P.push(r0 * c, r0 * s, z0, r1 * c, r1 * s, z1);
      N.push(nr * c, nr * s, nz, nr * c, nr * s, nz);
      if (i < n) {
        const q = o + i * 2;
        I.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
      }
    }
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
};
export const rod = (r, h, n = 28, b = 0.0012) => {
  if (LOD.k < 1)
    return lathe(
      [
        [0, -h / 2],
        [r, -h / 2],
        [r, h / 2],
        [0, h / 2],
      ],
      n
    );
  b = Math.min(b, r * 0.3, h * 0.3);
  return lathe(
    [
      [0, -h / 2],
      [r - b, -h / 2],
      [r, -h / 2 + b],
      [r, h / 2 - b],
      [r - b, h / 2],
      [0, h / 2],
    ],
    n
  );
};
export { mergeVertices };
