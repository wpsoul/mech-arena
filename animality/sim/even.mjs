// How evenly a robot goes: it walks, runs in a bend, walks in a bend and turns on the spot, and swings its tail as it does so. And a search for a stance in which it goes more evenly.
import { body } from './design.mjs';
import { Tree } from './tree.mjs';
import { World, DT } from './world.mjs';
import { Mover, seat } from './walk.mjs';
const DEG = 180 / Math.PI,
  mean = (a) => a.reduce((x, y) => x + y, 0) / a.length,
  spread = (a) => {
    const m = mean(a);
    return Math.sqrt(mean(a.map((x) => (x - m) ** 2)));
  };
const WAY = [
  ['walk', 2.6, 1, 0, 4],
  ['run', 2.4, 9, 0.9, 7],
  ['bend', 2.6, 0.9, 0.8, 4],
  ['turn', 1.8, 0, 2.4, 0],
]; // name, seconds, speed, turn, how fast the tail swings
export function gait(f, yaw = 0, k = 1) {
  // { walk: { speed, spin, sway, peak, nose, uneven, belly }, ... }, angles in degrees
  const w = new World({ half: 60, chamfer: 3 }),
    b = body(f),
    t = new Tree(b.links),
    bot = { tree: t, body: b, team: 0, at: new Map(b.links.map((l, i) => [l.uid, i])) };
  w.add(t, 0);
  t.p.set([0, 0, b.stand]);
  t.o.set([0, 0, Math.sin(yaw / 2), Math.cos(yaw / 2)]);
  const m = (bot.move = new Mover(bot));
  for (const l of m.legs) {
    const q = m.ik(l, [l.home[0], l.home[1], -b.stand + 0.012]);
    l.J.forEach((i, n) => {
      t.q[i] = t.want[i] = Math.max(t.lo[i], Math.min(t.hi[i], q[n]));
    });
  }
  t.kin();
  t.speeds();
  m.reset();
  const run = (s, on) => {
      const n = Math.round(s / DT);
      for (let e = 0; e < n; e++) {
        if (e % 2 === 0) m.run(2 * DT);
        w.step();
        on?.(e);
      }
    },
    tail = m.chains.tail ?? [],
    top = Math.min(f.speed ?? 3, 2.4),
    spin = f.turn ?? 3,
    out = {};
  run(0.8);
  for (const [name, s, x, turn, q] of WAY) {
    Object.assign(m.cmd, { x: Math.min(top, x) * k, y: 0, turn: Math.min(spin, turn) * k });
    const P = [],
      R = [],
      V = [];
    let time = 0,
      belly = 0,
      old = [...t.p],
      h0 = m.heading(),
      turned = 0;
    run(s, (e) => {
      time += DT;
      if (e % 8 === 0 && q) tail.forEach((u, i) => m.set(u, 0.35 * Math.sin(time * q - 0.6 * i), 8));
      if (e % 4) return;
      const h = m.heading();
      let d = h - h0;
      if (d > 3) d -= 2 * Math.PI;
      if (d < -3) d += 2 * Math.PI;
      turned += d;
      h0 = h;
      if (time > 0.5) {
        P.push(Math.asin(Math.max(-1, Math.min(1, t.R[2]))) * DEG);
        R.push(Math.atan2(t.R[5], t.R[8]) * DEG);
        V.push(Math.hypot(t.p[0] - old[0], t.p[1] - old[1]) / (4 * DT));
        const H = t.hit;
        if (Math.hypot(H[3], H[4], H[5]) > 1e-3) belly++;
      }
      old = [...t.p];
    });
    out[name] = {
      speed: mean(V),
      spin: Math.abs(turned / s),
      sway: spread(P) + spread(R),
      nose: mean(P),
      peak: Math.max(...P.map(Math.abs), ...R.map(Math.abs)),
      uneven: x ? spread(V) / Math.max(0.1, mean(V)) : 0,
      belly: belly / V.length,
    };
    if (!Number.isFinite(out[name].sway)) throw new Error('flew apart');
  }
  return out;
}
export const DRILL = (f) => {
  const top = f.speed ?? 3,
    turn = f.turn ?? 3;
  return [
    ['stands', 1.5, {}],
    [`walks at ${Math.min(1, top)}`, 2, { x: Math.min(1, top) }],
    [`runs at ${top}`, 2.5, { x: top }],
    ['stops', 1, {}],
    ['sideways', 2, { y: Math.min(top, 2) }],
    ['turns', 1.5, { turn: Math.min(2.5, turn) }],
    ['stops', 1, {}],
  ];
}; // what `walk` shows
export function stays(f) {
  // does it keep on its feet through all of it
  const w = new World({ half: 60, chamfer: 3 }),
    b = body(f),
    t = new Tree(b.links),
    bot = { tree: t, body: b, team: 0, at: new Map(b.links.map((l, i) => [l.uid, i])) };
  w.add(t, 0);
  const m = (bot.move = new Mover(bot));
  seat(bot);
  for (const [, s, c] of DRILL(f)) {
    Object.assign(m.cmd, { x: 0, y: 0, turn: 0 }, c);
    for (let e = 0; e < s / DT; e++) {
      if (e % 2 === 0) m.run(2 * DT);
      w.step();
      if (!(t.R[8] > 0.5)) return false;
    }
  }
  return true;
}
export const both = (f) => {
  const L = [gait(f), gait(f, 0.7, 0.97), gait(f, 2, 1.03)],
    o = {};
  for (const n of Object.keys(L[0])) {
    o[n] = {};
    for (const k of Object.keys(L[0][n])) o[n][k] = k === 'peak' ? Math.max(...L.map((r) => r[n][k])) : mean(L.map((r) => r[n][k]));
  }
  return o;
}; // a stumble may come or not: three times, each a little different
export const worth = (r) =>
  Object.entries(r).reduce(
    (a, [n, x]) =>
      a +
      x.sway +
      0.3 * x.peak +
      0.35 * Math.abs(x.nose) +
      8 * x.uneven +
      20 * x.belly +
      (n === 'run' ? 6 * Math.max(0, 1.9 - x.speed) : n === 'turn' ? 4 * Math.max(0, 1.8 - x.spin) : 0),
    0
  ); // small is good
