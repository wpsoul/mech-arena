import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { getQuickJS } from 'quickjs-emscripten';
import { compile, league } from '../sim/build.mjs';
import { Fight } from '../sim/fight.mjs';
import { Crash } from '../sim/crash.mjs';
await RAPIER.init();
const QuickJS = await getQuickJS(),
  libs = { RAPIER, QuickJS };
const read = (n) => ({
  blueprint: JSON.parse(fs.readFileSync(new URL(`../robots/${n}/robot.json`, import.meta.url))),
  brain: fs.readFileSync(new URL(`../robots/${n}/brain.js`, import.meta.url), 'utf8'),
});
const copy = (x) => JSON.parse(JSON.stringify(x)),
  errs = (f) => {
    const r = read('anvil').blueprint;
    f(r);
    return compile(r, RAPIER).errors.join('\n');
  };
const part = (b, id) => b.parts.find((p) => p.id === id);
test('house robots are legal', () => {
  for (const n of ['anvil', 'shovel']) assert.deepEqual(compile(read(n).blueprint, RAPIER).errors, []);
});
test('weight of a plate is volume x density', () => {
  const m = compile(read('anvil').blueprint, RAPIER).model;
  assert.ok(Math.abs(m.byId.sideL.mass - 0.6 * 0.12 * 0.01 * 7850) < 1e-6);
});
test('cheats and mistakes are refused', () => {
  assert.match(
    errs((b) => {
      part(b, 'pack').at = [150, 0, 99];
    }),
    /inside each other/
  );
  assert.match(
    errs((b) => {
      part(b, 'sideL').material = 'mithril';
    }),
    /not allowed/
  );
  assert.match(
    errs((b) => {
      b.rotors[0].ratio = 0.4;
    }),
    /tip speed/
  );
  {
    const said = errs((b) => {
      b.rotors[0].ratio = 0.6;
    });
    assert.match(said, /Weapons: the rotors hold [\d.]+ kJ/);
    const better = +said.match(/about ([\d.]+) \(/)[1];
    assert.doesNotMatch(
      errs((b) => {
        b.rotors[0].ratio = better;
      }),
      /Weapons:/
    ); /* the ratio it names must pass */
  }
  assert.match(
    errs((b) => {
      part(b, 'top').at = [0, 0, 190];
    }),
    /do not touch/
  );
  assert.match(
    errs((b) => {
      part(b, 'sideL').thickness = 60;
      part(b, 'sideR').thickness = 60;
      part(b, 'sideL').at = [0, 230, 0];
      part(b, 'sideR').at = [0, -230, 0];
    }),
    /weighs|inside/
  );
  assert.match(
    errs((b) => {
      b.fasten = b.fasten.filter((f) => f.a !== 'pack');
    }),
    /pack: not fastened/
  );
  assert.match(
    errs((b) => {
      b.fasten.push({ type: 'weld', a: 'forkL', b: 'front', leg: 5, length: 50 });
    }),
    /cannot be welded/
  );
  assert.match(
    errs((b) => {
      b.fasten[0].count = 400;
    }),
    /do not fit/
  );
  assert.match(
    errs((b) => {
      part(b, 'pack').item = 'cannon';
    }),
    /catalogue/
  );
  assert.match(
    errs((b) => {
      b.parts = b.parts.filter((p) => p.id !== 'pc');
      b.fasten = b.fasten.filter((f) => f.a !== 'pc');
    }),
    /computer/
  );
  assert.match(
    errs((b) => {
      part(b, 'mW').esc = undefined;
    }),
    /motor controller/
  );
  assert.ok(!compile(null, RAPIER).ok && !compile({ parts: [null, 5, { id: 'a' }] }, RAPIER).ok);
});
test('a robot needs an active weapon', () => {
  assert.match(
    errs((b) => {
      const gone = new Set(b.rotors[0].parts);
      b.rotors = [];
      b.parts = b.parts.filter((p) => !gone.has(p.id) && p.id !== 'mW');
      b.fasten = b.fasten.filter((f) => ![f.a, f.b].some((x) => gone.has(x) || x === 'mW'));
    }),
    /No active weapon/
  );
  const flip = read('shovel').blueprint;
  assert.deepEqual(compile(flip, RAPIER).errors, []);
  assert.ok(compile(flip, RAPIER).model.stats.weapon >= league.minWeapon);
});
test('a blow never gives back more energy than went in', () => {
  const run = Crash.prototype.run,
    seen = [];
  Crash.prototype.run = function (hit, o) {
    const r = run.call(this, hit, o);
    if (hit.load === undefined) seen.push([r.e0, r.e1 + r.cut + r.bent]);
    return r;
  };
  try {
    for (const [a, b, seed, seconds] of [
      ['opus', 'sonnet', 1, 9],
      ['opus', 'turnstile', 6, 7],
      ['opus', 'turnstile', 3, 8],
    ]) {
      const f = new Fight([read(a), read(b)], seed, libs, { seconds, noFrames: true });
      f.run();
      f.free();
    }
  } finally {
    Crash.prototype.run = run;
  } // drums at 12000 rpm once gained speed out of nothing, and a lost cell of a bent drum 74 kJ
  assert.ok(seen.length > 2, 'nobody struck');
  for (const [a, b] of seen) assert.ok(b <= a * 1.002 + 30, `${a} J became ${b} J`);
});
test('the same seed gives the same fight, another seed another one', () => {
  const run = (s) => {
    const f = new Fight([read('anvil'), read('shovel')], s, libs, { seconds: 6, noFrames: true }).run(),
      h = f.hash();
    f.free();
    return h;
  };
  const a = run(5);
  assert.equal(a, run(5));
  assert.notEqual(a, run(6));
});
test('a program cannot hang, escape or cheat', () => {
  const go = (brain) => {
    const f = new Fight([{ ...read('shovel'), brain }, read('anvil')], 1, libs, { seconds: 1, noFrames: true }).run(),
      e = f.bots[0].brainError;
    f.free();
    return e;
  };
  assert.match(go('function tick(){ while(true){} }'), /too long/);
  assert.match(go('function tick(){ return fetch("x") }'), /fetch/);
  assert.match(go('while(1);'), /interrupted/i);
  assert.match(go('not js at all {'), /Syntax|expect/i);
  assert.match(go('function tick(){ return new Date() }'), /Date/);
  assert.equal(go('function tick(){ return { motors: { mL: 1e9, mR: "x", hack: 1 } } }'), undefined);
  assert.match(go('const a=[]; function tick(){ for(;;) a.push(new Array(1e5).fill(1)) }'), /memory|too long/i);
});
test('a weapon torn off with its holder may still hit, and nobody vanishes', () => {
  let bad = 0;
  const f = new Fight([read('opus2'), read('anvil')], 23, libs, {
    seconds: 24,
    onFrame: (x) => {
      if (x.b.some((b) => b.some((v) => !Number.isFinite(v)))) bad++;
    },
  }).run();
  f.free();
  assert.equal(bad, 0);
});
test('a thrown machine keeps its wobble: a fast weapon takes no energy out of a flight', () => {
  // the gyroscope once ate three quarters of it in 0.2 s, and robots hung level in the air
  const f = new Fight(
      [
        { ...read('turnstile'), brain: '' },
        { ...read('shovel'), brain: '' },
      ],
      1,
      libs,
      { noFrames: true }
    ),
    bot = f.bots[0],
    b = bot.main;
  b.rb.setTranslation({ x: -2, y: 0, z: 1.2 }, true);
  b.rb.setLinvel({ x: 0, y: 0, z: 6 }, true);
  b.rb.setAngvel({ x: 6, y: 4, z: 2 }, true);
  f.sync(b);
  bot.rotors[0].w = 285;
  const E = () => 0.5 * [0, 1, 2].reduce((s, i) => s + b.w[i] * [0, 1, 2].reduce((q, j) => q + b.Iw[i * 3 + j] * b.w[j], 0), 0),
    e0 = E();
  for (let i = 0; i < 40; i++) f.advance();
  const e1 = E();
  f.free();
  assert.ok(e1 > e0 * 0.85 && e1 < e0 * 1.25, `${e0.toFixed(1)} J became ${e1.toFixed(1)} J`);
});
const duel = (A, B, seconds, rules = {}) => {
    const old = { ...league.fight };
    Object.assign(league.fight, rules);
    const f = new Fight(
      [
        { ...read('anvil'), brain: A },
        { ...read('shovel'), brain: B },
      ],
      3,
      libs,
      { seconds, noFrames: true }
    );
    try {
      f.run();
    } finally {
      league.fight = old;
    }
    f.free();
    return f;
  },
  creep = 'function tick(s){ const k = (s.t % 6) < 3 ? 0.1 : -0.1; return { motors: { mL: k, mR: k } }; }';
test('no blow: the referee sets both back on their marks, and after the last restart the judges decide', () => {
  const f = duel(creep, creep, 60, { quiet: 4, restarts: 2 }),
    calls = f.events.filter((e) => e.type === 'restart');
  assert.deepEqual(
    calls.map((e) => [e.why, e.n]),
    [
      ['no blow', 1],
      ['no blow', 2],
    ]
  );
  assert.equal(f.over.how, 'judges');
  assert.ok(f.over.t < 22, `${f.over.t}`);
});
test('after a restart both stand on their marks, on the floor and at rest', () => {
  const old = Fight.prototype.restart,
    seen = [];
  Fight.prototype.restart = function (why) {
    old.call(this, why);
    for (const b of this.bots) seen.push([b.main.x, b.main.v, b.rotors.map((r) => r.w)]);
  };
  try {
    duel(creep, creep, 12, { quiet: 5 });
  } finally {
    Fight.prototype.restart = old;
  }
  assert.ok(seen.length >= 2);
  seen.forEach(([x, v, w], i) => {
    assert.ok(
      Math.abs(x[0]) >= league.start.near - 1e-6 && Math.abs(x[0]) < league.start.x && Math.sign(x[0]) === (i % 2 ? 1 : -1),
      `x ${x}`
    );
    assert.ok(x[2] > 0.03 && x[2] < 0.3, `z ${x}`);
    assert.ok(Math.hypot(...v) === 0 && w.every((k) => k === 0));
  });
});
test('small bites add up to a blow, and no bump carries more energy than the two machines brought along', () => {
  const f = new Fight([read('sonnet'), read('anvil')], 1, libs, { seconds: 60, noFrames: true });
  f.t = 9;
  f.felt(600);
  assert.equal(f.blow ?? 0, 0);
  f.felt(600);
  assert.equal(f.blow, 9);
  f.blow = 0;
  f.t = 0;
  f.run();
  const worst = Math.max(0, ...f.events.filter((e) => e.type === 'bump' || e.type === 'slam').map((e) => e.energy));
  f.free();
  assert.ok(worst < 30000, `${worst} J`);
});
test('turning on the spot is not driving: it is counted out', () => {
  const f = duel('function tick(){ return { motors: { mL: -0.6, mR: 0.6 } }; }', creep, 30, { quiet: 25 });
  assert.equal(f.over.winner, 'B');
  assert.equal(f.bots[0].out.why, 'can only turn on the spot');
  assert.ok(f.over.t < 21, `${f.over.t}`);
});
