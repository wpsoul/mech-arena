import { Sound } from './sound.js';
import { Hear } from './hear.js';
import { Video } from './video.js';
import { build, LIMIT } from '../sim/design.mjs';
import { line, isKey, moments, pairs } from '../sim/report.mjs';
import { Stage } from './stage.js';
import { Finale } from './finale.js';
import { admit } from '../sim/entry.mjs';
import { unpack, readGlb } from '../sim/model.mjs';
import { uploadView } from './upload.js';
import { Choose, tiles, slow as slowly } from './choose.js';
import { portrait } from './portrait.js';
import { Visit, hands } from './visit.js';
import * as THREE from 'three';
const $ = (s) => document.querySelector(s),
  S = ['A', 'B'],
  q = new URLSearchParams(location.search),
  esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const TIME = 120,
  st = {
    robots: [null, null],
    list: [],
    t: 0,
    playing: false,
    live: false,
    speed: 1,
    ready: 0,
    over: null,
    fight: 0,
    panel: null,
    seed: 0,
    rest: 0,
  };
const worker = new Worker('worker.js', { type: 'module' }),
  WAIT = 'Waiting for the graphics card';
let stage,
  told = [];
const LITE = q.has('lite')
  ? q.get('lite') !== '0'
  : matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 1100;
const sound = new Sound({ lite: LITE }),
  hear = new Hear(sound);
sound.button($('#sound'));
window.arena = {
  sound,
  hear,
  get stage() {
    return stage;
  },
  st,
  seek,
  fight,
  put,
  pair,
  face,
  seat: async (side, id) => put(side, await whole(st.list.find((r) => r.id === id))),
}; // for tests and recorders
async function mount(tick) {
  // the graphics card may stop at any time: then the picture is built anew at the same moment of the fight
  const old = stage,
    next = new Stage($('#stage'), { lite: LITE });
  try {
    await next.fighters(
      st.robots.map((r) => r.file),
      () => tick?.(null)
    );
    await next.warm(tick);
  } catch (e) {
    next.close();
    throw e;
  }
  let done = false,
    busy = false;
  stage = next;
  slow = seen = 0;
  trial = null;
  $('#stage').dataset.note = '';
  stage.onmode = shown;
  const again = async () => {
    if (done || busy) return;
    busy = true;
    try {
      await mount();
      done = true;
    } catch (e) {
      console.warn(e);
      $('#stage').dataset.note = WAIT;
      setTimeout(again, 4000);
    }
    busy = false;
  };
  stage.onlost = () => {
    $('#stage').dataset.note = WAIT;
    setTimeout(again, 6000);
  };
  stage.onback = () => setTimeout(again, 400);
  if (!old) return;
  stage.quality = Math.max(0.35, (old.quality ?? 1) * 0.7);
  stage.mode = old.mode === 'free' ? 'auto' : old.mode;
  shown(stage.mode);
  old.close();
  stage.size();
  for (const d of told) stage.feed(d);
  st.rest = 0;
  if (fin.on) fin.go(fin.i);
}
const names = () => st.robots.map((r) => r.file.name),
  fours = () => st.robots.map((r) => pairs(r.body)),
  clock = (t) => {
    const s = Math.max(0, Math.ceil(TIME - t - 1e-6));
    return `${(s / 60) | 0}:${String(s % 60).padStart(2, '0')}`;
  };
