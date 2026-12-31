// node kn.mjs t0 t1 "a b seed" : every knock and small push > 5 Ns on either machine
import fs from 'node:fs';
const mods = new URL('../..', import.meta.url).pathname.replace(/\/$/, ''),
  root = process.env.ARENA ?? mods,
  dir = process.env.ROBOTS ?? mods + '/robots';
const RAPIER = (await import(mods + '/node_modules/@dimforge/rapier3d-deterministic-compat/dist/rapier.mjs')).default,
  { getQuickJS } = await import(mods + '/node_modules/quickjs-emscripten/dist/index.mjs'),
  { Fight } = await import(root + '/sim/fight.mjs');
await RAPIER.init();
const Q = await getQuickJS();
const [t0, t1, j] = process.argv.slice(2),
  read = (n) => ({
    blueprint: JSON.parse(fs.readFileSync(`${dir}/${n}/robot.json`)),
    brain: fs.readFileSync(`${dir}/${n}/brain.js`, 'utf8'),
  }),
  [a, b, seed] = j.split(' '),
  f = new Fight([read(a), read(b)], +seed, { RAPIER, QuickJS: Q }, { noFrames: true, seconds: +t1 }),
  vz = () => f.bots.map((x) => x.main.v[2].toFixed(2)).join(' / ');
for (const k of ['knock', 'smash', 'crash']) {
  const o = Fight.prototype[k];
  f[k] = function (...x) {
    const w = vz(),
      pv = f.bots.map((q) => q.main.v[2]),
      rw = f.bots.map((q) => q.rotors[0]?.w.toFixed(0)),
      res = o.apply(this, x);
    if (f.t >= +t0 && f.bots.some((q, i) => Math.abs(q.main.v[2] - pv[i]) > 0.3)) {
      const e =
        k === 'knock'
          ? `${x[0].id} on ${x[1].part.id}${x[1].rotor ? '*' : ''} out ${x[3].map((v) => v.toFixed(2)).join(' ')} at ${x[2].map((v) => v.toFixed(2)).join(' ')} bite ${x[6].toFixed(2)}`
          : k === 'smash'
            ? `${x[2].id} on ${x[3].part.id}`
            : '';
      console.log(
        f.t.toFixed(3),
        k,
        e,
        `vz ${w} -> ${vz()} rotors ${rw.join('/')} -> ${f.bots.map((q) => q.rotors[0]?.w.toFixed(0)).join('/')}`
      );
    }
    return res;
  };
}
while (f.advance());
f.free();
