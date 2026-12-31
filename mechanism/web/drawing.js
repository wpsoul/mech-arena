// The workshop drawing of a robot: three views with overall sizes, as SVG.
import { add, qrot, dot } from '../sim/dmath.mjs';
import { hull2 } from '../sim/geometry.mjs';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export function drawing(m) {
  const s = m.stats,
    min = s.min,
    max = add(min, s.size),
    W = 1180,
    pad = 74,
    gap = 96,
    k = Math.min((W - pad * 2 - gap) / (s.size[0] + s.size[1]), 520 / (s.size[2] + s.size[1]));
  const views = [
    {
      name: 'SIDE',
      x: pad,
      y: pad,
      w: s.size[0] * k,
      h: s.size[2] * k,
      p: (v) => [(max[0] - v[0]) * k, (max[2] - v[2]) * k],
      a: [s.size[0], s.size[2]],
      near: [0, 1, 0],
    },
    {
      name: 'FRONT',
      x: pad + s.size[0] * k + gap,
      y: pad,
      w: s.size[1] * k,
      h: s.size[2] * k,
      p: (v) => [(v[1] - min[1]) * k, (max[2] - v[2]) * k],
      a: [s.size[1], s.size[2]],
      near: [1, 0, 0],
    },
    {
      name: 'TOP',
      x: pad,
      y: pad + s.size[2] * k + gap,
      w: s.size[0] * k,
      h: s.size[1] * k,
      p: (v) => [(max[0] - v[0]) * k, (v[1] - min[1]) * k],
      a: [s.size[0], s.size[1]],
      near: [0, 0, 1],
    },
  ];
  const H = pad * 2 + gap + (s.size[2] + s.size[1]) * k;
  let o = '';
  const poly = (pts, c) => `<path class="${c}" d="M${pts.map((q) => q.map((v) => v.toFixed(1)).join(' ')).join('L')}Z"/>`;
  for (const v of views) {
    o += `<g transform="translate(${v.x.toFixed(1)} ${v.y.toFixed(1)})">`;
    const near = (p) => Math.max(...p.corners.map((c) => dot(c, v.near)));
    for (const p of m.parts.slice().sort((a, b) => near(a) - near(b))) {
      const face = Math.abs(dot(qrot(p.q, [0, 0, 1]), v.near)),
        cls = p.type ? 'buy' : p.rotor ? 'spin' : 'made',
        at = (x, y, z) => v.p(add(p.at, qrot(p.q, [x, y, z])));
      if (face > 0.98) {
        o += poly(
          p.outline.map(([x, y]) => at(x, y, 0)),
          cls
        );
        for (const h of p.holes)
          o += poly(
            h.map(([x, y]) => at(x, y, 0)),
            'cut'
          );
      } else o += poly(hull2(p.corners.map((c) => v.p(c))), cls);
    }
    const w = v.w,
      h = v.h,
      num = (t, x, y, r) =>
        `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}"${r ? ` transform="rotate(-90 ${x.toFixed(1)} ${y.toFixed(1)})"` : ''}>${Math.round(t)}</text>`;
    o += `<path class="dim" d="M0 -22H${w.toFixed(1)}M0 -30V-6M${w.toFixed(1)} -30V-6M-22 0V${h.toFixed(1)}M-30 0H-6M-30 ${h.toFixed(1)}H-6"/>${num(v.a[0], w / 2, -28)}${num(v.a[1], -28, h / 2, true)}<text class="view" x="${(w / 2).toFixed(1)}" y="${(h + 30).toFixed(1)}">${v.name}</text></g>`;
  }
  const bx = pad + s.size[0] * k + gap,
    by = pad + s.size[2] * k + gap,
    rows = [
      ['Robot', m.name],
      ['Designer', m.agent || 'unknown'],
      ['Weight', `${s.mass.toFixed(1)} kg`],
      ['Scale', `1 : ${((1 / k) * 3.78).toFixed(0)}`],
      ['Units', 'mm'],
    ],
    bw = Math.max(250, W - pad - bx);
  o +=
    `<g transform="translate(${(W - pad - bw).toFixed(1)} ${by.toFixed(1)})">` +
    rows
      .map(
        ([a, b], i) =>
          `<path class="dim" d="M0 ${i * 30}H${bw.toFixed(1)}"/><text class="k" x="0" y="${i * 30 + 20}">${a}</text><text class="v" x="${bw.toFixed(1)}" y="${i * 30 + 20}">${esc(b)}</text>`
      )
      .join('') +
    `<path class="dim" d="M0 ${rows.length * 30}H${bw.toFixed(1)}"/></g>`;
  return `<svg viewBox="0 0 ${W} ${Math.max(H, by + rows.length * 30 + 30).toFixed(0)}" class="sheet" role="img" aria-label="Drawing of ${esc(m.name)}">${o}</svg>`;
}

export function sketch(m, w = 320, h = 240) {
  // the robot from the side, small, as a picture
  const { min, size } = m.stats,
    max = add(min, size),
    k = Math.min((w - 44) / size[0], (h - 60) / size[2]),
    x0 = (w - size[0] * k) / 2,
    y0 = (h + size[2] * k) / 2,
    p = (v) => [x0 + (max[0] - v[0]) * k, y0 - (v[2] - min[2]) * k],
    near = (q) => Math.max(...q.corners.map((c) => c[1]));
  let o = '';
  const path = (pts, fill) =>
    `<path fill="${fill}" stroke="#0b0c0e" stroke-width="1.5" d="M${pts.map((q) => q.map((v) => v.toFixed(1)).join(' ')).join('L')}Z"/>`;
  for (const q of m.parts.slice().sort((a, b) => near(a) - near(b))) {
    const flat = Math.abs(qrot(q.q, [0, 0, 1])[1]) > 0.98,
      fill = q.rotor ? '#d9dde2' : q.type ? '#565c65' : '#8b929b';
    o += path(flat ? q.outline.map(([x, y]) => p(add(q.at, qrot(q.q, [x, y, 0])))) : hull2(q.corners.map(p)), fill);
    if (flat)
      for (const c of q.holes)
        o += path(
          c.map(([x, y]) => p(add(q.at, qrot(q.q, [x, y, 0])))),
          '#1d2024'
        );
  }
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><path fill="#1d2024" d="M0 0H${w}V${h}H0Z"/>${o}</svg>`)}`;
}
