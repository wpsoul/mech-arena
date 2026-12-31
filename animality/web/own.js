// The body a robot brings with it: its own .glb, cut at the joints (sim/model.mjs), made into the same kind of skin as the bodies of the arena.
import * as THREE from 'three';
import { MAT } from './gfx/mat.js';
import { readGlb, count } from '../sim/model.mjs';
const V3 = THREE.Vector3,
  got = new WeakMap(),
  lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
  srgb = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055),
  TO = Float32Array.from({ length: 256 }, (_, i) => lin(i));
export const dress = (own, lite, tick) => {
  const bytes = lite ? (own.lite ?? own.full) : (own.full ?? own.lite);
  if (!got.has(bytes))
    got.set(
      bytes,
      making(bytes, lite, tick).catch((e) => {
        got.delete(bytes);
        throw e;
      })
    );
  return got.get(bytes);
};
export const drop = (own) => {
  for (const b of [own.full, own.lite])
    if (b) {
      got.get(b)?.then(
        (s) => {
          for (const t of Object.values(s.maps)) t.dispose();
        },
        () => {}
      );
      got.delete(b);
    }
};
export const sheet = (mats, sizes, lite) =>
  mats === 1 && Math.max(...sizes) > (lite ? 512 : 1024) ? (lite ? 1024 : 2048) : lite ? 512 : 1024; // one picture for the whole robot may be twice as fine as one of several
export async function pixels(im, S) {
  if (!im) return null;
  const b = await createImageBitmap(new Blob([im.bytes], { type: im.mime }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }),
    c =
      typeof OffscreenCanvas === 'undefined'
        ? Object.assign(document.createElement('canvas'), { width: S, height: S })
        : new OffscreenCanvas(S, S),
    g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.fillRect(0, 0, S, S);
  let src = b,
    w = b.width,
    h = b.height;
  while (w > 2 * S && h > 2 * S) {
    w >>= 1;
    h >>= 1;
    const n =
      typeof OffscreenCanvas === 'undefined'
        ? Object.assign(document.createElement('canvas'), { width: w, height: h })
        : new OffscreenCanvas(w, h);
    n.getContext('2d').drawImage(src, 0, 0, w, h);
    src = n;
  }
  g.drawImage(src, 0, 0, S, S);
  const wide = b.width;
  b.close();
  const d = g.getImageData(0, 0, S, S).data;
  d.wide = wide;
  return d;
}
async function making(bytes, lite, tick) {
  const g = readGlb(bytes),
    L = g.mats.length,
    wide = await Promise.all(
      g.images.map(async (im) => {
        if (!im) return 0;
        const b = await createImageBitmap(new Blob([im.bytes], { type: im.mime })),
          w = b.width;
        b.close();
        return w;
      })
    ),
    S = sheet(L, [0, ...wide], lite),
    n = S * S * 4,
    raw = { c: new Uint8Array(n * L), m: new Uint8Array(n * L), n: new Uint8Array(n * L) },
    own = [0, 0, 0, 0];
  for (const [k, m] of g.mats.entries()) {
    const im = (i) => pixels(i < 0 ? null : g.images[i], S),
      [C, M, N, O] = await Promise.all([im(m.c), im(m.m), im(m.n), m.o === m.m ? null : im(m.o)]),
      o = k * n;
    tick?.();
    const occ = m.o < 0 ? null : m.o === m.m ? M : O,
      T = m.color.map((f) => Uint8Array.from({ length: 256 }, (_, i) => Math.round(srgb(Math.min(1, TO[i] * f))))),
      flat = m.color.map((f) => Math.round(srgb(Math.min(1, f))));
    for (let i = 0; i < n; i += 4) {
      for (let q = 0; q < 3; q++) raw.c[o + i + q] = C ? T[q][C[i + q]] : flat[q];
      raw.c[o + i + 3] = 255;
      raw.m[o + i] = Math.max(26, M ? M[i + 1] * m.rough : 255 * m.rough);
      raw.m[o + i + 1] = M ? M[i + 2] * m.metal : 255 * m.metal;
      raw.m[o + i + 2] = occ ? occ[i] : 255;
      raw.m[o + i + 3] = 255;
      raw.n[o + i] = N ? N[i] : 128;
      raw.n[o + i + 1] = N ? N[i + 1] : 128;
      raw.n[o + i + 3] = 255;
      if (!(i % 148)) {
        for (let q = 0; q < 3; q++) own[q] += TO[raw.c[o + i + q]];
        own[3]++;
      }
    }
  }
  const maps = {};
  for (const k of 'cmn') {
    const t = (maps[k] = new THREE.DataArrayTexture(raw[k], S, S, L));
    t.format = THREE.RGBAFormat;
    t.type = THREE.UnsignedByteType;
    t.colorSpace = k === 'c' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = lite ? 2 : 8;
    t.needsUpdate = true;
  } // the pictures stay in memory: a graphics card that stopped needs them again
  const parts = g.prims.map((p) => {
      const m = g.mats[p.mat],
        c = p.P.length / 3;
      return {
        link: p.names[0],
        kind: m.light ? 'light' : 'shell',
        layer: p.mat,
        glow: m.light && new V3(...m.light).multiplyScalar(6 / Math.max(...m.light, 0.2)),
        geo: {
          n: c,
          position: p.P,
          rest: p.P,
          normal: p.N,
          wear: p.U,
          mat: new Float32Array(c).fill(m.light ? MAT.screen : p.mat),
          index: p.I,
        },
      };
    }),
    s = own[3] || 1;
  tick?.();
  return {
    body: 'own',
    parts,
    maps,
    own: new V3(own[0] / s, own[1] / s, own[2] / s),
    lum: (0.2126 * own[0] + 0.7152 * own[1] + 0.0722 * own[2]) / s,
    triangles: count(g),
    picture: S,
    layers: L,
  };
}
