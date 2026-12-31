// A small software renderer: shaded pictures of robots as PNG, with nothing to install.
import zlib from 'node:zlib';
import { add, mul, qrot, sub, dot, cross, norm } from '../sim/dmath.mjs';
import { area } from '../sim/geometry.mjs';
const LOOK = {
  steel: [150, 155, 160],
  dark: [92, 96, 102],
  tool: [120, 122, 130],
  titanium: [168, 160, 150],
  aluminium: [205, 208, 212],
  black: [48, 50, 54],
  white: [232, 232, 226],
  clear: [170, 205, 215],
  carbon: [38, 40, 46],
};
const TYPE = {
  motor: [196, 138, 60],
  esc: [60, 130, 90],
  battery: [206, 72, 62],
  computer: [60, 110, 200],
  wheel: [58, 58, 60],
  tank: [220, 190, 70],
  ram: [180, 184, 190],
  magnet: [130, 60, 60],
};
export const hex = (c) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(c ?? '');
  return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null;
};
export const partColor = (p) => hex(p.color) ?? (p.type ? TYPE[p.type] : LOOK[p.mat.look]) ?? [150, 150, 150];

export function canvas(W, H, bg = [244, 244, 242]) {
  const px = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) px.set(bg, i * 3);
  return { W, H, px, z: new Float32Array(W * H).fill(-1e9) };
}
function tri(c, a, b, d, col) {
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], d[0]))),
    x1 = Math.min(c.W - 1, Math.ceil(Math.max(a[0], b[0], d[0]))),
    y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], d[1]))),
    y1 = Math.min(c.H - 1, Math.ceil(Math.max(a[1], b[1], d[1])));
  const D = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
  if (Math.abs(D) < 1e-9) return;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const u = ((x - a[0]) * (d[1] - a[1]) - (y - a[1]) * (d[0] - a[0])) / D,
        v = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / D;
      if (u < -1e-3 || v < -1e-3 || u + v > 1.001) continue;
      const z = a[2] + u * (b[2] - a[2]) + v * (d[2] - a[2]),
        i = y * c.W + x;
      if (z > c.z[i]) {
        c.z[i] = z;
        c.px[i * 3] = col[0];
        c.px[i * 3 + 1] = col[1];
        c.px[i * 3 + 2] = col[2];
      }
    }
}
export function seg(c, a, b, col, zb = 0.5) {
  const n = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))) + 1;
  for (let k = 0; k <= n; k++) {
    const x = Math.round(a[0] + ((b[0] - a[0]) * k) / n),
      y = Math.round(a[1] + ((b[1] - a[1]) * k) / n),
      z = a[2] + ((b[2] - a[2]) * k) / n + zb;
    if (x < 0 || y < 0 || x >= c.W || y >= c.H) continue;
    const i = y * c.W + x;
    if (z >= c.z[i]) {
      c.px[i * 3] = col[0];
      c.px[i * 3 + 1] = col[1];
      c.px[i * 3 + 2] = col[2];
    }
  }
}
// view: { right, up, look } unit vectors, center (mm), scale (px per mm), origin (px)
export function draw(c, parts, view, pose = null) {
  const S = (p) => {
      const v = sub(p, view.center);
      return [view.x + dot(v, view.right) * view.scale, view.y - dot(v, view.up) * view.scale, -dot(v, view.look) * view.scale];
    },
    L = norm(add(add(mul(view.right, -0.45), mul(view.up, 0.8)), mul(view.look, -0.7)));
  for (const p of parts) {
    const base = partColor(p),
      W = (v) => {
        const w = add(p.at, qrot(p.q, v));
        return pose ? pose(p, w) : w;
      },
      h = p.depth / 2,
      face = (pts, n) => {
        const o = W([0, 0, 0]),
          nw = norm(sub(W(n), o)),
          k = 0.42 + 0.62 * Math.max(0, dot(nw, L));
        const col = base.map((v) => Math.min(255, v * k));
        if (dot(nw, view.look) > 0.02 && !p.wall) return;
        const s = pts.map((q) => S(W(q)));
        for (let i = 1; i + 1 < s.length; i++) tri(c, s[0], s[i], s[i + 1], col);
      };
    for (const poly of p.pieces) {
      face(
        poly.map(([x, y]) => [x, y, h]),
        [0, 0, 1]
      );
      face(poly.map(([x, y]) => [x, y, -h]).reverse(), [0, 0, -1]);
    }
    const o = p.outline;
    for (let i = 0; i < o.length; i++) {
      const a = o[i],
        b = o[(i + 1) % o.length];
      face(
        [
          [...a, -h],
          [...b, -h],
          [...b, h],
          [...a, h],
        ],
        [b[1] - a[1], a[0] - b[0], 0]
      );
    }
    const edge = base.map((v) => v * 0.35);
    for (const z of [-h, h]) for (let i = 0; i < o.length; i++) seg(c, S(W([...o[i], z])), S(W([...o[(i + 1) % o.length], z])), edge);
    if (o.length < 13) for (const v of o) seg(c, S(W([...v, -h])), S(W([...v, h])), edge);
    for (const hole of p.holes)
      for (const z of [-h, h])
        for (let i = 0; i < hole.length; i++) seg(c, S(W([...hole[i], z])), S(W([...hole[(i + 1) % hole.length], z])), edge);
  }
}
export function png(c) {
  const raw = Buffer.alloc((c.W * 3 + 1) * c.H);
  for (let y = 0; y < c.H; y++) Buffer.from(c.px.buffer, y * c.W * 3, c.W * 3).copy(raw, y * (c.W * 3 + 1) + 1);
  const T = new Int32Array(256).map((_, n) => {
      for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
      return n;
    }),
    crc = (b) => {
      let k = -1;
      for (const x of b) k = T[(k ^ x) & 255] ^ (k >>> 8);
      return (k ^ -1) >>> 0;
    };
  const chunk = (t, d) => {
      const b = Buffer.alloc(12 + d.length);
      b.writeUInt32BE(d.length, 0);
      b.write(t, 4, 'latin1');
      d.copy(b, 8);
      b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length);
      return b;
    },
    head = Buffer.alloc(13);
  head.writeUInt32BE(c.W, 0);
  head.writeUInt32BE(c.H, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const V = {
  front: { right: [0, 1, 0], up: [0, 0, 1], look: [-1, 0, 0] },
  side: { right: [-1, 0, 0], up: [0, 0, 1], look: [0, 1, 0] },
  top: { right: [0, -1, 0], up: [1, 0, 0], look: [0, 0, -1] },
};
const iso = (yaw, pitch) => {
  const a = (yaw * Math.PI) / 180,
    b = (pitch * Math.PI) / 180,
    look = [-Math.cos(a) * Math.cos(b), -Math.sin(a) * Math.cos(b), -Math.sin(b)],
    right = norm(cross(look, [0, 0, 1]));
  return { look, right, up: cross(right, look) };
};
export function sheet(model) {
  // six views on one page
  const W = 1500,
    H = 960,
    c = canvas(W, H),
    lo = [0, 1, 2].map((k) => Math.min(...model.parts.map((p) => p.min[k]))),
    hi = [0, 1, 2].map((k) => Math.max(...model.parts.map((p) => p.max[k]))),
    center = mul(add(lo, hi), 0.5),
    size = Math.max(...sub(hi, lo)),
    scale = 400 / size;
  const covers = new Set(
    model.parts
      .filter((p) => p.mat && p.min[2] > model.stats.com[2] && Math.abs(qrot(p.q, [0, 0, 1])[2]) > 0.8 && area(p.outline) > 30000)
      .map((p) => p.id)
  );
  const views = [
    [iso(-35, 28), model.parts],
    [iso(145, 28), model.parts],
    [iso(-60, 50), model.parts.filter((p) => !covers.has(p.id))],
    [V.front, model.parts],
    [V.side, model.parts],
    [V.top, model.parts.filter((p) => !covers.has(p.id))],
  ];
  views.forEach(([v, ps], i) => {
    const s = canvas(500, 480);
    draw(s, ps, { ...v, center, scale: i < 3 ? scale * 0.88 : scale, x: 250, y: 240 });
    const X = (i % 3) * 500,
      Y = Math.floor(i / 3) * 480;
    for (let y = 0; y < 480; y++) c.px.set(s.px.subarray(y * 1500, (y + 1) * 1500), ((Y + y) * W + X) * 3);
  });
  return png(c);
}
export { iso };
