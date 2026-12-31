// A thread that checks robots and computes fights. Programs of strangers run in it, so it is watched from outside: who is thinking now, for how long, and the whole thread is thrown away when time is up.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

export class Hand {
  run(job, limit) {
    // -> the answer of the thread, or { fault, side } where side 0 or 1 is the robot whose program held it up
    return new Promise((ok) => {
      const w = (this.w ??= this.make()),
        blame = () => (this.now[0] ? this.now[0] - 1 : this.spent[0] > limit * 0.5 ? 0 : this.spent[1] > limit * 0.5 ? 1 : null);
      this.now[0] = 0;
      this.spent.fill(0);
      const end = (this.end = (r) => {
          if (this.end !== end) return;
          this.end = null;
          clearTimeout(timer);
          if (r.fault || r.dirty) this.stop();
          ok(r);
        }),
        timer = setTimeout(() => end({ fault: 'time', side: blame() }), limit);
      this.lost = (why) => end({ fault: why, side: blame() });
      try {
        w.postMessage(job);
      } catch (e) {
        end({ fault: e.message, side: null });
      }
    });
  }
  make() {
    this.now = new Int32Array(new SharedArrayBuffer(4));
    this.spent = new Float64Array(new SharedArrayBuffer(16));
    const w = new Worker(fileURLToPath(import.meta.url), {
        workerData: { hand: true, now: this.now, spent: this.spent },
        resourceLimits: { maxOldGenerationSizeMb: 1200, stackSizeMb: 1 },
        env: {},
      }),
      mine = (f) => (x) => {
        if (this.w === w) f(x);
      };
    w.on(
      'message',
      mine((r) => this.end?.(r))
    );
    w.on(
      'error',
      mine((e) => this.lost?.(e.message))
    );
    w.on(
      'exit',
      mine(() => {
        this.w = null;
        this.lost?.('the thread ended');
      })
    );
    return w;
  }
  stop() {
    const w = this.w;
    this.w = null;
    this.end?.({ fault: 'stopped', side: null });
    return w?.terminate();
  }
}

if (!isMainThread && workerData?.hand) {
  const RAPIER = (await import('@dimforge/rapier3d-deterministic-compat')).default,
    { newQuickJSWASMModule } = await import('quickjs-emscripten'),
    { Fight } = await import('../sim/fight.mjs'),
    { report } = await import('../sim/report.mjs'),
    { admit } = await import('../sim/entry.mjs');
  await RAPIER.init();
  const { now, spent } = workerData,
    engine = async (k) => {
      const q = await newQuickJSWASMModule();
      return {
        newRuntime: () => {
          now[0] = k + 1;
          return q.newRuntime();
        },
      };
    }; // every robot of every fight gets a fresh engine
  const meet = async (robots, seed, opts) => {
    const QuickJS = await Promise.all([engine(0), engine(1)]),
      f = new Fight(
        robots.map(({ brainSource, ...blueprint }) => ({ blueprint, brain: brainSource })),
        seed,
        { RAPIER, QuickJS },
        { noFrames: true, ...opts }
      );
    now[0] = 0;
    f.bots.forEach((b, k) => {
      const tick = b.brain.tick;
      b.brain.tick = (s) => {
        const t = performance.now();
        now[0] = k + 1;
        try {
          return tick(s);
        } finally {
          now[0] = 0;
          spent[k] += performance.now() - t;
        }
      };
    });
    f.run();
    return f;
  };
  const JOBS = {
    async check({ file, foe }) {
      // the rules, then a few seconds in the arena: does the program run at all?
      const c = admit(file, RAPIER),
        out = { ok: c.ok, errors: c.errors, warnings: c.warnings, file: c.file, stats: c.model?.stats, dirty: c.broken };
      if (!c.ok || !foe) return out;
      const f = await meet([c.file, foe], 1, { seconds: 3 }),
        bad = f.bots[0].brainError,
        slow = spent[0] / 150;
      f.free();
      if (bad) out.errors.push(`The control program stops: ${bad}`);
      else if (slow > 25)
        out.errors.push(`The control program is too slow: ${Math.round(slow)} ms a tick on the arena's computer, 25 are allowed.`);
      out.ok = !out.errors.length;
      out.dirty = !!bad;
      return out;
    },
    async fight({ a, b, seed, seconds }) {
      const f = await meet([a, b], seed, { seconds }),
        out = {
          winner: f.over.winner,
          how: f.over.how,
          t: f.over.t,
          hash: f.hash(),
          reports: [report(f, 0), report(f, 1)],
          dirty: f.bots.some((x) => x.brainError),
        };
      f.free();
      return out;
    },
  };
  parentPort.on('message', async (j) => {
    try {
      parentPort.postMessage(await JOBS[j.kind](j));
    } catch (e) {
      parentPort.postMessage({ fault: e.message, side: now[0] ? now[0] - 1 : null });
    }
  });
}