async function start() {
  const go = (k) => window.loading?.(k);
  st.list = await (await fetch('robots.json')).json();
  go(0.56);
  const find = (k, d) => st.list.find((r) => r.id === q.get(k)) ?? st.list[d];
  for (const [s, k] of [
    [0, 'a'],
    [1, 'b'],
  ])
    seat(s, await whole(find(k, s)));
  let got = 0;
  for (;;)
    try {
      got = 0;
      await mount((k) => go(k === null ? 0.56 + 0.18 * Math.min(1, ++got / 38) : 0.74 + 0.2 * k));
      window.loadingFailed?.('');
      break;
    } catch (e) {
      console.warn(e);
      window.loadingFailed?.(window.WebGL2RenderingContext ? `${WAIT}.` : 'This browser cannot draw the arena: it has no WebGL 2.');
      await new Promise((k) => setTimeout(k, 4000));
    }
  head();
  arm(q.has('seed') ? +q.get('seed') : undefined);
  await new Promise((r) => {
    const w = () => (stage.frames.length > 40 || st.failed ? r() : setTimeout(w, 30));
    w();
  });
  go(0.97);
  for (let i = 0; i < 3; i++) {
    await new Promise((k) => setTimeout(k, 16));
    stage.show(0);
    stage.aim(1 / 60);
    stage.render();
  }
  go(1);
  sound.prepare();
  last = performance.now();
  requestAnimationFrame(loop);
  if (q.has('seed')) fight(st.seed);
}
async function pair(files, until = 2.5, seed = 14) {
  files.forEach((f, i) => {
    st.robots[i] = { file: f, body: build(f) };
  });
  head();
  await stage.fighters(files);
  arm(seed);
  st.live = true;
  while (!st.over && !st.failed && st.ready < until) await new Promise((k) => setTimeout(k, 20));
  if (st.failed) throw new Error(st.failed);
} // for the measurement
const whole = async (r) => {
  // a robot of the arena with a body of its own: its model comes when somebody chooses it
  const k = (stage?.lite ?? LITE) ? 'lite' : 'full';
  if (!r.models || r.file.own?.[k]) return r.file;
  const x = await fetch(`${r.models}/model${k === 'lite' ? '-lite' : ''}.glb`);
  if (!x.ok) throw new Error(`${r.file.name}: the model could not be fetched (${x.status}).`);
  const b = new Uint8Array(await x.arrayBuffer());
  r.file = { ...r.file, own: { ...r.file.own, [k]: b } };
  return r.file;
};
const seated = () => st.robots.map((r) => st.list.find((x) => x.file.name === r?.file.name && x.file.program === r.file.program)?.id);
const choose = new Choose($('#choose'), {
    pick: async (side, id) => {
      const r = st.list.find((x) => x.id === id);
      if (!r) return;
      const file = await whole(r),
        same = file.name === st.robots[side].file.name && file.program === st.robots[side].file.program;
      if (!same) {
        const bad = await put(side, file);
        if (bad) throw new Error(bad[0]);
      }
      if (st.panel === S[side]) robotPanel(side);
      await visit(side);
    },
    fight: () => {
      if (!st.live && !choose.busy) fight();
    },
  }),
  faces = () => st.list.map((r) => ({ id: r.id, name: r.file.name, picture: r.picture }));
function reach(side) {
  const b = stage.bots[side],
    points = [];
  for (const [uid, M] of b.mats) {
    const l = b.body.links.find((q) => q.uid === uid);
    if (!l) continue;
    points.push(new THREE.Vector3().setFromMatrixPosition(M));
    if (l.dir && l.tube) points.push(new THREE.Vector3(...l.dir).multiplyScalar(l.tube.L ?? 0).applyMatrix4(M));
  }
  return points;
} // the places a robot reaches to
const stands = async () => {
    for (let i = 0; i < 200 && stage.frames.length < 2; i++) await new Promise((k) => setTimeout(k, 20));
    stage.show(0);
  },
  FROM = [-0.62, Math.PI - 0.62];
