// Everyone fights everyone. Results go to league.json; a fight is stored as two robots and a seed, so anyone can compute it again.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { robots, print } from '../server/files.mjs';
import { rank } from '../server/rank.mjs';
import { admit } from '../sim/entry.mjs';
export async function runLeague(root, { rounds = 2, threads = Math.min(4, Math.max(1, os.cpus().length >> 1)), only = null } = {}) {
  await RAPIER.init();
  const list = robots(root).filter((r) => {
      const c = admit(r.file, RAPIER);
      if (!c.ok) console.log(`${r.file.name} may not enter: ${c.errors[0]}`);
      return c.ok;
    }),
    prints = Object.fromEntries(list.map((r) => [r.id, print(r.file, root)])),
    at = path.join(root, 'league.json'),
    old = fs.existsSync(at) ? JSON.parse(fs.readFileSync(at, 'utf8')).fights : [];
  const keep = old.filter((f) => prints[f.a] === f.pa && prints[f.b] === f.pb),
    have = new Set(keep.map((f) => `${f.a} ${f.b} ${f.seed}`)),
    jobs = [];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++)
      for (let k = 0; k < rounds; k++) {
        const [a, b] = k % 2 ? [list[j], list[i]] : [list[i], list[j]];
        if (only && !only.includes(a.id) && !only.includes(b.id)) continue;
        if (!have.has(`${a.id} ${b.id} ${k + 1}`)) jobs.push({ a: a.id, b: b.id, seed: k + 1 });
      }
  const todo = jobs.length;
  let done = 0;
  const save = () => fs.writeFileSync(at, JSON.stringify({ fights: keep }, null, 1));
  await Promise.all(
    Array.from(
      { length: Math.min(threads, jobs.length) },
      () =>
        new Promise((ok, bad) => {
          const w = new Worker(fileURLToPath(import.meta.url), { workerData: { root } }),
            next = () => {
              const j = jobs.shift();
              if (!j) {
                w.terminate();
                return ok();
              }
              w.postMessage(j);
            };
          w.on('message', (r) => {
            if (r.ready) return next();
            keep.push({ ...r, pa: prints[r.a], pb: prints[r.b] });
            done++;
            save();
            console.log(`${done}/${todo}  ${r.a} - ${r.b}: ${r.winner === 'A' ? r.a : r.b} wins, ${r.how}, ${r.t} s`);
            next();
          });
          w.on('error', bad);
        })
    )
  );
  save();
  return table(keep, list);
}
export function table(fights, list) {
  const by = Object.fromEntries(list.map((r) => [r.id, r.file]));
  return rank(
    fights,
    list.map((r) => r.id)
  ).map((r) => ({ ...r, name: by[r.id].name, agent: by[r.id].agent }));
}
if (!isMainThread) {
  const { newQuickJSWASMModule } = await import('quickjs-emscripten'),
    { Fight } = await import('../sim/fight.mjs');
  await RAPIER.init();
  const list = robots(workerData.root),
    pick = (id) => {
      const { brainSource, ...blueprint } = list.find((r) => r.id === id).file;
      return { blueprint, brain: brainSource };
    };
  parentPort.on('message', async (j) => {
    const QuickJS = await Promise.all([newQuickJSWASMModule(), newQuickJSWASMModule()]),
      f = new Fight([pick(j.a), pick(j.b)], j.seed, { RAPIER, QuickJS }, { noFrames: true });
    f.run();
    parentPort.postMessage({ ...j, winner: f.over.winner, how: f.over.how, t: f.over.t });
    f.free();
  });
  parentPort.postMessage({ ready: true });
}
