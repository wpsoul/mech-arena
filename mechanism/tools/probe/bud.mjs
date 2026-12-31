// node bud.mjs t1 "a b seed"... : for each blow: momentum (up) and turning momentum of the struck machine before and after the blow solver, tooth against floor, and what the rebuilt body got
import fs from 'node:fs';
const mods = new URL('../..', import.meta.url).pathname.replace(/\/$/, ''),
  root = process.env.ARENA ?? mods,
  dir = process.env.ROBOTS ?? mods + '/robots';
globalThis.K = JSON.parse(process.env.K ?? '{}');
const RAPIER = (await import(mods + '/node_modules/@dimforge/rapier3d-deterministic-compat/dist/rapier.mjs')).default,
  { getQuickJS } = await import(mods + '/node_modules/quickjs-emscripten/dist/index.mjs'),
  { Fight } = await import(root + '/sim/fight.mjs');
await RAPIER.init();
const Q = await getQuickJS();
const D = await import(root + '/sim/dmath.mjs'),
  { sub, add, mul, cross, dot, len, qinv, mv } = await import(root + '/sim/dmath.mjs'),
  CR = await import(root + '/sim/crash.mjs'),
  Crash = Object.values(CR).find((x) => typeof x === 'function' && x.prototype?.run),
  f1 = (v) => v.map((x) => x.toFixed(1)).join(' ');
const sumUp = (C, bot, about) => {
  let M = 0,
    P = [0, 0, 0],
    X = [0, 0, 0];
  for (let i = 0; i < C.n; i++)
    if (C.who[i].bot === bot) {
      const m = C.mass[i],
        q = i * 3;
      M += m;
      for (let k = 0; k < 3; k++) {
        P[k] += m * C.v[q + k];
        X[k] += m * C.x[q + k];
      }
    }
  X = mul(X, 1 / M);
  const O = about ?? X;
  let L = [0, 0, 0];
  for (let i = 0; i < C.n; i++)
    if (C.who[i].bot === bot) {
      const q = i * 3,
        m = C.mass[i],
        v = [C.v[q], C.v[q + 1], C.v[q + 2]],
        x = sub([C.x[q], C.x[q + 1], C.x[q + 2]], O),
        J = C.J.subarray(i * 9, i * 9 + 9);
      const h = C.top[i] >= 0 ? C.tops[C.top[i]].L : mv([...J], [C.w[q], C.w[q + 1], C.w[q + 2]]);
      L = add(L, add(cross(x, mul(v, m)), h));
    }
  return { M, P, X, L };
};
let last;
const run = Crash.prototype.run;
Crash.prototype.run = function (hit, o) {
  const bots = [...new Set(this.who.slice(0, this.n).map((x) => x.bot))],
    a = bots.map((b) => sumUp(this, b));
  const own = Object.hasOwn(this, 'ground') ? this.ground : null,
    g0 = own ?? this.ground,
    acc = new Map();
  this.ground = function (n, dt, down) {
    const z = new Float64Array(n);
    for (let i = 0; i < n; i++) z[i] = this.f[i * 3 + 2];
    const r = g0.call(this, n, dt, down);
    for (let i = 0; i < n; i++) {
      const d = this.f[i * 3 + 2] - z[i];
      if (d) {
        const c = acc.get(i) ?? { J: 0, top: 0, n: 0, low0: this.x[i * 3 + 2] };
        c.J += d * dt;
        c.top = Math.max(c.top, d);
        c.n++;
        acc.set(i, c);
      }
    }
    return r;
  };
  const pen0 = new Map();
  for (let i = 0; i < this.n; i++) pen0.set(i, this.x[i * 3 + 2] + this.low[i * 3 + 2]);
  const res = run.call(this, hit, o);
  if (own) this.ground = own;
  else delete this.ground;
  const C = this,
    feet = [...acc].map(([i, c]) => ({
      ...c,
      bot: C.who[i].bot,
      id: (C.who[i].e?.id ?? 'rotor ' + C.who[i].r?.id) + (C.who[i].k >= 0 ? '#' + C.who[i].k : ''),
      gap: pen0.get(i),
      m: C.mass[i],
      tyre: C.tyre[i],
      dt: c.n,
    }));
  const e = bots.map((b, i) => sumUp(this, b));
  last = { bots, a, e, hit, res, feet };
  return res;
};
const [secs, ...jobs] = process.argv.slice(2),
  read = (n) => ({
    blueprint: JSON.parse(fs.readFileSync(`${dir}/${n}/robot.json`)),
    brain: fs.readFileSync(`${dir}/${n}/brain.js`, 'utf8'),
  });
