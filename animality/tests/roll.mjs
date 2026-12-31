// Turned on its back on an empty floor: does it get up, and how fast? Also a plain leap: does it fly where it was sent?
import fs from 'node:fs';
import { make } from './walk.mjs';
import { ROLL } from '../sim/walk.mjs';
import { World, DT } from '../sim/world.mjs';
if (process.argv[2]) process.argv[2].split(',').forEach((x, i) => (ROLL[i] = +x));
const out = process.argv[3];
for (const n of out ? [process.argv[4]] : ['orb', 'maw'])
  for (const way of out ? [0] : [0, 0.5]) {
    const frames = out ? [] : null;
    const w = new World({ half: 60, chamfer: 3 }),
      b = make(w, JSON.parse(fs.readFileSync(new URL(`../creatures/${n}.json`, import.meta.url))), 0, 0, 0, 0),
      t = b.tree;
    t.p[2] = 0.5;
    const a = (3.14 + way) / 2;
    t.o.set([Math.sin(a), 0, 0, Math.cos(a)]);
    t.kin();
    t.speeds();
    let up = 0,
      e = 0;
    const log = [];
    for (; e < 6 / DT && !(up > 0.4); e++) {
      if (e % 2 === 0) b.move.run(2 * DT);
      w.step();
      up = t.R[8] > 0.9 && b.move.mode === 'walk' ? up + DT : 0;
      if (frames && e % 4 === 0) frames.push([t.p[0], t.p[1], t.p[2], ...t.o, ...t.q.subarray(1)]);
      if (e % 80 === 0) log.push(t.R[8].toFixed(1));
    }
    if (out)
      fs.writeFileSync(
        out,
        JSON.stringify({
          frames,
          bodies: [
            {
              t: 0,
              list: [
                { id: 0, team: 0, limb: false, links: t.links.map((l) => ({ uid: l.uid, parent: l.parent, at: l.at, axis: l.axis })) },
              ],
            },
          ],
          shapes: [t.links.map((l) => ({ uid: l.uid, shapes: l.shapes }))],
        })
      );
    console.log(
      n,
      'on its back',
      way,
      up > 0.4 ? `up after ${(e * DT - 0.4).toFixed(1)} s` : 'stays down',
      b.move.mode,
      process.argv[2] ? '' : log.join(' ')
    );
  }
if (!process.argv[2])
  for (const [d, z, T] of [
    [1.5, 0.8, 0.45],
    [2.2, 0.8, 0.5],
    [2.8, 0.7, 0.55],
  ]) {
    const w = new World({ half: 60, chamfer: 3 }),
      b = make(w, JSON.parse(fs.readFileSync(new URL('../creatures/orb.json', import.meta.url))), 0, 0, 0, 0),
      t = b.tree,
      m = b.move;
    for (let e = 0; e < 0.5 / DT; e++) {
      if (e % 2 === 0) m.run(2 * DT);
      w.step();
    }
    m.jump([d, 0, z], T);
    let s = '',
      fly = 0,
      wmax = 0;
    for (let e = 0; e < 1.4 / DT; e++) {
      if (e % 2 === 0) m.run(2 * DT);
      if (m.leap?.phase === 'fly' && !fly) {
        fly = w.t;
        s = `took off after ${(w.t - 0.5).toFixed(2)} s at x ${m.C[0].toFixed(2)} z ${m.C[2].toFixed(2)} with ${(m.leap.got * 100).toFixed(0)}% speed [${m.Vc.map((x) => x.toFixed(1))}] wanted [${m.leap.v.map((x) => x.toFixed(1))}] turning ${t.v[1].toFixed(1)} nose ${(Math.asin(t.R[2]) * 57).toFixed(0)} spin ${m.L.map((x) => x.toFixed(0))}`;
      }
      w.step();
      if (fly && Math.abs(w.t - fly - T) < DT / 2)
        s += ` | after ${T} s at ${m.C.map((x) => x.toFixed(2))} nose ${(Math.asin(t.R[2]) * 57).toFixed(0)}`;
    }
    console.log('leap', d, z, s, '| end up', t.R[8].toFixed(2), m.mode);
  }
