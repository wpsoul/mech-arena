#!/usr/bin/env node
// Animality, command line for agents: check, measure, fit, bones, model, walk, move, fight, series, speed, pack.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule } from 'quickjs-emscripten';
import { admit, LIMIT, MODEL } from './sim/entry.mjs';
import { build, body } from './sim/design.mjs';
import { Fight } from './sim/fight.mjs';
import { makeBrain } from './sim/brain.mjs';
import { report } from './sim/report.mjs';
import { World, DT } from './sim/world.mjs';
import { Tree } from './sim/tree.mjs';
import { Mover, seat, ROLL, ROLL3, UNDER, extent } from './sim/walk.mjs';
import { both, DRILL, stumbles, steadier, worth, rough } from './sim/even.mjs';
import { legOf, pack, unpack, readGlb } from './sim/model.mjs';
import { bones } from './sim/bones.mjs';
import { tab } from './tab.mjs';
const KIT = typeof __KIT__ === 'undefined' ? null : __KIT__,
  HERE = path.dirname(fileURLToPath(import.meta.url)),
  SITE = String(process.env.ARENA_SITE ?? KIT?.site ?? 'http://localhost:8799/creatures').replace(/\/$/, ''),
  [cmd, ...args] = process.argv.slice(2),
  opt = {},
  pos = [];
for (let i = 0; i < args.length; i++)
  if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
  else pos.push(args[i]);
const quit = (s) => {
    console.error(s);
    process.exit(1);
  },
  r1 = (v, k = 1) => Math.round(v * 10 ** k) / 10 ** k,
  read = (p) => new Uint8Array(fs.readFileSync(p)),
  T = (b) => new TextDecoder().decode(b),
  PARTS = ['robot.json', 'program.js', 'model.glb', 'model-lite.glb'];
function load(where = quit(`${cmd} <robot>`)) {
  // a folder, a packed .creature file, or the name of a robot of the arena
  let p = path.resolve(where);
  const F = {};
  if (!fs.existsSync(p) && fs.existsSync(path.resolve('robots', where, 'robot.json'))) p = path.resolve('robots', where);
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
    for (const n of PARTS) if (fs.existsSync(path.join(p, n))) F[n] = read(path.join(p, n));
    if (!F['robot.json']) quit(`${p} has no robot.json.`);
    return { F, dir: p, name: path.basename(p) };
  }
  if (fs.existsSync(p)) {
    const f = unpack(read(p));
    if (!f) quit(`${p} is not a packed robot.`);
    return { F: f, dir: path.dirname(p), name: path.basename(p).replace(/\.\w+$/, '') };
  }
  const w = where.toLowerCase();
  for (const n of ['robot.json', 'program.js']) {
    const own = path.join(HERE, 'creatures', n === 'robot.json' ? `${w}.json` : `${w}.js`);
    if (KIT?.robots[w]) F[n] = new TextEncoder().encode(KIT.robots[w][n]);
    else if (fs.existsSync(own)) F[n] = read(own);
  }
  if (!F['robot.json']) quit(`No robot at ${where}.`);
  return { F, dir: path.resolve('.'), name: w, stock: true };
}
const hash = (F) => {
    const h = crypto.createHash('sha256');
    for (const n of PARTS) if (F[n]) h.update(n).update(F[n]);
    return h.digest('hex').slice(0, 24);
  },
  look = (F) => {
    const h = crypto.createHash('sha256');
    for (const n of ['model.glb', 'model-lite.glb']) if (F[n]) h.update(F[n]);
    const j = JSON.parse(T(F['robot.json']));
    h.update(JSON.stringify([j.model, j.legs, j.limbs, j.body]));
    return h.digest('hex').slice(0, 24);
  };
