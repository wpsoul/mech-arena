// Cuts every made part into small cells joined by bonds, so that metal can bend and tear between them.
// Sheets get an irregular pattern of cells about 40 mm wide, bars and tubes are cut into slices, compact parts stay one cell.
import { rng } from './dmath.mjs';
import * as G from './geometry.mjs';

const inside = (o, x, y) => {
  let k = false;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
    const a = o[i],
      b = o[j];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) k = !k;
  }
  return k;
};

// Cells: { x, y, z (mm, in the part's own frame), share (of the mass) }. Bonds: { a, b, x, y, z, nx, ny, e (mm wide), L (mm between centres) }.
export function grid(p) {
  if (p.gridded) return p.gridded;
  const xs = p.outline.map((v) => v[0]),
    ys = p.outline.map((v) => v[1]),
    x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys),
    w = x1 - x0,
    h = y1 - y0,
    small = Math.min(w, h);
  const net = Math.abs(G.area(p.outline)) - p.holes.reduce((s, o) => s + Math.abs(G.area(o)), 0);
  const one = { mode: 'lump', cells: [{ x: p.com[0] * 1000, y: p.com[1] * 1000, z: 0, share: 1 }], bonds: [], h: 0 };
  if (!p.mat) return (p.gridded = one);
  if (p.kind === 'tube' || (p.kind === 'rod' && p.depth > 0.5 * w) || p.depth > 1.6 * Math.max(w, h)) {
    // a beam: slices along its length
    const n = Math.min(14, Math.floor(p.depth / Math.max(40, 0.9 * Math.max(w, h))));
    if (n < 2) return (p.gridded = one);
    const L = p.depth / n,
      cells = [],
      bonds = [];
    for (let i = 0; i < n; i++) {
      cells.push({ x: p.com[0] * 1000, y: p.com[1] * 1000, z: (i + 0.5) * L - p.depth / 2, share: 1 / n });
      if (i) bonds.push({ a: i - 1, b: i, x: p.com[0] * 1000, y: p.com[1] * 1000, z: i * L - p.depth / 2, L });
    }
    return (p.gridded = { mode: 'beam', cells, bonds, h: L });
  }
  if (p.depth > 45 && p.depth > 0.5 * small && Math.max(w, h) < 3 * p.depth) return (p.gridded = one);
  const H = net > 4e5 ? 58 : net > 1.8e5 ? 48 : 40,
    want = Math.max(1, Math.round(net / (0.9 * H * Math.min(H, small))));
  if (want < 2) return (p.gridded = one);
  // a fine raster of the outline, then evenly spread seeds
  const st = Math.max(2.5, Math.sqrt(net / 9000), Math.min(5, small / 7)),
    nx = Math.max(1, Math.ceil(w / st)),
    ny = Math.max(1, Math.ceil(h / st)),
    px = [],
    py = [],
    at = new Int32Array(nx * ny).fill(-1);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x = x0 + ((i + 0.5) * w) / nx,
        y = y0 + ((j + 0.5) * h) / ny;
      if (!inside(p.outline, x, y) || p.holes.some((o) => inside(o, x, y))) continue;
      at[j * nx + i] = px.length;
      px.push(x);
      py.push(y);
    }
  const n = px.length;
  if (n < 8) return (p.gridded = one);
  const rand = rng(p.index * 977 + Math.round(net)),
    d = new Float64Array(n).fill(1e18),
    lab = new Int32Array(n);
  let sx = [],
    sy = [],
    next = Math.floor(rand() * n);
  for (let k = 0; k < want; k++) {
    sx.push(px[next]);
    sy.push(py[next]);
    let far = -1,
      best = -1;
    for (let i = 0; i < n; i++) {
      const a = px[i] - sx[k],
        b = py[i] - sy[k],
        q = a * a + b * b;
      if (q < d[i]) d[i] = q;
      const v = d[i] * (0.8 + (0.2 * ((i * 7919) % 97)) / 97);
      if (v > best) {
        best = v;
        far = i;
      }
    }
    next = far;
  }
  let count;
  const label = () => {
    count = new Int32Array(sx.length);
    for (let i = 0; i < n; i++) {
      let b = 0,
        q = 1e18;
      for (let k = 0; k < sx.length; k++) {
        const u = px[i] - sx[k],
          v = py[i] - sy[k],
          r = u * u + v * v;
        if (r < q) {
          q = r;
          b = k;
        }
      }
      lab[i] = b;
      count[b]++;
    }
  };
  for (let pass = 0; pass < 4; pass++) {
    label();
    const mx = new Float64Array(sx.length),
      my = new Float64Array(sx.length);
    for (let i = 0; i < n; i++) {
      mx[lab[i]] += px[i];
      my[lab[i]] += py[i];
    }
    if (pass < 3)
      for (let k = 0; k < sx.length; k++)
        if (count[k]) {
          const j = pass === 2 ? 0.16 * H : 0;
          sx[k] = mx[k] / count[k] + (rand() - 0.5) * j;
          sy[k] = my[k] / count[k] + (rand() - 0.5) * j;
        }
  }
  const cx = new Float64Array(sx.length),
    cy = new Float64Array(sx.length);
  for (let i = 0; i < n; i++) {
    cx[lab[i]] += px[i];
    cy[lab[i]] += py[i];
  }
  const keep = sx.map((_, k) => k).filter((k) => count[k] > 0),
    map = new Map(keep.map((k, i) => [k, i])),
    cells = keep.map((k) => ({ x: cx[k] / count[k], y: cy[k] / count[k], z: 0, share: count[k] / n, sx: sx[k], sy: sy[k] }));
  const E = new Map(),
    dx = w / nx,
    dy = h / ny;
  const see = (i, j, vert) => {
    if (i < 0 || j < 0 || lab[i] === lab[j]) return;
    const a = Math.min(lab[i], lab[j]),
      b = Math.max(lab[i], lab[j]),
      k = a * 4096 + b,
      s = lab[i] === a ? 1 : -1;
    let e = E.get(k);
    if (!e) E.set(k, (e = { a, b, nx: 0, ny: 0, x: 0, y: 0, c: 0 }));
    if (vert) e.ny += s * dx;
    else e.nx += s * dy;
    e.x += (px[i] + px[j]) / 2;
    e.y += (py[i] + py[j]) / 2;
    e.c++;
  };
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const c = at[j * nx + i];
      if (i + 1 < nx) see(c, at[j * nx + i + 1], false);
      if (j + 1 < ny) see(c, at[(j + 1) * nx + i], true);
    }
  const bonds = [];
  for (const e of E.values()) {
    const l = Math.sqrt(e.nx * e.nx + e.ny * e.ny);
    if (l < 0.2 * H * Math.min(1, small / H)) continue;
    const a = map.get(e.a),
      b = map.get(e.b),
      u = cells[b].x - cells[a].x,
      v = cells[b].y - cells[a].y;
    bonds.push({
      a,
      b,
      x: e.x / e.c,
      y: e.y / e.c,
      z: 0,
      nx: e.nx / l,
      ny: e.ny / l,
      e: l,
      L: Math.max(10, Math.abs(u * e.nx + v * e.ny) / l),
    });
  }
  const rim = (k) => {
    // outline of a cell in mm, made when it is first needed
    const c = cells[k];
    if (c.rim) return c.rim;
    const pts = [];
    for (let i = 0; i < n; i++)
      if (map.get(lab[i]) === k)
        pts.push(
          [px[i] - dx / 2, py[i] - dy / 2],
          [px[i] + dx / 2, py[i] - dy / 2],
          [px[i] + dx / 2, py[i] + dy / 2],
          [px[i] - dx / 2, py[i] + dy / 2]
        );
    return (c.rim = G.hull2(pts));
  };
  return (p.gridded = { mode: 'sheet', cells, bonds, h: H, rim });
}

