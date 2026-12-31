// The bodies the creatures wear: parts and surfaces of two real robot models (see CREDITS.md), cut up by tools/skin.py, already hung on the joints of their design.
import * as THREE from 'three';
import { MAT } from './gfx/mat.js';
const V3 = THREE.Vector3,
  Q = THREE.Quaternion,
  got = new Map(),
  Z = new V3(0, 0, 1);
const picture = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
};
export const load = (name, lite, tick) => {
  const key = name + lite;
  if (!got.has(key))
    got.set(
      key,
      fetching(name, lite, tick).catch((e) => {
        got.delete(key);
        throw e;
      })
    );
  return got.get(key);
};
async function fetching(name, lite, tick) {
  const tag = lite ? '-lite' : '',
    base = new URL('skins/', document.baseURI),
    r = await fetch(new URL(`${name}${tag}.bin`, base));
  if (!r.ok) throw new Error(`${name} ${r.status}`);
  const buf = await r.arrayBuffer(),
    h = new DataView(buf).getUint32(0, true),
    head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, h))),
    o = 4 + h,
    layers = Math.max(...head.parts.map((p) => p.layer)) + 1;
  tick?.();
  for (const p of head.parts) {
    const P = new Uint16Array(buf, o + p.p, p.n * 3),
      U = new Uint16Array(buf, o + p.u, p.n * 2),
      N = new Int8Array(buf, o + p.m, p.n * 3),
      pos = Float32Array.from(P, (q, i) => p.lo[i % 3] + ((p.hi[i % 3] - p.lo[i % 3]) * q) / 65535);
    p.geo = {
      n: p.n,
      position: pos,
      rest: pos,
      normal: Float32Array.from(N, (q) => q / 127),
      wear: Float32Array.from(U, (q, i) => p.u0[i % 2] + ((p.u1[i % 2] - p.u0[i % 2]) * q) / 65535),
      mat: new Float32Array(p.n).fill(p.kind === 'light' ? MAT.screen : p.layer),
      index: Uint32Array.from(p.n > 65535 ? new Uint32Array(buf, o + p.i, p.ni) : new Uint16Array(buf, o + p.i, p.ni)),
    };
  }
  const S = lite ? 512 : 1024,
    c = document.createElement('canvas'),
    g = c.getContext('2d', { willReadFrequently: true }),
    maps = {};
  c.width = c.height = S;
  const paint = [0, 0, 0, 0];
  const all = await Promise.all(
      [...'cmn'].flatMap((k) =>
        Array.from({ length: layers }, (_, i) =>
          picture(new URL(`${name}${i}${k}${tag}.webp`, base)).then((b) => {
            tick?.();
            return [k, i, b];
          })
        )
      )
    ),
    raw = { c: new Uint8Array(S * S * 4 * layers), m: new Uint8Array(S * S * 4 * layers), n: new Uint8Array(S * S * 4 * layers) };
  for (const [k, i, b] of all) {
    g.drawImage(b, 0, 0, S, S);
    raw[k].set(g.getImageData(0, 0, S, S).data, i * S * S * 4);
    b.close();
  }
  const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  for (let i = 0; i < raw.c.length; i += 4 * 37)
    if (raw.n[i + 2] > 128) {
      for (let q = 0; q < 3; q++) paint[q] += lin(raw.c[i + q]);
      paint[3]++;
    }
  for (const k of 'cmn') {
    const t = (maps[k] = new THREE.DataArrayTexture(raw[k], S, S, layers));
    t.format = THREE.RGBAFormat;
    t.type = THREE.UnsignedByteType;
    t.colorSpace = k === 'c' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = lite ? 2 : 8;
    t.needsUpdate = true;
    t.onUpdate = () => {
      t.image.data = null;
      t.onUpdate = null;
    };
  }
  const [r0, g0, b0, n] = paint;
  return { ...head, maps, own: new V3(r0, g0, b0).divideScalar(n || 1), lum: (0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0) / (n || 1) };
}
export function part(g, d, x) {
  // cuts a shape across at the distance x along d: [what stays, what goes, moved so that the cut lies at its origin]
  const D = (i) => g.position[3 * i] * d[0] + g.position[3 * i + 1] * d[1] + g.position[3 * i + 2] * d[2] - x,
    side = Float32Array.from({ length: g.n }, (_, i) => D(i)),
    out = [[], []].map((ix) => ({ ix, P: [], N: [], U: [], M: [], map: new Map() })),
    put = (o, k, i, j, f) => {
      const key = i === j ? i : i < j ? `${i} ${j}` : `${j} ${i}`;
      let v = o.map.get(key);
      if (v !== undefined) return v;
      v = o.M.length;
      o.map.set(key, v);
      const mix = (a, w) => {
        for (let q = 0; q < w; q++) (w === 2 ? o.U : a === g.position ? o.P : o.N).push(a[w * i + q] + (a[w * j + q] - a[w * i + q]) * f);
      };
      mix(g.position, 3);
      mix(g.normal, 3);
      mix(g.wear, 2);
      o.M.push(g.mat[i]);
      return v;
    };
  for (let t = 0; t < g.index.length; t += 3) {
    const T = [g.index[t], g.index[t + 1], g.index[t + 2]];
    if (T[0] === T[1]) continue;
    for (const k of [0, 1]) {
      const s = (i) => (k ? side[i] : -side[i]),
        poly = [];
      for (let a = 0; a < 3; a++) {
        const i = T[a],
          j = T[(a + 1) % 3],
          u = s(i),
          v = s(j);
        if (u >= 0) poly.push(put(out[k], k, i, i, 0));
        if (u >= 0 !== v >= 0) poly.push(i < j ? put(out[k], k, i, j, u / (u - v)) : put(out[k], k, j, i, v / (v - u)));
      }
      for (let a = 2; a < poly.length; a++) out[k].ix.push(poly[0], poly[a - 1], poly[a]);
    }
  }
  return out.map((o, k) => {
    const P = Float32Array.from(o.P),
      R = P.slice();
    if (k) for (let i = 0; i < P.length; i += 3) for (let q = 0; q < 3; q++) P[i + q] -= d[q] * x;
    return o.ix.length
      ? {
          n: o.M.length,
          position: P,
          rest: k ? P : R,
          normal: Float32Array.from(o.N),
          wear: Float32Array.from(o.U),
          mat: Float32Array.from(o.M),
          index: Uint32Array.from(o.ix),
        }
      : null;
  });
}
const A = new V3(),
  B = new V3(),
  D = new V3(),
  W = new Q(),
  K = new Q(),
  S1 = new V3(1, 1, 1);
export function brace(m1, a, m2, b, low, out) {
  // one half of a cylinder between a place on one link and a place on another
  A.copy(a).applyMatrix4(m1);
  B.copy(b).applyMatrix4(m2);
  W.setFromRotationMatrix(low ? m1 : m2);
  D.copy(B).sub(A).normalize().applyQuaternion(K.copy(W).invert());
  K.setFromUnitVectors(Z, D);
  return out.compose(low ? A : B, W.multiply(K), S1);
}
