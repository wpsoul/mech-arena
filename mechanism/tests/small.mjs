// The league on a small copy of the arena: three robots, fights of four seconds, so that a whole league is over in a moment.
import { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { League } from '../server/league.mjs';
export const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'),
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-')),
  root = path.join(tmp, 'root'),
  data = path.join(tmp, 'data'),
  open = [];
fs.mkdirSync(path.join(root, 'robots'), { recursive: true });
for (const d of ['sim', 'rules']) fs.symlinkSync(path.join(here, d), path.join(root, d));
for (const r of ['anvil', 'shovel']) {
  fs.mkdirSync(path.join(root, 'robots', r));
  for (const f of ['robot.json', 'brain.js']) fs.symlinkSync(path.join(here, 'robots', r, f), path.join(root, 'robots', r, f));
}
export const guest = (name, brain, change = () => {}) => {
  const r = {
    ...JSON.parse(fs.readFileSync(path.join(here, 'robots/opus/robot.json'))),
    name,
    agent: 'Test',
    brainSource: brain ?? fs.readFileSync(path.join(here, 'robots/opus/brain.js'), 'utf8'),
  };
  change(r);
  return r;
};
export const make = async (o = {}) => {
    const log = [];
    const l = await new League({ root, data, threads: 2, seconds: 4, log: (s) => log.push(s), ...o }).start();
    l.said = log;
    open.push(l);
    return l;
  },
  until = async (f, s = 60) => {
    for (let i = 0; i < s * 20; i++) {
      if (f()) return;
      await new Promise((k) => setTimeout(k, 50));
    }
    assert.fail(`not in ${s} s: ${f}`);
  };
export const quiet = (l) => until(() => !l.running.length && !l.next());
after(async () => {
  for (const l of open) await l.close();
  for (const s of open.servers ?? []) s.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});
