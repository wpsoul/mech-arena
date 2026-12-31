// The spider set on the back of a scorpion that stands still: does it lie flat, hold on, and get its fangs in? node tests/hold.mjs [seconds] [picture data]
import fs from 'node:fs';
import { load } from '../tools/bout.mjs';
import { body } from '../sim/design.mjs';
const [sec = 5, out, away] = process.argv.slice(2);
const f = await load(1),
  [a, b] = f.bots;
if (!away) f.brains[1] = { tick: () => ({ out: { move: [0, 0, 0] } }) };
a.tree.p.set([b.tree.p[0] - 0.05, b.tree.p[1], 0.36 + 0.5]);
a.tree.o.set([0, 0, 1, 0]);
a.tree.kin();
a.tree.speeds();
a.move.mode = 'cling';
a.move.t0 = 0;
a.touch = 0;
for (let i = 1; i < b.tree.n; i++)
  if (b.tree.links[i].limb === 'tail') {
    b.tree.q[i] = b.tree.want[i] = 0.12;
    b.move.set(b.tree.links[i].uid, 0.12);
  }
let k = 0;
while (f.t < +sec && f.tick())
  if (++k % 25 === 0) {
    const h = b.tree,
      p = h.local(0, [...a.tree.p]),
      R = a.tree.R;
    console.log(
      f.t.toFixed(1),
      a.move.mode,
      'on host',
      p.map((x) => x.toFixed(2)).join(' '),
      'up',
      (R[6] * h.R[6] + R[7] * h.R[7] + R[8] * h.R[8]).toFixed(2),
      'grip',
      a.move.legs
        .map((l) => {
          const g = f.world.grips.get(l.tibia);
          return g ? (g.load / 1000).toFixed(1) : '-';
        })
        .join(' '),
      'stuck',
      [...f.world.stuck.values()].map((w) => w.scar.h.toFixed(3)).join(' '),
      'miss',
      a.move.legs
        .map((l) =>
          l.spot && b.tree.links[l.spot[0]]
            ? Math.sqrt(a.move.tip(l).reduce((q, v, i) => q + (v - b.tree.world(l.spot[0], l.spot[1])[i]) ** 2, 0)).toFixed(2)
            : '-'
        )
        .join(' '),
      'press',
      a.pressure.toFixed(2),
      'dealt',
      Math.round(a.dealt),
      b.all.map((g) => Math.round(g.hp)).join(' ')
    );
  }
if (out)
  fs.writeFileSync(
    out,
    JSON.stringify({
      frames: f.frames.map((a) => [...a].map((x) => Math.round(x * 1000) / 1000)),
      bodies: f.events.filter((e) => e.type === 'bodies'),
      shapes: f.bots.map((b) => body(b.file).links.map((l) => ({ uid: l.uid, shapes: l.shapes }))),
    })
  );
