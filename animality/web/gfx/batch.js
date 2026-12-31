// Draws many parts with one call. Their shapes lie one behind the other in shared buffers; where each part is, how it moved and what it is painted with stands in a small texture, one row per part.
import * as THREE from 'three';
export const CUTS = 32;
const W = 16,
  SIZE = { position: 3, normal: 3, rest: 3, wear: 2, mat: 1, pid: 1 },
  M4 = THREE.Matrix4,
  V3 = THREE.Vector3,
  V4 = THREE.Vector4;
const DEPTH_V = `precision highp float; precision highp int; precision highp sampler2D; in vec3 position; in float pid; uniform sampler2D tData; uniform mat4 projectionMatrix,viewMatrix; void main(){ int id=int(pid+.5); if(texelFetch(tData,ivec2(14,id),0).w<.5){ gl_Position=vec4(2.,2.,2.,1.); return; } vec4 p=vec4(position,1.); gl_Position=projectionMatrix*viewMatrix*vec4(dot(texelFetch(tData,ivec2(0,id),0),p),dot(texelFetch(tData,ivec2(1,id),0),p),dot(texelFetch(tData,ivec2(2,id),0),p),1.); }`;
const table = (w, h) => {
  const t = new THREE.DataTexture(new Float32Array(w * h * 4), w, h, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
};

export class Piece {
  constructor(row, { paint, primer, seed = 0, age = 0, glow } = {}) {
    this.row = row;
    this.visible = true;
    this.seen = false;
    this.matrix = new M4();
    this.prev = new M4();
    this.blur = new M4();
    this.spin = new V4();
    this.spinC = new V3();
    this.spinA = new V3(0, 0, 1);
    this.paint = paint ?? new V3(0.2, 0.2, 0.2);
    this.primer = primer ?? new V3();
    this.seed = seed;
    this.age = age;
    this.glow = glow ?? new V3();
    this.named = false;
    this.nCut = 0;
    this.seg = null;
    this.fast = null;
    this.copies = 1;
  }
}
export class Batch {
  constructor(surf, { defines = {}, layer = 0, rows = 64, extra = {} } = {}) {
    this.surf = surf;
    this.defines = defines;
    this.layer = layer;
    this.root = new THREE.Group();
    this.root.matrixAutoUpdate = false;
    this.pieces = [];
    this.spare = [];
    this.n = 0;
    this.cap = { v: 0, i: 0 };
    this.top = { v: 0, i: 0 };
    this.own = {
      tData: { value: null },
      tCuts: { value: null },
      tName: { value: null },
      nameBox: { value: new V4() },
      nameInk: { value: new V3() },
      ...extra,
    };
    this.mat = surf.batch(defines, this.own);
    this.mesh = null;
    this.shadeMat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: DEPTH_V,
      fragmentShader: 'void main(){}',
      uniforms: { tData: this.own.tData },
      colorWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1.5,
      polygonOffsetUnits: 2,
    });
    this.shade = null;
    this.rows(rows);
  }
  rows(n) {
    for (const [k, w] of [
      ['tData', W],
      ['tCuts', CUTS * 2],
    ]) {
      const old = this.own[k].value,
        t = table(w, n);
      if (old) {
        t.image.data.set(old.image.data);
        old.dispose();
      }
      this.own[k].value = t;
    }
    this.h = n;
  }
  add(geo, look) {
    const row = this.spare.pop() ?? this.n++;
    if (row >= this.h) this.rows(this.h * 2);
    const p = new Piece(row, look);
    this.pieces.push(p);
    if (geo) this.put(p, geo);
    return p;
  }
  remove(p) {
    this.drop(p);
    this.quick(p, null);
    this.own.tData.value.image.data.fill(0, p.row * W * 4, (p.row + 1) * W * 4);
    this.spare.push(p.row);
    this.pieces.splice(this.pieces.indexOf(p), 1);
  }
  drop(p) {
    if (!p.seg) return;
    const { i, ic } = p.seg,
      ix = this.geo.index;
    ix.array.fill(0, i, i + ic);
    ix.addUpdateRange(i, ic);
    ix.needsUpdate = true;
    p.seg = null;
  }
  put(p, g) {
    // a new shape for a part: in its old place if it fits, else behind all the others
    const ni = g.index.length;
    if (!p.seg || g.n > p.seg.vc || ni > p.seg.ic) {
      this.drop(p);
      if (this.top.v + g.n > this.cap.v || this.top.i + ni > this.cap.i) this.pack(g.n, ni);
      p.seg = { v: this.top.v, vc: g.n, i: this.top.i, ic: ni };
      this.top.v += g.n;
      this.top.i += ni;
    }
    const { v, i, ic } = p.seg,
      A = this.geo.attributes;
    for (const k in SIZE) {
      const a = A[k],
        z = SIZE[k];
      if (k === 'pid') a.array.fill(p.row, v, v + g.n);
      else a.array.set(g[k], v * z);
      a.addUpdateRange(v * z, g.n * z);
      a.needsUpdate = true;
    }
    const ix = this.geo.index;
    for (let k = 0; k < ni; k++) ix.array[i + k] = g.index[k] + v;
    ix.array.fill(0, i + ni, i + ic);
    ix.addUpdateRange(i, ic);
    ix.needsUpdate = true;
    this.geo.setDrawRange(0, this.top.i);
  }
  pack(nv, ni) {
    // room for more: everything still in use moves together
    const old = this.geo,
      live = this.pieces.filter((p) => p.seg),
      sv = live.reduce((s, p) => s + p.seg.vc, 0) + nv,
      si = live.reduce((s, p) => s + p.seg.ic, 0) + ni;
    this.cap = { v: Math.ceil(sv * 1.35) + 1000, i: Math.ceil(si * 1.35) + 3000 };
    const g = (this.geo = new THREE.BufferGeometry());
    for (const k in SIZE)
      g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(this.cap.v * SIZE[k]), SIZE[k]).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.cap.i), 1).setUsage(THREE.DynamicDrawUsage));
    let v = 0,
      i = 0;
    for (const p of live) {
      const s = p.seg;
      for (const k in SIZE) g.attributes[k].array.set(old.attributes[k].array.subarray(s.v * SIZE[k], (s.v + s.vc) * SIZE[k]), v * SIZE[k]);
      for (let q = 0; q < s.ic; q++) {
        const x = old.index.array[s.i + q];
        g.index.array[i + q] = x ? x - s.v + v : 0;
      }
      p.seg = { v, vc: s.vc, i, ic: s.ic };
      v += s.vc;
      i += s.ic;
    }
    this.top = { v, i };
    old?.dispose();
    for (const [k, m] of [
      ['mesh', this.mat],
      ['shade', this.shadeMat],
    ]) {
      if (this[k]) {
        this[k].geometry = g;
        continue;
      }
      const q = (this[k] = new THREE.Mesh(g, m));
      q.frustumCulled = false;
      q.matrixAutoUpdate = false;
      if (k === 'mesh') {
        q.layers.enable(this.layer);
        this.root.add(q);
      }
    }
  }
  quick(p, g, copies = 12) {
    // the light shape of a part that turns too fast to be seen: drawn as many copies spread over the turn
    if (p.fast) {
      this.root.remove(p.fast);
      p.fast.geometry.dispose();
      p.fast = null;
    }
    if (!g) return;
    this.spinMat ??= this.surf.batch({ ...this.defines, SPIN: 1 }, this.own);
    const q = new THREE.InstancedBufferGeometry();
    for (const k in SIZE) q.setAttribute(k, new THREE.BufferAttribute(k === 'pid' ? new Float32Array(g.n).fill(p.row) : g[k], SIZE[k]));
    q.setIndex(new THREE.BufferAttribute(g.index, 1));
    q.instanceCount = copies;
    p.fast = new THREE.Mesh(q, this.spinMat);
    p.fast.frustumCulled = false;
    p.fast.matrixAutoUpdate = false;
    p.fast.visible = false;
    this.root.add(p.fast);
  }
  cuts(p, list) {
    const d = this.own.tCuts.value.image.data;
    list.forEach((c, i) => {
      d.set([c.at.x, c.at.y, c.at.z, c.L, c.x.x, c.x.y, c.x.z, c.w], (p.row * CUTS * 2 + i * 2) * 4);
    });
    p.nCut = list.length;
    this.own.tCuts.value.needsUpdate = true;
  }
  upload(cut) {
    // cut: the camera has jumped, nothing has a past
    const D = this.own.tData.value.image.data,
      rows = (o, m) => {
        const e = m.elements;
        for (let r = 0; r < 3; r++) {
          D[o + r * 4] = e[r];
          D[o + r * 4 + 1] = e[4 + r];
          D[o + r * 4 + 2] = e[8 + r];
          D[o + r * 4 + 3] = e[12 + r];
        }
      },
      v4 = (o, v, w) => {
        D[o] = v.x;
        D[o + 1] = v.y;
        D[o + 2] = v.z;
        D[o + 3] = w;
      };
    for (const p of this.pieces) {
      const o = p.row * W * 4,
        fast = p.visible && p.copies > 1 && !!p.fast;
      if (p.fast) p.fast.visible = fast;
      D[o + 59] = p.visible ? (fast ? 2 : 1) : 0;
      if (!p.visible) continue;
      rows(o, p.matrix);
      rows(o + 12, cut || !p.seen ? p.matrix : p.prev);
      rows(o + 24, p.blur);
      v4(o + 36, p.paint, p.seed);
      v4(o + 40, p.primer, p.age);
      v4(o + 44, p.spin, p.spin.w);
      v4(o + 48, p.spinC, p.nCut);
      v4(o + 52, p.spinA, p.named ? 1 : 0);
      D[o + 56] = p.glow.x;
      D[o + 57] = p.glow.y;
      D[o + 58] = p.glow.z;
    }
    this.own.tData.value.needsUpdate = true;
  }
  after() {
    for (const p of this.pieces) {
      p.prev.copy(p.matrix);
      p.seen = p.visible;
    }
  }
  dispose() {
    this.geo?.dispose();
    for (const p of this.pieces) p.fast?.geometry.dispose();
    this.mat.dispose();
    this.spinMat?.dispose();
    this.shadeMat.dispose();
    this.own.tData.value.dispose();
    this.own.tCuts.value.dispose();
    this.own.tName.value?.dispose();
  }
}
