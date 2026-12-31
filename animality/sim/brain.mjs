// Runs a robot's control program inside QuickJS: no network, no clock, no page, and the same result on every computer.
const PRELUDE = `
(() => { let a = __SEED__ >>> 0;
  Math.random = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  delete globalThis.Date;
  const G = globalThis; G.clamp = (x, a, b) => Math.min(b, Math.max(a, x)); G.wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  G.__log = []; G.log = (...a) => { if (G.__log.length < 200) G.__log.push(a.map((v) => typeof v === 'string' ? v : JSON.stringify(v)).join(' ').slice(0, 200)); };
})();`;
const RUN = `(() => { const memory = {}; return (s) => { const r = tick(JSON.parse(s), memory); const l = __log.splice(0); return JSON.stringify([r === undefined ? null : r, l.length ? l : null]); }; })()`;

export function makeBrain(QuickJS, source, seed) {
  const rt = QuickJS.newRuntime();
  let budget = 0;
  rt.setMemoryLimit(32 * 1024 * 1024);
  rt.setMaxStackSize(64 * 1024); /* small enough to be reached before the stack of any browser or server is */
  rt.setInterruptHandler(() => --budget < 0); // counted in steps, not in time, so a slow computer changes nothing
  const vm = rt.newContext();
  let fn = null,
    error = null;
  const run = (code, name) => {
    const r = vm.evalCode(code, name);
    if (r.error) {
      const e = vm.dump(r.error);
      r.error.dispose();
      throw new Error(e?.message ? `${e.name}: ${e.message}${e.stack ? ' ' + String(e.stack).trim().split('\n')[0] : ''}` : String(e));
    }
    return r.value;
  };
  try {
    budget = 2000;
    run(PRELUDE.replace('__SEED__', String(seed >>> 0)), 'arena.js').dispose();
    run(source.replace(/^\s*export\s+(default\s+)?(?=function|const|let)/gm, ''), 'brain.js').dispose();
    fn = run(RUN, 'arena.js');
  } catch (e) {
    error = e.message;
  }
  return {
    get error() {
      return error;
    },
    tick(state) {
      if (!fn) return null;
      budget = 60; // about 600 000 steps of the program per tick
      try {
        // whatever the program does to itself, only its own robot stops
        const arg = vm.newString(JSON.stringify(state)),
          r = vm.callFunction(fn, vm.undefined, arg);
        arg.dispose();
        if (r.error) {
          const e = vm.dump(r.error);
          r.error.dispose();
          error = (e?.message === 'interrupted' ? 'one tick took too long' : e?.message ? `${e.name}: ${e.message}` : String(e)).slice(
            0,
            300
          );
          return { error };
        }
        const s = vm.getString(r.value);
        r.value.dispose();
        if (s.length > 1e5) {
          error = 'the answer of tick is too long';
          return { error };
        }
        const [out, logs] = JSON.parse(s);
        return { out, logs: Array.isArray(logs) ? logs.slice(0, 200).map((x) => String(x).slice(0, 200)) : null };
      } catch {
        error = 'the answer of tick cannot be read';
        return { error };
      }
    },
    dispose() {
      try {
        fn?.dispose();
        vm.dispose();
        rt.dispose();
      } catch {
        /* already gone */
      }
    },
  };
}
