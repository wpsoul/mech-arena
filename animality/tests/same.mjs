// The fights of Orb and Maw, bit for bit: any change of the physics shows here. node tests/same.mjs [seed ...]
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Fight } from '../sim/fight.mjs';
import { makeBrain } from '../sim/brain.mjs';
import { newQuickJSWASMModule } from 'quickjs-emscripten';
const KNOWN = { 1: 'c92bf6016911d056', 2: 'd73ee311be215020', 3: '64341aa756c5f183' },
  at = (n) => new URL(`../creatures/${n}`, import.meta.url),
  rd = (n) => ({ ...JSON.parse(fs.readFileSync(at(`${n}.json`), 'utf8')), program: fs.readFileSync(at(`${n}.js`), 'utf8') });
let bad = 0;
for (const s of (process.argv.length > 2 ? process.argv.slice(2) : [1, 2, 3]).map(Number)) {
  const files = [rd('orb'), rd('maw')],
    Q = await Promise.all([newQuickJSWASMModule(), newQuickJSWASMModule()]),
    f = new Fight({ files, brains: files.map((x, i) => makeBrain(Q[i], x.program, s * 7 + i)), seed: s, record: true });
  while (f.tick());
  const h = crypto.createHash('sha256');
  for (const x of f.frames) h.update(Buffer.from(x.buffer));
  const v = h.digest('hex').slice(0, 16),
    ok = !KNOWN[s] || KNOWN[s] === v;
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'BAD ', s, v, f.over.points.join(':'));
}
process.exit(bad ? 1 : 0);
