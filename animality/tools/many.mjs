// node tools/many.mjs from to: many fights in one line each. Runs its own share only: start several at once.
import { load } from './bout.mjs';
const [a = 1, b = 4] = process.argv.slice(2).map(Number);
for (let s = a; s <= b; s++) {
  const f = await load(s);
  let cling = 0,
    clings = 0,
    was = false,
    down = 0;
  f.record = false;
  while (f.tick()) {
    const c = f.bots[0].move.mode === 'cling';
    if (c) cling += 0.02;
    if (c && !was) clings++;
    was = c;
    if (f.bots.some((q) => q.tree.R[8] < 0)) down += 0.02;
  }
  const deep = (k) => f.bots[k].stats.hits.filter((h) => h.tool === 'spike' && h.depth > 0.03).length;
  console.log(
    `seed ${s} winner ${f.over.winner < 0 ? 'none' : f.bots[f.over.winner].file.name} by ${f.over.how} ${f.over.time.toFixed(0)}s points ${f.over.points} leaps ${f.bots[0].stats.jumps} on its back ${clings}x ${cling.toFixed(1)}s | limbs lost ${f.bots.map((q) => q.limbs)} deep stabs ${deep(0)},${deep(1)} gear lost ${f.bots.map(
      (q) =>
        q.all
          .filter((g) => !g.hp)
          .map((g) => g.name)
          .join('+') || '-'
    )} upside down ${down.toFixed(1)}s ${f.bots.map((q) => q.note).join(' ')}`
  );
}