function check(r, loud = true, model = true, home = true) {
  const a = admit(r.F, { model, home });
  if (opt.parts && !a.body && a.file?.body)
    try {
      a.body = build(a.file);
    } catch {}
  if (loud) {
    for (const e of a.errors) console.log(`ERROR    ${e}`);
    if (a.body) {
      const b = a.body;
      console.log(`${a.file.name}: ${r1(b.mass)} of ${LIMIT.mass} kg, ${b.joints} joints, ${b.legs.length || 'no'} legs`);
      if (opt.parts)
        for (const l of b.links)
          console.log(
            `  ${l.name.padEnd(18)} ${String(r1(l.m, 2)).padStart(7)} kg${l.top ? `  ${Math.round(l.top)} Nm at the joint, ${l.vmax} rad/s, ${r1(l.lo, 2)} to ${r1(l.hi, 2)} rad` : ''}${l.tube ? `, tube holds ${Math.round(l.tube.bend)} Nm` : ''}`
          );
    }
    console.log(
      !a.errors.length
        ? 'MAY FIGHT'
        : a.body && a.errors.every((e) => /3D model.*is missing/.test(e))
          ? 'THE DESIGN IS ALLOWED. Only its 3D model is missing.'
          : 'NOT ALLOWED YET'
    );
  }
  return a;
}
const stop = (a) => {
  for (const e of a.errors) console.log(`ERROR    ${e}`);
  if (a.errors.length) quit('NOT ALLOWED YET');
  return a.file;
};
async function bout(files, seed) {
  const Q = await Promise.all([newQuickJSWASMModule(), newQuickJSWASMModule()]),
    f = new Fight({ files, brains: files.map((x, i) => makeBrain(Q[i], x.program, seed * 7 + i)), seed, record: false });
  while (f.tick());
  return f;
}
async function move(f) {
  // the robot's own program in the hall, against a rival that stands still: where does it get to, how does it lie, what does it hit
  const files = [f, { ...stop(check(load(opt.with ?? 'maw'), false, false)), program: 'function tick() {}' }],
    Q = await Promise.all([newQuickJSWASMModule(), newQuickJSWASMModule()]),
    F = new Fight({
      files,
      brains: files.map((x, i) => makeBrain(Q[i], x.program, i)),
      seed: +(opt.seed ?? 1),
      record: false,
      drill: true,
    }),
    [a, b] = F.bots,
    t = a.tree,
    far = () => Math.hypot(t.p[0] - b.tree.p[0], t.p[1] - b.tree.p[1]),
    T0 = performance.now(),
    D = 57.3;
  if (opt.flip) {
    const [, , s, c] = t.o;
    t.o.set([c, s, 0, 0]);
    t.kin();
    t.p[2] -= extent(t).low - 0.01;
    t.kin();
    t.speeds();
  }
  let was = [...t.p],
    met = -1,
    way = 0,
    all = 0;
  const last = [...t.q],
    side = last.map(() => 0),
    turns = last.map(() => 0); /* how often each joint turns round */
  console.log('second  goes   to rival  body height   nose up  left up  pressure');
  for (let s = 1; s <= +(opt.seconds ?? 12); s++) {
    let lo = 9,
      hi = -9,
      q = [...t.p],
      d = 0;
    for (let k = 0; k < 50; k++) {
      F.tick();
      lo = Math.min(lo, t.p[2]);
      hi = Math.max(hi, t.p[2]);
      if (k % 10 === 9) {
        d += Math.hypot(t.p[0] - q[0], t.p[1] - q[1]);
        q = [...t.p];
      }
      if (met < 0 && a.touch > 0) met = F.t;
      all += t.full.reduce((x, y) => x + y, 0);
      for (let i = 1; i < last.length; i++) {
        const d = t.q[i] - last[i];
        if (Math.abs(d) > 0.01) {
          if (side[i] && Math.sign(d) !== side[i]) turns[i]++;
          side[i] = Math.sign(d);
          last[i] = t.q[i];
        }
      }
    }
    way += d;
    if (!Number.isFinite(lo)) quit('The robot flew apart while it moved. See: check <robot> --parts');
    const R = t.R,
      c = (x, n) => String(x).padStart(n);
    console.log(
      `${c(s, 4)} ${c(r1(Math.hypot(t.p[0] - was[0], t.p[1] - was[1]), 2).toFixed(2), 7)} m ${c(r1(far(), 2).toFixed(2), 7)} m   ${r1(lo, 2).toFixed(2)} to ${r1(hi, 2).toFixed(2)} m ${c(Math.round(Math.atan2(R[2], Math.hypot(R[0], R[1])) * D), 6)}° ${c(Math.round(Math.atan2(R[5], R[8]) * D), 7)}° ${c(Math.round(a.pressure * 100), 8)} %`
    );
    was = [...t.p];
  }
  const n = +(opt.seconds ?? 12),
    H = a.stats.hits;
  console.log(
    `\n${met < 0 ? 'never touched the other one' : `reached the other one after ${r1(met)} s`}, ${r1(way, 1)} m of way in ${n} s, ${r1(all / (50 * n))} of ${t.links.length - 1} motors at their limit on average, ${H.length} bites and stabs, the deepest ${r1(Math.max(0, ...H.map((h) => h.depth)) * 100)} cm, ${r1((performance.now() - T0) / 1000 / n, 2)} s of computing for a second of the fight`
  );
  {
    const shake = turns
      .map((x, i) => [x / n, t.links[i]?.name])
      .filter((x) => x[0] > 10)
      .sort((p, q) => q[0] - p[0]);
    console.log(
      shake.length
        ? `TREMBLES: ${shake
            .slice(0, 5)
            .map((x) => `${x[1]} turns round ${Math.round(x[0])} times a second`)
            .join(', ')}`
        : 'no joint trembles'
    );
  }
  if (a.note) console.log(`ERROR    its program stopped: ${a.note}`);
  for (const l of a.logs.slice(0, 40)) console.log(`log ${l}`);
}
// --- the arena itself, in a browser: for models, drawings and the measurement
const PAGE = process.env.ARENA_SITE ? SITE : (KIT?.page ?? SITE); // where the files of its page lie
async function page() {
  const near = path.join(HERE, 'arena');
  if (fs.existsSync(path.join(near, 'index.html'))) return near;
  /* the arena lies beside this file, as in the Forge project */ const dir = path.join(
    os.tmpdir(),
    `animality-${crypto.createHash('sha256').update(PAGE).digest('hex').slice(0, 10)}`
  );
  let list;
  try {
    const r = await fetch(`${PAGE}/files.json`);
    if (r.status === 404 && PAGE !== SITE)
      quit(`The arena has changed since this file was made. Fetch the new one: curl -O ${SITE}/animality.mjs`);
    if (!r.ok) throw new Error(r.status);
    list = await r.json();
  } catch (e) {
    quit(`${SITE} does not answer (${e.cause?.code ?? e.message}). This command needs the arena once, to fetch its page.`);
  }
  await Promise.all(
    Object.entries(list).map(async ([n, [size, sum]]) => {
      const p = path.join(dir, ...n.split('/'));
      if (!p.startsWith(dir + path.sep)) return;
      if (
        fs.existsSync(p) &&
        fs.statSync(p).size === size &&
        crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').startsWith(sum)
      )
        return;
      const r = await fetch(`${PAGE}/${n}`);
      if (!r.ok) quit(`${PAGE}/${n}: ${r.status}`);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, new Uint8Array(await r.arrayBuffer()));
    })
  );
  return dir;
}
async function work(job, files, { query = '', size = [1600, 900], scale = 1, out, minutes = 6 }) {
  // gives the page a job and waits for what it sends back
  const x = await tab(job, files, {
    dir: await page(),
    query,
    size,
    scale,
    port: +(opt.port ?? 0),
    host: opt.phone ? '0.0.0.0' : '127.0.0.1',
    launch: !opt.phone && !opt.browser,
    onfile: (n, d) => {
      fs.mkdirSync(out, { recursive: true });
      fs.writeFileSync(path.join(out, n), d);
    },
  });
  if (opt.phone)
    console.log(
      `Open this on the phone, in the same network:\n${Object.values(os.networkInterfaces())
        .flat()
        .filter((a) => a.family === 'IPv4' && !a.internal)
        .map((a) => `  ${x.at(a.address)}`)
        .join('\n')}`
    );
  else if (!x.opened)
    console.log(
      `${opt.browser ? '' : 'Chrome was not found. '}Open this in a browser on this computer and leave it in front:\n  ${x.at('localhost')}`
    );
  const late = setTimeout(
      () =>
        x.fail(
          `No answer from the browser in ${minutes} minutes. ${os.loadavg()[0] > os.cpus().length ? 'This computer is very busy now: close other work and run it again.' : 'Run it again, or with --browser in a browser of your own.'}`
        ),
      minutes * 60000
    ),
    r = await x.end;
  clearTimeout(late);
  await x.close();
  if (!r.ok) quit(`The page reports: ${r.error}`);
  return r;
}
const raw = (p) => {
  const b = read(p ?? quit('Which .glb file?'));
  try {
    readGlb(b);
  } catch (e) {
    quit(e.message);
  }
  return b;
};

