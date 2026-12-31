// Takes a machine apart into cells, runs the impact solver on a blow and puts the bent, torn machine back into the fight.
import { Crash } from './crash.mjs';
import { grid, section } from './grid.mjs';
import * as G from './geometry.mjs';
import {
  PI,
  add,
  sub,
  mul,
  mad,
  dot,
  cross,
  len,
  norm,
  atan2,
  qrot,
  qinv,
  qmul,
  qconj,
  qaxis,
  qnorm,
  qmat,
  matq,
  mm,
  mt,
  mv,
  minv,
  clamp,
  sin as sinOf,
  cos as cosOf,
} from './dmath.mjs';

const MM = 0.001,
  r2 = (v) => Math.round(v * 100) / 100,
  loc = (c) => [c.x * MM, c.y * MM, c.z * MM];
let pool = null;

// --- a part as cells ------------------------------------------------------------------------------------------------------
export function entry(bot, p, i) {
  // one piece of the machine; a torn part becomes several of them
  const g = grid(p),
    q = qmat(p.q),
    mass = p.mass + (p.gearMass ?? 0),
    at = mul(p.at, MM);
  const e = {
    p,
    i,
    id: p.id,
    body: null,
    mass,
    full: mass,
    at,
    q: p.q,
    c: add(at, qrot(p.q, p.com)),
    J: mm(
      mm(
        q,
        p.inertia.map((x) => (x * mass) / p.mass)
      ),
      mt(q)
    ),
    dmg: 0,
    dead: false,
    wounds: [],
    gone: false,
    max: p.item?.tough ?? 0,
    own: null,
    cells: null,
    bend: 0,
  };
  e.base = {
    g,
    owner: g.cells.map(() => e),
    work: new Float64Array(g.bonds.length),
    off: new Uint8Array(g.bonds.length),
    weak: new Float64Array(g.bonds.length).fill(1),
    first: e,
    pieces: 1,
  };
  return e;
}
export const cellAt = (e, k) => {
  if (e.cells) return e.cells.get(k);
  return { at: add(e.at, qrot(e.q, loc(e.base.g.cells[k]))), q: e.q };
};
export const cellsOf = (e) => e.own ?? e.base.g.cells.map((_, k) => k);
export const nearest = (e, at) => {
  let b = 0,
    d = 1e9;
  for (const k of cellsOf(e)) {
    const v = sub(cellAt(e, k).at, at),
      l = dot(v, v);
    if (l < d) {
      d = l;
      b = k;
    }
  }
  return b;
};

// Where the joints sit: a few points spread over the contact of the two parts.
export function joints(bot, l) {
  const A = bot.part[l.a],
    B = bot.part[l.b],
    a = A.p,
    b = B.p,
    lo = [0, 1, 2].map((k) => Math.max(a.min[k], b.min[k])),
    hi = [0, 1, 2].map((k) => Math.min(a.max[k], b.max[k])),
    mid = lo.map((v, k) => (v + hi[k]) / 2),
    ext = lo.map((v, k) => Math.max(0, hi[k] - v)),
    ord = [0, 1, 2].sort((x, y) => ext[x] - ext[y] || x - y);
  const n = [0, 0, 0],
    z = [0, 0, 0];
  n[ord[0]] = b.min[ord[0]] + b.max[ord[0]] - (a.min[ord[0]] + a.max[ord[0]]) >= 0 ? 1 : -1;
  z[ord[1]] = 1;
  const pts = [],
    two = ext[ord[1]] > 45,
    four = ext[ord[2]] > 45,
    many = ext[ord[2]] > 260;
  for (const u of many ? [-0.42, -0.14, 0.14, 0.42] : four ? [-0.36, 0.36] : [0])
    for (const v of two ? [-0.32, 0.32] : [0]) {
      const p = mid.slice();
      p[ord[2]] += u * ext[ord[2]];
      p[ord[1]] += v * ext[ord[1]];
      pts.push(p);
    }
  const thin = Math.min(a.wall ?? a.depth, b.wall ?? b.depth),
    bolt = l.type === 'bolts',
    d = bolt ? +/M(\d+)/.exec(l.text)[1] : 0,
    slip = bolt ? 0.4 * d * MM : 0.0015 + 0.0001 * thin,
    give = l.damped ? 0.004 : bolt ? 0.0005 : 0.0002;
  return pts.map((p) => {
    const w = mul(p, MM);
    return {
      a: A.base,
      b: B.base,
      ca: nearest(A, w),
      cb: nearest(B, w),
      pa: qinv(A.q, sub(w, A.at)),
      pb: qinv(B.q, sub(w, B.at)),
      n: qinv(A.q, n),
      z: qinv(A.q, z),
      share: 1 / pts.length,
      slip: l.damped ? slip * 2 : slip,
      give,
      arm: clamp(0.4 * thin * MM, 0.002, 0.012),
      off: false,
      work: 0,
    };
  });
}

