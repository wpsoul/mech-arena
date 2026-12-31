import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { league } from '../sim/build.mjs';
import { admit } from '../sim/entry.mjs';
import { rank } from '../server/rank.mjs';
import { line, isKey } from '../sim/report.mjs';
import { Stage, TEAM } from './scene.js';
import { drawing, sketch } from './drawing.js';
import { Finale } from './finale.js';
import { Choose, tiles, slow as slowly } from './choose.js';
import { Sound } from './sound.js';
import { Hear } from './hear.js';
import { Video } from './video.js';
import { portrait } from './portrait.js';
import { Visit, hands } from './visit.js';
const $ = (s) => document.querySelector(s),
  S = ['A', 'B'],
  q = new URLSearchParams(location.search),
  esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]),
  r1 = (v) => Math.round(v * 10) / 10;
const API = new URL('api/', location.origin + location.pathname).href; // the league answers beside the page; the time in a question keeps a cache in front from answering with old news
const LIVE = 'live' in document.documentElement.dataset,
  KIT = LIVE || 'kit' in document.documentElement.dataset; // a league behind the page: robots may be sent in; without it the page is plain files
const st = {
  robots: [null, null],
  list: [],
  fights: [],
  now: [],
  t: 0,
  playing: false,
  speed: 1,
  ready: 0,
  over: null,
  fight: 0,
  panel: null,
  seed: 0,
  apart: 0,
  apartGoal: 0,
};
const worker = new Worker('worker.js', { type: 'module' });
const WAIT = 'Waiting for the graphics card';
let stage,
  told = []; // told: all that the fight has sent, enough to draw it again
