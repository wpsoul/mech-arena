// Draws the arena in a browser tab without a window and hands the pictures to Forge.
import fs from 'node:fs';
import path from 'node:path';
import { tab, chrome } from './tab.mjs';
const HERE = import.meta.dirname,
  MINE = path.join(HERE, 'robots', 'mine'),
  PARTS = ['robot.json', 'program.js', 'model.glb', 'model-lite.glb'],
  SHOW = { Moves: 'Moves', 'Fight with Orb': 'Orb', 'Fight with Maw': 'Maw', Speed: 'Speed' };
export async function* render({ from, to, live, width, height, fps, values, cameraAt, progress }) {
  if (!chrome()) throw new Error('This scene is drawn by a browser: install Google Chrome, Chromium or Microsoft Edge.');
  const files = {};
  for (const n of PARTS) if (fs.existsSync(path.join(MINE, n))) files[n] = fs.readFileSync(path.join(MINE, n));
  for (const n of PARTS.slice(0, 2)) if (!files[n]) throw new Error(`scene/robots/mine/${n} is missing.`);
  if (JSON.parse(files['robot.json']).model !== 'own') {
    delete files['model.glb'];
    delete files['model-lite.glb'];
  } else
    for (const n of PARTS.slice(2))
      if (!files[n]) throw new Error(`scene/robots/mine/${n} is missing: run node scene/animality.mjs model scene/robots/mine raw.glb`);
  const show = SHOW[values.show] ?? 'Moves',
    moves = [path.join(MINE, 'moves.js'), path.join(HERE, 'moves.js')].find((p) => fs.existsSync(p));
  const own = JSON.parse(fs.readFileSync(path.join(MINE, 'robot.json'), 'utf8'));
  if (path.dirname(moves) === MINE || (own.legs?.length ?? 0) > 1) files['moves.js'] = fs.readFileSync(moves);
  /* a body that the arena cannot walk shows its own program */ let speed = null;
  try {
    speed = JSON.parse(fs.readFileSync(path.join(MINE, 'speed.json'), 'utf8'));
  } catch {
    /* not measured yet */
  }
  const asks = [],
    pages = [],
    ready = [],
    wants = [];
  const give = (list, wait, x) => (wait.length ? wait.shift()(x) : list.push(x)),
    take = (list, wait) => (list.length ? Promise.resolve(list.shift()) : new Promise((k) => wait.push(k))),
    start = show === 'Orb' || show === 'Maw' ? +(values.start ?? 0) : 0;
  const ask = (n) => {
    const cam = cameraAt?.(n);
    give(asks, wants, {
      t: start + n / fps,
      fps,
      moving: !live,
      cam: cam
        ? { pos: [cam.pos[0], -cam.pos[2], cam.pos[1]], aim: [cam.aim[0], -cam.aim[2], cam.aim[1]], roll: cam.roll ?? 0, fov: cam.fov }
        : null,
    });
  };
  const x = await tab({ kind: 'film', show, seed: +(values.seed ?? 5), size: [width, height], speed }, files, {
    dir: path.join(HERE, 'arena'),
    query: `&arena&lite=${values.version === 'Phone' ? 1 : 0}`,
    size: [width, height],
    next: () => take(asks, wants),
    onfile: (n, d) => {
      if (n === 'frame') give(ready, pages, d);
    },
  });
  let stop;
  const broke = x.end.then((r) => {
      stop = new Error(r.ok ? 'The arena closed too early.' : r.error);
      for (const k of pages.splice(0)) k(null);
    }),
    next = async () => {
      if (stop) throw stop;
      const d = await take(ready, pages);
      if (!d) throw stop;
      if (d.length !== width * height * 4) throw new Error(`A picture of ${d.length} bytes came back.`);
      return d;
    };
  try {
    if (live) {
      for await (const n of live) {
        ask(n);
        yield await next();
      }
      return;
    }
    let sent = from,
      got = from;
    while (got <= to) {
      while (sent <= to && sent < got + 3) ask(sent++);
      yield await next();
      got++;
      progress?.(got - from, to - from + 1);
    }
  } finally {
    give(asks, wants, { end: true });
    await x.close();
    await Promise.race([broke, 0]);
  }
}
