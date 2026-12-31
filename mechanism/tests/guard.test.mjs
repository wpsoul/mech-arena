// Programs that are wrong, or mean to do harm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { guest, make, quiet, data, open, until } from './small.mjs';
await make();

test('bad programs are told what is wrong and harm nobody', async () => {
  const l = open[0],
    no = async (name, brain, want) => {
      const r = await l.enter(guest(name, brain));
      assert.equal(r.status, 422, `${name}: ${JSON.stringify(r.body).slice(0, 300)}`);
      assert.match(r.body.errors.join(), want, name);
    };
  await no('Typo', 'function tick( {', /SyntaxError/);
  await no('Empty', 'const a = 1;', /tick/);
  await no('Thrower', 'function tick(s) { if (s.t > 1) null.x; return {}; }', /TypeError/);
  await no('Loop', 'function tick() { for (;;); }', /too long/);
  await no('Start', 'for (;;); function tick() {}', /interrupted|too long/);
  await no('Liar', 'JSON.stringify = () => "{{{"; function tick() { return {}; }', /cannot be read/);
  await no('Number', 'JSON.stringify = () => 5; function tick() { return {}; }', /cannot be read/);
  await no('Long', 'function tick() { return { x: "y".repeat(3e5) }; }', /too long/);
  await no('Memory', 'const a = []; function tick() { for (;;) a.push(new Array(1e5).fill(1)); }', /memory|too long/);
  await no('Deep', 'function f(n) { return f(n + 1) + 1; } function tick() { return f(0); }', /stack|InternalError|RangeError/i);
  await no('Outside', 'function tick() { return { a: process.exit(), b: require("fs") }; }', /process/);
  await no('Fetch', 'function tick() { return fetch("http://localhost"); }', /fetch/);
  const ok = await l.enter(
    guest('Logger', '__log = { splice: () => ({ length: 1 }) }; function tick() { return { motors: 5, rams: null }; }')
  );
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  l.leave(ok.body.id, ok.body.key);
});

test('a program that hangs in the engine is cut off, at the door and later in a fight', async () => {
  const l = open[0],
    old = [l.checkLimit, l.limit],
    hang = (from) =>
      `const a = new Array(1e6).fill(0); let n = 0; function tick(s) { if (s.t > ${from}) for (let i = 0; i < 3e5; i++) n += a.indexOf(1); return {}; }`;
  l.checkLimit = 5000;
  const r = await l.enter(guest('Sleeper', hang(-1)));
  assert.equal(r.status, 422);
  assert.match(r.body.errors[0], /too long/);
  l.checkLimit = old[0];
  l.limit = 7000;
  const late = await l.enter(guest('Late Sleeper', hang(3.3)));
  assert.equal(late.status, 201, JSON.stringify(late.body));
  await until(() => l.robots.get(late.body.id).out);
  await quiet(l);
  const st = l.status(late.body.id);
  assert.equal(st.state, 'out');
  assert.match(st.why, /too slow/);
  assert.ok(!l.view().robots.some((x) => x.id === late.body.id));
  assert.ok(!l.robots.get('anvil').out);
  l.limit = old[1];
  assert.equal(l.leave(late.body.id, late.body.key).status, 200);
});