const LITE = q.has('lite')
  ? q.get('lite') !== '0'
  : matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 1100; // phones and tablets get the lighter picture; the fight is the same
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
  dials,
  face,
  seat: async (side, id) => {
    put(side, await fileOf(id), id);
    head();
  },
}; // for tests and recorders
async function mount(tick) {
  // the graphics card may stop at any time (another program, a driver, a phone that sleeps): then the picture is built anew at the same moment of the fight
  const old = stage,
    next = new Stage($('#stage'), { lite: LITE });
  try {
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
  stage.mode = old.mode;
  stage.cam.position.copy(old.cam.position);
  stage.ctl.target.copy(old.ctl.target);
  old.close();
  stage.size();
  st.apart = st.apartGoal = 0;
  st.robots.forEach((r, i) => r && stage.setBot(i, r.model));
  for (const d of told) {
    if (d.bodies) stage.begin(d.bodies);
    stage.feed(d);
  }
  stage.wreck = st.damage;
  if (fin.on) fin.go(fin.i);
}
const own = [],
  faces = () => {
    const by = Object.fromEntries(st.list.map((r) => [r.id, r]));
    return [
      ...own,
      ...standing()
        .map((r) => by[r.id])
        .filter(Boolean),
    ].map((r) => ({ id: r.id, name: r.name, picture: r.picture ?? drawn.get(`${r.id} ${r.v}`) }));
  },
  seated = () => st.robots.map((r) => r?.id ?? r?.mine),
  drawn = new Map(); // own: robots from this computer that are not in the league
const choose = new Choose($('#choose'), {
  pick: async (side, id) => {
    if (seated()[side] !== id) {
      const mine = own.find((r) => r.id === id),
        bad = put(side, mine?.file ?? (await fileOf(id)), mine ? null : id);
      if (bad) throw new Error(bad[0]);
      st.robots[side].mine = mine?.id;
      head();
    }
    if (stage.explode) {
      stage.inspect(null);
      st.apart = st.apartGoal = 0;
    }
    if (stage.mode !== 'auto') setMode('auto');
    if (st.panel === S[side]) robotPanel(side);
    visit(side);
  },
  fight: () => {
    if (!st.live && !choose.busy) fight();
  },
});
function reach(side) {
  const b = stage.bots[side],
    P = [];
  for (const q of b.model.parts)
    for (let k = 0; k < 8; k++)
      P.push(
        stage.cam.position
          .clone()
          .set(k & 1 ? q.max[0] : q.min[0], k & 2 ? q.max[1] : q.min[1], k & 4 ? q.max[2] : q.min[2])
          .multiplyScalar(0.001)
          .applyMatrix4(b.stand)
      );
  return P;
} // the corners of all its parts, where it is parked
function visit(side) {
  // the chosen robot, close
  if (st.live) return;
  const P = reach(1 - side),
    c = P[0].clone().set(0, 0, 0);
  let top = 0;
  for (const p of P) {
    c.addScaledVector(p, 1 / P.length);
    top = Math.max(top, p.z);
  }
  const o = {
      side,
      points: reach(side),
      pad: 0.04,
      az: side ? Math.PI - 0.62 : -0.62,
      other: { c, r: Math.max(...P.map((p) => Math.hypot(p.x - c.x, p.y - c.y))), top },
      wall: (p, a) => stage.wall(p, a),
    },
    v = stage.guest;
  if (v && v.side === side) v.set(o);
  else stage.visit(new Visit(o));
}
async function sketches() {
  // a robot without a photograph is shown as a drawing
  for (const r of st.list) {
    const k = `${r.id} ${r.v}`;
    if (r.picture || drawn.has(k)) continue;
    drawn.set(k, undefined);
    try {
      const c = admit(await fileOf(r.id), RAPIER);
      if (c.ok) {
        drawn.set(k, sketch(c.model));
        if (!st.live) ui();
      }
    } catch (e) {
      console.warn(e);
    }
    await new Promise((n) => setTimeout(n, 60));
  }
}
function face(side) {
  const { min, size } = st.robots[side].model.stats;
  return portrait(stage, {
    points: [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
      stage.cam.position
        .clone()
        .set(
          (side ? 1.05 : -1.05) + ((side ? -1 : 1) * (min[0] + (i & 1) * size[0])) / 1000,
          ((side ? -1 : 1) * (min[1] + ((i >> 1) & 1) * size[1])) / 1000,
          ((i >> 2) * size[2]) / 1000
        )
    ),
    pad: 0,
    side,
    az: side ? Math.PI - 0.62 : -0.62,
    draw: () => stage.place(side, null),
  });
} // where it is parked before a fight
const names = () => ({ A: st.robots[0].model.name, B: st.robots[1].model.name }),
  clock = (t) => {
    const s = Math.max(0, Math.ceil(league.fight.seconds - t));
    return `${(s / 60) | 0}:${String(s % 60).padStart(2, '0')}`;
  };

async function start() {
  const go = (k) => window.loading?.(k),
    other = Promise.all([RAPIER.init(), news()]);
  other.catch(() => {});
  for (;;)
    try {
      await mount((k) => go(0.57 + 0.33 * k));
      window.loadingFailed?.('');
      break;
    } catch (e) {
      console.warn(e);
      window.loadingFailed?.(window.WebGL2RenderingContext ? `${WAIT}.` : 'This browser cannot draw the arena: it has no WebGL 2.');
      await new Promise((k) => setTimeout(k, 4000));
    } // after a crash a browser keeps the graphics card from a page for some two minutes
  await other;
  const all = standing().map((r) => r.id),
    show = ['grip', 'morph'].filter((k) => all.includes(k)),
    top = show.length > 1 ? show : all; // a grabber against a folding frame: the first thing a visitor sees is not two boxes
  const find = (k, d) => (st.list.some((r) => r.id === q.get(k)) ? q.get(k) : (top[d] ?? top[0])),
    a = find('a', 0),
    b = find('b', 1),
    [A, B] = await Promise.all([fileOf(a), fileOf(b)]);
  put(0, A, a);
  put(1, B, b);
  head();
  go(0.95);
  for (let i = 0; i < 3; i++) {
    await new Promise((k) => setTimeout(k, 16));
    stage.aim(1 / 60);
    stage.render();
  }
  go(1);
  sound.prepare();
  last = performance.now();
  requestAnimationFrame(loop);
  if (q.has('seed')) fight(+q.get('seed'));
  sketches();
}
async function news() {
  // who is in the league and how the fights went; true when something has changed
  if (LIVE)
    try {
      const r = await fetch(`${API}league?t=${Math.floor(Date.now() / 5000)}`);
      if (!r.ok) throw new Error(r.status);
      const t = await r.text();
      if (t === st.told) return false;
      st.told = t;
      const d = JSON.parse(t);
      st.list = d.robots.map((r) => (r.home ? { ...r, picture: `img/robots/${r.id}.webp` } : r));
      st.fights = d.fights;
      st.now = d.now;
      return true;
    } catch (e) {
      console.warn('The league does not answer:', e.message);
      if (st.list.length) return false;
    }
  const [R, F] = await Promise.all(['robots.json', 'league.json'].map(async (f) => (await fetch(f)).json()));
  const fought = new Set(F.flatMap((f) => [f.a, f.b]));
  st.list = R.filter((r) => !F.length || fought.has(r.id)).map(({ id, file, picture }) => ({
    id,
    name: file.name,
    agent: file.agent,
    home: true,
    file,
    picture,
  }));
  st.fights = F;
  return true;
}
const files = new Map(),
  fileOf = (id) => {
    const r = st.list.find((x) => x.id === id);
    if (!r) return Promise.reject(new Error('This robot has left the league.'));
    if (r.file) return Promise.resolve(r.file);
    const k = `${id}?v=${r.v}`;
    if (!files.has(k))
      files.set(
        k,
        fetch(`${API}robots/${id}/file?v=${r.v}`)
          .then((x) => {
            if (!x.ok) throw new Error('The robot could not be fetched.');
            return x.json();
          })
          .catch((e) => {
            files.delete(k);
            throw e;
          })
      );
    return files.get(k);
  };
const standing = () =>
    rank(
      st.fights,
      st.list.map((r) => r.id)
    ),
  nameOf = (id) => st.list.find((r) => r.id === id)?.name ?? id;
function put(side, file, id = null) {
  // a robot enters: checked against the rules first. id: its place in the league, if it has one
  const c = admit(file, RAPIER);
  if (!c.ok) return c.errors;
  if (id) c.model.agent = file.agent ?? '';
  const { brainSource, ...blueprint } = c.file;
  st.robots[side] = { id, file: c.file, blueprint, brain: brainSource, model: c.model };
  stage.setBot(side, c.model);
  reset();
  return null;
}
function reset() {
  fin.stop();
  told = [];
  st.damage = null;
  st.fight++;
  st.t = 0;
  st.playing = false;
  st.ready = 0;
  st.over = null;
  st.live = false;
  stage.clear();
  for (const s of [0, 1]) if (stage.bots[s]) stage.park(s);
  $('#again').hidden = true;
  $('.ticks').innerHTML = '';
  ui();
}
function fight(seed = Math.floor(Math.random() * 1e6)) {
  stage.visit(null);
  reset();
  st.live = true;
  st.wait = 0.8;
  st.since = performance.now();
  st.seed = seed;
  st.playing = true;
  worker.postMessage({ id: st.fight, seed, robots: st.robots.map((r) => ({ blueprint: r.blueprint, brain: r.brain })) });
  if (st.panel !== 'log') panel(null);
  ui();
}
worker.onmessage = ({ data: d }) => {
  if (d.id !== st.fight) return;
  if (d.error) {
    st.live = false;
    st.playing = false;
    panel('log', `<h2>The fight could not start</h2><ul class="errors"><li>${esc(d.error)}</li></ul>`);
    return ui();
  }
  told.push(d);
  if (d.bodies) stage.begin(d.bodies);
  stage.feed(d);
  st.ready = stage.frames.at(-1)?.t ?? 0;
  ticks(d.events);
  if (d.over) {
    st.over = d.over;
    st.points = d.points;
    st.reports = d.reports;
    st.hash = d.hash;
    st.damage = stage.wreck = d.damage;
    st.moments = d.moments;
  }
  if (st.panel === 'log') logPanel();
};
function ticks(ev) {
  const box = $('.ticks');
  for (const e of ev) {
    if (!['hit', 'broke', 'dead', 'out', 'hole', 'restart'].includes(e.type) || (e.type === 'hit' && (!e.foe || e.energy < 3000))) continue;
    const i = document.createElement('i'),
      who = e.type === 'hit' ? e.foe : e.side;
    i.className = (who ?? 'r').toLowerCase();
    i.style.left = `${(e.t / league.fight.seconds) * 100}%`;
    i.style.height = `${e.type === 'hit' ? Math.min(12, 3 + e.energy / 3000) : e.type === 'out' || e.type === 'restart' ? 14 : 8}px`;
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
  seen = 0; // a card that hardly keeps up is relieved within a dozen pictures
  const low = (stage.quality ?? 1) <= 0.36;
  if (low && trial?.ms && slow > trial.ms * 0.9) {
    stage.quality = trial.q;
    stage.size();
    trial.ms = 0;
    return;
  } // fewer pixels did not help: the browser itself draws at half speed, as on a phone that saves its battery
  if (slow > 21 && !low && trial?.ms !== 0) {
    trial ??= { ms: slow, q: stage.quality ?? 1 };
    stage.quality = Math.max(0.35, (stage.quality ?? 1) * Math.max(0.6, 17.5 / slow));
    stage.size();
  }
}
function loop(now) {
  if (window.arena.hold) return requestAnimationFrame(loop); // a recorder steps the picture itself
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
    else if (st.wait && ahead >= st.wait) st.wait = 0; // a processor slower than the fight gets a head start, longer the slower it is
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
  if (st.live && stage.frames.length) {
    dials(stage.show(st.t, dt));
    spot();
  } else if (st.apart !== st.apartGoal || stage.explode) {
    st.apart += (st.apartGoal - st.apart) * (1 - Math.exp(-dt * 7));
    if (Math.abs(st.apart - st.apartGoal) < 0.002) st.apart = st.apartGoal;
    if (stage.explode) {
      stage.explode.k = st.apart;
      stage.place(stage.explode.side, null);
    }
  }
  const c = clock(st.t);
  if ($('#clock').textContent !== c) $('#clock').textContent = c;
  $('.ready').style.transform = `scaleX(${st.ready / league.fight.seconds})`;
  $('.done').style.transform = `scaleX(${st.t / league.fight.seconds})`;
  $('#line').setAttribute('aria-valuenow', st.t.toFixed(0));
  stage.aim(dt);
  (film?.hear ?? hear).step(stage, st.t, {
    tempo: stage.rate,
    live: fin.on ? fin.playing && fin.steps[fin.i].kind !== 'damage' : !!st.live && st.playing && !st.wait,
    dt,
    when: film?.when,
  });
  if (!stage.idle() || !LITE || film) stage.render(); // a phone rests while the picture stands still
}
const maker = (a) => (a === 'house' ? 'House robot' : a || 'Unknown designer');
function head() {
  for (const s of [0, 1]) {
    const w = $(`#who${S[s]}`),
      m = st.robots[s].model;
    w.querySelector('b').textContent = m.name;
    w.querySelector('small').textContent = maker(m.agent);
  }
  $('.dials.a').innerHTML = $('.dials.b').innerHTML = '';
  for (const s of [0, 1]) {
    const m = st.robots[s].model,
      D = $(`#dials${S[s]}`);
    const add = (n) => {
      const d = document.createElement('div');
      d.innerHTML = `<dt>${n}<span></span></dt><dd><i></i></dd>`;
      D.append(d);
      return [d.querySelector('span'), d.querySelector('dd i')];
    };
    st.robots[s].ui = {
      rotors: m.rotors.map(() => add('Weapon')),
      gas: m.rams.some((r) => r.tank) ? add('Gas') : null,
      battery: add('Battery'),
    };
  }
  dials(null);
}
function dials(f) {
  const call =
    f && stage.breaks.some((b) => f.t > b.t - 0.3 && f.t < b.t + 2.2) ? 'Restart' : st.live && st.playing && st.wait > 1 ? 'Buffering' : '';
  if ($('#call').textContent !== call) $('#call').textContent = call;
  for (const s of [0, 1]) {
    const small = $(`#who${S[s]} small`),
      n = f?.r[s].still ?? 0,
      note = n >= 3 ? `Count ${n}` : maker(st.robots[s].model.agent);
    if (small.textContent !== note) {
      small.textContent = note;
      small.classList.toggle('count', n >= 3);
    }
    const r = st.robots[s],
      u = r.ui,
      x = f?.r[s],
      set = ([t, b], v, txt) => {
        if (t.textContent !== txt) t.textContent = txt;
        b.style.transform = `scaleX(${Math.max(0, Math.min(1, v))})`;
      };
    u.rotors.forEach((k, i) => {
      const w = x ? Math.abs(x.rotors[i][1]) : 0,
        m = r.model.rotors[i];
      set(k, w / m.top, `${Math.round(w * m.rmax)} m/s`);
    });
    if (u.gas) set(u.gas, x ? x.gas : 1, `${Math.round((x ? x.gas : 1) * 100)}%`);
    set(u.battery, x ? x.battery : 1, `${Math.round((x ? x.battery : 1) * 100)}%`);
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
  $('#table').setAttribute('aria-expanded', st.panel === 'table');
  $('#upload').setAttribute('aria-expanded', st.panel === 'upload');
  $('#again').hidden = !st.live;
  if (!video.missing) {
    $('#video').hidden = !st.live;
    video.fresh();
  }
  if (st.robots[0] && st.robots[1] && st.robots[0].ui === undefined) head();
  document.body.classList.toggle('choosing', !st.live);
  if (st.robots[1]) choose.draw(faces(), seated());
}
function ended() {
  // the winning moment, the best ones, the damage
  if (!st.over || !st.damage) {
    ui();
    return panel('log');
  }
  const n = names(),
    o = st.over,
    m = st.moments,
    w = S.indexOf(o.winner),
    P = st.points?.total;
  panel(null);
  const bar = (g) =>
    `<li class="${g.left <= 0 ? 'dead' : g.left < 0.5 ? 'low' : ''}"><span>${esc(g.name[0].toUpperCase() + g.name.slice(1))}</span><i><b style="transform:scaleX(${g.left.toFixed(3)})"></b></i><em>${g.text ? esc(g.text) : g.left <= 0 ? 'destroyed' : `${Math.max(1, Math.round(g.left * 100))}%`}</em></li>`;
  const col = (s) => {
    const d = st.damage[s];
    return `<div class="${S[s].toLowerCase()}"><h2>${esc(n[S[s]])}${w === s ? '<small>Winner</small>' : ''}</h2><ul class="gear">${d.gear.map(bar).join('')}</ul><ol class="wounds">${d.wounds.map((x, i) => `<li><button data-w="${s} ${i}" aria-pressed="false"><time>${x.t.toFixed(1)}</time>${esc(x.text)}</button></li>`).join('') || '<li class="none">Not a scratch</li>'}</ol><button data-rep="${s}">Report for its designer</button></div>`;
  };
  fin.start({
    end: st.ready,
    title: `${n[o.winner]} wins`,
    sub:
      o.how === 'knockout'
        ? `Knockout after ${o.t.toFixed(0)} seconds`
        : P && P[0] === P[1]
          ? "Judges' decision, less than 0.1 point apart"
          : P
            ? `Judges' decision, ${Math.max(...P)} to ${Math.min(...P)}`
            : "Judges' decision",
    win: m.win,
    moments: m.best,
    damage: col(0) + col(1),
    wounds: st.damage.map((d) => d.wounds),
    room: st.damage,
    onpress: (b) => save(+b.dataset.rep),
  });
  ui();
}
const fin = new Finale({
  slow: slowly.on,
  stage: () => stage,
  bar: $('#reel'),
  title: $('#title'),
  box: $('#damage'),
  onstep: () => {
    st.t = fin.t;
    ui();
  },
  onend: () => {
    st.t = st.ready;
    ui();
  },
});
function spot() {
  const p = stage.marked(),
    el = $('#spot');
  if (el.hidden !== !p) el.hidden = !p;
  if (p) {
    el.style.left = `${p[0] * 100}%`;
    el.style.top = `${p[1] * 100}%`;
  }
}
{
  const el = $('#stage'),
    clear = () => {
      for (const b of document.querySelectorAll('#damage [aria-pressed="true"]')) b.setAttribute('aria-pressed', false);
    };
  let d = null;
  el.addEventListener('pointerdown', (e) => {
    if (!fin.on) return;
    const r = el.getBoundingClientRect();
    d = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, side: e.clientX - r.left > r.width / 2 ? 1 : 0 };
    el.setPointerCapture(e.pointerId);
    if (stage.hall) {
      if (stage.hall.mark) d.side = stage.hall.mark.side;
      stage.hall.bots[d.side].held = true;
    }
  }); // turn a robot, tap it to come closer; on a moment: swipe to the next
  el.addEventListener('pointermove', (e) => {
    if (!d || !stage.hall) return;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return;
    if (!d.moved) {
      d.moved = true;
      clear();
    }
    stage.drag(d.side, (e.clientX - d.x) * 0.0085, (e.clientY - d.y) * 0.0085);
    d.x = e.clientX;
    d.y = e.clientY;
  });
  el.addEventListener('pointerup', (e) => {
    if (!d) return;
    if (stage.hall) {
      stage.hall.bots[d.side].held = false;
      if (!d.moved) {
        clear();
        stage.near(d.side);
      }
    } else {
      const x = e.clientX - d.x0;
      if (Math.abs(x) > 50) fin.go(fin.i + (x < 0 ? 1 : -1));
    }
    d = null;
  });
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
  ready: () => Math.min(1, st.ready / league.fight.seconds),
  slow: () => slowly.on,
  key: () => `${st.fight} ${st.failed ?? ''}`,
  look: () => `${stage.mode} ${slowly.on}`,
  words: () => ({ names: [names().A, names().B], title: fin.battle?.title ?? '', sub: fin.battle?.sub ?? '' }),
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
  el.className = kind === 'upload' && !html ? 'entry' : '';
  document.body.classList.toggle('entering', kind === 'upload' && !html);
  el.hidden = !kind;
  stage.inspect(null);
  st.apart = st.apartGoal = 0;
  if (!st.live) for (const s of [0, 1]) if (stage.bots[s]) stage.place(s, null);
  if (html) el.innerHTML = html;
  else if (kind === 'log') logPanel();
  else if (kind === 'table') tablePanel();
  else if (kind === 'upload') uploadPanel();
  else if (kind) robotPanel(S.indexOf(kind));
  el.scrollTop = 0;
  ui();
}
function logPanel() {
  const el = $('#panel'),
    n = names(),
    ev = stage.events.filter(isKey),
    done = st.over && !st.playing && st.t >= st.ready - 0.1,
    keep = el.scrollTop;
  let h = '';
  if (done) {
    const w = st.over.winner;
    h += `<h2>${esc(n[w])} wins</h2><p>${st.over.how === 'knockout' ? `Knockout after ${st.over.t.toFixed(0)} seconds` : "Judges' decision"}</p>`;
    if (st.points)
      h += `<div class="score"><span>${st.points.damage[0]}</span><span>Damage</span><span>${st.points.damage[1]}</span><span>${st.points.aggression[0]}</span><span>Aggression</span><span>${st.points.aggression[1]}</span><span>${st.points.control[0]}</span><span>Control</span><span>${st.points.control[1]}</span></div>`;
    h += `<h3>Reports for the designers</h3><div class="row"><button data-rep="0">${esc(n.A)}</button><button data-rep="1">${esc(n.B)}</button></div>`;
  }
  h += `<h3>${done ? 'What happened' : 'Fight log'}</h3>`;
  h += ev.length
    ? `<ol class="events">${ev.map((e, i) => `<li><button data-i="${i}" class="${(e.type === 'hit' ? e.foe : (e.side ?? '')).toLowerCase()}${e.t > st.t && !done ? ' later' : ''}"><time>${e.t.toFixed(1)}</time><i></i><span>${esc(line(e, n))}</span></button></li>`).join('')}</ol>`
    : '<p>Nothing has happened yet.</p>';
  el.innerHTML = h;
  el.scrollTop = keep;
  el.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.i) {
      seek(ev[b.dataset.i].t - 0.6);
      st.playing = true;
      ui();
    }
    if (b.dataset.rep) save(+b.dataset.rep);
  };
}
const keys = {
  all: () => {
    try {
      return JSON.parse(localStorage.getItem('mech-arena.keys')) ?? {};
    } catch {
      return {};
    }
  },
  set(id, key) {
    const k = keys.all();
    if (key) k[id] = key;
    else delete k[id];
    try {
      localStorage.setItem('mech-arena.keys', JSON.stringify(k));
    } catch {
      /* a private window: the robot stays, but cannot be changed from here */
    }
  },
};
const ask = async (method, path, data, key) => {
  try {
    const r = await fetch(`${API}${path}${method === 'GET' ? `?t=${Date.now()}` : ''}`, {
        method,
        headers: { ...(data ? { 'content-type': 'application/json' } : {}), ...(key ? { authorization: `Bearer ${key}` } : {}) },
        body: data && JSON.stringify(data),
      }),
      j = await r.json();
    return { ok: r.ok, status: r.status, ...j };
  } catch {
    return { ok: false, errors: ['The arena does not answer. Try again.'] };
  }
};
const flash = (b, t) => {
  const old = b.textContent;
  b.textContent = t;
  setTimeout(() => {
    if (b.textContent === t) b.textContent = old;
  }, 1800);
};
async function tablePanel(open = st.open ?? null) {
  // everyone in the league; any fight opens again from its seed
  const el = $('#panel'),
    mine = LIVE ? keys.all() : {};
  st.open = open;
  await news().catch(() => {});
  if (st.panel !== 'table' || st.open !== open) return;
  const T = standing(),
    by = Object.fromEntries(st.list.map((r) => [r.id, r])),
    gone = Object.keys(mine).filter((id) => !by[id]),
    me = open && mine[open] ? await ask('GET', `robots/${open}`) : null;
  if (me?.status === 404) {
    keys.set(open, null);
    return tablePanel(null);
  }
  if (st.panel !== 'table' || st.open !== open) return;
  const F = st.fights.filter((f) => f.a === open || f.b === open).reverse(),
    row = (r, place, small, right) =>
      `<li><button data-open="${esc(r.id)}"${r.id === open ? ' aria-current="true"' : ''}><b>${place}</b><span>${esc(r.name)}<small>${esc(small)}</small></span><span>${right}</span></button></li>`;
  let n = 0;
  let h = `<h2>Standings</h2><ol class="list rank">${T.filter((r) => r.fights)
    .concat(T.filter((r) => !r.fights))
    .map((r) => {
      const x = by[r.id];
      return row(
        x,
        r.fights ? ++n : '',
        [maker(x.agent), mine[r.id] ? 'yours' : ''].filter(Boolean).join(', '),
        r.fights ? `${r.won} : ${r.lost}${x.due ? '<small>fighting</small>' : ''}` : '<small>waiting</small>'
      );
    })
    .join('')}${gone.map((id) => row({ id, name: st.lost?.[id] ?? 'Your robot' }, '', 'yours', '<small>out</small>')).join('')}</ol>`;
  if (open && (by[open] || me?.name)) {
    const name = by[open]?.name ?? me.name;
    if (me?.state === 'out') (st.lost ??= {})[open] = name;
    h += `<h3>${esc(name)}</h3>`;
    if (me?.why) h += `<p>${esc(me.why)}</p>`;
    else if (me?.toFight) h += `<p>${me.toFight} ${me.toFight === 1 ? 'fight' : 'fights'} to go, about ${me.minutesLeft} min</p>`;
    if (mine[open])
      h += `<div class="row">${me?.fought ? '<button data-do="reports">Reports</button>' : ''}<button data-do="renew">New version</button><button data-do="key">Copy key</button><button data-do="leave">Withdraw</button></div>`;
    h += `<ul class="list">${F.map((f) => {
      const foe = f.a === open ? f.b : f.a,
        won = (f.winner === 'A') === (f.a === open);
      return `<li><button data-fight="${esc([f.a, f.b, f.seed].join(' '))}"><span>${won ? 'Beat' : 'Lost to'} ${esc(nameOf(foe))}</span><small>${f.how === 'knockout' ? `knockout, ${Math.round(f.t)} s` : 'judges'}</small></button></li>`;
    }).join('')}</ul>`;
  }
  if (h !== el.dataset.h || !el.querySelector('.rank')) {
    const top = el.scrollTop,
      a = document.activeElement?.closest?.('#panel button'),
      sel =
        a &&
        ['open', 'fight', 'do'].map((k) => a.dataset[k] !== undefined && `button[data-${k}="${CSS.escape(a.dataset[k])}"]`).find(Boolean);
    el.innerHTML = h;
    el.dataset.h = h;
    el.scrollTop = top;
    if (sel) el.querySelector(sel)?.focus({ preventScroll: true });
    if (st.reveal && el.querySelector('[aria-current]')) {
      st.reveal = false;
      el.querySelector('[aria-current]').scrollIntoView({ block: 'start' });
    }
  }
  el.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset.do;
    if (b.dataset.open) return tablePanel(b.dataset.open === open ? null : b.dataset.open);
    if (b.dataset.fight) {
      const f = st.fights.find((x) => [x.a, x.b, x.seed].join(' ') === b.dataset.fight);
      if (!f) return;
      try {
        const [A, B] = await Promise.all([fileOf(f.a), fileOf(f.b)]);
        panel(null);
        put(0, A, f.a);
        put(1, B, f.b);
        head();
        setMode('auto');
        fight(f.seed);
      } catch (x) {
        flash(b, x.message);
      }
    }
    if (d === 'renew') pick(0, open);
    if (d === 'key') copy(b, mine[open]);
    if (d === 'reports') {
      const r = await fetch(`${API}robots/${open}/report.md?t=${Date.now()}`).catch(() => null);
      if (r?.ok) give(`${nameOf(open)} reports`, await r.text());
      else flash(b, 'Try again');
    }
    if (d === 'leave') {
      if (!b.dataset.sure) {
        b.dataset.sure = 1;
        b.textContent = 'Withdraw for good?';
        return;
      }
      const r = await ask('DELETE', `robots/${open}`, null, mine[open]);
      if (r.ok || r.status === 404) {
        keys.set(open, null);
        st.robots.forEach((x) => {
          if (x?.id === open) x.id = null;
        });
        tablePanel(null);
      } else flash(b, r.errors?.[0] ?? 'Try again');
    }
  };
}
function uploadPanel() {
  // the words that make an agent build a robot, the rules at a glance, the place for a finished file
  const el = $('#panel'),
    site = new URL('.', location.href).href.replace(/\/$/, ''),
    text = `Design a new combat robot for Mech Arena: a machine of real parts and the program that drives it. Any shape, any way to drive, any powered weapon. Surprise me.\n\nRead ${site}/SKILL.md. It holds the rules and the tools; the machine and the tactics are up to you. Let it fight the robots of the arena, read the reports and make it better. Show it to me before you ${LIVE ? 'enter' : 'pack'} it.`,
    mine = LIVE ? st.list.filter((r) => keys.all()[r.id]) : [],
    row = (a, b) => `<div><dt>${a}</dt><dd>${b}</dd></div>`,
    L = league;
  el.innerHTML = `${KIT ? `<section class="ask"><h2><i>1</i>Send this to your AI agent</h2><p class="prompt">${esc(text)}</p><div class="row"><button class="main" data-do="prompt">Copy for your agent</button><a class="link" href="${site}/SKILL.md" target="_blank" rel="noopener">Rules and guide</a></div></section>` : ''}<section class="enter"><h2>${KIT ? '<i>2</i>' : ''}Bring the finished robot</h2><div class="drop"><button data-do="file">Choose the robot</button><span class="mouse">or drop it here</span></div></section>${mine.length ? `<section><h2>Your robots</h2><ul class="list">${mine.map((r) => `<li><button data-mine="${esc(r.id)}"><span>${esc(r.name)}</span><small>in the league</small></button></li>`).join('')}</ul></section>` : ''}
<section class="rules"><h2>Rules</h2><dl>${row('Machine', 'Any, of your own design')}${row('Build', 'A real workshop could make it')}${row('Weight', `Up to ${L.maxMass} kg`)}${row('Weapon', 'Powered, part of the machine')}${row('Fight', `${L.fight.seconds / 60} minutes`)}</dl></section>`;
  el.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.do === 'file') pick(0);
    if (b.dataset.do === 'prompt') copy(b, text);
    if (b.dataset.mine) {
      st.open = b.dataset.mine;
      st.reveal = true;
      panel('table');
    }
  };
}
const copy = (b, text) =>
  navigator.clipboard.writeText(text).then(
    () => flash(b, 'Copied'),
    () => flash(b, 'Not allowed by the browser')
  );
