// node rise.mjs seconds "a b seed"... : how high the middle of each robot gets above its place on the floor (also when it lies on the other one). ARENA, ROBOTS, K='{"lat":1,"tyre":4e5}'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const mods = new URL('../..', import.meta.url).pathname.replace(/\/$/, ''),
  root = process.env.ARENA ?? mods,
  dir = process.env.ROBOTS ?? mods + '/robots';
globalThis.K = JSON.parse(process.env.K ?? '{}');
if (isMainThread) {
  const [secs, ...jobs] = process.argv.slice(2),
    all = [];
  let next = 0,
    live = 0;
  await new Promise((ok) => {
    for (let i = 0; i < 8; i++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: +secs });
      live++;
      w.on('message', (m) => {
        if (m.r) all.push(m.r);
        if (next < jobs.length) w.postMessage(jobs[next++]);
        else {
          w.terminate();
          if (!--live) ok();
        }
      });
    }
  });
  if (process.env.V)
    for (const r of all
      .slice()
      .sort((a, b) => Math.max(0, ...b.tops.map((x) => x.h)) - Math.max(0, ...a.tops.map((x) => x.h)))
      .slice(0, +process.env.V))
      console.log(
        r.who,
        r.tops
          .filter((x) => x.h > 0.3)
          .map((x) => x.side + '@' + x.t.toFixed(2) + ' ' + x.h.toFixed(2) + ' m up ' + x.up.toFixed(2))
          .join(', ')
      );
  const tops = all.flatMap((r) => r.tops),
    T = all.reduce((x, r) => x + r.t, 0) / 60,
    over = (h) => (tops.filter((x) => x.h > h).length / T).toFixed(1),
    first = all.map((r) => r.first).sort((x, y) => x - y),
    q = (p) => first[Math.min(first.length - 1, Math.floor(p * first.length))]?.toFixed(2);
  console.log(
    `${process.env.K ?? ''} rises a minute > 0.1 m ${over(0.1)}, > 0.2 m ${over(0.2)}, > 0.3 m ${over(0.3)}, > 0.4 m ${over(0.4)}, highest ${Math.max(0, ...tops.map((x) => x.h)).toFixed(2)} | first clash: middle ${q(0.5)}, 3 of 4 under ${q(0.75)}, highest ${q(1)} | level lifts ${(tops.filter((x) => x.h > 0.15 && x.up > 0.97).length / T).toFixed(1)} | lying on the foe ${((all.reduce((x, r) => x + r.lie, 0) / T / 60) * 100).toFixed(0)} % | kJ/min ${(all.reduce((x, r) => x + r.E, 0) / T / 1000).toFixed(0)} lost ${(all.reduce((x, r) => x + r.lost, 0) / T).toFixed(1)} blows ${(all.reduce((x, r) => x + r.n, 0) / T).toFixed(0)}`
  );
} else {
  const RAPIER = (await import(mods + '/node_modules/@dimforge/rapier3d-deterministic-compat/dist/rapier.mjs')).default,
    { getQuickJS } = await import(mods + '/node_modules/quickjs-emscripten/dist/index.mjs'),
    { Fight } = await import(root + '/sim/fight.mjs');
  await RAPIER.init();
  const Q = await getQuickJS(),
    read = (n) => ({
      blueprint: JSON.parse(fs.readFileSync(`${dir}/${n}/robot.json`)),
      brain: fs.readFileSync(`${dir}/${n}/brain.js`, 'utf8'),
    });
  parentPort.on('message', (w) => {
    const [a, b, seed] = w.split(' '),
      f = new Fight([read(a), read(b)], +seed, { RAPIER, QuickJS: Q }, { noFrames: true, seconds: workerData }),
      z0 = f.bots.map((x) => x.main.x[2]),
      cur = [null, null],
      tops = [];
    let hit = 0,
      first = 0,
      lie = 0;
    const half = f.bots.map((x) => x.main.x[2]);
    while (f.advance()) {
      if (!hit && f.events.some((e) => e.type === 'hit' && e.foe && e.energy > 1000)) hit = f.t;
      f.bots.forEach((x, i) => {
        const q = x.main.q,
          up = Math.abs(1 - 2 * (q[0] ** 2 + q[1] ** 2)),
          h = x.main.x[2] - z0[i];
        if (hit && f.t < hit + 0.8) first = Math.max(first, h);
        if (h > 0.1) {
          cur[i] ??= { h: 0, up: 1, t: f.t, side: 'AB'[i] };
          if (h > cur[i].h) {
            cur[i].h = h;
            cur[i].up = up;
          }
          if (
            Math.abs(x.main.v[2]) < 0.3 &&
            up > 0.9 &&
            Math.hypot(x.main.x[0] - f.bots[1 - i].main.x[0], x.main.x[1] - f.bots[1 - i].main.x[1]) < 0.7
          )
            lie += 0.02;
        } else if (cur[i]) {
          tops.push(cur[i]);
          cur[i] = null;
        }
      });
    }
    for (const c of cur) if (c) tops.push(c);
    const H = f.events.filter((e) => e.type === 'hit' && e.foe);
    const r = {
      who: w,
      tops,
      t: f.t,
      first,
      lie,
      E: H.reduce((x, e) => x + e.energy, 0),
      n: H.filter((e) => e.energy > 1500).length,
      lost: f.events.filter((e) => e.type === 'broke').reduce((x, e) => x + e.lost.length, 0),
    };
    f.free();
    parentPort.postMessage({ r });
  });
  parentPort.postMessage({});
}