// Stiffness, strength and tearing work of one bond. Order: pull, shear along the edge, shear across the sheet, twist, bend, bend in the plane.
// Metal gives by 1.2 % before it yields here (about twice to four times the real value), which allows a time step of some microseconds.
export function section(p, b) {
  const m = p.mat,
    Y = m.yield * 1e6,
    U = m.uts * 1e6,
    el = m.elong ?? 0.1,
    E = Math.min((m.E ?? 200) * 1e9, Y / 0.012),
    G9 = E / 2.6,
    L = b.L / 1000;
  if (b.e) {
    const e = b.e / 1000,
      t = p.depth / 1000,
      A = e * t,
      neck = Math.min(L, Math.max(1.3 * t, 0.008));
    return {
      k: [
        (E * A) / L,
        (G9 * A) / L,
        (G9 * A * 0.8) / L,
        (G9 * e * t * t * t) / 3 / L,
        (E * e * t * t * t) / 12 / L,
        (E * t * e * e * e) / 12 / L,
      ],
      cap: [Y * A, Y * A * 0.577, Y * A * 0.577, Y * e * t * t * 0.29, (Y * e * t * t) / 4, (Y * t * e * e) / 4],
      work: A * 0.5 * (Y + U) * el * neck,
      hard: U / Y - 1,
    };
  }
  const a = Math.abs(G.area(p.outline)) - p.holes.reduce((s, o) => s + Math.abs(G.area(o)), 0),
    A = a * 1e-6,
    xs = p.outline.map((v) => v[0]),
    ys = p.outline.map((v) => v[1]),
    rx = (Math.max(...xs) - Math.min(...xs)) / 2000,
    ry = (Math.max(...ys) - Math.min(...ys)) / 2000,
    per = p.inertia,
    vol = (A * p.depth) / 1000; // second moments of the section from the part's own inertia
  const slab = (p.depth * p.depth * 1e-6) / 12,
    dens = p.mass / vol,
    Ixx = Math.max(1e-12, per[0] / dens / (p.depth / 1000) - A * slab),
    Iyy = Math.max(1e-12, per[4] / dens / (p.depth / 1000) - A * slab),
    Ip = Ixx + Iyy,
    neck = Math.min(L, 0.8 * Math.max(rx, ry));
  return {
    k: [(E * A) / L, (G9 * A) / L, (G9 * A) / L, (G9 * Ip) / L, (E * Ixx) / L, (E * Iyy) / L],
    cap: [Y * A, Y * A * 0.577, Y * A * 0.577, (0.7 * Y * Ip) / Math.max(rx, ry), (1.25 * Y * Ixx) / ry, (1.25 * Y * Iyy) / rx],
    work: A * 0.5 * (Y + U) * el * neck,
    hard: U / Y - 1,
  };
}
