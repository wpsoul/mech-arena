// node tools/floor.mjs : writes into sim/stock.mjs on which points the bodies of Orb and Maw rest, from their pictures
import fs from 'node:fs';
import path from 'node:path';
import { build } from '../sim/design.mjs';
import { footing } from '../sim/footing.mjs';
const root = path.join(import.meta.dirname, '..'),
  F = {};
for (const [m, r] of [
  ['eight', 'orb'],
  ['four', 'maw'],
]) {
  const b = fs.readFileSync(path.join(root, `web/skins/${m}.bin`)),
    buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length),
    h = new DataView(buf).getUint32(0, true),
    head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, h))),
    by = {};
  for (const p of head.parts) {
    if (p.strut) continue;
    const P = new Uint16Array(buf, 4 + h + p.p, p.n * 3),
      a = (by[p.link] ??= []);
    for (let i = 0; i < P.length; i++) a.push(p.lo[i % 3] + ((p.hi[i % 3] - p.lo[i % 3]) * P[i]) / 65535);
  }
  F[m] = {};
  for (const l of build(JSON.parse(fs.readFileSync(path.join(root, `creatures/${r}.json`)))).links) {
    const f = by[l.name] && footing(l, by[l.name]);
    if (f) F[m][l.name] = f;
  }
  console.log(
    m,
    Object.entries(F[m])
      .map(([k, v]) => `${k} ${v.length}`)
      .join(', ')
  );
}
const file = path.join(root, 'sim/stock.mjs'),
  s = fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => !/^(export const FLOOR|\/\/ On which points)/.test(l) && l)
    .join('\n');
fs.writeFileSync(
  file,
  `${s}\n// On which points of the picture they rest where it reaches out of the shapes. Written by tools/floor.mjs\nexport const FLOOR = ${JSON.stringify(F)};\n`
);
