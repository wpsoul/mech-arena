// Pictures one by one for a film: the kit or a Forge project asks for a moment, the page draws it and sends the pixels.
import * as THREE from 'three';
const INK = '#eceef0',
  DIM = '#9aa0a8',
  GROUND = '#131417',
  LINE = '#2a2d32',
  post = (b) => fetch('out/frame', { method: 'POST', body: b }),
  V = ([x, y, z]) => new THREE.Vector3(x, y, z);
const STILL = 'function tick(s) { return { move: [0, 0, 0] }; }',
  LAP = 'function tick(s) { return { move: [0.9, 0, 0.45] }; }';
export async function film(app, j) {
  // j: { own, moves, show: 'Moves' | 'Orb' | 'Maw' | 'Speed', seed, start, size: [w, h], speed }
  const self = (j.own.legs?.length ?? 0) < 2,
    [w, h] = j.size,
    bar = Math.round(h * 0.075),
    box = document.querySelector('#stage'),
    alone = j.show === 'Moves' || j.show === 'Speed',
    stock = app.stock(),
    rival = j.show === 'Orb' ? stock[0] : stock[1];
  app.hold(true);
  document.body.classList.add('filming');
  Object.assign(box.style, { position: 'fixed', left: 0, top: 0, width: `${w}px`, height: `${h - bar}px`, zIndex: 99 });
  let S = app.stage();
  await app.pair(
    [
      alone ? { ...j.own, program: j.show === 'Speed' ? (self ? j.own.program : LAP) : (j.moves ?? j.own.program) } : j.own,
      alone ? { ...rival, program: STILL } : rival,
    ],
    1,
    j.seed
  );
  const set = () => {
    S.quality = 1.4;
    S.size();
    S.bots[1].root.visible = !alone;
  };
  set();
  const back = async () => {
    for (let k = 0; S.lost || app.stage() !== S; k++) {
      if (k > 600) throw new Error('The graphics card stopped.');
      await new Promise((n) => setTimeout(n, 100));
      if (app.stage() !== S) {
        S = app.stage();
        if (!S.lost) set();
      }
    }
  }; // the graphics card stopped in the middle: the page builds a new arena, the film goes on there
  await document.fonts.load(`700 20px Archivo`).catch(() => {});
  const out = new OffscreenCanvas(w, h),
    g = out.getContext('2d', { willReadFrequently: true }),
    u = bar / 60,
    word = (t, x, size, { bold = false, dim = false, right = false, mid = false } = {}) => {
      g.font = `${bold ? 700 : 400} ${size * u}px Archivo, sans-serif`;
      g.fillStyle = dim ? DIM : INK;
      g.textAlign = right ? 'right' : mid ? 'center' : 'left';
      g.fillText(t, x, bar / 2 + size * u * 0.36);
      return g.measureText(t).width;
    };
  const said = (t) => {
    let k = '';
    for (const e of S.events) {
      if (e.t > t) break;
      if (e.type === 'say' && e.who === 0) k = e.text;
    }
    return k;
  };
  const top = (t) => {
    g.fillStyle = GROUND;
    g.fillRect(0, 0, w, bar);
    g.fillStyle = LINE;
    g.fillRect(0, bar - 1, w, 1);
    const m = 24 * u;
    word(j.own.name, m, 22, { bold: true });
    if (j.show === 'Moves') {
      word(said(t), w / 2, 22, { bold: true, mid: true });
      const [a, b] = [S.crew.at(Math.round(t * 10) - 2)[0], S.crew.at(Math.round(t * 10) + 2)[0]];
      word(`${(Math.hypot(a.x - b.x, a.y - b.y) / 0.4).toFixed(1)} m/s`, w - m, 22, { right: true });
    } else if (j.show === 'Speed') {
      const v = j.speed,
        one = (r) => `${Math.round(1000 / r.ms)} fps`,
        base = (r) => `arena ${Math.round(1000 / r.standard)}`;
      if (!v?.computer) word('Not measured yet', w - m, 22, { bold: true, right: true });
      else {
        let x = w - m;
        for (const [n, r] of [
          ['Phone version', v['phone version']],
          ['Computer', v.computer],
        ]) {
          if (!r) continue;
          x -= word(base(r), x, 18, { right: true, dim: true }) + 10 * u;
          x -= word(one(r), x, 22, { right: true, bold: true }) + 12 * u;
          x -= word(n, x, 18, { right: true }) + 40 * u;
        }
        word(v.ok ? 'Fast enough' : 'Too slow', w * 0.36, 22, { mid: true, bold: true });
      }
    } else {
      const s = S.state(t),
        left = Math.max(0, Math.ceil(120 - t - 1e-6));
      word(rival.name, w - m, 22, { bold: true, right: true });
      word(`${(left / 60) | 0}:${String(left % 60).padStart(2, '0')}`, w / 2, 26, { bold: true, mid: true });
      if (s)
        [0, 1].forEach((i) => {
          const x = i ? w * 0.6 : w * 0.24,
            W = w * 0.16;
          [
            ['Gear', s[i].gear],
            ['Pressure', s[i].pressure],
          ].forEach(([n, v], k) => {
            const X = x + k * W * 0.52,
              L = W * 0.46;
            g.font = `400 ${13 * u}px Archivo, sans-serif`;
            g.fillStyle = DIM;
            g.textAlign = 'left';
            g.fillText(n, X, 26 * u);
            g.fillStyle = INK;
            g.textAlign = 'right';
            g.fillText(`${Math.round(v * 100)}%`, X + L, 26 * u);
            g.fillStyle = LINE;
            g.fillRect(X, 38 * u, L, 4 * u);
            g.fillStyle = INK;
            g.fillRect(X, 38 * u, L * Math.max(0, Math.min(1, v)), 4 * u);
          });
        });
    }
  };
  const until = async (t) => {
    while (!app.st.over && !app.st.failed && app.st.ready < t + 3) await new Promise((k) => setTimeout(k, 15));
    if (app.st.failed) throw new Error(app.st.failed);
    return Math.min(t, Math.max(0, app.st.ready - 0.02));
  };
  const draw = (t, cam, dt) => {
    if (cam) {
      S.mode = 'set';
      S.fixed = { pos: V(cam.pos), aim: V(cam.aim), roll: cam.roll ?? 0, fov: cam.fov };
    } else if (alone) {
      S.mode = 'measure';
      S.away = 3.1;
      S.turnAt = j.show === 'Speed' ? t / 15 : 0.86 + t / 40;
    } else S.mode = 'auto';
    const cut = S.cut;
    S.show(t, dt);
    S.aim(dt);
    if (S.mode === 'measure') S.cut = cut;
    S.render();
  };
  let was = null,
    sent = Promise.resolve();
  for (;;) {
    const c = await (await fetch('next')).json();
    if (c.end) break;
    const t = await until(c.t),
      dt = 1 / c.fps,
      key = JSON.stringify(c.cam ?? null),
      on = was && Math.abs(c.t - was.t - dt) < 1e-6 && (c.moving || key === was.key);
    was = { t: c.t, key };
    let px,
      fresh = !on;
    for (;;) {
      if (S.lost || app.stage() !== S) {
        await back();
        fresh = true;
      }
      if (fresh) {
        S.cut = true;
        S.shotId = null;
        S.view = null;
        for (let k = 24; k > 0; k--) {
          const T = Math.max(0, t - k * dt);
          draw(T, c.cam, dt);
          if (k === 24) S.cut = false;
        }
      }
      draw(t, c.cam, dt);
      g.drawImage(S.r.domElement, 0, bar, w, h - bar);
      top(t);
      px = g.getImageData(0, 0, w, h).data;
      if (!S.lost && !S.r.getContext().isContextLost()) break;
      S.lost = true;
    }
    await sent;
    sent = post(px);
  }
  await sent;
}
