import { load } from '../tools/bout.mjs';
const f = await load(+(process.argv[2] ?? 1));
const step = f.world.step.bind(f.world);
let prev = null;
f.world.step = () => {
  step();
  for (const t of f.world.trees) {
    let m = 0;
    for (const x of t.v) if (!(Math.abs(x) <= m)) m = Math.abs(x);
    if (!(m < 150)) {
      console.log('t', f.t.toFixed(4), 'tree', t.team, t.limb ? 'limb' : '', 'n', t.n, 'max speed', m, 'prev', prev?.toFixed(1));
      const i = [...t.v].findIndex((x) => !(Math.abs(x) < 150));
      console.log(
        'dof',
        i,
        t.links[Math.max(0, i - 5)]?.name,
        'top',
        f.world.list
          .map((c) => [c.ga.uid, c.ga.s.id, c.gb?.uid, c.f[0].toFixed(0), c.depth.toFixed(3), c.v0.toFixed(1), c.top.toFixed(0)].join(' '))
          .sort((a, b) => +b.split(' ')[3] - +a.split(' ')[3])
          .slice(0, 8)
      );
      process.exit();
    }
    prev = m;
  }
};
while (f.t < 120 && f.tick());
console.log('no trouble', f.t, f.over);