export const rough = (r) =>
  Object.values(r).reduce((a, x) => a + x.sway + 0.3 * x.peak + 0.35 * Math.abs(x.nose) + 8 * x.uneven + 20 * x.belly, 0); // the same without a word about speed: an animal may be slow
export const stumbles = (r) => rough(r) > 45; // robots that people see stumbling have 70 and more
export function stance(f, o) {
  const n = structuredClone(f),
    N = n.legs.length;
  n.legs.forEach((l, i) => {
    l.home = [+(l.home[0] + o.dx + o.long * (1 - (2 * i) / Math.max(1, N - 1))).toFixed(3), +Math.max(0.05, l.home[1] + o.wide).toFixed(3)];
    if (l.kind !== 'under') l.sweep = Math.round(Math.max(20, Math.min(75, (l.sweep ?? 45) + o.sweep)));
  });
  n.stand = +Math.max(0.08, Math.min(1.4, n.stand * o.stand)).toFixed(3);
  if (n.low) n.low = +Math.max(0.05, Math.min(n.low, n.stand * 0.8)).toFixed(3);
  n.speed = +Math.max(Math.min(0.5, n.speed ?? 3), Math.min(6, (n.speed ?? 3) + o.speed)).toFixed(2);
  n.turn = +Math.max(Math.min(0.8, n.turn ?? 3), Math.min(6, (n.turn ?? 3) + o.turn)).toFixed(2);
  return n;
}
export function steadier(f, seconds = 40) {
  // random stances first, then small steps from the best ones
  let s = 7;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647,
    R = (a, b) => a + (b - a) * rnd(),
    zero = { stand: 1, long: 0, wide: 0, dx: 0, sweep: 0, speed: 0, turn: 0 },
    all = [],
    test = (o) => {
      try {
        all.push([worth(gait(stance(f, o))), o]);
      } catch {
        /* flew apart */
      }
    },
    t0 = Date.now(),
    past = () => (Date.now() - t0) / 1000 / seconds;
  test(zero);
  while (past() < 0.4)
    test({
      stand: R(0.68, 1.08),
      long: R(-0.08, 0.16),
      wide: R(-0.14, 0.16),
      dx: R(-0.05, 0.05),
      sweep: R(0, 32),
      speed: R(-0.8, 0.1),
      turn: R(-1.4, 0.1),
    });
  while (past() < 0.85) {
    all.sort((a, b) => a[0] - b[0]);
    const o = all[Math.floor(rnd() * Math.min(5, all.length))][1],
      j = (k, d) => o[k] + (rnd() - 0.5) * d;
    test({
      stand: j('stand', 0.1),
      long: j('long', 0.05),
      wide: j('wide', 0.06),
      dx: j('dx', 0.03),
      sweep: j('sweep', 12),
      speed: j('speed', 0.3),
      turn: j('turn', 0.4),
    });
  }
  all.sort((a, b) => a[0] - b[0]);
  const firm = [];
  for (const [, o] of all.slice(0, 40)) {
    if (firm.length > 4) break;
    try {
      if (stays(stance(f, o))) firm.push(o);
    } catch {
      /* flew apart */
    }
  }
  const L = (firm.length ? firm : all.slice(0, 5).map((x) => x[1]))
    .map((o) => {
      const n = stance(f, o);
      try {
        const r = both(n);
        return { f: n, r, c: worth(r), firm: firm.length > 0 };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => a.c - b.c);
  return { ...L[0], tries: all.length };
}
