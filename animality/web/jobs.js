// Work that the kit of the agents gives to the page: prepare a model, draw it, measure how fast it is. The kit serves this page on the agent's own computer.
import { unpack } from '../sim/model.mjs';
const get = async (p) => {
    const r = await fetch(p);
    if (!r.ok) throw new Error(`${p} ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  },
  put = (name, body) => fetch(`out/${name}`, { method: 'POST', body }),
  text = (b) => new TextDecoder().decode(b);
export async function job(app) {
  // app: { stage(), pair(files), stock(), hold(on) } or nothing for the jobs without an arena
  window.jobBegun = true;
  try {
    const j = JSON.parse(text(await get('job.json'))),
      F = Object.fromEntries(await Promise.all(j.files.map(async (n) => [n, await get(`in/${n}`)]))),
      file = F['robot.json'] && JSON.parse(text(F['robot.json']));
    let info = {};
    if (j.kind === 'measure') {
      const { measure } = await import('./sheet.js'),
        r = await measure(F['raw.glb'], j.skin);
      info = r.info;
      for (const [n, b] of Object.entries(r.files)) await put(n, b);
    }
    if (j.kind === 'model') {
      const { prepare } = await import('./prepare.js'),
        own = F['raw-lite.glb'],
        r = await prepare(file, F['raw.glb'], undefined, own ? ['full'] : undefined);
      if (own) {
        const l = await prepare(file, own, undefined, ['lite']);
        r.lite = l.lite;
        r.notes.push(...l.notes);
        r.errors.push(...l.errors);
      }
      await put('model.glb', r.full);
      await put('model-lite.glb', r.lite);
      info = { errors: r.errors, notes: r.notes, triangles: r.raw };
      if (!r.errors.length) {
        const { look } = await import('./sheet.js');
        for (const [n, b] of Object.entries((await look(file, r.full, r.lite)).files)) await put(n, b);
      }
    }
    if (j.kind === 'speed') {
      const { bench } = await import('./bench.js'),
        own = {
          ...file,
          program: text(F['program.js']),
          ...(file.model === 'own' ? { own: { full: F['model.glb'], lite: F['model-lite.glb'] } } : {}),
        },
        [orb, maw] = app.stock();
      app.hold(true);
      const first = app.stage();
      info = await bench({ stage: app.stage, set: app.pair, own: [own, maw], stock: [orb, maw], frames: j.frames, budget: j.budget });
      if (first.lost || first.r.getContext().isContextLost() || app.stage() !== first)
        throw new Error('The graphics card stopped during the measurement. Run it again.');
      const S = app.stage();
      await app.pair([own, maw], 11);
      for (const [i, t] of [2, 6, 10.5].entries()) {
        S.cut = true;
        for (let k = 0; k < 24; k++) {
          S.show(t, 1 / 60);
          S.aim(1 / 60);
          S.render();
          await new Promise((r) => setTimeout(r, 4));
        }
        const b = await new Promise((k) => {
          S.render();
          S.r.domElement.toBlob(k, 'image/jpeg', 0.9);
        });
        await put(`arena${S.lite ? '-phone' : ''}-${i + 1}.jpg`, b);
      }
    }
    if (j.kind === 'film') {
      const { film } = await import('./film.js');
      await film(app, {
        ...j,
        own: {
          ...file,
          program: text(F['program.js']),
          ...(file.model === 'own' ? { own: { full: F['model.glb'], lite: F['model-lite.glb'] } } : {}),
        },
        moves: F['moves.js'] && text(F['moves.js']),
      });
    }
    await put('done.json', JSON.stringify({ ...info, ok: true }));
  } catch (e) {
    console.error(e);
    await put('done.json', JSON.stringify({ ok: false, error: e.message }));
  }
}
export { unpack };
