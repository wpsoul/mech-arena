#!/usr/bin/env node
// Mech Arena, command line: check, draw, pack, fight, series, serve.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { newQuickJSWASMModule } from 'quickjs-emscripten';
import { league } from './sim/build.mjs';
import { admit } from './sim/entry.mjs';
import { Fight } from './sim/fight.mjs';
import { report } from './sim/report.mjs';
const KIT = typeof __KIT__ === 'undefined' ? null : __KIT__; // the arena as one file, made by tools/kit.mjs: rules and sparring partners travel inside
const HERE = path.dirname(fileURLToPath(import.meta.url)),
  SITE = String(process.env.ARENA_SITE ?? KIT?.site ?? 'http://localhost:8790').replace(/\/$/, ''),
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
  r1 = (v) => Math.round(v * 10) / 10;

export function load(where) {
  // a folder with robot.json, a .json / .mech file, or the name of a robot in robots/
  let p = path.resolve(where);
  if (!fs.existsSync(p)) p = path.join(HERE, 'robots', where);
  if (!fs.existsSync(p) && Object.hasOwn(KIT?.robots ?? {}, where))
    return { ...KIT.robots[where], file: path.resolve('robots', where, 'robot.json') };
  if (!fs.existsSync(p)) quit(`No robot at ${where}`);
  if (fs.statSync(p).isDirectory()) p = path.join(p, 'robot.json');
  let blueprint;
  try {
    blueprint = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    quit(`${p}: ${e.message}`);
  }
  let brain = blueprint.brainSource;
  if (!brain) {
    const b = path.join(path.dirname(p), path.basename(blueprint.brain ?? 'brain.js'));
    if (!fs.existsSync(b)) quit(`No control program: ${b}`);
    brain = fs.readFileSync(b, 'utf8');
  }
  return { blueprint, brain, file: p };
}
function run(m, r) {
  // the weapon alone from standstill, with the motor, the air and the battery of the fight: how fast it really gets, how soon, what it draws
  const d = m.drives[r.drive],
    packs = m.stats.battery,
    supply = m.parts.filter((p) => p.type === 'battery').reduce((n, p) => n + p.item.peak, 0) || 1,
    dt = 1 / 250;
  let w = 0,
    t = 0,
    P = 0;
  const log = [0];
  for (; t < 20; t += dt) {
    const wm = w * d.ratio;
    const sag = 0.98 * Math.max(0.4, 1 - (0.25 * P) / supply);
    let T = Math.min(d.stall * (1 - wm / (d.w0 * sag)), (d.peak / d.w0) * 4);
    if (T * wm > d.peak) T = d.peak / wm;
    P = Math.max(0, T * wm) + (T / d.stall) ** 2 * d.peak * 1.4 + 20;
    const drag = 0.15 + 0.06 * w * w * r.rmax ** 4 * (r.rmax + r.width / 1000);
    w += ((T * d.ratio * d.eff - drag) * dt) / r.J;
    log.push(w);
  }
  const i = log.findIndex((x) => x >= 0.9 * w);
  return { tip: w * r.rmax, share: w / r.top, soon: i * dt, lasts: (packs * 3600) / P };
}
function check(where, loud = true) {
  const r = load(where),
    c = admit({ ...r.blueprint, brainSource: r.brain }, RAPIER);
  if (loud) {
    for (const e of c.errors) console.log(`ERROR    ${e}`);
    for (const w of c.warnings) console.log(`WARNING  ${w}`);
    const s = c.model?.stats;
    if (s) {
      console.log(
        `${c.model.name}: ${s.mass.toFixed(2)} of ${league.maxMass} kg, worth $${Math.round(s.cost)}, ${s.size.map(Math.round).join(' x ')} mm, centre of mass x ${Math.round(s.com[0])} y ${Math.round(s.com[1])} z ${Math.round(s.com[2] - s.min[2])} mm above the floor, top speed ${r1(s.topSpeed)} m/s, ground clearance ${r1(s.clearance)} mm, battery ${s.battery} Wh`
      );
      for (const x of s.rotors) {
        const real = run(
          c.model,
          c.model.rotors.find((q) => q.id === x.id)
        );
        console.log(
          `  rotor ${x.id}: ${r1(x.energy / 1000)} kJ at ${Math.round(x.rpm)} rpm, tip ${r1(x.tip)} m/s, but in air it settles at about ${r1(real.tip)} m/s (s.rotors.${x.id}.speed ${Math.round(real.share * 100) / 100}) and has 90 % of that after ${r1(real.soon)} s; turning it, without driving, empties the battery in ${Math.round(real.lasts)} s, ${x.teeth} teeth ${r1(x.toothHeight)} mm high, ${r1(x.width)} mm wide, shaft holds ${Math.round(x.shaft / 1000)} kN`
        );
      }
      for (const h of c.model.hinges)
        console.log(
          `  hinge ${h.id}: ${r1(h.range[0] * 57.2958)} to ${r1(h.range[1] * 57.2958)} degrees, pin holds ${r1(h.capacity / 1000)} kN${(s.arms.find((a) => a.id === h.id)?.energy ?? 0) > 0 ? `, up to ${r1(s.arms.find((a) => a.id === h.id).energy / 1000)} kJ a stroke` : ''}`
        );
      if (opt.joints)
        for (const l of c.model.links) console.log(`  joint ${l.a} + ${l.b}: ${l.text}, holds ${r1(l.capacity / 1000)} kN (${l.weak})`);
      if (opt.bill)
        for (const b of c.model.bill)
          console.log(`  ${b.id.padEnd(16)} ${String(r1(b.mass)).padStart(6)} kg  $${String(Math.round(b.cost)).padStart(5)}  ${b.what}`);
    }
    console.log(c.ok ? 'PASSED' : 'NOT ALLOWED');
  }
  return { ...c, ...r };
}
if (cmd === 'check') {
  await RAPIER.init();
  if (!pos[0]) quit('check <robot> [--bill] [--joints]');
  process.exit(check(pos[0]).ok ? 0 : 1);
} else if (cmd === 'draw') {
  await RAPIER.init();
  const c = check(pos[0] ?? quit('draw <robot> [--out file.png]'), false);
  if (!c.model) {
    c.errors.forEach((e) => console.log(`ERROR    ${e}`));
    process.exit(1);
  }
  const { sheet } = await import('./tools/raster.mjs'),
    out = path.resolve(opt.out ?? path.join(path.dirname(c.file), 'drawing.png'));
  fs.writeFileSync(out, sheet(c.model));
  console.log(out);
} else if (cmd === 'pack') {
  await RAPIER.init();
  const c = check(pos[0] ?? quit('pack <robot> [--out file.mech]'));
  if (!c.ok) process.exit(1);
  const { brain, ...bp } = c.blueprint,
    out = path.resolve(opt.out ?? path.join(path.dirname(c.file), `${bp.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.mech`));
  fs.writeFileSync(out, JSON.stringify({ ...bp, brainSource: c.brain }));
  console.log(out);
} else if (cmd === 'fight' || cmd === 'series') {
  if (pos.length < 2) quit(`${cmd} <robot A> <robot B> [--seed n] ${cmd === 'series' ? '[--rounds 5]' : '[--out folder]'}`);
  await RAPIER.init();
  const A = load(pos[0]),
    B = load(pos[1]),
    n = cmd === 'series' ? +(opt.rounds ?? 5) : 1,
    wins = { A: 0, B: 0 },
    s0 = +(opt.seed ?? 1);
  let last;
  for (let i = 0; i < n; i++) {
    const swap = cmd === 'series' && i % 2 === 1,
      QuickJS = await Promise.all([newQuickJSWASMModule(), newQuickJSWASMModule()]),
      f = new Fight(
        swap ? [B, A] : [A, B],
        s0 + i,
        { RAPIER, QuickJS },
        { noFrames: true, seconds: opt.seconds ? +opt.seconds : undefined }
      );
    f.run();
    const w = (f.over.winner === 'A') !== swap ? 'A' : 'B';
    wins[w]++;
    const out = f.bots.find((b) => b.out);
    console.log(
      `seed ${s0 + i}: ${(w === 'A' ? A : B).blueprint.name} wins, ${f.over.how}, ${f.over.t} s${out ? ` (${out.name}: ${out.out.why})` : ''}, fingerprint ${f.hash()}`
    );
    last = { f, swap };
    if (n > 1) f.free();
  }
  if (n > 1) console.log(`${A.blueprint.name} ${wins.A} : ${wins.B} ${B.blueprint.name}`);
  if (n === 1) {
    const dir = path.resolve(
      opt.out ?? path.join(HERE, 'fights', `${path.basename(path.dirname(A.file))}-${path.basename(path.dirname(B.file))}-${s0}`)
    );
    fs.mkdirSync(dir, { recursive: true });
    for (const k of [0, 1]) {
      const r = report(last.f, k),
        nm = last.f.bots[k].name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + (k && last.f.bots[0].name === last.f.bots[1].name ? '-b' : '');
      fs.writeFileSync(path.join(dir, `${nm}.md`), r.text);
      fs.writeFileSync(path.join(dir, `${nm}.json`), JSON.stringify(r.data, null, 1));
      console.log(path.join(dir, `${nm}.md`));
    }
  }
} else if (cmd === 'kit' && KIT) {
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
} else if (['enter', 'results', 'withdraw'].includes(cmd)) {
  const c = load(pos[0] ?? quit(`${cmd} <robot>`)),
    dir = path.dirname(c.file),
    base = path.basename(c.file).replace(/\.\w+$/, ''),
    note = path.join(dir, `${base}.key.json`),
    keys = fs.existsSync(note) ? JSON.parse(fs.readFileSync(note, 'utf8')) : {},
    mine = opt.key ? { id: opt.id ?? keys[SITE]?.id, key: opt.key } : keys[SITE],
    nap = (s) => new Promise((k) => setTimeout(k, s * 1000));
  const ask = async (method, at, data) => {
    let r;
    try {
      r = await fetch(`${SITE}/api/${at}${method === 'GET' ? `?t=${Date.now()}` : ''}`, {
        method,
        headers: { ...(data ? { 'content-type': 'application/json' } : {}), ...(mine ? { authorization: `Bearer ${mine.key}` } : {}) },
        body: data && JSON.stringify(data),
      });
    } catch (e) {
      quit(`${SITE} does not answer: ${e.cause?.code ?? e.message}`);
    }
    const text = await r.text();
    let j = {};
    try {
      j = JSON.parse(text);
    } catch {
      /* a report is plain text */
    }
    return { ok: r.ok, code: r.status, text, j };
  };
  const say = (s) =>
      console.log(
        s.state === 'out'
          ? `${s.name} is out of the league: ${s.why}`
          : `${s.name}, version ${s.version}: ${s.won} won, ${s.lost} lost${s.place ? `, place ${s.place} of ${s.of}` : ''}${s.toFight ? `, ${s.toFight} fights to go, about ${s.minutesLeft} min` : ''}`
      ),
    lost = () => quit(`${SITE} has no robot from this folder. Send it with: enter ${pos[0]}`);
  if (cmd === 'enter') {
    await RAPIER.init();
    if (!check(pos[0]).ok) process.exit(1);
    const { brain, ...bp } = c.blueprint,
      r = await ask(mine ? 'PUT' : 'POST', mine ? `robots/${mine.id}` : 'robots', { ...bp, brainSource: c.brain });
    if (mine && r.code === 404) {
      delete keys[SITE];
      fs.writeFileSync(note, JSON.stringify(keys));
      quit('The robot of this folder has left the league. Run enter again to send it as a new one.');
    }
    if (!r.ok) quit((r.j.errors ?? [`error ${r.code}`]).map((e) => `REFUSED  ${e}`).join('\n'));
    if (r.j.key) {
      keys[SITE] = { id: r.j.id, key: r.j.key };
      fs.writeFileSync(note, JSON.stringify(keys, null, 1), { mode: 0o600 });
      console.log(`The key to this robot is in ${note}. Keep it: only with it can the robot be changed or withdrawn.`);
    }
    say(r.j);
  } else if (!mine) lost();
  else if (cmd === 'withdraw') {
    const r = await ask('DELETE', `robots/${mine.id}`);
    if (!r.ok && r.code !== 404) quit(r.j.errors?.[0] ?? `error ${r.code}`);
    delete keys[SITE];
    fs.writeFileSync(note, JSON.stringify(keys));
    console.log('Withdrawn. The arena has deleted its file and its results.');
  } else {
    let r = await ask('GET', `robots/${mine.id}`);
    for (; opt.wait && r.ok && r.j.state === 'fighting'; r = await ask('GET', `robots/${mine.id}`)) {
      say(r.j);
      await nap(30);
    }
    if (!r.ok) lost();
    say(r.j);
    const to = path.resolve(opt.out ?? path.join(dir, 'reports'));
    fs.mkdirSync(to, { recursive: true });
    for (const f of r.j.fights) {
      const name = `${String(f.n).padStart(4, '0')}-${f.enemyId}`;
      console.log(`  ${f.result.padEnd(4)}  ${f.enemy.padEnd(24)} ${f.how}, ${f.seconds} s, seed ${f.seed}${f.n ? `  ${name}.md` : ''}`);
      if (f.n)
        for (const k of ['md', 'json']) {
          const p = path.join(to, `${name}.${k}`);
          if (!fs.existsSync(p)) {
            const x = await ask('GET', `fights/${f.n}/${f.side}.${k}`);
            if (x.ok) fs.writeFileSync(p, x.text);
          }
        }
    }
    console.log(`Reports: ${to}`);
  }
} else if (KIT && ['league', 'serve'].includes(cmd)) quit(`${cmd} is not part of the kit.`);
else if (cmd === 'league') {
  const { runLeague } = await import('./tools/league.mjs'),
    T = await runLeague(HERE, { rounds: +(opt.rounds ?? 2), ...(opt.threads ? { threads: +opt.threads } : {}) });
  console.log(
    '\n' + T.map((r, i) => `${i + 1}. ${r.name} (${r.agent}): ${r.won} won, ${r.lost} lost, ${r.knockouts} by knockout`).join('\n')
  );
} else if (cmd === 'serve') {
  const { serve } = await import('./tools/serve.mjs');
  await serve(HERE, +(opt.port ?? 8790), {
    threads: +(opt.threads ?? 2),
    seconds: opt.seconds ? +opt.seconds : undefined,
    ...(opt.data ? { data: path.resolve(opt.data) } : {}),
    ...(opt.out ? { out: path.resolve(opt.out) } : {}),
  });
} else
  console.log(
    'Mech Arena\n  check <robot> [--bill] [--joints]   does it meet the rules, what does it weigh\n  draw <robot>                        six views as a PNG\n  fight <A> <B> [--seed n]            one fight and a report for each robot\n  series <A> <B> [--rounds 5]         several fights from different starts\n  pack <robot>                        one .mech file to send\n  enter <robot>                       into the league, or a new version of it\n  results <robot> [--wait]            place, fights and a report of each\n  withdraw <robot>                    out of the league\n' +
      (KIT
        ? '  kit                                 writes the rules and two sparring partners here'
        : '  league [--rounds 2]                 everyone against everyone, fills the standings\n  serve                               the arena in the browser')
  );