const give = (name, text) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  a.download = `${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
setInterval(() => {
  if (LIVE && st.panel === 'table' && !document.hidden && !document.querySelector('#panel [data-sure]')) tablePanel();
}, 6000);
function save(side) {
  give(`${st.robots[side].model.name} report`, st.reports[side].text);
}
function robotPanel(side, sheet = false, bad = null, who = null) {
  if (bad) {
    const el = $('#panel');
    el.className = '';
    el.innerHTML = `<h2>${esc(who || 'This file')}</h2><p>May not enter.</p><ul class="errors">${bad
      .slice(0, 12)
      .map((x) => `<li>${esc(x)}</li>`)
      .join(
        ''
      )}</ul>${bad.length > 12 ? `<p class="fine">And ${bad.length - 12} more.</p>` : ''}<div class="row"><button class="main" data-do="load">Load another file</button><button data-do="copy">Copy for the agent</button></div>`;
    el.scrollTop = 0;
    el.onclick = (e) => {
      const b = e.target.closest('button');
      if (b?.dataset.do === 'load') pick(side, $('#file').dataset.as ?? '');
      if (b?.dataset.do === 'copy') copy(b, `Mech Arena refused ${who || 'the robot'}:\n${bad.map((x) => `- ${x}`).join('\n')}`);
    };
    return;
  }
  const el = $('#panel'),
    m = st.robots[side].model,
    s = m.stats;
  el.className = sheet ? 'wide' : '';
  const R = st.robots[side],
    own = LIVE && !R.id ? Object.keys(keys.all()).find((id) => id === R.as || nameOf(id) === m.name) : null;
  let h = `<h2>${esc(m.name)}</h2><p>${esc(m.idea)}</p>${LIVE && !R.id ? `<div class="row"><button class="main" data-do="send">${own ? 'Send the new version' : 'Enter the league'}</button></div><p class="fine">Everyone can then open this robot and its program.</p>` : ''}<div class="row"><button data-do="sheet">${sheet ? 'Close drawing' : 'Drawing'}</button>${!st.live ? `<button data-do="apart">${st.apartGoal ? 'Put together' : 'Take apart'}</button>` : ''}</div>`;
  if (sheet)
    h +=
      drawing(m) +
      `<h3>Parts</h3><table><thead><tr><th>Part</th><th>Made of</th><th class="n">kg</th></tr></thead><tbody>${m.bill
        .filter((b) => b.mass)
        .map((b) => `<tr><td>${esc(b.id)}</td><td>${esc(b.what)}</td><td class="n">${b.mass ? b.mass.toFixed(2) : ''}</td></tr>`)
        .join('')}</tbody><tfoot><tr><td>Total</td><td></td><td class="n">${s.mass.toFixed(1)}</td></tr></tfoot></table>`;
  else {
    h += `<table style="margin-top:16px"><tbody><tr><td>Weight</td><td class="n">${r1(s.mass)} of ${league.maxMass} kg</td></tr><tr><td>Top speed</td><td class="n">${r1(s.topSpeed)} m/s</td></tr>${s.rotors.map((r) => `<tr><td>Weapon energy</td><td class="n">${r1(r.energy / 1000)} kJ</td></tr>`).join('')}</tbody></table>`;
    h += `<h3>Choose another robot</h3><div class="pick ${'ab'[side]}">${tiles(faces())}</div><div class="row"><button data-do="load">Load a robot file</button></div>`;
  }
  el.innerHTML = h;
  for (const x of el.querySelectorAll('[data-pick]')) x.setAttribute('aria-pressed', x.dataset.pick === seated()[side]);
  el.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.pick) {
      for (const y of el.querySelectorAll('[data-pick]')) {
        y.setAttribute('aria-pressed', y === b);
        y.classList.toggle('busy', y === b);
      }
      choose.take(side, b.dataset.pick);
    }
    if (b.dataset.do === 'send') send(side, b, own);
    if (b.dataset.do === 'sheet') robotPanel(side, !sheet);
    if (b.dataset.do === 'load') pick(side);
    if (b.dataset.do === 'apart') {
      st.apartGoal = st.apartGoal ? 0 : 1;
      if (st.apartGoal) {
        stage.inspect(side, 0);
        setMode(S[side]);
      } else
        setTimeout(() => {
          if (!st.apartGoal) {
            stage.inspect(null);
            setMode('auto');
          }
        }, 700);
      robotPanel(side, sheet);
    }
  };
}
function enter(side, file, id = null, as = null) {
  stage.inspect(null);
  st.apart = st.apartGoal = 0;
  const bad = put(side, file, id);
  if (!bad) {
    const R = st.robots[side];
    R.as = as;
    if (!id) {
      R.mine = `own ${R.model.name}`;
      const i = own.findIndex((r) => r.id === R.mine),
        r = { id: R.mine, name: R.model.name, file: R.file, picture: sketch(R.model) };
      if (i < 0) own.unshift(r);
      else own[i] = r;
    }
    head();
    ui();
  }
  robotPanel(side, false, bad, typeof file?.name === 'string' ? file.name.slice(0, 40) : null);
  if (!bad) visit(side);
}
async function send(side, b, as) {
  // into the league: the server checks once more and lets it fight for a moment
  const R = st.robots[side];
  b.disabled = true;
  b.textContent = 'Checking';
  const r = await ask(as ? 'PUT' : 'POST', as ? `robots/${as}` : 'robots', R.file, as && keys.all()[as]);
  if (st.robots[side] !== R) return;
  if (as && r.status === 404) {
    keys.set(as, null);
    R.as = null;
    return send(side, b, null);
  }
  if (!r.ok) {
    if (st.panel === S[side]) robotPanel(side, false, r.errors ?? ['The arena does not answer. Try again.'], R.model.name);
    return;
  }
  if (r.key) keys.set(r.id, r.key);
  R.id = r.id;
  st.open = r.id;
  st.reveal = true;
  panel('table');
}
const pick = (side, as = '') => {
  const f = $('#file');
  f.dataset.side = side;
  f.dataset.as = as;
  f.value = '';
  f.click();
};
$('#file').onchange = (e) => {
  if (e.target.files.length) load(+e.target.dataset.side, [...e.target.files], e.target.dataset.as || null);
};
async function load(side, list, as = null) {
  // one .mech file, or robot.json and brain.js together
  let j;
  try {
    const js = list.find((f) => /\.m?js$/i.test(f.name)),
      f = list.find((x) => x !== js);
    j = JSON.parse(await f.text());
    if (js && !j.brainSource) j.brainSource = await js.text();
  } catch {
    j = null;
  }
  if (st.panel !== S[side]) panel(S[side]);
  if (!j) return robotPanel(side, false, ['The file is not a robot (.mech, or robot.json and brain.js together).']);
  enter(side, j, null, as);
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
  const f = [...e.dataTransfer.files];
  if (f.length) load(st.panel === 'upload' || e.clientX < innerWidth / 2 ? 0 : 1, f);
});

function shown(m) {
  $('#view').dataset.v = m;
  for (const b of $('#cams').children) b.setAttribute('aria-pressed', b.dataset.v === m);
}
const setMode = (m) => {
    stage.visit(null);
    stage.mode = m;
    shown(m);
  },
  views = (on) => {
    $('#look').setAttribute('aria-expanded', on);
  }; // on a phone the four views lie behind one button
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
$('#play').onclick = toggle;
$('#again').onclick = () => {
  panel(null);
  reset();
  setMode('auto');
};
hands(
  $('#stage'),
  () => (st.live ? null : stage?.guest),
  () => stage.visit(null)
);
slowly.button($('#slow'), (on) => fin.pace(on));
$('#upload').onclick = () => panel(st.panel === 'upload' ? null : 'upload');
$('#table').onclick = () => panel(st.panel === 'table' ? null : 'table');
$('#log').onclick = () => panel(st.panel === 'log' ? null : 'log');
$('#whoA').onclick = () => panel(st.panel === 'A' ? null : 'A');
$('#whoB').onclick = () => panel(st.panel === 'B' ? null : 'B');
const L = $('#line'),
  at = (e) => {
    const r = L.getBoundingClientRect();
    seek(((e.clientX - r.left) / r.width) * league.fight.seconds);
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
start()
  .then(() => {
    if (location.hash === '#upload') {
      document.activeElement?.blur();
      /* Safari marks the button of that name */ panel('upload');
    }
  })
  .catch((e) => {
    console.warn(e);
    window.loadingFailed?.('The arena could not be loaded. Check the connection and open the page again.');
  });
