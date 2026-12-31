// A fight in words: for the list beside the picture and for the agents that built the creatures.
const NTH = ['', '', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'],
  SIDE = { l: 'left', r: 'right' };
export function part(n, pairs = 4) {
  // the name of a part in words; pairs: how many pairs of legs the robot has
  const [a, b] = String(n).split('.'),
    m = /^([lr])(\d+)$/.exec(a);
  if (!m) return SIDE[a] && b ? `${SIDE[a]} ${b}` : a;
  const s = SIDE[m[1]],
    i = +m[2];
  return pairs < 2 ? `${s} leg` : i === 1 ? `${s} front leg` : i === pairs ? `${s} rear leg` : `${NTH[i] ?? `${i}th`} ${s} leg`;
}
export const pairs = (body) => body.legs.length / 2;
const GEAR = { computer: 'computer', pump: 'pump', battery: 'battery', valves: 'valves', accumulator: 'pressure tank' },
  WHY = {
    computer: 'its computer is dead',
    legs: 'too few legs',
    half: 'too little of it is left',
    program: 'its program failed',
    'on its back': 'it cannot get up',
    'no pressure': 'no pressure left',
    stands: 'it does not move',
  };
const gone = (e, pairs) => (e.foot ? part(e.part, pairs).replace(/leg$/, 'foot') : part(e.part, pairs));
export const isKey = (e) => ['limb', 'gear', 'open', 'down', 'program', 'stab'].includes(e.type);
export function line(e, n, fours = [4, 4]) {
  const w = n[e.who],
    o = n[1 - e.who];
  if (e.type === 'limb') return `${w} loses its ${gone(e, fours[e.who])}`;
  if (e.type === 'gear') return `${w}: ${GEAR[e.name] ?? e.name} destroyed`;
  if (e.type === 'open') return `${w}: armour broken open, ${plate(e, fours[e.who])}`;
  if (e.type === 'down') return `${w} is down, ${WHY[e.why] ?? e.why}`;
  if (e.type === 'stab') return `${w} stabs into the ${part(e.on, fours[1 - e.who])} of ${o}`;
  if (e.type === 'program') return `${w}: its program failed`;
  return e.type;
}
const side3 = (p) => {
  const w = [p[0] > 0.25 ? 'front' : p[0] < -0.25 ? 'rear' : '', p[2] > 0.24 ? 'top' : p[2] < -0.12 ? 'belly' : p[1] > 0 ? 'left' : 'right']
    .filter(Boolean)
    .join(' ');
  return `${w}${/(left|right)$/.test(w) ? ' side' : ''}`;
};
const plate = (e, four) => (e.on === 'body' ? e.part || 'body' : part(e.on, four)); // the name of the plate, or of the limb that wears it
export function damage(f, side) {
  // the state of one creature at the end: its machines and its worst wounds, with the place of each on its body
  const b = f.bots[side],
    four = pairs(b.body),
    live = b.gear(),
    W = [],
    cm = (x) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0)} cm`;
  for (const e of f.events)
    if (e.type === 'limb' && e.who === side) {
      let L = b.body.links.find((l) => l.uid === e.uid);
      const n = L?.dir;
      let at = L?.dir.map((x) => x * (e.x || 0));
      while (L && !b.tree.links.some((l) => l.uid === L.uid)) {
        at = L.at;
        L = L.parent < 0 ? null : b.body.links[L.parent];
      }
      const text = `${gone(e, four)} torn off`;
      if (L && !W.some((w) => w.text === text)) W.push({ t: e.t, big: 9, uid: L.uid, at, n, text });
    }
  for (const L of b.tree.links)
    for (const h of L.holes ?? [])
      W.push({
        t: h.t,
        big: 2,
        size: 2,
        uid: L.uid,
        at: h.at,
        n: h.n,
        text: `Armour broken open, ${L.uid === b.body.links[0].uid ? side3(h.at) : part(L.name, four)}`,
      });
  for (const L of b.tree.links)
    for (const c of L.scars ?? []) {
      const spike = c.kind === 'spike',
        size = c.h + (c.len ?? 0) * 0.4;
      if (size < 0.012 || W.some((w) => w.uid === L.uid && w.size && Math.hypot(...w.at.map((x, i) => x - c.at[i])) < 0.05)) continue;
      W.push({
        t: c.t,
        big: size,
        size,
        uid: L.uid,
        at: (c.len ?? 0) > 0.05 ? c.s0.map((x, i) => (x + c.s1[i]) / 2) : c.at,
        n: c.n,
        text: `${(c.len ?? 0) > 0.05 ? `${cm(c.len)} tear` : `${cm(c.h)} ${spike ? 'stab' : 'bite'}`}, ${L.uid === b.body.links[0].uid ? side3(c.at) : part(L.name, four)}`,
      });
    }
  return {
    count: { word: b.body.count.word, left: f.left(b), of: b.body.count.n },
    pressure: Math.max(0, Math.min(1, b.pressure)),
    gear: b.all.map((g) => ({ name: GEAR[g.name] ?? g.name, left: live.includes(g) ? Math.max(0, g.hp / g.full) : 0 })),
    wounds: W.sort((p, q) => q.big - p.big)
      .slice(0, 7)
      .map(({ t, uid, at, n, text }) => ({
        t: +t.toFixed(1),
        uid,
        at: [...at],
        n: n && [...n],
        text: text[0].toUpperCase() + text.slice(1),
      })),
  };
}
export function moments(events, over, names, fours) {
  // the winning moment and the best ones before it
  const list = [],
    lost = over.winner < 0 ? -1 : 1 - over.winner,
    add = (t, w, label, side) => list.push({ t, w, label, side });
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  for (const e of events) {
    if (e.type === 'limb') add(e.t, 100, `${cap(gone(e, fours[e.who]))} torn off`, 1 - e.who);
    if (e.type === 'gear') add(e.t, 110, `${cap(GEAR[e.name] ?? e.name)} destroyed`, 1 - e.who);
    if (e.type === 'open') add(e.t, 80, 'Armour broken open', 1 - e.who);
    if (e.type === 'stab') add(e.t, 60, 'Deep stab', e.who);
    if (e.type === 'bite' && e.speed > 6) add(e.t, 25 + Math.min(30, e.speed), e.tool === 'spike' ? 'Fast stab' : 'Bite', e.who);
    if (e.type === 'jump') {
      const hit = events.some((b) => b.type === 'bite' && b.who === e.who && b.t > e.t + 0.4 && b.t < e.t + 1.7);
      add(e.t + 0.75, hit ? 65 : 20, 'Leap', e.who);
    }
    if (e.type === 'tear') {
      const l = Math.hypot(...e.a.map((x, i) => x - e.b[i]));
      if (l > 0.15) add(e.t, 60 + Math.min(30, l * 60), 'Shell torn open', e.who);
    }
  }
  const down = over.how === 'knockout' ? (events.filter((e) => e.type === 'down' && e.who === lost).at(-1)?.t ?? over.time) : Infinity,
    own = list.filter((m) => (lost < 0 || m.side !== lost) && m.t <= down + 0.1),
    late = own.filter((m) => down < Infinity && m.w >= 60).sort((p, q) => q.t - p.t)[0],
    win = late ?? own.slice().sort((p, q) => q.w - p.w || q.t - p.t)[0] ?? { t: Math.max(0, over.time - 1), label: 'The end' },
    best = [];
  for (const m of list.filter((x) => x.t < over.time - 0.3).sort((p, q) => q.w - p.w || p.t - q.t))
    if (
      best.length < 5 &&
      Math.abs(m.t - win.t) > 2.2 &&
      best.every((x) => Math.abs(x.t - m.t) > 2.2) &&
      best.filter((x) => x.label === m.label).length < 2
    )
      best.push(m);
  return { win: { ...win, label: over.winner < 0 ? win.label : 'Winning blow' }, best: best.sort((p, q) => p.t - q.t) };
}
export function report(f, side) {
  const b = f.bots[side],
    o = b.foe,
    n = f.bots.map((x) => x.file.name),
    fours = f.bots.map((x) => pairs(x.body)),
    won = f.over?.winner === side,
    h = [
      `# ${b.file.name} against ${o.file.name}`,
      '',
      `Seed ${f.seed}. ${f.over?.winner === -1 ? 'Draw' : won ? 'Won' : 'Lost'}: ${f.over?.how}, ${f.over?.time} s.`,
      '',
      '| | You | Rival |',
      '|---|---|---|',
      `| Damage done, J | ${Math.round(b.dealt)} | ${Math.round(o.dealt)} |`,
      `| Legs and limbs lost | ${b.limbs} | ${o.limbs} |`,
      `| Leaps | ${b.stats.jumps} | ${o.stats.jumps} |`,
      `| Way walked, m | ${b.stats.travel.toFixed(0)} | ${o.stats.travel.toFixed(0)} |`,
      `| Pressure at the end | ${b.pressure.toFixed(2)} | ${o.pressure.toFixed(2)} |`,
      '',
      '## What happened',
      '',
      ...f.events.filter(isKey).map((e) => `- ${e.t.toFixed(2)} s: ${line(e, n, fours)}`),
    ];
  const tool = (n) => (n === 'body' ? 'body (its fixed tools)' : n),
    bounced = (x) => {
      const S = x.stats.tries.filter(
          (q) => !x.stats.hits.some((h) => h.by === q.by && h.on === q.on && h.t > q.t - 0.05 && h.t < q.t + 0.2)
        ),
        M = new Map();
      for (const q of S) {
        const k = `${q.by}|${q.on}`,
          m = M.get(k) ?? { n: 0, v: 0 };
        m.n++;
        m.v = Math.max(m.v, q.speed);
        M.set(k, m);
      }
      return [...M]
        .sort((p, q) => q[1].n - p[1].n)
        .slice(0, 12)
        .map(([k, m]) => `| ${tool(k.split('|')[0])} | ${k.split('|')[1]} | ${m.n} | ${m.v.toFixed(1)} |`);
    };
  const hits = (x) =>
      x.stats.hits
        .filter((q) => q.J > 60)
        .sort((p, q) => q.J - p.J)
        .slice(0, 20)
        .map(
          (q) =>
            `| ${q.t.toFixed(2)} | ${tool(q.by)} | ${q.on}${q.part && q.part !== q.on ? ` (${q.part})` : ''} | ${q.speed} | ${(q.depth * 100).toFixed(1)} | ${q.J} | ${q.gear ?? '-'} |`
        ),
    table = ['| Time, s | With | On | Speed, m/s | Depth, cm | Work, J | Machine hit |', '|---|---|---|---|---|---|---|'];
  h.push(
    '',
    '## Your best bites and stabs',
    '',
    'One stab can go through several plates and tubes. Each of them has its own line and counts by itself.',
    '',
    ...table,
    ...hits(b),
    '',
    '## Your strikes that did not go in',
    '',
    '| With | On | Times | Fastest, m/s |',
    '|---|---|---|---|',
    ...bounced(b),
    '',
    "## The rival's",
    '',
    ...table,
    ...hits(o),
    '',
    '## Your gear',
    '',
    ...b.all.map((g) => `- ${g.name}: ${Math.round(g.hp)} of ${g.full}`)
  );
  if (b.logs.length) h.push('', '## What your program said', '', ...b.logs.slice(0, 200).map((x) => `- ${x}`));
  return h.join('\n') + '\n';
}