if (cmd === 'kit' && KIT)
  for (const [f, t] of Object.entries(KIT.files)) {
    const p = path.resolve(f);
    if (fs.existsSync(p)) {
      console.log(`kept     ${f}`);
      continue;
    }
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, t);
    console.log(`written  ${f}`);
  }
else if (cmd === 'check') process.exitCode = check(load(pos[0])).errors.length ? 1 : 0;
else if (cmd === 'measure') {
  // a raw model on a grid in metres, to read the places of its joints
  const b = raw(pos[0]),
    out = path.resolve(opt.out ?? path.dirname(path.resolve(pos[0]))),
    skin = { scale: +(opt.scale ?? 1), turn: +(opt.turn ?? 0), move: opt.move ? String(opt.move).split(',').map(Number) : [0, 0, 0] },
    r = await work({ kind: 'measure', skin }, { 'raw.glb': b }, { out, size: [900, 900] });
  if (opt.pieces)
    for (const g of r.loose)
      console.log(
        `  ${String(g.triangles).padStart(7)} triangles  from ${g.from.map((x) => x.toFixed(2)).join(', ')}  to ${g.to.map((x) => x.toFixed(2)).join(', ')}  ${g.name}`
      );
  console.log(
    `${r.triangles.toLocaleString('en-US')} triangles, ${r.materials} materials, ${r.loose.length === 60 ? '60 or more' : r.loose.length} loose pieces (--pieces lists them)\nfrom ${r.from} to ${r.to} m\ntouches the floor at ${r.touchesFloorAt.map((p) => `[${p}]`).join(' ')}\n"skin": ${JSON.stringify(skin)}\n${path.join(out, 'measure.jpg')}`
  );
} else if (cmd === 'fit') {
  // places of the joints on the model -> the numbers of the legs
  const j = JSON.parse(fs.readFileSync(pos[0] ?? quit('fit <joints.json>'), 'utf8')),
    legs = [],
    pose = {};
  for (const [n, p] of Object.entries(j)) {
    if (!/^l\d+$/.test(n) || !p.hip || !p.knee || !p.foot)
      quit('joints.json: { "l1": { "hip": [x,y,z], "knee": [x,y,z], "foot": [x,y,z] }, "l2": ... }, left legs from front to back');
    const r = legOf(p, p.coxa ?? 0.03);
    legs.push({ ...r.leg, home: [r1(p.foot[0], 3), r1(p.foot[1], 3)] });
    for (const [k, v] of Object.entries(r.pose)) pose[`${n}.${k}`] = v;
    if (r.aside > 0.04)
      console.log(
        `${n}: its knee stands ${Math.round(r.aside * 100)} cm beside the line from hip to foot. A leg of the format bends in one plane: the model will be pulled straight there. Build the leg as a limb when it has to bend otherwise.`
      );
  }
  console.log(JSON.stringify({ legs, skin: { pose } }, null, 1));
} else if (cmd === 'bones') {
  // the skeleton as a .glb to model over
  const r = load(pos[0]),
    f = JSON.parse(T(r.F['robot.json']));
  let b;
  try {
    b = build(f);
  } catch (e) {
    quit(`The design cannot be built: ${e.message}`);
  }
  const x = bones(f, b),
    out = path.resolve(opt.out ?? path.join(r.dir, 'bones.glb'));
  fs.writeFileSync(out, x.glb);
  console.log(
    `${out}\nEvery part in its place, in metres. Model over it, keep the names, one object or more for each part.\nJoints in the arena's axes, x forward, y left, z up. In a .glb that is z forward, x left, y up; in Blender -y forward, x left, z up.`
  );
  for (const p of x.places)
    console.log(
      `  ${p.name.padEnd(18)} ${p.joint.map((v) => v.toFixed(3).padStart(7)).join(' ')}${p.axis ? `   turns about ${p.axis.join(', ')}` : ''}`
    );
} else if (cmd === 'model') {
  // the raw model cut at the joints, one version for computers and one for phones
  const r = load(pos[0]),
    b = raw(pos[1]),
    l = pos[2] ? raw(pos[2]) : null,
    d = JSON.parse(T(r.F['robot.json']));
  if (d.model !== 'own') quit('Set "model": "own" in robot.json first.');
  try {
    build(d);
  } catch (e) {
    quit(`The design cannot be built: ${e.message}`);
  }
  const x = await work(
    { kind: 'model' },
    { 'robot.json': r.F['robot.json'], 'raw.glb': b, ...(l ? { 'raw-lite.glb': l } : {}) },
    { out: r.dir, size: [900, 900] }
  );
  console.log(`from ${x.triangles.toLocaleString('en-US')} triangles\n${x.notes.join('\n')}`);
  for (const e of x.errors) console.log(`ERROR    ${e}`);
  if (x.errors.length) process.exitCode = 1;
  else
    console.log(
      ['look.jpg', 'look-round.jpg', 'bent.jpg', 'bent-round.jpg', 'look-phone.jpg'].map((n) => path.join(r.dir, n)).join('\n') +
        '\nLook at all five: every shape of the design must lie in its part of the model, no piece may hang on the wrong part when the joints are bent, and the phone version (look-phone.jpg) may have no holes.'
    );
} else if (cmd === 'walk') {
  // does it stand, walk, turn, leap and get up by itself
  const f = stop(check(load(pos[0]), false, false));
  if ((f.legs ?? []).length < 2) {
    console.log('It has no walk of its own from the arena: its program moves it. Here is what that looks like.\n');
    await move(f);
    process.exit();
  }
  const one = (rolling = f.rolling, x = 0) => {
      const w = new World({ half: 60, chamfer: 3 }),
        b = body({ ...f, rolling }),
        t = new Tree(b.links),
        bot = { tree: t, body: b, team: 0, at: new Map(b.links.map((l, i) => [l.uid, i])) };
      w.add(t, 0);
      bot.move = new Mover(bot);
      seat(bot, x);
      const run = (s, on) => {
        for (let e = 0; e < s / DT; e++) {
          if (e % 2 === 0) bot.move.run(2 * DT);
          w.step();
          if (!Number.isFinite(t.p[2])) throw new Error('flew apart');
          on?.();
        }
      };
      return { bot, t, w, run };
    },
    A = one(),
    { bot, t, run } = A,
    say = (n, s, c) => {
      Object.assign(bot.move.cmd, { x: 0, y: 0, turn: 0 }, c);
      const a = [...t.p],
        h = bot.move.heading();
      let lo = 9,
        hi = -9,
        tilt = 0,
        sure = 0,
        k = 0,
        turned = 0,
        was = h;
      run(s, () => {
        lo = Math.min(lo, t.p[2]);
        hi = Math.max(hi, t.p[2]);
        tilt = Math.max(tilt, Math.acos(Math.min(1, t.R[8])));
        sure += t.full.reduce((x, y) => x + y, 0);
        k++;
        const now = bot.move.heading();
        let d = now - was;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        turned += d;
        was = now;
      });
      const d = [t.p[0] - a[0], t.p[1] - a[1]],
        C = Math.cos(h),
        S = Math.sin(h);
      console.log(
        `${n.padEnd(20)} forward ${r1((C * d[0] + S * d[1]) / s, 2)} m/s, left ${r1((C * d[1] - S * d[0]) / s, 2)} m/s, turned ${r1(turned / s, 2)} rad/s, height ${r1(lo, 2)} to ${r1(hi, 2)} m, tilt up to ${Math.round(tilt * 57.3)} degrees, motors at their limit ${r1(sure / k)}`
      );
      return tilt;
    };
  let fell = null;
  try {
    for (const [n, s, c] of DRILL(f)) if (say(n, s, c) > 1.05) fell ??= n;
    const x0 = [...t.p],
      h = bot.move.heading();
    if (bot.move.jump([t.p[0] + Math.cos(h) * 1.6, t.p[1] + Math.sin(h) * 1.6, 0.6], 0.5)) {
      let z = 0;
      run(1.8, () => {
        z = Math.max(z, t.p[2]);
      });
      console.log(
        `leaps                ${r1(Math.hypot(t.p[0] - x0[0], t.p[1] - x0[1]), 2)} m of 1.6 asked, ${r1(z, 2)} m high, ${t.R[8] > 0.8 ? 'lands on its feet' : t.R[8] > 0.2 ? 'lands crooked' : 'lands on its back'}`
      );
    }
  } catch (e) {
    if (e.message !== 'flew apart') throw e;
    quit(
      'The robot flew apart while it moved. Usual reasons: a part much lighter than its neighbours, a very strong ram on a very light piece, or two shapes that lie inside each other. See: check <robot> --parts'
    );
  }
  const tell = (r) =>
      Object.entries(r)
        .map(([n, x]) => `${{ walk: 'walking', run: 'running', bend: 'in a bend', turn: 'turning' }[n]} ${r1(x.sway)}`)
        .join(', '),
    g = both(f);
  const bad = fell || stumbles(g);
  if (fell) console.log(`FALLS OVER           for the first time when it ${fell}`);
  console.log(
    `${stumbles(g) ? 'STUMBLES' : 'goes evenly'.padEnd(8)}`.padEnd(20),
    `body sways by degrees: ${tell(g)}; most ${Math.round(Math.max(...Object.values(g).map((x) => x.peak)))}. All in all ${Math.round(rough(g))}, up to 45 is good`
  );
  if (bad || opt.steady) {
    console.log('                     looking for a steadier stance, 40 s ...');
    const b = steadier(f, +(opt.seconds ?? 40)),
      less = structuredClone(b.f);
    less.legs.forEach((l) => {
      l.rams = l.rams.map((x) => (+x.slice(1) > 1 ? x[0] + (x.slice(1) - 1) : x));
    });
    let c = null;
    try {
      c = both(less);
    } catch {}
    if (!b.firm)
      console.log(
        `                     none of ${b.tries} keeps it on its feet. Feet further apart, a lower or lighter body, shorter legs and a lower "speed" help. Or let the program drive the legs itself.`
      );
    else if (!fell && rough(b.r) > rough(g) - 3)
      console.log(
        `                     none of ${b.tries} is better. Longer legs, a shorter or lighter body and a lower "speed" help. Or let the program drive the legs itself.`
      );
    else {
      console.log(
        `                     ${b.tries} tried. This one: all in all ${Math.round(rough(b.r))}, body sways by degrees: ${tell(b.r)}. Put it into robot.json:\n  "stand": ${b.f.stand}, ${b.f.low ? `"low": ${b.f.low}, ` : ''}"speed": ${b.f.speed}, "turn": ${b.f.turn}\n${b.f.legs.map((l, i) => `  leg ${i + 1}: "home": [${l.home.join(', ')}], "sweep": ${l.sweep}`).join('\n')}`
      );
      if (c && rough(c) < rough(b.r) - 2)
        console.log(
          `  With the rams of the legs one size smaller (${less.legs[0].rams.join(', ')}) even ${Math.round(rough(c))}: light legs step faster, but push less in a fight.`
        );
      if (rough(b.r) > 45) console.log('                     Still not good. Longer legs or a shorter body help.');
    }
  }
  const rise = (rolling) => {
    const B = one(rolling);
    let up = -1,
      time = 0;
    try {
      B.run(0.5);
      B.t.p[2] += 0.5;
      B.t.o.set([1, 0, 0, 0]);
      B.t.v.fill(0);
      B.t.kin();
      B.t.speeds();
      B.run(8, () => {
        time += DT;
        if (up < 0 && time > 0.8 && B.t.R[8] > 0.8 && B.bot.move.mode === 'walk') up = time;
      });
    } catch {
      return -1;
    }
    return up;
  };
  let up = rise(f.rolling);
  if (up >= 0) console.log(`on its back          is on its feet again after ${r1(up)} s`);
  else {
    // other ways to roll over, those of the arena's robots first, then small changes of them
    const three = !!f.legs[0].thigh,
      base =
        f.legs[0].kind === 'under'
          ? [
              UNDER,
              [3.31, -0.51, 1.53, 0.63, -0.63, -1.82, 2.14, 0.08, 0.47],
              [2.46, -0.11, 2.02, 0.89, -0.54, -1.94, 2.38, -0.93, 0.21],
              [1.5, -0.05, 0.03, 0.34, 0.27, -1.6, 1.6, -0.9, 0.96],
            ]
          : three
            ? [ROLL3]
            : [ROLL, [-0.06, 0.67, 1.02, 0.47, -0.56, -1.72, -2.82, 1.95, -3.75]];
    let best = null,
      n = 0,
      seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (; n < 40 && !best; n++) {
      const z = n < base.length ? base[n] : base[n % base.length].map((v) => r1(v + (rnd() - 0.5) * 0.9, 2));
      if (rise(z) >= 0) best = z;
    }
    console.log(
      best
        ? `on its back          gets up with other numbers. Put this into robot.json: "rolling": ${JSON.stringify(best)}`
        : `on its back          does not get up by itself, ${n} ways tried: after 16 s on its back it has lost. ${f.legs[0].kind === 'under' ? 'A round back and hips that open wide (sweep 100 to 140) help' : 'Longer legs, wider limits of thigh and femur, stronger rams or less weight high up help'}. Or let the program do it, with its legs, a tail, a neck.`
    );
  }
} else if (cmd === 'move') await move(stop(check(load(pos[0]), false, false)));
else if (cmd === 'fight' || cmd === 'series') {
  if (pos.length < 2) quit(`${cmd} <robot A> <robot B> [--seed 1]${cmd === 'series' ? ' [--rounds 6]' : ' [--out folder]'}`);
  const R = pos.slice(0, 2).map(load),
    files = R.map((r) => {
      const { own, ...f } = stop(check(r, false, false));
      return f;
    }),
    n = cmd === 'series' ? +(opt.rounds ?? 6) : 1,
    s0 = +(opt.seed ?? 1),
    wins = [0, 0, 0];
  let f, swap;
  for (let i = 0; i < n; i++) {
    swap = cmd === 'series' && i % 2 === 1;
    f = await bout(swap ? [files[1], files[0]] : files, s0 + i);
    const w = f.over.winner < 0 ? 2 : swap ? 1 - f.over.winner : f.over.winner,
      legs = f.bots.map((b) => b.limbs),
      gone = f.bots.map((b) => b.all.filter((g) => !g.hp).map((g) => g.name)),
      side = swap ? [1, 0] : [0, 1];
    wins[w]++;
    console.log(
      `seed ${s0 + i}${swap ? ' (sides changed)' : ''}: ${w === 2 ? 'draw' : `${files[w].name} wins`}, ${f.over.how}, ${Math.round(f.over.time)} s, points ${side.map((k) => f.over.points[k]).join(' : ')}, legs and limbs lost ${side.map((k) => legs[k]).join(' : ')}${gone.flat().length ? `, destroyed ${side.map((k) => gone[k].join('+') || '-').join(' : ')}` : ''}`
    );
    for (const b of f.bots) if (b.note) console.log(`  program of ${b.file.name} failed: ${b.note}`);
    const O = swap ? [R[1], R[0]] : R,
      dir = path.resolve(
        n > 1
          ? path.join(opt.out ?? 'fights', `${O[0].name}-${O[1].name}-${s0 + i}`)
          : (opt.out ?? path.join('fights', `${O[0].name}-${O[1].name}-${s0}`))
      );
    fs.mkdirSync(dir, { recursive: true });
    for (const k of [0, 1]) {
      const p = path.join(dir, `${O[k].name}${k && O[0].name === O[1].name ? '-b' : ''}.md`);
      fs.writeFileSync(p, report(f, k));
      if (n === 1) console.log(p);
    }
  }
  if (n > 1)
    console.log(
      `Reports of every fight: ${path.resolve(opt.out ?? 'fights')}\nOne of them again, to the last step: fight <A> <B> --seed N, with A and B the other way round where the sides were changed.\n${files[0].name} ${wins[0]} : ${wins[1]} ${files[1].name}${wins[2] ? `, ${wins[2]} draws` : ''}`
    );
} else if (cmd === 'speed') {
  // against the robots of the arena on this computer, as a computer shows it and as a phone does
  const r = load(pos[0]);
  stop(check(r, false));
  const res = {},
    common = { kind: 'speed', frames: +(opt.frames ?? 40), budget: +(opt.budget ?? 12000) },
    F = Object.fromEntries(Object.entries(r.F).map(([k, v]) => [k, Buffer.from(v)]));
  for (const [n, q, size, scale] of opt.phone
    ? [['phone', '&arena&lite=1', [390, 844], 3]]
    : [
        ['computer', '&arena&lite=0', [1600, 900], 1],
        ['phone version', '&arena&lite=1', [390, 844], 3],
      ]) {
    const x = (res[n] = await work(common, F, { query: q, size, scale, out: path.join(r.dir, 'speed') }));
    console.log(
      `${n.padEnd(14)} ${x.ms} ms a picture (${Math.round(1000 / x.ms)} fps), with the robots of the arena ${x.standard} ms (${Math.round(1000 / x.standard)} fps): ${x.ratio <= 1 ? 'no slower' : `${Math.round((x.ratio - 1) * 100)} % slower`}, slowest pictures ${x.slowest} ms, ${x.size.join(' x ')}\n${''.padEnd(14)} ${x.fight} s to compute a second of its fight, ${x.think} times a fight of the arena's robots, 4 times at most${x.quick ? '' : ': TOO MUCH'}`
    );
    if (n === 'computer' || opt.phone) console.log(`graphics       ${x.card}`);
  }
  const all = Object.values(res),
    weak = all.some((x) => x.software),
    ok = all.every((x) => x.pass) && !weak;
  if (!opt.phone) fs.writeFileSync(path.join(r.dir, 'speed.json'), JSON.stringify({ look: look(r.F), ok, ...res }, null, 1));
  console.log(
    weak
      ? 'NOT MEASURED: this computer draws without a graphics card. Run it with --browser on a computer that has one.'
      : ok
        ? 'FAST ENOUGH'
        : `TOO SLOW: ${all.every((x) => x.light) ? '' : 'fewer triangles, fewer materials and fewer separate parts of the model. '}${all.every((x) => x.quick) ? '' : 'fewer joints and shapes in the design, or a shorter program. '}Then run it again. Close other programs first: they disturb the measurement.`
  );
  console.log(`Pictures from the arena: ${path.join(r.dir, 'speed')}`);
  if (!ok) process.exitCode = 1;
} else if (cmd === 'pack') {
  const r = load(pos[0]);
  const a = check(r, true, true, false);
  if (a.errors.length) process.exit(1);
  if (a.file.model === 'own') {
    const p = path.join(r.dir, 'speed.json'),
      m = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
    if (!m || m.look !== look(r.F))
      quit(`The speed of this robot has not been measured${m ? ' since its body changed' : ''}. Run: speed ${pos[0]}`);
    if (!m.ok) quit('It did not pass the measurement of speed.');
  }
  const F = Object.fromEntries(PARTS.filter((n) => r.F[n] && (a.file.model === 'own' || !/glb$/.test(n))).map((n) => [n, r.F[n]])),
    out = path.resolve(
      opt.out ??
        path.join(
          r.dir,
          `${
            a.file.name
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, '') || 'robot'
          }.creature`
        )
    );
  fs.writeFileSync(out, pack(F));
  console.log(`${out}  ${r1(fs.statSync(out).size / 1048576)} MB\nTo see it fight: ${SITE}/#upload`);
} else
  console.log(
    `Animality\n  check <robot> [--parts]              does it keep the rules, what does it weigh\n  measure <raw.glb> [--scale --turn --move x,y,z --pieces]   the raw 3D model on a grid in metres\n  fit <joints.json>                    joints read off that grid -> the numbers of the legs\n  bones <robot>                        the skeleton as a .glb, every part named: for modelling the body yourself\n  model <robot> <raw.glb> [light.glb]  cuts the model at the joints, makes the versions for computers and phones\n  walk <robot> [--steady]              the walk of the arena, for four legs and more: does it stumble, and a steadier stance\n  move <robot> [--seconds 12 --with maw --flip]   its own program alone: where it gets to and how it lies; --flip begins on its back\n  fight <A> <B> [--seed 1]             one fight and a report for each\n  series <A> <B> [--rounds 6 --seed 1]  several fights, the sides change, a report of each\n  speed <robot> [--browser] [--phone]  how fast it is drawn, on this computer or on a real phone\n  pack <robot>                         one .creature file to bring to the arena${KIT ? '\n  kit                                  writes the guide and two sparring partners here' : ''}\nRobots of the arena: orb, maw. ${MODEL.full.triangles.toLocaleString('en-US')} triangles at most, ${MODEL.lite.triangles.toLocaleString('en-US')} for phones.`
  );