// --- after a blow ------------------------------------------------------------------------------------------------------------
export function fit(old, now, m, q) {
  // the turn and shift that bring the old points closest to the new ones
  let M = 0,
    a = [0, 0, 0],
    b = [0, 0, 0];
  for (let i = 0; i < m.length; i++) {
    M += m[i];
    a = mad(a, old[i], m[i]);
    b = mad(b, now[i], m[i]);
  }
  a = mul(a, 1 / M);
  b = mul(b, 1 / M);
  const A = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < m.length; i++) {
    const u = sub(now[i], b),
      v = sub(old[i], a);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) A[r * 3 + c] += m[i] * u[r] * v[c];
  }
  const s = Math.abs(A[0]) + Math.abs(A[4]) + Math.abs(A[8]);
  if (m.length > 2 && s > 1e-9)
    for (let it = 0; it < 24; it++) {
      const R = qmat(q);
      let w = [0, 0, 0],
        d = 0;
      for (let c = 0; c < 3; c++) {
        const r = [R[c], R[3 + c], R[6 + c]],
          k = [A[c], A[3 + c], A[6 + c]];
        w = add(w, cross(r, k));
        d += dot(r, k);
      }
      w = mul(w, 1 / (Math.abs(d) + 1e-9));
      const l = len(w);
      if (l < 1e-10) break;
      if (l > 0.5) w = mul(w, 0.5 / l);
      q = qnorm(qmul([w[0] / 2, w[1] / 2, w[2] / 2, 1], q));
    }
  return { q, pos: sub(b, qrot(q, a)) };
}
export function remass(e) {
  // weight, centre and inertia of a bent or torn piece
  if (!e.cells) return;
  let M = 0,
    C = [0, 0, 0];
  const g = e.base.g,
    ks = cellsOf(e),
    full = e.full,
    S = g.mode === 'sheet' ? (k) => Math.abs(e.p.mass / e.p.mat.density / (e.p.depth * MM)) * g.cells[k].share : () => 0.0016,
    t2 = (e.p.depth * MM) ** 2;
  for (const k of ks) {
    const m = full * g.cells[k].share;
    M += m;
    C = mad(C, e.cells.get(k).at, m);
  }
  C = mul(C, 1 / M);
  const J = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const k of ks) {
    const m = full * g.cells[k].share,
      d = sub(e.cells.get(k).at, C),
      dd = dot(d, d),
      own = (m * (S(k) + t2 * 0.5)) / 9;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) J[i * 3 + j] += m * ((i === j ? dd : 0) - d[i] * d[j]) + (i === j ? own : 0);
  }
  e.mass = M;
  e.c = C;
  e.J = J;
}
export function split(bot, base) {
  // pieces of a part that no longer hang together
  const g = base.g,
    out = [];
  if (!g.bonds.length) return out;
  const near = g.cells.map(() => []);
  g.bonds.forEach((b, k) => {
    if (!base.off[k]) {
      near[b.a].push(b.b);
      near[b.b].push(b.a);
    }
  });
  for (const e of new Set(base.owner)) {
    const ks = new Set(cellsOf(e)),
      seen = new Set(),
      comps = [];
    for (const k of ks)
      if (!seen.has(k)) {
        const c = [k];
        seen.add(k);
        for (let i = 0; i < c.length; i++)
          for (const j of near[c[i]])
            if (ks.has(j) && !seen.has(j)) {
              seen.add(j);
              c.push(j);
            }
        comps.push(c);
      }
    if (comps.length < 2) continue;
    const size = (c) => c.reduce((s, k) => s + g.cells[k].share, 0);
    const hub = (c) => (base.hub !== undefined && c.includes(base.hub) ? 1 : 0);
    comps.sort((a, b) => hub(b) - hub(a) || size(b) - size(a) || a[0] - b[0]); // what sits on the shaft stays the weapon
    const cells = new Map(cellsOf(e).map((k) => [k, cellAt(e, k)]));
    comps.forEach((c, n) => {
      const x = n === 0 ? e : { ...e, i: bot.parts.length, id: `${base.first.id}#${++base.pieces}`, wounds: [], max: 0, dmg: 0 };
      x.own = c.sort((a, b) => a - b);
      x.cells = new Map(x.own.map((k) => [k, cells.get(k)]));
      for (const k of x.own) base.owner[k] = x;
      if (n > 0) {
        bot.parts.push(x);
        bot.part[x.id] = x;
        x.body.parts.push(x);
        out.push(x);
      }
      pose(x);
      remass(x);
      x.body.stale = true;
      x.fresh = true;
    });
  }
  return out;
}
export function pose(e) {
  // the straight pose closest to a bent piece
  if (!e.cells) return;
  const ks = cellsOf(e),
    g = e.base.g;
  if (ks.length < 4) {
    const c = e.cells.get(ks[0]);
    e.q = c.q;
    e.at = sub(c.at, qrot(c.q, loc(g.cells[ks[0]])));
    return;
  }
  const f = fit(
    ks.map((k) => loc(g.cells[k])),
    ks.map((k) => e.cells.get(k).at),
    ks.map((k) => g.cells[k].share),
    e.q
  );
  e.q = f.q;
  e.at = f.pos;
  let top = 0;
  for (const k of ks) top = Math.max(top, len(sub(e.cells.get(k).at, add(e.at, qrot(e.q, loc(g.cells[k]))))));
  e.bend = Math.max(e.bend, top);
}