const smash = Fight.prototype.smash;
Fight.prototype.smash = function (bot, tb, r, m, h) {
  last = null;
  const z0 = [bot, tb].map((x) => ({
      up: 1 - 2 * (x.main.q[0] ** 2 + x.main.q[1] ** 2),
      pitch: Math.asin(2 * (x.main.q[3] * x.main.q[1] - x.main.q[2] * x.main.q[0])) * 57.3,
      x: [...x.main.x],
      ends: x.parts
        .filter((e) => !e.gone && e.p.outline)
        .map((e) => {
          let low = 9;
          const q = D.qmul(x.main.q, e.q),
            at = add(x.main.pos, D.qrot(x.main.q, e.at));
          for (const z of [-e.p.depth / 2, e.p.depth / 2])
            for (const [X, Y] of e.p.outline) low = Math.min(low, at[2] + D.qrot(q, [X / 1000, Y / 1000, z / 1000])[2]);
          return [e.id, +(low * 1000).toFixed(1)];
        })
        .sort((p, q) => p[1] - q[1])
        .slice(0, 6),
    })),
    v0 = [bot, tb].map((x) => [x.main.v, x.main.w].map((v) => [...v])),
    res = smash.call(this, bot, tb, r, m, h);
  if (!last || last.hit.load !== undefined) return res;
  const N = mul(add(last.hit.dir, mul(last.hit.out, 0.3)), 1 / 1.044030650891055),
    J = mul(N, last.res.impulse);
  [bot, tb].forEach((x, i) => {
    const k = last.bots.indexOf(x),
      A = last.a[k],
      E = last.e[k],
      dP = sub(E.P, A.P),
      dv = sub(x.main.v, v0[i][0]);
    if (Math.abs(dv[2]) < 0.5) return;
    const tooth = mul(J, i ? 1 : -1),
      rest = sub(dP, tooth),
      torque = cross(sub(last.hit.at, A.X), tooth),
      dL = sub(E.L, A.L);
    console.log(
      `${this.job} ${this.t.toFixed(3)} ${i ? 'STRUCK ' : 'striker'} ${x.name} by ${r.id} on ${m.part.id}${m.rotor ? '*' : ''} ${(last.res.time * 1000).toFixed(1)} ms | up: tooth ${tooth[2].toFixed(0)} other ${rest[2].toFixed(0)} total ${dP[2].toFixed(0)} Ns | v up ${v0[i][0][2].toFixed(2)} -> ${x.main.v[2].toFixed(2)} | turn: tooth ${f1(torque)} got ${f1(dL)} | w ${f1(v0[i][1])} -> ${f1(x.main.w)}`
    );
    console.log(
      `      pitch ${z0[i].pitch.toFixed(1)} deg, up ${z0[i].up.toFixed(3)}, middle ${(z0[i].x[2] * 1000).toFixed(0)} mm, true lowest points ${z0[i].ends.map((x) => x.join(' ')).join(', ')}`
    );
    for (const c of last.feet
      .filter((c) => c.bot === x)
      .sort((p, q) => q.J - p.J)
      .slice(0, 6))
      console.log(
        `      floor on ${c.id} ${c.J.toFixed(0)} Ns, top ${(c.top / 1000).toFixed(0)} kN, ${c.tyre ? 'tyre' : 'plate'}, ${c.m.toFixed(1)} kg, gap at start ${(c.gap * 1000).toFixed(1)} mm`
      );
  });
  return res;
};
for (const j of jobs) {
  const [a, b, seed] = j.split(' '),
    f = new Fight([read(a), read(b)], +seed, { RAPIER, QuickJS: Q }, { noFrames: true, seconds: +secs });
  f.job = seed;
  while (f.advance());
  f.free();
}
