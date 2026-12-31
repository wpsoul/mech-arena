// node paths.mjs out.json seconds threads "a b seed" ... : where both robots are, ten times a second, and every hit. The camera crew is tuned and tested on this, without drawing anything.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
if (isMainThread) {
  const [out, seconds, threads, ...jobs] = process.argv.slice(2),
    done = [];
  await Promise.all(
    Array.from(
      { length: +threads },
      () =>
        new Promise((ok, bad) => {
          const w = new Worker(fileURLToPath(import.meta.url), { workerData: { seconds: +seconds } });
          w.on('error', bad);
          w.on('message', (r) => {
            if (!r.ready) {
              done.push(r);
              fs.writeFileSync(out + '.tmp', JSON.stringify(done));
              fs.renameSync(out + '.tmp', out);
              console.log(done.length, r.who, r.path.length / 10, 's,', r.hits.length, 'hits');
            }
            const j = jobs.shift();
            if (!j) {
              w.terminate();
              return ok();
            }
            w.postMessage(j);
          });
        })
    )
  );
} else {
  const RAPIER = (await import('@dimforge/rapier3d-deterministic-compat')).default,
    { getQuickJS } = await import('quickjs-emscripten'),
    { Fight } = await import('../sim/fight.mjs'),
    { compile } = await import('../sim/build.mjs');
  await RAPIER.init();
  const QuickJS = await getQuickJS();
  const read = (n) => ({
      blueprint: JSON.parse(fs.readFileSync(path.join(root, 'robots', n, 'robot.json'))),
      brain: fs.readFileSync(path.join(root, 'robots', n, 'brain.js'), 'utf8'),
    }),
    r3 = (v) => Math.round(v * 1000) / 1000;
  const turn = ([x, y, z, w], [a, b, c]) => {
    const u = 2 * (y * c - z * b),
      v = 2 * (z * a - x * c),
      t = 2 * (x * b - y * a);
    return [a + w * u + y * t - z * v, b + w * v + z * u - x * t, c + w * t + x * v - y * u];
  };
  parentPort.on('message', (who) => {
    const [a, b, seed] = who.split(' '),
      R = [read(a), read(b)],
      models = R.map((r) => compile(r.blueprint, RAPIER).model),
      frames = [],
      f = new Fight(
        R,
        +seed,
        { RAPIER, QuickJS },
        { onFrame: (x) => frames.push({ t: x.t, b: x.b.map((y) => y.slice(0, 8)) }), seconds: workerData.seconds }
      ),
      first = f.bodies.map((x) => ({ id: x.id, side: x.side, parts: x.parts.map((p) => p.i) }));
    while (f.advance());
    const spots = [0, 1].map((s) => {
        const m = models[s],
          pc = m.parts.findIndex((p) => p.type === 'computer'),
          com = m.stats.com.map((v) => v / 1000),
          w = first.filter((x) => x.side === s && x.parts.includes(pc)).map((x) => [0, x.id]);
        for (const x of f.splits) if (x.side === s && x.parts.includes(pc)) w.push([x.frame, x.body]);
        return (i) => {
          let id = w[0][1];
          for (const [n, x] of w) if (n <= i) id = x;
          const y = frames[i].b.find((x) => x[0] === id);
          return y ? turn(y.slice(4, 8), com).map((v, k) => r3(v + y[1 + k])) : null;
        };
      }),
      out = [];
    let i = 0;
    for (let k = 0; k * 0.1 <= frames[frames.length - 1].t; k++) {
      while (i + 1 < frames.length && Math.abs(frames[i + 1].t - k * 0.1) <= Math.abs(frames[i].t - k * 0.1)) i++;
      const o = out[out.length - 1];
      out.push([...(spots[0](i) ?? o.slice(0, 3)), ...(spots[1](i) ?? o.slice(3))]);
    }
    parentPort.postMessage({
      who,
      over: f.over,
      path: out,
      hits: f.events
        .filter((e) => e.type === 'hit' && e.foe && e.energy > 100)
        .map((e) => [r3(e.t), Math.round(e.energy), e.slide ? 1 : 0]),
    });
    f.free();
  });
  parentPort.postMessage({ ready: true });
}
