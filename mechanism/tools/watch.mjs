// node watch.mjs out.json seconds threads "a b seed" ... : what a referee would see. Every flight (how high, how long, after which blow) and every stretch without a fight (who circles, who stands, who is stuck together).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'),
  r2 = (v) => Math.round(v * 100) / 100;
if (isMainThread) {
  const [out, seconds, threads, ...jobs] = process.argv.slice(2),
    done = [];
  await Promise.all(
    Array.from(
      { length: +threads },
      () =>
        new Promise((ok, bad) => {
          const w = new Worker(fileURLToPath(import.meta.url), { workerData: { seconds: +seconds } });
          w.on('error', bad);
          w.on('message', (r) => {
            if (!r.ready) {
              done.push(r);
              fs.writeFileSync(out + '.tmp', JSON.stringify(done));
              fs.renameSync(out + '.tmp', out);
              console.log(
                `${r.who}: ${r.over.winner} ${r.over.how} ${r.over.t} s | idle ${r.idle} s | highest ${Math.max(0, ...r.jumps.map((j) => j.top))} m | referee ${r.calls.map((c) => c.type + '@' + c.t).join(' ') || '-'} | ${r.took} s`
              );
              for (const s of r.quiet) console.log(`    ${s.from}-${s.to}: A ${s.a}, B ${s.b}`);
            }
            const j = jobs.shift();
            if (!j) {
              w.terminate();
              return ok();
            }
            w.postMessage(j);
          });
        })
    )
  );
} else {
  const RAPIER = (await import('@dimforge/rapier3d-deterministic-compat')).default,
    { getQuickJS } = await import('quickjs-emscripten'),
    { Fight } = await import('../sim/fight.mjs'),
    { qrot } = await import('../sim/dmath.mjs');
  await RAPIER.init();
  const QuickJS = await getQuickJS();
  const read = (n) => ({
    blueprint: JSON.parse(fs.readFileSync(path.join(root, 'robots', n, 'robot.json'))),
    brain: fs.readFileSync(path.join(root, 'robots', n, 'brain.js'), 'utf8'),
  });
  parentPort.on('message', (who) => {
    const from = Date.now(),
      [a, b, seed] = who.split(' '),
      f = new Fight([read(a), read(b)], +seed, { RAPIER, QuickJS }, { noFrames: true, seconds: workerData.seconds }),
      rest = f.bots.map((x) => x.main.x[2]),
      air = [null, null],
      jumps = [],
      sec = [],
      spin = [0, 0],
      way = [0, 0];
    let touch = 0,
      n = 0,
      last = f.bots.map((x) => [...x.main.x]);
    while (f.advance()) {
      n++;
      touch += f.foes ? 1 : 0;
      f.bots.forEach((bot, i) => {
        const m = bot.main,
          h = m.x[2] - rest[i];
        spin[i] += m.w[2] * 0.02;
        way[i] += Math.hypot(m.x[0] - last[i][0], m.x[1] - last[i][1]);
        last[i] = [...m.x];
        if (h > 0.25) {
          air[i] ??= { t: r2(f.t), side: 'AB'[i], top: 0, vz: 0 };
          const j = air[i];
          if (h > j.top) {
            j.top = r2(h);
            j.at = r2(f.t);
            j.up = r2(qrot(m.q, [0, 0, 1])[2]);
          }
          j.vz = Math.max(j.vz, r2(m.v[2]));
        } else if (air[i]) {
          air[i].s = r2(f.t - air[i].t);
          const j = air[i];
          j.by = f.events
            .filter((e) => e.t > j.t - 0.35 && e.t <= j.t + 0.05 && ['hit', 'slam', 'bump'].includes(e.type))
            .map((e) => `${e.type} ${e.side}${e.foe ? '>' + e.foe : ''} ${e.on ?? ''} ${Math.round(e.energy)}`);
          if (j.top > 0.4) jumps.push(j);
          air[i] = null;
        }
      });
      if (n % 50 === 0) {
        sec.push(
          f.bots.map((bot, i) => ({
            p: bot.main.x.map(r2),
            turn: r2(spin[i]),
            way: r2(way[i]),
            touch: touch / 50,
            up: r2(qrot(bot.main.q, [0, 0, 1])[2]),
            still: bot.still,
            wheels:
              bot.wheels.filter((w) => w.motor && !w.broken && !bot.part[w.part].gone && bot.drives[w.motor].ok).length +
              '/' +
              bot.wheels.filter((w) => w.motor).length,
            rotor: bot.rotors.map((r) => (r.dead ? 'x' : Math.round(r.w))).join(),
          }))
        );
        spin.fill(0);
        way.fill(0);
        touch = 0;
      }
    }
    const hits = f.events.filter((e) => e.type === 'hit' && e.foe && e.energy > 500).map((e) => e.t),
      quiet = [];
    let idle = 0,
      start = 0; // more than eight seconds without a blow worth the name
    const tell = (i, x, y) => {
      const s = sec.slice(Math.ceil(x), Math.floor(y)).map((q) => q[i]);
      if (!s.length) return '-';
      const k = s.length,
        sum = (g) => s.reduce((q, v) => q + g(v), 0),
        net = Math.hypot(s[k - 1].p[0] - s[0].p[0], s[k - 1].p[1] - s[0].p[1]);
      return `turns ${r2(sum((v) => v.turn) / 6.283 / k)}/s, drives ${r2(sum((v) => v.way) / k)} m/s, net ${r2(net)} m, touch ${Math.round((100 * sum((v) => v.touch)) / k)}%, up ${s[k - 1].up}, wheels ${s[k - 1].wheels}, weapon ${s[k - 1].rotor}, still ${Math.max(...s.map((v) => v.still))}`;
    };
    for (const h of [...hits, f.t]) {
      if (h - start > 8) {
        quiet.push({ from: Math.round(start), to: Math.round(h), a: tell(0, start, h), b: tell(1, start, h) });
        idle += h - start;
      }
      start = h;
    }
    parentPort.postMessage({
      who,
      over: f.over,
      idle: Math.round(idle),
      jumps,
      quiet,
      sec,
      calls: f.events.filter((e) => ['restart', 'out'].includes(e.type)).map((e) => ({ t: e.t, type: e.type, side: e.side, why: e.why })),
      took: Math.round((Date.now() - from) / 1000),
    });
    f.free();
  });
  parentPort.postMessage({ ready: true });
}
