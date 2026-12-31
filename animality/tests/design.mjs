import fs from 'node:fs';
import { build } from '../sim/design.mjs';
for (const n of ['orb', 'maw']) {
  const b = build(JSON.parse(fs.readFileSync(new URL(`../creatures/${n}.json`, import.meta.url))));
  console.log(n, b.mass.toFixed(1), 'kg $', Math.round(b.usd), 'joints', b.joints, b.errors.join('; ') || 'may fight');
  console.log(
    '  ',
    b.links
      .filter((l) => !/^r/.test(l.name))
      .map((l) => `${l.name} ${l.m.toFixed(1)}`)
      .join(', ')
  );
}
