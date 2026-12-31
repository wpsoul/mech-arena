// Does it stand, walk, run sideways, turn and stay up when legs are gone? node tests/walk.mjs [creature]
import fs from 'node:fs';
import { body } from '../sim/design.mjs';
import { Tree } from '../sim/tree.mjs';
import { World, DT } from '../sim/world.mjs';
import { Mover } from '../sim/walk.mjs';
export function make(world, file, team, x, y, yaw) {
  const b = body(file),
    tree = new Tree(b.links),
    bot = { tree, body: b, team, at: new Map(b.links.map((l, i) => [l.uid, i])) };
  world.add(tree, team);
  tree.p.set([x, y, b.stand]);
  tree.o.set([0, 0, Math.sin(yaw / 2), Math.cos(yaw / 2)]);
  bot.move = new Mover(bot);
  for (const l of bot.move.legs) {
    const q = bot.move.ik(l, [l.home[0], l.home[1], -b.stand + 0.012]);
    l.J.forEach((i, k) => {
      tree.q[i] = tree.want[i] = Math.max(tree.lo[i], Math.min(tree.hi[i], q[k]));
    });
  }
  tree.kin();
  tree.speeds();
  bot.move.reset();
  return bot;
}
if (process.argv[1].endsWith('tests/walk.mjs'))
  for (const n of process.argv[2] ? [process.argv[2]] : ['orb', 'maw']) {
    const w = new World({ half: 60, chamfer: 3 }),
      b = make(w, JSON.parse(fs.readFileSync(new URL(`../creatures/${n}.json`, import.meta.url))), 0, 0, 0, 0),
      t = b.tree,
      t0 = performance.now();
    let steps = 0;
    const go = (name, s, cmd, f) => {
      Object.assign(b.move.cmd, { x: 0, y: 0, turn: 0 }, cmd);
      const a = [...t.p],
        h = b.move.heading();
      let lo = 9,
        hi = -9,
        tilt = 0,
        on = 0,
        k = 0,
        tq = 0,
        sw = 0;
      for (let e = 0; e < s / DT; e++) {
        if (e % 2 === 0) b.move.run(2 * DT);
        w.step();
        steps++;
        if (e > 0.4 / DT) {
          lo = Math.min(lo, t.p[2]);
          hi = Math.max(hi, t.p[2]);
          tilt = Math.max(tilt, Math.acos(Math.min(1, t.R[8])));
          on += b.move.legs.filter((l) => l.ok && l.touch > 20).length;
          k++;
          tq += t.full.reduce((x, y) => x + y, 0);
        }
      }
      const d = [t.p[0] - a[0], t.p[1] - a[1]],
        c = Math.cos(h),
        q = Math.sin(h);
      console.log(
        n,
        name.padEnd(12),
        'speed',
        ((c * d[0] + q * d[1]) / s).toFixed(2),
        ((c * d[1] - q * d[0]) / s).toFixed(2),
        'turned',
        (b.move.heading() - h).toFixed(2),
        'height',
        lo.toFixed(3),
        hi.toFixed(3),
        'tilt',
        (tilt * 57.3).toFixed(1),
        'feet on floor',
        (on / k).toFixed(1),
        'motors at limit',
        (tq / k).toFixed(1)
      );
      if (!Number.isFinite(t.p[2])) throw new Error('lost');
    };
    go('stand', 1.5, {});
    go('walk 1', 2, { x: 1 });
    go('run 2.5', 2.5, { x: 2.5 });
    go('stop', 1, {});
    go('sideways 2', 2, { y: 2 });
    go('turn 2', 1.5, { turn: 2 });
    go('circle', 2, { x: 0.5, y: 2, turn: -0.7 });
    console.log(
      `${n}: ${(((performance.now() - t0) / steps) * 1000).toFixed(0)} microseconds a step, ${(((steps * DT) / (performance.now() - t0)) * 1000).toFixed(1)} x real time`
    );
  }
