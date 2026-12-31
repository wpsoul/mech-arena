// How much a robot costs the graphics card, measured against the two robots of the arena on the same computer: so a fast computer cannot hide a heavy robot, and a slow one does not condemn a light one.
export const PASS = 1.15,
  THINK = 4; // so much slower may it be drawn, and so much longer may its fight take to compute
const wait = () => new Promise((k) => setTimeout(k));
export function card(stage) {
  const g = stage.r.getContext(),
    x = g.getExtension('WEBGL_debug_renderer_info');
  return String((x && g.getParameter(x.UNMASKED_RENDERER_WEBGL)) || g.getParameter(g.RENDERER));
}
export const soft = (name) => /swiftshader|llvmpipe|software|basic render/i.test(name);
async function round(stage, n, budget) {
  // goes once round the robot while it walks and waits for the graphics card after every picture
  const g = stage.r.getContext(),
    px = new Uint8Array(4),
    list = [],
    t0 = performance.now(),
    q = stage.quality,
    mode = stage.mode;
  stage.quality = 1;
  stage.mode = 'measure';
  stage.size();
  stage.cut = true;
  for (let i = -6; i < n; i++) {
    const k = Math.max(0, i) / n,
      a = performance.now();
    stage.turnAt = k;
    const t = 0.3 + 1.6 * k;
    stage.show(t, 1 / 60);
    stage.aim(1 / 60);
    stage.render();
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px);
    const ms = performance.now() - a;
    if (i >= 0) list.push(ms);
    if (i % 10 === 0) await wait();
    if (performance.now() - t0 > budget && list.length > 3) break;
  }
  stage.quality = q;
  stage.mode = mode;
  stage.size();
  stage.shotId = null;
  stage.cut = true;
  return list.sort((a, b) => a - b);
}
const think = (own, stock) =>
  new Promise((ok, no) => {
    const w = new Worker('worker.js', { type: 'module' }),
      end = (f, x) => {
        w.terminate();
        f(x);
      },
      bare = (L) => L.map(({ own: _, ...f }) => f);
    w.onmessage = ({ data: d }) => (d.error ? end(no, new Error(d.error)) : end(ok, d.cost));
    w.onerror = () => end(no, new Error('The fight could not be computed.'));
    w.postMessage({ cost: [bare(own), bare(stock)], seconds: 5 });
  });
export async function bench({ stage, set, own, stock, say, frames = 40, budget = 12000 }) {
  // set(files): seats them and waits for the fight; own: the pair with the robot; stock: the pair of the arena
  const all = { own: [], stock: [] },
    half = (l) => l.slice().sort((x, y) => x - y)[(l.length - 1) >> 1],
    beside = () => {
      const a = all.own.map(half),
        b = all.stock.map(half);
      return half(a.flatMap((x, i) => [x / b[i], ...(b[i + 1] ? [x / b[i + 1]] : [])]));
    }; // a graphics card changes its own speed all the time: only rounds one after the other are compared, and the middle of these counts
  for (let k = 0; k < 6 || (k < 12 && (k % 2 || beside() > PASS)); k++) {
    // too slow: more rounds, for something else on this computer may have been in the way
    const who = k % 2 ? 'own' : 'stock';
    await set(who === 'own' ? own : stock);
    all[who].push(await round(stage(), frames, budget));
    say?.(Math.min(1, (k + 1) / 6));
  }
  const [t1, t0] = await think(own, stock),
    sum = t1 / t0;
  const slow = (L) => half(L.map((l) => l[Math.floor(l.length * 0.95)])),
    a = half(all.own.map(half)),
    q = beside(),
    b = a / q,
    s = stage(),
    name = card(s);
  return {
    lite: s.lite,
    card: name,
    software: soft(name),
    size: [s.W, s.H],
    ms: +a.toFixed(2),
    slowest: +slow(all.own).toFixed(2),
    rounds: [all.own, all.stock].map((L) => L.map((l) => +l[l.length >> 1].toFixed(1))),
    standard: +b.toFixed(2),
    ratio: +q.toFixed(3),
    fight: +t1.toFixed(3),
    fightStandard: +t0.toFixed(3),
    think: +sum.toFixed(2),
    quick: sum <= THINK,
    light: q <= PASS,
    pass: q <= PASS && sum <= THINK,
  };
}
