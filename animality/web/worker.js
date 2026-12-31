// Works the fight out next to the page, faster than it is shown.
import { newQuickJSWASMModuleFromVariant, newVariant, RELEASE_SYNC } from 'quickjs-emscripten';
import { Fight } from '../sim/fight.mjs';
import { makeBrain } from '../sim/brain.mjs';
import { report, damage } from '../sim/report.mjs';
let job = 0,
  wasm;
const ready = () =>
  (wasm ??= fetch(new URL('emscripten-module.wasm', import.meta.url))
    .then((r) => {
      if (!r.ok) throw new Error('The arena could not be loaded.');
      return r.arrayBuffer();
    })
    .then((b) => WebAssembly.compile(b))
    .catch((e) => {
      wasm = null;
      throw e;
    }));
async function cost(pairs, seconds) {
  // how long this computer works on one second of each fight
  const wasmModule = await ready(),
    one = async (files) => {
      const Q = await Promise.all([0, 1].map(() => newQuickJSWASMModuleFromVariant(newVariant(RELEASE_SYNC, { wasmModule })))),
        f = new Fight({ files, brains: files.map((x, i) => makeBrain(Q[i], x.program, i)), seed: 1, record: false, drill: true });
      for (let i = 0; i < 25; i++) f.tick();
      const t0 = performance.now(),
        a = f.t;
      while (f.t - a < seconds) f.tick();
      return (performance.now() - t0) / 1000 / (f.t - a);
    };
  const best = pairs.map(() => Infinity);
  for (let k = 0; k < 2; k++) for (let i = 0; i < pairs.length; i++) best[i] = Math.min(best[i], await one(pairs[i]));
  return best;
}
onmessage = async ({ data }) => {
  if (data.cost)
    return cost(data.cost, data.seconds).then(
      (c) => postMessage({ cost: c }),
      (e) => postMessage({ error: e.message })
    );
  const me = ++job;
  try {
    const wasmModule = await ready(),
      Q = await Promise.all([0, 1].map(() => newQuickJSWASMModuleFromVariant(newVariant(RELEASE_SYNC, { wasmModule }))));
    if (me !== job) return; // a fresh engine for each program
    const f = new Fight({
      files: data.files,
      brains: data.files.map((x, i) => makeBrain(Q[i], x.program, data.seed * 7 + i)),
      seed: data.seed,
    });
    let a = 0,
      b = 0,
      c = 0;
    const flush = (more) => {
      const frames = f.frames.slice(a),
        events = f.events.slice(b),
        states = f.states.slice(c);
      a = f.frames.length;
      b = f.events.length;
      c = f.states.length;
      postMessage({ id: data.id, frames, events, states, ...more });
    };
    while (!f.over) {
      for (let i = 0; i < 25 && f.tick(); i++);
      if (me !== job) return;
      if (!f.over) flush();
      await new Promise((r) => setTimeout(r));
    }
    flush({
      over: f.over,
      sums: f.bots.map((q) => ({ limbs: q.limbs, dealt: Math.round(q.dealt), jumps: q.stats.jumps })),
      reports: [report(f, 0), report(f, 1)],
      damage: [damage(f, 0), damage(f, 1)],
    });
  } catch (e) {
    postMessage({ id: data.id, error: e.message });
  }
};