// --- the blow itself ------------------------------------------------------------------------------------------------------------
// s: { bots, part (struck piece), at, dir, and for a tooth: rotor, out, R, w, b, u, L; for a push: J, T }
export function blow(F, s) {
  const C = (pool ??= new Crash());
  C.clear();
  const t0 = F.t,
    meta = [],
    nodeOf = new Map(),
    key = (e, k) => e.i * 1024 + k,
    push = !s.rotor;
  const body = (e) => e.body,
    zero = [0, 0, 0],
    sets = [];
  for (const bot of s.bots) {
    const list = bot.parts.filter((e) => !e.gone),
      near = new Set(); // which pieces are worked out in detail
    if (s.part.body.bot === bot && list.includes(s.part)) {
      near.add(s.part);
      for (const l of bot.links)
        if (!l.broken)
          for (const j of l.joints)
            if (!j.off) {
              const a = j.a.owner[j.ca],
                b = j.b.owner[j.cb];
              if (a === s.part) near.add(b);
              if (b === s.part) near.add(a);
            }
    }
    for (const r of bot.rotors)
      if (!r.loose && (r === s.rotor || r.parts.includes(s.part.id)))
        for (const x of r.on) {
          const e = bot.part[x];
          if (!e.gone) near.add(e);
        }
    const spun = new Map(),
      blades = new Map();
    for (const r of bot.rotors) if (!r.loose && !bot.part[r.parts[0]].gone) for (const id of r.parts) spun.set(id, r);
    const made = new Map(),
      low = (at, q, e, r) => {
        const u = e.p;
        let best = [0, 0, 1e9];
        for (const z of [-u.depth / 2, u.depth / 2])
          for (const [x, y] of r ?? u.outline) {
            const d = qrot(q, [x * MM, y * MM, z * MM]);
            if (d[2] < best[2]) best = d;
          }
        if (best[2] > 1e8) best = [0, 0, 0];
        const over = at[2] + best[2];
        return over < 0 ? [best[0], best[1], -at[2]] : best;
      };
    const rim = (x, ax, r) => {
      const flat = Math.sqrt(Math.max(0, 1 - ax[2] * ax[2])),
        h = ((r.width * MM) / 2) * (ax[2] < 0 ? 1 : -1),
        c = flat > 1e-6 ? (r.rmax * ax[2]) / flat : 0,
        d = [ax[0] * (h + c), ax[1] * (h + c), ax[2] * h - r.rmax * flat];
      return x[2] + d[2] < 0 ? [d[0], d[1], -x[2]] : d;
    }; // the lowest point of a spinning disc or bar
    for (const e of list) {
      const b = body(e),
        g = e.base.g,
        r = spun.get(e.id);
      if (r) {
        if (made.has(r)) {
          const B = blades.get(r),
            own = (k) => B && B.e === e && B.node.has(k);
          if (!own(0)) nodeOf.set(key(e, 0), made.get(r));
          for (const k of cellsOf(e)) if (!own(k)) nodeOf.set(key(e, k), made.get(r));
          continue;
        }
        const x = F.toWorld(b, r.C),
          ax = qrot(b.q, r.axis),
          Jt = Math.max(0.55 * r.J, (r.mass * (r.width * MM) ** 2) / 12),
          J = [];
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) J.push((i === j ? Jt : 0) + (r.J - Jt) * ax[i] * ax[j]);
        const M = r.parts.reduce((q, id) => q + bot.part[id].mass, 0);
        const w = push ? zero : mad(b.w, ax, r.w),
          B =
            push || r === s.rotor || !r.parts.includes(s.part.id) || s.part.body !== b || cellsOf(s.part).length < 2
              ? null
              : blade(F, C, r, s, b, x, ax, w, Jt, M, nodeOf, key);
        if (B) {
          blades.set(r, B);
          J.length = 0;
          for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) J.push((i === j ? B.Jt : 0) + (B.Ja - B.Jt) * ax[i] * ax[j]);
        }
        const i = C.node(B ? B.M : M, minv(J), x, push ? zero : F.velAt(b, x), w, rim(x, ax, r), { bot, r, b, x, q: b.q }, J, true, {
          u: ax,
          Ja: B ? B.Ja : r.J,
          Jt: B ? B.Jt : Jt,
        });
        made.set(r, i);
        if (B) B.top = i;
        for (const k of cellsOf(e)) if (!(B && B.e === e && B.node.has(k))) nodeOf.set(key(e, k), i);
        nodeOf.set(key(e, 0), nodeOf.get(key(e, 0)) ?? i);
        continue;
      }
      if (near.has(e) && cellsOf(e).length > 1) {
        const sheet = g.mode === 'sheet',
          area = sheet ? e.p.mass / e.p.mat.density / (e.p.depth * MM) : 0,
          t = e.p.depth * MM;
        for (const k of cellsOf(e)) {
          const c = cellAt(e, k),
            at = F.toWorld(b, c.at),
            q = qmul(b.q, c.q),
            m = e.full * g.cells[k].share,
            a = Math.sqrt(area * g.cells[k].share),
            I = sheet ? m * (0.1 * a * a + (t * t) / 24) : (m * ((g.h * MM) ** 2 + 0.002)) / 12,
            h = a * 500;
          const J = [I, 0, 0, 0, I, 0, 0, 0, I];
          nodeOf.set(
            key(e, k),
            C.node(
              m,
              [1 / I, 0, 0, 0, 1 / I, 0, 0, 0, 1 / I],
              at,
              push ? zero : F.velAt(b, at),
              push ? zero : b.w,
              sheet
                ? low(at, q, e, [
                    [-h, -h],
                    [h, -h],
                    [h, h],
                    [-h, h],
                  ])
                : [0, 0, 0],
              { bot, e, k, b, x: at, q },
              J
            )
          );
        }
        const S = (g.sections ??= g.bonds.map((x) => section(e.p, x)));
        g.bonds.forEach((x, k) => {
          if (e.base.off[k] || e.base.owner[x.a] !== e || e.base.owner[x.b] !== e) return;
          const ca = cellAt(e, x.a),
            cb = cellAt(e, x.b),
            P = mul(
              add(
                add(ca.at, qrot(ca.q, sub([x.x * MM, x.y * MM, x.z * MM], loc(g.cells[x.a])))),
                add(cb.at, qrot(cb.q, sub([x.x * MM, x.y * MM, x.z * MM], loc(g.cells[x.b]))))
              ),
              0.5
            ),
            Q = qmul(b.q, ca.q),
            W = e.base.weak[k],
            o = S[k];
          C.bond(
            nodeOf.get(key(e, x.a)),
            nodeOf.get(key(e, x.b)),
            F.toWorld(b, P),
            qrot(Q, sheet ? [x.nx, x.ny, 0] : [0, 0, 1]),
            qrot(Q, sheet ? [0, 0, 1] : [0, 1, 0]),
            W === 1 ? o : { k: o.k, cap: o.cap.map((v) => v * W), work: o.work * W, hard: o.hard },
            { grid: e.base, k },
            e.base.work[k]
          );
        });
      } else {
        const Q = qmat(b.q),
          J = mm(mm(Q, e.J), mt(Q)),
          pad = e.mass * 4e-4;
        J[0] += pad;
        J[4] += pad;
        J[8] += pad;
        const at = F.toWorld(b, e.c),
          q = qmul(b.q, e.q),
          i = C.node(
            e.mass,
            minv(J),
            at,
            push ? zero : F.velAt(b, at),
            push ? zero : b.w,
            e.p.ghost ? [0, 0, 0] : low(add(at, qrot(b.q, sub(e.at, e.c))), q, e).map((v, k) => v + qrot(b.q, sub(e.at, e.c))[k]),
            { bot, e, k: -1, b, x: at, q },
            J,
            e.p.type === 'wheel'
          );
        if (e.p.type === 'wheel') C.tyre[i] = 1e6;
        if (C.x[i * 3 + 2] + C.low[i * 3 + 2] < 0) C.low[i * 3 + 2] = -C.x[i * 3 + 2];
        for (const k of cellsOf(e)) nodeOf.set(key(e, k), i);
      }
    }
    const node = (base, k) => nodeOf.get(key(base.owner[k], k)),
      W = (base, k, p) => {
        const e = base.owner[k],
          c = cellAt(e, k);
        return F.toWorld(e.body, add(c.at, qrot(c.q, sub(p, loc(base.g.cells[k])))));
      };
    for (const B of blades.values()) {
      const { e } = B,
        g = e.base.g,
        S = (g.sections ??= g.bonds.map((x) => section(e.p, x))),
        sheet = g.mode === 'sheet';
      g.bonds.forEach((x, k) => {
        // the metal of the struck weapon itself
        if (e.base.off[k] || e.base.owner[x.a] !== e || e.base.owner[x.b] !== e) return;
        const a = nodeOf.get(key(e, x.a)),
          c = nodeOf.get(key(e, x.b));
        if (a === undefined || c === undefined || a === c) return;
        const ca = cellAt(e, x.a),
          cb = cellAt(e, x.b),
          P = mul(
            add(
              add(ca.at, qrot(ca.q, sub([x.x * MM, x.y * MM, x.z * MM], loc(g.cells[x.a])))),
              add(cb.at, qrot(cb.q, sub([x.x * MM, x.y * MM, x.z * MM], loc(g.cells[x.b]))))
            ),
            0.5
          ),
          Q = qmul(qmul(e.body.q, B.turn), ca.q),
          W = e.base.weak[k],
          o = S[k];
        C.bond(
          a,
          c,
          B.world(P),
          qrot(Q, sheet ? [x.nx, x.ny, 0] : [0, 0, 1]),
          qrot(Q, sheet ? [0, 0, 1] : [0, 1, 0]),
          { k: o.k, cap: o.cap.map((v) => v * W), work: o.work * W, hard: o.hard, fixed: true },
          { grid: e.base, k },
          e.base.work[k]
        );
      });
    }
    const fixed = (l) => bot.rotors.some((r) => blades.has(r) && r.parts.includes(l.a) && r.parts.includes(l.b)),
      wb = (l, p) => {
        for (const B of blades.values())
          if (B.r.parts.includes(l.a) && B.r.parts.includes(l.b)) return qrot(B.r.body.q, qrot(B.turn, qinv(B.r.body.q, p)));
        return p;
      };
    for (const l of bot.links)
      if (!l.broken)
        for (const j of l.joints) {
          if (j.off) continue;
          const a = node(j.a, j.ca),
            c = node(j.b, j.cb);
          if (a === undefined || c === undefined || a === c) continue;
          const cap = l.capacity * j.share,
            h = j.arm,
            ea = j.a.owner[j.ca],
            Q = qmul(ea.body.q, cellAt(ea, j.ca).q),
            k = cap / j.give;
          const own = fixed(l),
            P = mul(add(W(j.a, j.ca, j.pa), W(j.b, j.cb, j.pb)), 0.5);
          C.bond(
            a,
            c,
            own ? [...blades.values()].find((B) => B.r.parts.includes(l.a)).world(F.toLocal(ea.body, P)) : P,
            wb(l, qrot(Q, j.n)),
            wb(l, qrot(Q, j.z)),
            {
              fixed: own,
              k: [k, k, k, k * h * h, k * h * h, k * h * h],
              cap: [cap, cap, cap, cap * h * 2, cap * h * 2, cap * h * 2],
              work: cap * j.slip,
            },
            { l, j },
            j.work,
            true
          );
        }
    for (const w of bot.wheels)
      if (!w.broken) {
        const e = bot.part[w.part],
          a = node(w.base, w.cell),
          c = nodeOf.get(key(e, 0));
        if (a === undefined || c === undefined) continue;
        const k = w.axle / 0.0012,
          ax = qrot(e.body.q, w.axis),
          z = norm(cross(ax, Math.abs(ax[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
        C.bond(
          a,
          c,
          F.toWorld(e.body, e.c),
          ax,
          z,
          { k: [k, k, k, 0, k * 9e-4, k * 9e-4], cap: [w.axle, w.axle, w.axle, 0, w.axle * 0.035, w.axle * 0.035], work: w.axle * 0.008 },
          { w },
          w.work ?? 0
        );
      }
    for (const r of bot.rotors)
      if (!r.loose && made.has(r)) {
        const on = r.on.filter((x) => !r.lost?.includes(x));
        r.seat ??= {};
        for (const x of on) {
          const base = bot.part[x].base,
            cell = (r.seat[x] ??= nearest(bot.part[x], r.C)),
            a = node(base, cell);
          if (a === undefined) continue;
          const e = base.owner[cell],
            at = cellAt(e, cell).at,
            P = mad(r.C, r.axis, dot(sub(at, r.C), r.axis)),
            cap = (r.shaft.load / on.length) * 1.25,
            k = cap / 0.0006,
            ax = qrot(r.body.q, r.axis),
            z = qrot(r.body.q, r.ref),
            arm = on.length > 1 ? 0.02 : 0.09;
          C.bond(
            a,
            made.get(r),
            F.toWorld(e.body, P),
            ax,
            z,
            { k: [k, k, k, 0, k * arm * arm, k * arm * arm], cap: [cap, cap, cap, 0, cap * arm, cap * arm], work: cap * 0.01 },
            { r, x },
            (r.wear ??= {})[x] ?? 0
          );
        }
      }
    for (const h of bot.hinges)
      if (!h.broken) {
        const A = bot.part[h.a],
          B = bot.part[h.b],
          P = F.toWorld(A.body, h.Ha),
          a = nodeOf.get(key(A, (h.ca = nearest(A, h.Ha)))),
          c = nodeOf.get(key(B, (h.cb = nearest(B, h.Hb))));
        if (a === undefined || c === undefined) continue;
        const k = h.capacity / 0.0006,
          ax = qrot(A.body.q, h.axis),
          z = norm(cross(ax, Math.abs(ax[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
        C.bond(
          a,
          c,
          P,
          ax,
          z,
          {
            k: [k, k, k, 0, k * 0.0025, k * 0.0025],
            cap: [h.capacity, h.capacity, h.capacity, 0, h.capacity * 0.05, h.capacity * 0.05],
            work: h.capacity * 0.006,
          },
          { h },
          h.work ?? 0
        );
      }
    for (const r of bot.rams)
      if (!r.broken) {
        const p = bot.part[r.part],
          A = r.baseA.owner[r.cellA],
          B = r.baseB.owner[r.cellB],
          a = nodeOf.get(key(p, 0)),
          c = node(r.baseA, r.cellA),
          d = node(r.baseB, r.cellB);
        if (a === undefined || c === undefined || d === undefined) continue;
        const PA = F.toWorld(A.body, r.A),
          PB = F.toWorld(B.body, r.B),
          n = norm(sub(PB, PA)),
          z = norm(cross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])),
          cap = r.force * 6,
          k = cap / 0.001;
        C.bond(
          c,
          a,
          PA,
          n,
          z,
          { k: [k, k, k, k * 1e-4, k * 1e-4, k * 1e-4], cap: [cap, cap, cap, cap * 0.02, cap * 0.02, cap * 0.02], work: cap * 0.01 },
          { ram: r },
          0
        );
        const f = r.force * 2.5;
        C.bond(c, d, PB, n, z, { k: [f / 0.002, 0, 0, 0, 0, 0], cap: [f, 0, 0, 0, 0, 0], work: 1e12 }, { strut: r }, 0);
      }
    sets.push({ bot, list, made, blades });
  }
  // run
  const st = s.part.base,
    targets = cellsOf(s.part)
      .map((k) => nodeOf.get(key(s.part, k)))
      .filter((v, i, a) => v !== undefined && a.indexOf(v) === i);
  if (!targets.length) return null;
  let first = targets[0],
    best = 1e9;
  for (const i of targets) {
    const d = sub([C.x[i * 3], C.x[i * 3 + 1], C.x[i * 3 + 2]], s.at),
      l = dot(d, d);
    if (l < best) {
      best = l;
      first = i;
    }
  }
  const c0 = [C.x[first * 3], C.x[first * 3 + 1], C.x[first * 3 + 2]],
    rot = push ? null : sets.find((x) => x.bot === s.rotor.body.bot).made.get(s.rotor);
  if (rot === undefined) return null;
  const res = C.run(
    push
      ? { load: first, at: s.at, c: c0, dir: s.dir, J: s.J, T: s.T }
      : { r: rot, first, targets, at: s.at, dir: s.dir, out: s.out, R: s.R, w: s.w, b: s.b, u: s.u, L: s.L, H: s.H, R2: s.R2 },
    { floor: !push, max: push ? 0.006 : 0.007 }
  );
  res.nodes = C.n;
  res.bonds = C.m;
  res.broke = [];
  res.torn = [];
  res.by = new Map();
  if (F.opts.probe) F.opts.probe(C, meta, res, s);
  // what gave way
  const hurt = new Set();
  for (let i = 0; i < C.m; i++) {
    const f = C.ref[i],
      off = !C.on[i],
      W = C.work[i],
      k = Math.sqrt(C.peak[i]),
      own = C.who[C.a[i]].bot;
    res.by.set(own, (res.by.get(own) ?? 0) + C.gain[i]);
    if (f.grid) {
      f.grid.work[f.k] = W;
      if (off) {
        f.grid.off[f.k] = 1;
        hurt.add(f.grid);
      }
    } else if (f.l) {
      f.j.work = W;
      if (k > (f.l.peak ?? 0)) f.l.peak = k;
      if (off) f.j.off = true;
      if (off && f.l.joints.every((j) => j.off)) {
        f.l.broken = true;
        res.broke.push({ bot: C.who[C.a[i]].bot, l: f.l });
      }
    } else if (f.w) {
      f.w.work = W;
      if (off) {
        f.w.broken = true;
        f.w.w = 0;
        res.broke.push({ bot: C.who[C.a[i]].bot, w: f.w });
      }
    } else if (f.h) {
      f.h.work = W;
      if (off) {
        f.h.broken = true;
        res.broke.push({ bot: C.who[C.a[i]].bot, h: f.h });
      }
    } else if (f.ram) {
      if (off) {
        f.ram.broken = true;
        res.broke.push({ bot: C.who[C.a[i]].bot, ram: f.ram });
      }
    } else if (f.r) {
      f.r.wear[f.x] = W;
      const b = W / C.lim[i];
      if (b > 0.02) f.r.bent = Math.max(f.r.bent, 1.4 * b);
      f.r.peakLoad = Math.max(f.r.peakLoad ?? 0, k);
      if (off) {
        (f.r.lost ??= []).push(f.x);
        res.broke.push({ bot: C.who[C.a[i]].bot, r: f.r, x: f.x });
      }
    }
  }
  // back into the machine
  for (const { bot, list, made, blades } of sets) {
    const mine = [];
    for (let i = 0; i < C.n; i++) if (C.who[i].bot === bot) mine.push(i);
    const now = (i) => [C.x[i * 3], C.x[i * 3 + 1], C.x[i * 3 + 2]],
      vel = (i) => [C.v[i * 3], C.v[i * 3 + 1], C.v[i * 3 + 2]],
      spin = (i) => [C.w[i * 3], C.w[i * 3 + 1], C.w[i * 3 + 2]],
      turn = (i) => matq([...C.R.subarray(i * 9, i * 9 + 9)]);
    // world pose of every cell after the blow, kept in the old body's frame until the bodies are sorted out
    const news = new Map();
    for (const i of mine) {
      const o = C.who[i];
      if (o.r) {
        const ax0 = qrot(o.b.q, o.r.axis),
          ax1 = [0, 1, 2].map((r) => C.R[i * 9 + r * 3] * ax0[0] + C.R[i * 9 + r * 3 + 1] * ax0[1] + C.R[i * 9 + r * 3 + 2] * ax0[2]),
          h = cross(ax0, ax1),
          q = qnorm([h[0], h[1], h[2], 1 + dot(ax0, ax1)]);
        for (const id of o.r.parts) news.set(bot.part[id], { x0: o.x, x1: now(i), t: q });
        o.r.spun = C.tops[C.top[i]].s;
      } else if (o.k < 0) news.set(o.e, { x0: o.x, x1: now(i), t: turn(i) });
    }
    const wp = new Map(); // piece -> Map(cell -> world pose)
    for (const i of mine) {
      const o = C.who[i];
      if (o.r || o.k < 0) continue;
      let m = wp.get(o.e);
      if (!m) wp.set(o.e, (m = new Map()));
      m.set(o.k, { at: now(i), q: qnorm(qmul(turn(i), o.q)) });
    }
    const still = new Map();
    for (const B of blades.values()) {
      const m = new Map(),
        real = new Map();
      for (const k of cellsOf(B.e)) {
        const i = B.node.get(k);
        m.set(k, i === undefined ? B.rest(C, news.get(B.e), k) : B.stop(C, now(i), turn(i), C.who[i].q));
        real.set(k, i === undefined ? m.get(k) : { at: now(i), q: qnorm(qmul(turn(i), C.who[i].q)) });
        if (i !== undefined) still.set(i, { B, k, at: m.get(k).at });
      }
      wp.set(B.e, m);
      B.real = real;
    } // the bent weapon as it would lie if it did not turn
    const carry = (e, c) => {
      const n = news.get(e),
        a = F.toWorld(e.body, c.at),
        q = qmul(e.body.q, c.q);
      return { at: add(n.x1, qrot(n.t, sub(a, n.x0))), q: qnorm(qmul(n.t, q)) };
    };
    const bodies = [...new Set(list.map((e) => e.body))],
      total = list.reduce((x, e) => x + e.mass, 0);
    // torn sheets first: the pieces take their cells along
    for (const base of hurt)
      if (base.first && list.some((e) => e.base === base)) {
        const all = new Map();
        for (const e of new Set(base.owner)) if (wp.has(e)) for (const [k, v] of wp.get(e)) all.set(k, v);
        const made2 = split(bot, base);
        for (const e of new Set(base.owner)) {
          const m = new Map();
          for (const k of cellsOf(e)) if (all.has(k)) m.set(k, all.get(k));
          if (m.size) wp.set(e, m);
        }
        for (const e of made2) {
          const B = [...blades.values()].find((x) => x.e.base === base);
          if (B) for (const k of cellsOf(e)) if (B.real.has(k)) wp.get(e).set(k, B.real.get(k));
          res.torn.push({ bot, e });
        }
      }
    for (const B of blades.values()) B.after(C, now, vel, spin, wp.get(B.e)); // its new speed, reach, balance and teeth
    const held = (i) => {
        const x = still.get(i);
        return x && x.B.e.base.owner[x.k] === x.B.e ? x : null;
      },
      slow = (i, x) => {
        const { ax, x1, s } = x.B,
          w = s - dot(x.B.b.w, ax);
        return { v: sub(vel(i), mul(cross(ax, sub(now(i), x1)), w)), w: mad(spin(i), ax, -w) };
      };
    const why = push ? null : s;
    for (const b of bodies) {
      const comps = [],
        seen = new Set();
      for (const p of b.parts)
        if (!seen.has(p.i)) {
          const c = F.component(bot, p.i).filter((i) => bot.parts[i].body === b);
          c.forEach((i) => seen.add(i));
          comps.push(c);
        }
      const plans = comps.map((c) => {
        const old = [],
          nw = [],
          ms = [];
        let M = 0,
          X = [0, 0, 0],
          P = [0, 0, 0];
        const inC = new Set(c),
          ids = mine.filter((i) => {
            const o = C.who[i];
            if (o.r) return inC.has(bot.part[o.r.parts[0]].i);
            if (o.k >= 0) return inC.has(o.e.base.owner[o.k].i);
            return inC.has(o.e.i);
          });
        for (const i of ids) {
          const m = C.mass[i],
            h = held(i);
          old.push(F.toLocal(b, C.who[i].x));
          nw.push(h ? h.at : now(i));
          ms.push(m);
          M += m;
          X = mad(X, now(i), m);
          P = mad(P, h ? slow(i, h).v : vel(i), m);
        }
        X = mul(X, 1 / M);
        const V = mul(P, 1 / M);
        let L = [0, 0, 0],
          I = [0, 0, 0, 0, 0, 0, 0, 0, 0];
        for (const i of ids) {
          const d = sub(now(i), X),
            m = C.mass[i],
            dd = dot(d, d),
            J = [...C.J.subarray(i * 9, i * 9 + 9)];
          let w = spin(i),
            v = vel(i);
          const h = held(i);
          if (h) ({ v, w } = slow(i, h));
          const o = C.who[i];
          if (o.r) {
            const ax = C.tops[C.top[i]].u;
            w = mad(w, ax, dot(b.w, ax) - dot(w, ax));
          }
          L = add(L, add(mul(cross(d, sub(v, V)), m), mv(J, w)));
          for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) I[r * 3 + q] += J[r * 3 + q] + m * ((r === q ? dd : 0) - d[r] * d[q]);
        }
        const f = fit(old, nw, ms, b.q),
          w = mv(minv(I), L),
          T = push ? 0 : Math.max(0, res.time - res.contact),
          l = len(w),
          q1 = l * T > 1e-9 ? qnorm(qmul(turned(w, -T), f.q)) : f.q,
          X1 = mad(X, V, -T);
        return { c, ids, ...f, v: V, w, X, M, q1, pos1: sub(X1, qrot(q1, qinv(f.q, sub(X, f.pos)))) }; // the fight goes on from the moment the tooth lets go
      });
      const main = plans.reduce((x, y) => (y.M > x.M ? y : x));
      for (const p of plans) {
        // new shape in the frame of its body; tiny changes are springy and go back
        let moved = false;
        const set = [];
        for (const i of p.c) {
          const e = bot.parts[i],
            m = wp.get(e);
          if (m) {
            const cells = new Map();
            let big = 0;
            for (const [k, v] of m) {
              const at = qinv(p.q, sub(v.at, p.pos)),
                q = qnorm(qmul(qconj(p.q), v.q)),
                o = e.fresh ? null : cellAt(e, k),
                dq = o ? Math.abs(dot3(o.q, q)) : 1;
              cells.set(k, { at, q });
              if (o) big = Math.max(big, len(sub(at, o.at)), 0.03 * Math.sqrt(Math.max(0, 1 - dq * dq)) * 2);
            }
            set.push({ e, cells, big });
            if (big > 6e-4 || e.fresh) moved = true;
          } else {
            const n = news.get(e);
            if (!n) continue;
            const v = carry(e, { at: e.at, q: e.q }),
              at = qinv(p.q, sub(v.at, p.pos)),
              q = qnorm(qmul(qconj(p.q), v.q)),
              c1 = qinv(p.q, sub(carry(e, { at: e.c, q: e.q }).at, p.pos)),
              big = Math.max(len(sub(c1, e.c)), 0.05 * Math.sqrt(Math.max(0, 1 - dot3(e.q, q) ** 2)) * 2);
            set.push({ e, at, q, big });
            if (big > 6e-4) moved = true;
          }
        }
        p.moved = moved;
        p.set = set;
        if (!moved) continue;
        for (const x of set) {
          const e = x.e;
          if (x.cells) {
            e.cells = x.cells;
            if (!e.own) e.own = cellsOf(e);
            pose(e);
            remass(e);
          } else {
            const dq = qnorm(qmul(x.q, qconj(e.q))),
              go = (at) => add(x.at, qrot(dq, sub(at, e.at)));
            if (e.cells)
              for (const c of e.cells.values()) {
                c.at = go(c.at);
                c.q = qnorm(qmul(dq, c.q));
              }
            e.c = go(e.c);
            const D = qmat(dq);
            e.J = mm(mm(D, e.J), mt(D));
            e.at = x.at;
            e.q = x.q;
          }
          e.fresh = false;
          F.shaped(bot, e);
        }
      }
      const keep = { v: b.v, w: b.w, x: b.x, pos: b.pos, q: b.q, debris: b.debris },
        whole = plans.length === 1 && !plans[0].moved && !b.stale;
      const speed = (p) => {
        if (!push) return [p.v, p.w];
        const x = add(keep.v, cross(keep.w, sub(p.X, keep.x)));
        return p === main ? [keep.v, keep.w] : [add(x, sub(p.v, main.v)), add(keep.w, sub(p.w, main.w))];
      };
      if (whole) {
        const p = plans[0],
          [v, w] = speed(p);
        if (!push) F.move(b, p.pos1, p.q1);
        b.v = v;
        b.w = w;
        b.dirty = true;
      } else {
        F.drop(b);
        for (const p of plans) {
          const [v, w] = speed(p),
            nb = F.body(bot, p.c, push ? keep.pos : p.pos1, push ? keep.q : p.q1, v, w);
          nb.v = v;
          nb.w = w;
          nb.v0 = v;
          nb.w0 = w;
          nb.dirty = true;
          F.flush(nb);
          if (keep.debris) F.setDebris(nb);
          F.splits.push({ frame: F.frames.length, body: nb.id, side: bot.side, parts: p.c });
        }
      }
    }
    for (const [r, i] of made) {
      if (!push) {
        const b = bot.part[r.parts[0]].body;
        r.w = r.spun - dot(b.w, qrot(b.q, r.axis));
      }
    }
    F.refit(bot, new Set([...made.keys()].filter(() => true)));
  }
  return res;
}
// A weapon that is struck itself: its metal is worked out cell by cell round the shaft, so a bar bends and a disc loses its rim instead of lifting the whole machine like a rigid lever.
function blade(F, C, r, s, b, x0, ax0, w, Jt, M, nodeOf, key) {
  const e = s.part,
    g = e.base.g,
    ks = cellsOf(e),
    rel = (k) => sub(cellAt(e, k).at, r.C),
    far = (v) => {
      const z = dot(v, r.axis);
      return len(mad(v, r.axis, -z));
    },
    bore = Math.max(0.045, r.shaft.d * 0.0005 + 0.025);
  let hub = e.base.hub,
    best = 1e9;
  if (hub === undefined || !ks.includes(hub))
    for (const k of ks) {
      const d = far(rel(k));
      if (d < best) {
        best = d;
        hub = k;
      }
    }
  e.base.hub = hub;
  const out = ks.filter((k) => k !== hub && far(rel(k)) > bore);
  if (!out.length) return null;
  // the weapon as it stands when it is hit: turned to where the tooth meets it
  const at = qinv(b.q, sub(s.at, F.toWorld(b, r.C))),
    az = (v) => atan2(dot(v, r.ref2), dot(v, r.ref)),
    A = az(at),
    R = far(at);
  let a = r.angle,
    near = 1e9;
  for (const k of out) near = Math.min(near, len(sub(qrot(qaxis(r.axis, a), rel(k)), at)));
  if (near > 0.035) {
    let d = 9;
    const reach = Math.min(R, Math.max(...out.map((k) => far(rel(k))))) - 0.04;
    for (const k of out)
      if (far(rel(k)) >= reach) {
        let v = A - az(rel(k)) - r.angle;
        v -= 2 * PI * Math.floor(v / (2 * PI) + 0.5);
        if (Math.abs(v) < Math.abs(d)) d = v;
      }
    if (d < 9) a += d;
  }
  const turn = qaxis(r.axis, a),
    world = (p) => F.toWorld(b, add(r.C, qrot(turn, sub(p, r.C)))),
    node = new Map(),
    sheet = g.mode === 'sheet',
    area = sheet ? e.p.mass / e.p.mat.density / (e.p.depth * MM) : 0,
    t = e.p.depth * MM;
  let Ja = r.J,
    Jc = Jt,
    Mc = M;
  for (const k of out) {
    const c = cellAt(e, k),
      p = world(c.at),
      q = qmul(qmul(b.q, turn), c.q),
      m = e.full * g.cells[k].share,
      a2 = area * g.cells[k].share,
      I = sheet ? m * (0.1 * a2 + (t * t) / 24) : (m * ((g.h * MM) ** 2 + 0.002)) / 12,
      d = sub(p, x0),
      z = dot(d, ax0),
      rr = dot(d, d) - z * z;
    Mc -= m;
    Ja -= m * rr + I;
    Jc -= m * (rr / 2 + z * z) + I;
    const i = C.node(
      m,
      [1 / I, 0, 0, 0, 1 / I, 0, 0, 0, 1 / I],
      p,
      add(F.velAt(b, p), cross(mul(ax0, r.w), d)),
      w,
      [0, 0, 0],
      { bot: b.bot, e, k, b, x: F.toWorld(b, c.at), q, I },
      [I, 0, 0, 0, I, 0, 0, 0, I]
    );
    node.set(k, i);
    nodeOf.set(key(e, k), i);
  }
  const B = {
    r,
    e,
    b,
    node,
    turn,
    world,
    top: -1,
    M: Math.max(Mc, 0.1 * M),
    Ja: Math.max(Ja, 0.1 * r.J),
    Jt: Math.max(Jc, 0.1 * Jt),
    ax: ax0,
    x1: x0,
    s: 0,
  };
  const home = (C1) => {
      const q = B.top * 9,
        u = matq([...C1.R.subarray(q, q + 9)]);
      return qconj(u);
    },
    back = qaxis(ax0, -a);
  B.lean = (C1) => {
    const u = C1.tops[C1.top[B.top]].u,
      h = cross(ax0, u);
    return qnorm([h[0], h[1], h[2], 1 + dot(ax0, u)]);
  };
  B.stop = (C1, p, dq, q) => {
    const n = qmul(B.lean(C1), qmul(back, home(C1))),
      j = B.top * 3,
      x1 = [C1.x[j], C1.x[j + 1], C1.x[j + 2]];
    return { at: add(x1, qrot(n, sub(p, x1))), q: qnorm(qmul(n, qmul(dq, q))) };
  };
  B.rest = (C1, n, k) => {
    const c = cellAt(e, k);
    return { at: add(n.x1, qrot(n.t, sub(F.toWorld(b, c.at), n.x0))), q: qnorm(qmul(n.t, qmul(b.q, c.q))) };
  };
  B.after = (C1, now, vel, spin, cells) => {
    const o = C1.tops[C1.top[B.top]],
      u = (B.ax = o.u.slice()),
      x1 = (B.x1 = now(B.top));
    let L = B.Ja * o.s,
      J = B.Ja,
      m0 = B.M,
      off = [0, 0, 0];
    for (const [k, i] of node) {
      if (e.base.owner[k] !== e) continue;
      const m = C1.mass[i],
        I = C1.who[i].I,
        d = sub(now(i), x1),
        z = dot(d, u),
        rr = dot(d, d) - z * z;
      L += m * dot(u, cross(d, sub(vel(i), vel(B.top)))) + I * dot(spin(i), u);
      J += m * rr + I;
      m0 += m;
      off = mad(off, mad(d, u, -z), m);
    }
    B.s = L / J;
    r.spun = B.s;
    r.J = J;
    r.mass = m0;
    let bend = 0,
      reach = 0,
      prof = [];
    for (const [k, c] of cells) {
      if (e.base.owner[k] !== e) continue;
      const first = add(x1, qrot(B.lean(C1), sub(F.toWorld(b, cellAt(e, k).at), x0)));
      bend = Math.max(bend, len(sub(c.at, first)));
      const rim = sheet ? g.rim(k) : e.p.outline,
        h = sheet ? e.p.depth / 2 : g.h / 2,
        g0 = g.cells[k];
      for (const [X, Y] of rim)
        for (const Z of [-h, h]) {
          const v = sub(add(c.at, qrot(c.q, [(X - g0.x) * MM, (Y - g0.y) * MM, Z * MM])), x1),
            z = dot(v, u),
            rad = len(mad(v, u, -z));
          prof.push([rad * 1000, z * 1000]);
          reach = Math.max(reach, rad);
        }
    }
    for (const id of r.parts)
      if (id !== e.id)
        for (const c of b.bot.part[id].p.corners) {
          const v = sub(c, r.at),
            z = dot(v, r.axis0),
            rad = len(mad(v, r.axis0, -z));
          prof.push([rad, z]);
          reach = Math.max(reach, rad / 1000);
        }
    if (bend < 6e-4 && !e.own) return;
    const zs = prof.map((v) => v[1]);
    r.profile = G.hull2(
      prof.concat([
        [0, Math.min(...zs)],
        [0, Math.max(...zs)],
      ])
    );
    r.rmax = Math.min(reach, (r.rmax0 ??= r.rmax));
    r.bend = (r.bend ?? 0) + bend;
    r.bent = Math.max(r.bent, Math.min(1.4, (60 * len(off)) / m0 + 3 * r.bend)); // out of balance it shakes and loses speed
    const seat = (t) => {
      const p = add(mul(r.at, MM), mul(add(mul(r.ref0, cosOf(t.angle)), mul(r.ref20, sinOf(t.angle))), (r.rmax0 ?? r.rmax) * 0.95));
      let n = 0,
        d = 1e9;
      g.cells.forEach((c, k) => {
        const v = sub(add(mul(e.p.at, MM), qrot(e.p.q, loc(c))), p),
          l = dot(v, v);
        if (l < d) {
          d = l;
          n = k;
        }
      });
      return n;
    };
    if (r.toothPart === e.id) r.teeth = r.teeth.filter((t) => e.base.owner[(t.cell ??= seat(t))] === e);
  };
  return B;
}
const turned = (w, t) => qnorm([(w[0] * t) / 2, (w[1] * t) / 2, (w[2] * t) / 2, 1]);
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
