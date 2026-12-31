// What the fight did to the two machines, in the words of a spectator: the state of each at the end, its worst wounds with their places, and the moments worth seeing again.
import { add, sub, mul, qrot, qinv } from '../sim/dmath.mjs';
const KIND = {
    wheel: 'wheel',
    motor: 'motor',
    esc: 'speed controller',
    battery: 'battery',
    computer: 'computer',
    ram: 'ram',
    tank: 'gas tank',
  },
  cap = (s) => s[0].toUpperCase() + s.slice(1),
  SIDE = ['A', 'B'];
export function call(bot, id) {
  // "front left wheel", "rear plate", "weapon": the designers call their parts whatever they like
  const q = bot.part[id] ?? bot.part[String(id).split('#')[0]],
    p = q?.p;
  if (!p) return 'part';
  if (bot.rotors.some((r) => r.parts.includes(p.id))) return bot.rotors.length > 1 ? `${where(bot, p).trim()} weapon`.trim() : 'weapon';
  const k = KIND[p.type] ?? (p.type ? p.type : 'plate');
  return ['battery', 'computer'].includes(k) ? k : `${where(bot, p)} ${k}`.trim();
}
function where(bot, p) {
  const P = bot.parts.map((x) => x.p).filter((x) => p.type !== 'wheel' || x.type === 'wheel'),
    lo = [0, 1, 2].map((k) => Math.min(...P.map((x) => x.min[k]))),
    hi = [0, 1, 2].map((k) => Math.max(...P.map((x) => x.max[k]))),
    rel = [0, 1, 2].map((k) => ((p.min[k] + p.max[k]) / 2 - (lo[k] + hi[k]) / 2) / Math.max(1, (hi[k] - lo[k]) / 2)),
    broad = [0, 1, 2].map((k) => (p.max[k] - p.min[k]) / Math.max(1, hi[k] - lo[k]));
  const w = [];
  if (broad[0] < 0.7 && Math.abs(rel[0]) > 0.3) w.push(rel[0] > 0 ? 'front' : 'rear');
  if (broad[1] < 0.6 && Math.abs(rel[1]) > 0.22) w.push(rel[1] > 0 ? 'left' : 'right');
  if (!w.length && broad[2] < 0.3 && broad[0] > 0.5) w.push(rel[2] > 0 ? 'top' : 'bottom');
  if (!w.length && p.type !== 'wheel') {
    const k = Math.abs(rel[0]) > Math.abs(rel[1]) ? 0 : 1;
    if (Math.abs(rel[k]) > 0.1) w.push(k ? (rel[1] > 0 ? 'left' : 'right') : rel[0] > 0 ? 'front' : 'rear');
  }
  return w.join(' ');
}
// What still hangs together with the heaviest piece. The fight itself follows the computer; when that dies, the hull is still there to be looked at.
function hull(f, bot) {
  const all = f.bodies.filter((x) => x.bot === bot),
    home = bot.own.has(bot.main) && all.includes(bot.main) ? bot.main : all.reduce((a, x) => (x.M > a.M ? x : a), all[0]),
    own = new Set([home]);
  for (let k = 0; k < 8; k++)
    for (const h of bot.hinges)
      if (!h.broken) {
        const a = bot.part[h.a].body,
          b = bot.part[h.b].body;
        if (own.has(a) || own.has(b)) {
          own.add(a);
          own.add(b);
        }
      }
  return { home, own };
}
const middle = (p) => add(p.at, qrot(p.q, qinv(p.p.q, sub(mul(add(p.p.min, p.p.max), 0.0005), mul(p.p.at, 0.001))))); // the middle of a part in its body
export function damage(f, side) {
  const b = f.bots[side],
    { home, own } = hull(f, b),
    off = (p) => !own.has(p.body),
    whole = b.parts.filter((p) => !p.id.includes('#')),
    typed = (t) => whole.filter((p) => p.p.type === t),
    W = [],
    here = (body, p) => f.toLocal(home, f.toWorld(body, p)),
    turn = (body, n) => qinv(home.q, qrot(body.q, n)),
    health = (list) =>
      list.length ? list.reduce((s, p) => s + (off(p) || p.dead ? 0 : p.max ? Math.max(0, 1 - p.dmg / p.max) : 1), 0) / list.length : null;
  const wheels = b.wheels.length,
    ok = b.wheels.filter((w) => !w.broken && !off(b.part[w.part]) && !b.part[w.part].dead).length,
    metal = b.parts.filter((p) => !p.p.type),
    full = whole.filter((p) => !p.p.type).reduce((s, p) => s + p.full, 0),
    left = metal.reduce((s, p) => s + (off(p) ? 0 : p.mass), 0);
  const count = (name, all, good) => ({ name, left: good / all, text: `${good} of ${all}` }),
    gear = wheels ? [count('wheels', wheels, ok)] : [];
  if (b.hinges.length > 2) gear.push(count('joints', b.hinges.length, b.hinges.filter((h) => !h.broken).length));
  for (const r of b.rotors)
    gear.push({
      name: b.rotors.length > 1 ? call(b, r.parts[0]) : 'weapon',
      left: r.loose || r.dead ? 0 : r.bent > 0 ? 0.45 : Math.min(1, r.sharp ?? 1),
      text: r.loose ? 'torn off' : r.dead ? 'broken' : r.bent > 0 ? 'shaft bent' : '',
    });
  if (b.rams.length > 1) gear.push(count('rams', b.rams.length, b.rams.filter((r) => r.ok).length));
  else for (const r of b.rams) gear.push({ name: 'ram', left: r.ok ? 1 : 0, text: r.ok ? '' : 'broken' });
  gear.push(
    { name: 'armour', left: full ? Math.min(1, left / full) : 1, text: '' },
    { name: 'motors', left: health(typed('motor')) ?? 1, text: '' },
    { name: 'battery pack', left: health(typed('battery')) ?? 1, text: '' },
    { name: 'computer', left: health(typed('computer')) ?? 1, text: '' }
  );
  const told = new Set(),
    say = (w) => {
      if (!told.has(w.text)) {
        told.add(w.text);
        W.push(w);
      }
    };
  for (const p of whole) {
    if (off(p))
      say({
        t: b.lostAt?.[p.id] ?? 0,
        big: p.p.type === 'wheel' ? 9 : b.rotors.some((r) => r.parts.includes(p.id)) ? 10 : 5 + Math.min(3, p.full),
        at: mul(add(p.p.min, p.p.max), 0.0005),
        text: `${cap(call(b, p.id))} torn off`,
      });
    else if (p.dead) {
      const e = f.events.find((x) => x.type === 'dead' && x.part === p.id && x.side === SIDE[side]);
      say({ t: e?.t ?? 0, big: 7, at: here(p.body, middle(p)), text: `${cap(call(b, p.id))} destroyed` });
    }
  }
  for (const p of b.parts) {
    if (off(p) || p.p.type) continue;
    const w = p.wounds.filter((x) => x.depth > 0.8).sort((x, y) => Number(y.open) - Number(x.open) || y.depth * y.L - x.depth * x.L)[0];
    if (!w) continue;
    const T = f.thickness(p.p, w.n),
      at = here(p.body, add(p.at, qrot(p.q, w.p))),
      n = mul(turn(p.body, qrot(p.q, w.n)), -1),
      name = call(b, p.id);
    say({
      t: w.t,
      big: (w.open ? 3 : 0) + Math.min(1.5, w.depth / T) + Math.min(1, w.L / 200),
      at,
      n,
      text: w.open ? `${cap(name)} cut through` : `${Math.min(w.depth, T).toFixed(0)} mm cut, ${name}`,
    });
  }
  for (const p of whole)
    if (!off(p) && !p.p.type && p.bend > 0.012) {
      const e = f.shapes.filter((s) => s.side === side && s.base === p.i).at(-1);
      say({
        t: e?.t ?? 0,
        big: 1.5 + Math.min(2, p.bend * 20),
        at: here(p.body, middle(p)),
        text: `${cap(call(b, p.id))} bent by ${Math.round(p.bend * 1000)} mm`,
      });
    }
  return {
    main: home.id,
    own: [...own].map((x) => x.id),
    gear,
    wounds: W.sort((x, y) => y.big - x.big)
      .slice(0, 7)
      .map(({ t, at, n, text }) => ({ t: +t.toFixed(1), at: [...at], n: n && [...n], text })),
  };
}
export function moments(f) {
  // the winning moment and the best ones before it
  const over = f.over,
    won = SIDE.indexOf(over.winner),
    left = f.bots.map((b) => hull(f, b).own),
    list = [],
    put = (t, w, label, side) => list.push({ t, w, label, side });
  for (const e of f.events) {
    const s = SIDE.indexOf(e.side),
      o = 1 - s;
    if (e.type === 'hit' && e.foe && e.energy > 2500)
      put(e.t, 20 + Math.min(45, e.energy / 700), `Hit, ${(e.energy / 1000).toFixed(e.energy < 9950 ? 1 : 0)} kJ`, s);
    const torn = e.type === 'broke' ? e.lost.filter((id) => !left[s].has(f.bots[s].part[id]?.body)) : [];
    if (torn.length) {
      const b = f.bots[s],
        n = torn.map((id) => call(b, id)),
        top = n.find((x) => /weapon/.test(x)) ?? n.find((x) => /wheel/.test(x)) ?? n[0];
      put(e.t, /weapon/.test(top) ? 115 : /wheel/.test(top) ? 100 : 75, `${cap(top)} torn off`, o);
    }
    if (e.type === 'dead' && e.by !== 'use') put(e.t, 85, `${cap(call(f.bots[s], e.part))} destroyed`, o);
    if (e.type === 'shaft' && e.state === 'broken') put(e.t, 90, 'Weapon shaft broken', o);
    if (e.type === 'hole') put(e.t, 45, `${cap(call(f.bots[s], e.part))} cut through`, o);
    if (e.type === 'flipped') put(e.t, 55, 'On its back', o);
  }
  const end =
      over.how === 'knockout' ? (f.events.filter((e) => e.type === 'out' && SIDE.indexOf(e.side) !== won).at(-1)?.t ?? over.t) : over.t,
    own = list.filter((m) => m.side === won && m.t <= end),
    late = own.filter((m) => m.w >= 55 && end - m.t < 25).sort((a, b) => b.w - a.w || b.t - a.t)[0],
    win = (over.how === 'knockout' && late) ||
      own.slice().sort((a, b) => b.w - a.w || b.t - a.t)[0] ||
      list.sort((a, b) => b.w - a.w)[0] || { t: Math.max(0, over.t - 1), label: 'The end' },
    best = [];
  for (const m of list.filter((x) => x.t < over.t - 0.3).sort((a, b) => b.w - a.w || a.t - b.t))
    if (
      best.length < 5 &&
      Math.abs(m.t - win.t) > 2.2 &&
      best.every((x) => Math.abs(x.t - m.t) > 2.2) &&
      best.filter((x) => x.label.split(',')[0] === m.label.split(',')[0]).length < 2
    )
      best.push(m);
  return { win: { ...win, label: 'Winning blow' }, best: best.sort((a, b) => a.t - b.t) };
}
