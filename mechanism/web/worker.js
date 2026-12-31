// Computes the fight off the main thread, faster than it is shown.
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { newQuickJSWASMModuleFromVariant, newVariant, RELEASE_SYNC } from 'quickjs-emscripten';
import { Fight } from '../sim/fight.mjs';
import { report } from '../sim/report.mjs';
import { damage, moments } from './after.js';
let job = 0,
  wasm;
const code = () =>
  (wasm ??= fetch(new URL('emscripten-module.wasm', import.meta.url))
    .then((r) => r.arrayBuffer())
    .then((b) => WebAssembly.compile(b))
    .catch((e) => {
      wasm = null;
      throw e;
    })); // read once, whatever type the web server gives it
const engine = () => newQuickJSWASMModuleFromVariant(newVariant(RELEASE_SYNC, { wasmModule: code })); // a fresh one for each robot
onmessage = async ({ data }) => {
  const me = ++job;
  try {
    await RAPIER.init();
    const QuickJS = await Promise.all([engine(), engine()]);
    if (me !== job) return;
    let frames = [],
      sent = { e: 0, m: 0, s: 0, h: 0 };
    const f = new Fight(data.robots, data.seed, { RAPIER, QuickJS }, { onFrame: (x) => frames.push(x), seconds: data.seconds });
    const flush = (more) => {
      postMessage({
        id: data.id,
        frames,
        events: f.events.slice(sent.e),
        marks: f.marks.slice(sent.m),
        splits: f.splits.slice(sent.s),
        shapes: f.shapes.slice(sent.h),
        ...more,
      });
      sent = { e: f.events.length, m: f.marks.length, s: f.splits.length, h: f.shapes.length };
      frames = [];
    };
    const first = f.bodies.map((b) => ({ id: b.id, side: b.side, parts: b.parts.map((p) => p.i) }));
    flush({ bodies: first });
    for (let go = true; go;) {
      for (let i = 0; i < 25 && go; i++) go = f.advance();
      if (me !== job) {
        f.free();
        return;
      }
      if (go) flush();
      await new Promise((r) => setTimeout(r));
    }
    flush({
      over: f.over,
      points: f.points,
      hash: f.hash(),
      reports: [report(f, 0), report(f, 1)],
      damage: [damage(f, 0), damage(f, 1)],
      moments: moments(f),
    });
    f.free();
  } catch (e) {
    postMessage({ id: data.id, error: e.message });
  }
};