async function face(side) {
  await stands();
  return portrait(stage, { points: reach(side), pad: 0.1, side, az: FROM[side], draw: () => stage.show(0) });
} // a small picture of a robot that somebody brought
async function visit(side) {
  // the chosen robot, close
  const n = st.fight;
  await stands();
  if (n !== st.fight || st.live || !stage.frames.length) return;
  const P = reach(1 - side),
    box = new THREE.Box3().setFromPoints(P),
    c = box.getCenter(new THREE.Vector3()),
    o = {
      side,
      points: reach(side),
      pad: 0.12,
      az: FROM[side],
      other: { c, r: Math.max(...P.map((p) => Math.hypot(p.x - c.x, p.y - c.y))) + 0.1, top: box.max.z + 0.1 },
      wall: (p, a) => stage.wall(p, a),
    },
    v = stage.guest;
  if (v && v.side === side) v.set(o);
  else stage.visit(new Visit(o));
  st.rest = 0;
}
function check(file) {
  try {
    if (!file || typeof file !== 'object') return ['The file is not a creature.'];
    if (typeof file.program !== 'string') return ['The program is missing.'];
    const b = build(file);
    return b.errors;
  } catch (e) {
    return [`The design cannot be read: ${e.message}`];
  }
}
function seat(side, file) {
  const bad = check(file);
  if (bad.length) return bad;
  st.robots[side] = { file, body: build(file) };
  return null;
}
async function put(side, file) {
  const bad = seat(side, file);
  if (bad) return bad;
  head();
  /* before the wait: the picture goes on while the body is made */ st.fight++;
  await stage.fighters(st.robots.map((r) => r.file));
  arm();
  return null;
}
function reset() {
  fin.stop();
  told = [];
  st.fight++;
  st.t = 0;
  st.playing = false;
  st.ready = 0;
  st.over = null;
  st.live = false;
  st.failed = null;
  st.rest = 0;
  stage.clear();
  $('#again').hidden = true;
  $('.ticks').innerHTML = '';
  ui();
}
function arm(seed = Math.floor(Math.random() * 1e6)) {
  reset();
  st.seed = seed;
  st.wait = 0;
  st.since = performance.now();
  worker.postMessage({ id: st.fight, seed, files: st.robots.map(({ file: { own, ...f } }) => f) });
} // the fight is computed at once, so nobody waits when it starts
function fight(seed) {
  if (st.live || st.t > 0 || (seed !== undefined && seed !== st.seed)) arm(seed);
  stage.visit(null);
  st.live = true;
  st.playing = true;
  st.t = 0;
  if (st.panel !== 'log') panel(null);
  ui();
}
worker.onmessage = ({ data: d }) => {
  if (d.id !== st.fight) return;
  if (d.error) {
    st.failed = d.error;
    st.live = false;
    st.playing = false;
    panel('log', `<h2>The fight could not start</h2><ul class="errors"><li>${esc(d.error)}</li></ul>`);
    return ui();
  }
  told.push(d);
  stage.feed(d);
  st.ready = Math.max(0, (stage.frames.length - 1) / 100);
  st.rest = 0;
  ticks(d.events);
  if (d.over) {
    st.over = d.over;
    st.sums = d.sums;
    st.reports = d.reports;
    st.damage = d.damage;
  }
  if (st.panel === 'log' && st.live) logPanel();
};
const hurt = (e) => (e.type === 'bite' || e.type === 'stab' ? 'ab'[1 - e.who] : 'ab'[e.who]);
function ticks(ev) {
  const box = $('.ticks');
  let t0 = -1;
  for (const e of ev) {
    if (!['limb', 'gear', 'open', 'down', 'bite'].includes(e.type)) continue;
    if (e.type === 'bite') {
      if (e.t - t0 < 0.4) continue;
      t0 = e.t;
    }
    const i = document.createElement('i');
    i.className = hurt(e);
    i.style.left = `${(e.t / TIME) * 100}%`;
    i.style.height = `${e.type === 'bite' ? 4 : 14}px`;
    box.append(i);
  }
}
let last = 0,
  slow = 0,
  seen = 0,
  trial = null;
