// The parts that tools/skin.py cut out, made light enough for the page: node tools/skin.mjs <folder with the parts> [shapes] -> web/skins/*.bin (shapes, full and light) and *.webp (pictures of their surfaces)
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { MeshoptSimplifier as S } from '../node_modules/three/examples/jsm/libs/meshopt_simplifier.module.js';
const src = process.argv[2],
  out = new URL('../web/skins/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
await S.ready;
const FULL = { eight: 0.0006, four: 0 },
  LITE = { eight: 0.0028, four: 0.0016 };
for (const name of ['eight', 'four']) {
  const head = JSON.parse(readFileSync(`${src}/${name}.json`)),
    raw = readFileSync(`${src}/${name}.raw`),
    groups = new Map();
  for (const p of head.parts) {
    const key = [p.link, p.kind, p.layer, p.eye ?? 0, p.strut ? JSON.stringify(p.strut) : ''].join('|');
    (groups.get(key) ?? groups.set(key, []).get(key)).push(p);
  }
  for (const [tag, errs] of [
    ['', FULL],
    ['-lite', LITE],
  ]) {
    const list = [],
      blob = [];
    let size = 0,
      tris = 0;
    const push = (a) => {
      const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength),
        at = size;
      blob.push(b);
      size += b.length;
      if (size % 4) {
        blob.push(Buffer.alloc(4 - (size % 4)));
        size += 4 - (size % 4);
      }
      return at;
    };
    for (const L of groups.values()) {
      const P = [],
        N = [],
        U = [],
        I = [],
        e = errs[name] * (L[0].strut ? 0.6 : 1);
      for (const p of L) {
        const v = new Float32Array(raw.buffer.slice(raw.byteOffset + p.at, raw.byteOffset + p.at + p.nv * 32)),
          ix = new Uint32Array(raw.buffer.slice(raw.byteOffset + p.at + p.nv * 32, raw.byteOffset + p.at + p.nv * 32 + p.ni * 4)),
          pos = new Float32Array(p.nv * 3),
          att = new Float32Array(p.nv * 5);
        for (let i = 0; i < p.nv; i++) {
          for (let k = 0; k < 3; k++) pos[i * 3 + k] = v[i * 8 + k];
          for (let k = 0; k < 5; k++) att[i * 5 + k] = v[i * 8 + 3 + k];
        }
        const I0 = e
            ? S.simplifyWithAttributes(ix, pos, 3, att, 5, [0.012, 0.012, 0.012, 0.02, 0.02], null, 0, e, ['ErrorAbsolute'])[0]
            : ix,
          map = new Map(),
          o = P.length / 3;
        for (const i of I0) {
          let j = map.get(i);
          if (j === undefined) {
            j = map.size;
            map.set(i, j);
            for (let k = 0; k < 3; k++) {
              P.push(v[i * 8 + k]);
              N.push(v[i * 8 + 3 + k]);
            }
            U.push(v[i * 8 + 6], v[i * 8 + 7]);
          }
          I.push(o + j);
        }
      }
      if (!I.length) continue;
      const n = P.length / 3,
        lo = [9, 9, 9],
        hi = [-9, -9, -9],
        u0 = [99, 99],
        u1 = [-99, -99];
      P.forEach((q, i) => {
        lo[i % 3] = Math.min(lo[i % 3], q);
        hi[i % 3] = Math.max(hi[i % 3], q);
      });
      U.forEach((q, i) => {
        u0[i % 2] = Math.min(u0[i % 2], q);
        u1[i % 2] = Math.max(u1[i % 2], q);
      });
      const f = (a, b, q) => Math.round(((q - a) / Math.max(b - a, 1e-9)) * 65535),
        { link, kind, strut, layer, eye } = L[0];
      list.push({
        link,
        kind,
        strut,
        layer,
        eye,
        n,
        ni: I.length,
        lo,
        hi,
        u0,
        u1,
        p: push(Uint16Array.from(P, (q, i) => f(lo[i % 3], hi[i % 3], q))),
        u: push(Uint16Array.from(U, (q, i) => f(u0[i % 2], u1[i % 2], q))),
        m: push(Int8Array.from(N, (q) => Math.round(q * 127))),
        i: push(n > 65535 ? Uint32Array.from(I) : Uint16Array.from(I)),
      });
      tris += I.length / 3;
    }
    const h = Buffer.from(JSON.stringify({ ...head, parts: list })),
      pad = Buffer.alloc((4 - (h.length % 4)) % 4, 32),
      n = Buffer.alloc(4);
    n.writeUInt32LE(h.length + pad.length);
    writeFileSync(`${out}${name}${tag}.bin`, Buffer.concat([n, h, pad, ...blob]));
    console.log(name + tag, list.length, 'pieces', tris, 'triangles', ((size + h.length) / 1e6).toFixed(2), 'MB');
  }
  if (process.argv[3] === 'shapes') continue;
  const layers = Math.max(...head.parts.map((p) => p.layer)) + 1;
  for (let i = 0; i < layers; i++)
    for (const k of 'cmn')
      for (const [tag, s] of [
        ['', 1024],
        ['-lite', 512],
      ])
        execFileSync('cwebp', [
          '-quiet',
          '-q',
          k === 'n' ? '92' : '86',
          '-m',
          '6',
          '-sharp_yuv',
          '-resize',
          s,
          s,
          `${src}/${name}${i}${k}.png`,
          '-o',
          `${out}${name}${i}${k}${tag}.webp`,
        ]);
}