function pace(ms) {
  // a slower graphics card draws fewer pixels inside; the picture keeps its size
  if (!(ms > 0 && ms < 4000) || document.hidden) return;
  const bad = ms > 60;
  slow += (Math.min(ms, 250) - slow) * (bad ? 0.25 : 0.08);
  seen += bad ? 8 : 1;
  if (seen < 90) return;
  seen = 0;
  const low = (stage.quality ?? 1) <= 0.36;
  if (low && trial?.ms && slow > trial.ms * 0.9) {
    stage.quality = trial.q;
    stage.size();
    trial.ms = 0;
    return;
  }
  if (slow > 21 && !low && trial?.ms !== 0) {
    trial ??= { ms: slow, q: stage.quality ?? 1 };
    stage.quality = Math.max(0.35, (stage.quality ?? 1) * Math.max(0.6, 17.5 / slow));
    stage.size();
  }
}
function loop(now) {
  if (window.arena.hold) return requestAnimationFrame(loop);
  if (stage.lost) {
    last = now;
    return requestAnimationFrame(loop);
  }
  const gap = now - last,
    dt = Math.min(0.05, gap / 1000 || 0);
  last = now;
  pace(gap);
  tick(dt, now);
  requestAnimationFrame(loop);
}
function tick(dt, now, film) {
  // one picture: for the viewer, or for a film (video.js), which has its own clock and its own sound
  if (fin.on) {
    const v = fin.step(dt);
    stage.rate = v || 1;
    st.t = fin.t;
  } else if (st.live && st.playing) {
    const ahead = st.ready - st.t;
    if (st.over) st.wait = 0;
    else if (!st.wait && ahead < 0.15) st.wait = Math.min(12, Math.max(3, 20 * (1 - (st.ready * 1000) / (now - st.since))));
    else if (st.wait && ahead >= st.wait) st.wait = 0;
    if (!st.wait) {
      const v = st.speed !== 1 ? st.speed : slowly.on ? stage.tempo(st.t) : 1;
      stage.rate = v;
      const end = st.over ? st.ready : Math.max(0, st.ready - 0.1);
      st.t = Math.min(end, st.t + dt * v);
      if (st.over && st.t >= st.ready) {
        st.playing = false;
        ended();
      }
    }
  }
  const f = stage.show(st.t, dt);
  spot();
  const heard = fin.on ? fin.playing && fin.steps[fin.i].kind !== 'damage' : st.live && st.playing && !st.wait;
  dials(st.live ? f : null);
  const c = clock(st.t);
  if ($('#clock').textContent !== c) $('#clock').textContent = c;
  $('#line').classList.toggle('live', st.live);
  $('.ready').style.transform = `scaleX(${st.ready / TIME})`;
  $('.done').style.transform = `scaleX(${st.t / TIME})`;
  $('#line').setAttribute('aria-valuenow', st.t.toFixed(0));
  if (stage.frames.length) {
    const c = stage.cam,
      key = `${st.t} ${stage.mode} ${c.position.x.toFixed(4)} ${c.position.y.toFixed(4)} ${c.fov.toFixed(3)} ${stage.W} ${stage.H} ${stage.quality} ${stage.hall ? stage.hall.bots.map((b) => b.yaw.toFixed(3) + b.pitch.toFixed(3)) + (stage.hall.k ?? 0).toFixed(3) + stage.cam.position.x.toFixed(3) : ''}`;
    st.rest = key === st.key ? st.rest + 1 : 0;
    st.key = key;
    stage.aim(dt);
    (film?.hear ?? hear).step(stage, st.t, { tempo: stage.rate, live: heard, dt, when: film?.when });
    if (!LITE || st.rest < 40 || film) stage.render();
  }
}
const DIALS = ['Gear', 'Pressure'];
function head() {
  for (const s of [0, 1]) {
    const w = $(`#who${S[s]}`),
      r = st.robots[s];
    w.querySelector('b').textContent = r.file.name;
    w.querySelector('small').textContent = r.file.agent || 'Unknown designer';
    w.querySelector('.falls').innerHTML = '<em></em>'.repeat(r.body.count.n);
    delete w.querySelector('.falls').dataset.n;
    const D = $(`#dials${S[s]}`);
    D.innerHTML = DIALS.map((n) => `<div><dt>${n}<span></span></dt><dd><i></i></dd></div>`).join('');
    r.ui = [...D.children].map((d) => [d.querySelector('span'), d.querySelector('dd i')]);
  }
  dials(null);
}
function dials(f) {
  const call = st.live && st.playing && st.wait > 1 ? 'Buffering' : '';
  if ($('#call').textContent !== call) $('#call').textContent = call;
  for (const s of [0, 1]) {
    const r = st.robots[s],
      w = $(`#who${S[s]}`),
      small = w.querySelector('small'),
      x = f?.[s],
      down = x?.down > 0.5 && !stage.hall,
      note = down
        ? `Count ${Math.min(10, Math.floor(x.down) + 1)}`
        : (st.live && !stage.hall && stage.said(s, st.t)) || r.file.agent || 'Unknown designer',
      all = r.body.count.n,
      n = x ? x.legs : all,
      box = w.querySelector('.falls');
    if (small.textContent !== note) {
      small.textContent = note;
      small.classList.toggle('count', down);
    }
    if (box.dataset.n !== String(n)) {
      box.dataset.n = n;
      box.setAttribute('aria-label', r.body.count.word === 'legs' ? `${n} of ${all} legs` : `${Math.round((n / all) * 100)}% of its body`);
      [...box.children].forEach((d, k) => d.classList.toggle('on', k < n));
    }
    const v = x ? [x.gear, x.pressure] : [1, 1];
    r.ui.forEach(([t, b], i) => {
      const p = Math.max(0, Math.min(1, v[i])),
        txt = `${Math.round(p * 100)}%`;
      if (t.textContent !== txt) t.textContent = txt;
      b.style.transform = `scaleX(${p})`;
    });
  }
}
function ui() {
  const p = $('#play'),
    clip = fin.on && fin.steps[fin.i].kind !== 'damage',
    on = clip ? fin.playing : st.playing,
    word = !st.live ? 'Fight' : on ? 'Pause' : !clip && st.over && st.t >= st.ready ? 'Replay' : 'Play';
  if (p.lastElementChild.textContent !== word) {
    p.lastElementChild.textContent = word;
    p.setAttribute('aria-label', word);
  }
  p.classList.toggle('on', on);
  for (const s of [0, 1]) $(`#who${S[s]}`).setAttribute('aria-expanded', st.panel === S[s]);
  $('#log').setAttribute('aria-expanded', st.panel === 'log');
  $('#upload').setAttribute('aria-expanded', st.panel === 'upload');
  $('#again').hidden = !st.live;
  if (!video.missing) {
    $('#video').hidden = !st.live;
    video.fresh();
  }
  document.body.classList.toggle('choosing', !st.live);
  if (st.robots[1]) choose.draw(faces(), seated());
}
function ended() {
  // the winning moment, the best ones, the damage
  if (!st.over || !st.damage) return ui();
  const n = names(),
    o = st.over,
    m = moments(stage.events, o, n, fours()),
    T = `${o.time.toFixed(0)} seconds`;
  panel(null);
  const bar = (name, v, hue) =>
    `<li class="${v <= 0 ? 'dead' : v < 0.5 ? 'low' : ''}"><span>${esc(name[0].toUpperCase() + name.slice(1))}</span><i><b style="transform:scaleX(${v.toFixed(3)})"></b></i><em>${v <= 0 ? hue : `${Math.max(1, Math.round(v * 100))}%`}</em></li>`;
  const col = (s) => {
    const d = st.damage[s];
    return `<div class="${S[s].toLowerCase()}"><h2>${esc(n[s])}${o.winner === s ? '<small>Winner</small>' : ''}</h2><ul class="gear">${d.count.word === 'legs' ? bar('legs', d.count.left / d.count.of, 'none').replace(/<em>.*<\/em>/, `<em>${d.count.left} of ${d.count.of}</em>`) : bar('body', d.count.left / d.count.of, 'none')}${bar('pressure', d.pressure, 'empty')}${d.gear.map((g) => bar(g.name, g.left, 'destroyed')).join('')}</ul><ol class="wounds">${d.wounds.map((w, i) => `<li><button data-w="${s} ${i}" aria-pressed="false"><time>${w.t.toFixed(1)}</time>${esc(w.text)}</button></li>`).join('') || '<li class="none">Not a scratch</li>'}</ol><button data-rep="${s}">Report for its designer</button></div>`;
  };
  fin.start({
    end: st.ready,
    title: o.winner < 0 ? 'Draw' : `${n[o.winner]} wins`,
    sub:
      o.how === 'knockout'
        ? `Knockout after ${T}`
        : o.how === 'points'
          ? `On points, ${Math.max(...o.points)} to ${Math.min(...o.points)}`
          : o.how[0].toUpperCase() + o.how.slice(1),
    win: m.win,
    moments: m.best,
    damage: col(0) + col(1),
    wounds: st.damage.map((d) => d.wounds),
    onpress: (b) => give(+b.dataset.rep),
  });
  ui();
}
const give = (i) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([st.reports[i]], { type: 'text/markdown' }));
  a.download = `${names()
    [i].toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')}-report.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
const fin = new Finale({
  slow: slowly.on,
  stage: () => stage,
  bar: $('#reel'),
  title: $('#title'),
  box: $('#damage'),
  onstep: () => {
    st.rest = 0;
    st.t = fin.t;
    ui();
  },
  onend: () => {
    st.rest = 0;
    st.t = st.ready;
    ui();
  },
});
function spot() {
  const p = stage.spot(),
    el = $('#spot');
  if (el.hidden !== !p) el.hidden = !p;
  if (p) {
    el.style.left = `${p[0] * 100}%`;
    el.style.top = `${p[1] * 100}%`;
  }
}
{
  const el = $('#stage');
  let d = null;
  el.addEventListener('pointerdown', (e) => {
    if (!fin.on) return;
    const r = el.getBoundingClientRect();
    d = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, side: e.clientX - r.left > r.width / 2 ? 1 : 0, w: r.width };
    el.setPointerCapture(e.pointerId);
    if (stage.hall) {
      if (stage.hall.mark) d.side = stage.hall.mark.side;
      stage.hall.bots[d.side].held = true;
    }
  });
  el.addEventListener('pointermove', (e) => {
    if (!d || !stage.hall) return;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return;
    if (!d.moved) {
      d.moved = true;
      for (const b of document.querySelectorAll('#damage [aria-pressed="true"]')) b.setAttribute('aria-pressed', false);
    }
    stage.drag(d.side, (e.clientX - d.x) * 0.0085, (e.clientY - d.y) * 0.0085);
    d.x = e.clientX;
    d.y = e.clientY;
  });
  const up = (e) => {
    if (!d) return;
    if (stage.hall) {
      stage.hall.bots[d.side].held = false;
      if (!d.moved) {
        for (const b of document.querySelectorAll('#damage [aria-pressed="true"]')) b.setAttribute('aria-pressed', false);
        stage.near(d.side);
      }
    } else {
      const x = e.clientX - d.x0;
      if (Math.abs(x) > 50) fin.go(fin.i + (x < 0 ? 1 : -1));
    }
    d = null;
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', () => {
    if (d && stage.hall) stage.hall.bots[d.side].held = false;
    d = null;
  });
}
const video = new Video({
  button: $('#video'),
  lite: LITE,
  Sound,
  Hear,
  stage: () => stage,
  over: () => !!st.over,
  end: () => st.ready,
  ready: () => Math.min(1, st.ready / TIME),
  slow: () => slowly.on,
  key: () => `${st.fight} ${st.failed ?? ''}`,
  look: () => `${stage.mode} ${slowly.on}`,
  words: () => ({ names: names(), title: fin.battle?.title ?? '', sub: fin.battle?.sub ?? '' }),
  winning: () => fin.on && fin.steps[fin.i].kind === 'win',
  done: () => (fin.on ? fin.steps[fin.i].kind !== 'win' : !st.playing),
  tick: (dt, film) => tick(dt, performance.now(), film),
  begin: () => {
    const was = { t: st.t, v: st.speed, i: fin.on ? fin.i : -1 };
    panel(null);
    fin.stop();
    window.arena.hold = true;
    st.speed = 1;
    st.t = 0;
    st.playing = true;
    ui();
    return () => {
      window.arena.hold = false;
      st.speed = was.v;
      st.playing = false;
      if (was.i >= 0) {
        if (!fin.on) ended();
        if (fin.on) fin.go(was.i);
      } else {
        fin.stop();
        st.t = Math.min(was.t, st.ready);
      }
      ui();
    };
  },
}); // the fight as a file: it is drawn once more by the same steps
function seek(t) {
  if (!st.live) return;
  fin.stop();
  st.t = Math.max(0, Math.min(st.ready, t));
}
function panel(kind, html) {
  if (!st.robots[1]) return;
  const el = $('#panel');
  st.panel = kind;
  el.className = kind === 'upload' ? 'entry' : '';
  document.body.classList.toggle('entering', kind === 'upload');
  el.hidden = !kind;
  if (html) el.innerHTML = html;
  else if (kind === 'log') logPanel();
  else if (kind === 'upload') uploadPanel({});
  else if (kind) robotPanel(S.indexOf(kind));
  el.scrollTop = 0;
  ui();
}
function logPanel() {
  const el = $('#panel'),
    n = names(),
    F = fours(),
    ev = st.live ? stage.events.filter(isKey) : [],
    done = st.live && st.over && !st.playing && st.t >= st.ready - 0.1,
    keep = el.scrollTop;
  let h = '';
  if (done) {
    const o = st.over,
      [a, b] = st.sums,
      sec = `${o.time.toFixed(0)} seconds`;
    h += `<h2>${o.winner < 0 ? 'Draw' : `${esc(n[o.winner])} wins`}</h2><p>${o.how === 'knockout' ? `Knockout after ${sec}` : o.how === 'points' ? 'On points' : esc(o.how[0].toUpperCase() + o.how.slice(1))}</p><div class="score"><span>${o.points[0]}</span><span>Points</span><span>${o.points[1]}</span><span>${b.limbs}</span><span>Legs taken</span><span>${a.limbs}</span><span>${a.jumps}</span><span>Leaps</span><span>${b.jumps}</span></div><h3>Reports for the designers</h3><div class="row"><button data-rep="0">${esc(n[0])}</button><button data-rep="1">${esc(n[1])}</button></div>`;
  }
  h += `<h3>${done ? 'What happened' : 'Fight log'}</h3>`;
  h += ev.length
    ? `<ol class="events">${ev.map((e, i) => `<li><button data-i="${i}" class="${hurt(e)}${e.t > st.t && !done ? ' later' : ''}"><time>${e.t.toFixed(1)}</time><i></i><span>${esc(line(e, n, F))}</span></button></li>`).join('')}</ol>`
    : '<p>Nothing has happened yet.</p>';
  el.innerHTML = h;
  el.scrollTop = keep;
  el.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.i) {
      seek(ev[b.dataset.i].t - 0.8);
      st.playing = true;
      ui();
    }
    if (b.dataset.rep) give(+b.dataset.rep);
  };
}
const upload = uploadView({
    el: () => $('#panel'),
    pick: () => {
      $('#file').value = '';
      $('#file').click();
    },
    stock: () => st.list,
  }),
  uploadPanel = (o) => upload(o);
$('#file').onchange = (e) => {
  if (e.target.files.length) load([...e.target.files]);
};
async function load(list) {
  // one packed robot, or its files: robot.json, program.js and, for a body of its own, the 3D model
  if (st.panel !== 'upload') panel('upload');
  const job = ++st.fight,
    F = {};
  let name = '';
  try {
    for (const f of list) {
      const b = new Uint8Array(await f.arrayBuffer()),
        p = unpack(b);
      if (p) Object.assign(F, p);
      else if (/\.m?js$/i.test(f.name)) F['program.js'] = b;
      else if (/\.glb$/i.test(f.name)) {
        const ready = readGlb(b).ready;
        F[!ready ? 'raw' : /lite/i.test(f.name) ? 'model-lite.glb' : 'model.glb'] = b;
      } else F['robot.json'] = b;
    }
    if (!F['robot.json'])
      return uploadPanel({
        bad: ['There is no robot.json among the files. Choose the packed .creature file, or robot.json and program.js together.'],
      });
    const raw = F.raw;
    delete F.raw;
    let j;
    try {
      j = JSON.parse(new TextDecoder().decode(F['robot.json']));
      name = j.name;
    } catch (e) {
      return uploadPanel({ bad: [`robot.json cannot be read: ${e.message}`] });
    }
    if (raw && !F['model.glb']) {
      const r = await cutting({ ...j, program: undefined }, raw, (k) => uploadPanel({ busy: 'Cutting the model at the joints', k }));
      if (r.errors.length) return uploadPanel({ bad: r.errors, name });
      F['model.glb'] = r.full;
      F['model-lite.glb'] = r.lite;
    }
    const a = admit(F);
    if (a.errors.length) return uploadPanel({ bad: a.errors, name });
    uploadPanel({ busy: 'Taking it into the arena', k: 0.9 });
    const bad = await put(0, a.file);
    if (bad) return uploadPanel({ bad, name });
    if (a.file.own) {
      const m = await speed(a.file, (k) => uploadPanel({ busy: 'Measuring its speed', k }));
      if (!m.quick || (!m.light && !m.software)) {
        await put(0, st.list[0].file);
        return uploadPanel({
          bad: [
            ...(m.light
              ? []
              : [
                  `It is too heavy to draw: ${Math.round((m.ratio - 1) * 100)} % slower than the robots of the arena, 15 % is the limit. Fewer triangles and fewer separate parts make it faster.`,
                ]),
            ...(m.quick
              ? []
              : [
                  `Its fight is too slow to compute: ${m.think} times the work of a fight between the robots of the arena, 4 times is the limit. Fewer joints and shapes, or a shorter program, make it faster.`,
                ]),
          ],
          name,
        });
      }
    }
    const own = { id: `own ${a.file.name}`, file: a.file, picture: await face(0).catch(() => undefined) };
    st.list = [...st.list.filter((r) => r.id !== own.id), own];
    panel('A');
    visit(0);
  } catch (e) {
    console.warn(e);
    uploadPanel({ bad: [e.message], name });
  }
}
const cutting = (file, bytes, say) =>
  new Promise((ok, no) => {
    const w = new Worker('prepare.js', { type: 'module' }),
      end = (f, x) => {
        w.terminate();
        f(x);
      };
    w.onmessage = ({ data: d }) => {
      if (d.k) say(d.k);
      if (d.done) end(ok, d.done);
      if (d.error) end(no, new Error(d.error));
    };
    w.onerror = () => end(no, new Error('The model could not be read.'));
    w.postMessage({ file, bytes });
  });
async function speed(file, say) {
  const { bench } = await import('./bench.js'),
    rivals = [st.robots[0].file, st.robots[1].file],
    [orb, maw] = ['orb', 'maw'].map((k) => st.list.find((r) => r.id === k).file);
  document.body.classList.add('measuring');
  window.arena.hold = true;
  try {
    return await bench({ stage: () => stage, set: pair, own: [file, maw], stock: [orb, maw], frames: 24, budget: 4000, say });
  } finally {
    window.arena.hold = false;
    document.body.classList.remove('measuring');
    last = performance.now();
    st.robots[1] = { file: rivals[1], body: build(rivals[1]) };
    await put(0, file);
  }
}
function robotPanel(side) {
  const el = $('#panel'),
    { file, body: b } = st.robots[side];
  el.innerHTML = `<h2>${esc(file.name)}</h2><p>${esc(file.idea ?? '')}</p><table style="margin-top:16px"><tbody><tr><td>Weight</td><td class="n">${b.mass.toFixed(1)} of ${LIMIT.mass} kg</td></tr><tr><td>Legs</td><td class="n">${b.legs.length || 'None'}</td></tr><tr><td>Joints</td><td class="n">${b.joints}</td></tr></tbody></table><h3>Choose another robot</h3><div class="pick ${'ab'[side]}">${tiles(faces())}</div>`;
  for (const x of el.querySelectorAll('[data-pick]')) x.setAttribute('aria-pressed', x.dataset.pick === seated()[side]);
  el.onclick = (e) => {
    const x = e.target.closest('[data-pick]');
    if (!x) return;
    for (const y of el.querySelectorAll('[data-pick]')) {
      y.setAttribute('aria-pressed', y === x);
      y.classList.toggle('busy', y === x);
    }
    choose.take(side, x.dataset.pick);
  };
}
const over = (on) => $('.drop')?.classList.toggle('over', on);
addEventListener('dragover', (e) => {
  e.preventDefault();
  over(true);
});
addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) over(false);
});
addEventListener('drop', (e) => {
  e.preventDefault();
  over(false);
  if (e.dataTransfer.files.length) load([...e.dataTransfer.files]);
});
function shown(m) {
  $('#view').dataset.v = m;
  for (const b of $('#cams').children) b.setAttribute('aria-pressed', b.dataset.v === m);
}
const setMode = (m) => {
    stage.visit(null);
    stage.mode = m;
    st.rest = 0;
    shown(m);
  },
  views = (on) => {
    $('#look').setAttribute('aria-expanded', on);
  };
$('#look').onclick = () => views($('#look').getAttribute('aria-expanded') !== 'true');
$('#cams').onclick = (e) => {
  if (e.target.dataset.v) {
    setMode(e.target.dataset.v);
    views(false);
  }
};
addEventListener(
  'pointerdown',
  (e) => {
    if (!e.target.closest('#view')) views(false);
  },
  true
);
$('#speed').onclick = (e) => {
  if (!e.target.dataset.v) return;
  st.speed = +e.target.dataset.v;
  for (const b of $('#speed').children) b.setAttribute('aria-pressed', b === e.target);
};
const toggle = () => {
  if (!st.robots[1] || (!st.live && choose.busy)) return;
  if (fin.on) {
    if (fin.steps[fin.i].kind !== 'damage') return fin.toggle();
    fin.stop();
  }
  if (!st.live) return fight();
  if (st.over && st.t >= st.ready) {
    st.t = 0;
    st.playing = true;
    panel(null);
  } else st.playing = !st.playing;
  ui();
};
slowly.button($('#slow'), (on) => fin.pace(on));
$('#play').onclick = toggle;
$('#again').onclick = () => {
  panel(null);
  arm();
};
hands(
  $('#stage'),
  () => (st.live ? null : stage?.guest),
  () => stage.visit(null)
);
for (const [id, k] of [
  ['#upload', 'upload'],
  ['#log', 'log'],
  ['#whoA', 'A'],
  ['#whoB', 'B'],
])
  $(id).onclick = () => panel(st.panel === k ? null : k);
const L = $('#line'),
  at = (e) => {
    const r = L.getBoundingClientRect();
    seek(((e.clientX - r.left) / r.width) * TIME);
  };
L.onpointerdown = (e) => {
  L.setPointerCapture(e.pointerId);
  at(e);
  L.onpointermove = at;
};
L.onpointerup = () => {
  L.onpointermove = null;
  ui();
};
addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea')) return;
  if (video.on) {
    if (e.code === 'Escape') video.stop();
    if (e.code !== 'Tab') e.preventDefault();
    return;
  }
  if (e.code === 'Space') {
    e.preventDefault();
    document.activeElement?.blur?.();
    toggle();
  }
  if (fin.on && e.code.startsWith('Arrow')) {
    if (e.code === 'ArrowRight') fin.go(fin.i + 1);
    if (e.code === 'ArrowLeft') fin.go(fin.i - 1);
    return;
  }
  if (e.code === 'ArrowRight') seek(st.t + (e.shiftKey ? 5 : 1));
  if (e.code === 'ArrowLeft') seek(st.t - (e.shiftKey ? 5 : 1));
  if (e.code === 'Escape') {
    if ($('#look').getAttribute('aria-expanded') === 'true') views(false);
    else if (st.panel) panel(null);
    else stage.visit(null);
  }
});
addEventListener('keyup', (e) => {
  if (e.code === 'Space') e.preventDefault();
});
setInterval(() => {
  if (st.panel === 'log' && st.playing)
    for (const b of document.querySelectorAll('.events button')) b.classList.toggle('later', +b.querySelector('time').textContent > st.t);
}, 250);
if (q.has('job') && !q.has('arena'))
  import('./jobs.js').then((m) => {
    document.querySelector('#load')?.remove();
    return m.job();
  });
else
  start()
    .then(() => {
      if (location.hash === '#upload') {
        document.activeElement?.blur();
        /* Safari marks the button of that name */ panel('upload');
      }
      return (
        q.has('job') &&
        import('./jobs.js').then((m) =>
          m.job({
            stage: () => stage,
            st,
            pair,
            stock: () => ['orb', 'maw'].map((k) => st.list.find((r) => r.id === k).file),
            hold: (on) => {
              window.arena.hold = on;
            },
          })
        )
      );
    })
    .catch((e) => {
      console.warn(e);
      window.loadingFailed?.('The arena could not be loaded. Check the connection and open the page again.');
    });
