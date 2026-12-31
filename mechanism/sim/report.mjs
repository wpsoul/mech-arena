// The fight as data for the agent that built the robot: what happened, what broke, and the numbers behind it.
const r1 = (v) => Math.round(v * 10) / 10,
  kN = (v) => `${r1(v / 1000)} kN`,
  kJ = (v) => `${r1(v / 1000)} kJ`;

// One readable line per event, for the page and the report.
export function line(e, names) {
  const me = e.side ? names[e.side] : '',
    foe = e.foe ? names[e.foe] : '';
  switch (e.type) {
    case 'hit':
      return e.foe
        ? `${me}'s ${e.weapon} hits ${foe}: ${e.on}, ${kJ(e.energy)}`
        : `${me}'s ${e.weapon} hits ${e.debris ? 'debris' : `the ${e.on}`}, ${kJ(e.energy)}`;
    case 'hole':
      return `${me}: ${e.part} is cut through${e.behind ? `, ${e.behind} behind it is hit` : ''}`;
    case 'broke':
      return `${me}: ${e.joints[0]}${e.joints.length > 1 ? ` and ${e.joints.length - 1} more` : ''} gave way${e.lost.length ? `, lost ${e.lost.slice(0, 3).join(', ')}${e.lost.length > 3 ? ` and ${e.lost.length - 3} more` : ''}` : ''}`;
    case 'dead':
      return `${me}: ${e.part} stops working`;
    case 'shaft':
      return `${me}: weapon shaft ${e.state}`;
    case 'tooth':
      return `${me}: ${e.weapon} loses a tooth`;
    case 'flipped':
      return `${me} is on its back`;
    case 'righted':
      return `${me} is back on its wheels`;
    case 'bump':
      return `${me}'s ${e.part} rams ${foe}: ${e.on}, ${kJ(e.energy)}`;
    case 'slam':
      return `${me} slams into the ${e.on}, ${kJ(e.energy)}`;
    case 'out':
      return `${me} is out: ${e.why}`;
    case 'brain':
      return `${me}: control program stopped, ${e.error}`;
    case 'restart':
      return `Referee: ${e.why}, start again from the marks`;
    case 'end':
      return `${names[e.winner]} wins (${e.how})`;
  }
  return e.type;
}
export const isKey = (e) => !['slam', 'bump'].includes(e.type) && !(e.type === 'hit' && (!e.foe || e.energy < 1500));

export function report(f, side) {
  const S = side === 0 ? 'A' : 'B',
    O = side === 0 ? 'B' : 'A',
    me = f.bots[side],
    foe = f.bots[1 - side],
    names = { A: f.bots[0].name, B: f.bots[1].name },
    ev = f.events;
  const won = f.over?.winner === S,
    hits = ev.filter((e) => e.type === 'hit');
  const by = (list, key) => {
    const m = new Map();
    for (const e of list) {
      const k = e[key],
        x = m.get(k) ?? { hits: 0, energy: 0, max: 0 };
      x.hits++;
      x.energy += e.energy;
      x.max = Math.max(x.max, e.energy);
      m.set(k, x);
    }
    return [...m]
      .sort((a, b) => b[1].energy - a[1].energy)
      .map(([k, v]) => ({ on: k, hits: v.hits, energy: Math.round(v.energy), hardest: v.max }));
  };
  const data = {
    fight: {
      you: me.name,
      enemy: foe.name,
      seed: f.seed,
      result: won ? 'won' : 'lost',
      how: f.over.how,
      seconds: f.over.t,
      points: f.points && {
        you: f.points.total[side],
        enemy: f.points.total[1 - side],
        damage: f.points.damage[side],
        aggression: f.points.aggression[side],
        control: f.points.control[side],
      },
      yourEnd: me.out,
      enemyEnd: foe.out,
    },
    weapons: me.rotors
      .map((r) => ({
        id: r.id,
        state: r.loose ? 'torn off' : r.dead ? 'broken' : r.bent > 0 ? 'shaft bent' : 'works',
        secondsAboveSixtyPercentSpeed: r1(r.fast),
        hitsOnEnemy: hits.filter((e) => e.side === S && e.weapon === r.id && e.foe).length,
        hitsOnFloorOrWall: hits.filter((e) => e.side === S && e.weapon === r.id && !e.foe && !e.debris).length,
        hardestOnEnemy: Math.max(0, ...hits.filter((e) => e.side === S && e.weapon === r.id && e.foe).map((e) => e.energy)),
        teethLeft: r.teeth.length,
        toothSharpness: r1(r.sharp),
        shaftPeakLoad: Math.round(100 * (r.peakLoad ?? 0)) + '% of its strength',
      }))
      .concat(me.rams.map((r) => ({ id: r.part, state: r.ok ? 'works' : 'broken', strokes: r.uses }))),
    youHit: by(
      hits.filter((e) => e.side === S && e.foe),
      'on'
    ),
    hitsYouTook: by(
      hits.filter((e) => e.side === O && e.foe),
      'on'
    ),
    mobility: {
      metresDriven: r1(me.score.distance),
      secondsMoving: me.score.moving,
      secondsUpright: me.score.upright,
      secondsPinned: me.pinned,
      wheels: Object.fromEntries(
        me.wheels.map((w) => [
          w.part,
          me.part[w.part].gone ? 'gone' : me.part[w.part].dead ? 'destroyed' : w.motor && !me.drives[w.motor].ok ? 'no power' : 'works',
        ])
      ),
    },
    power: {
      batteryLeft: Math.round((100 * me.charge) / me.fullCharge) + '%',
      gasLeft: me.fullGas ? Math.round((100 * Math.max(0, me.gas)) / me.fullGas) + '%' : null,
      motorTemperature: Object.fromEntries(Object.values(me.drives).map((d) => [d.id, `${Math.round(d.temp)} C`])),
    },
    structure: {
      broken: ev
        .filter((e) => e.type === 'broke' && e.side === S)
        .map((e) => ({
          t: e.t,
          joints: e.joints,
          weakPoint: e.weak,
          load: e.load ? kN(e.load) : null,
          capacity: e.capacity ? kN(e.capacity) : null,
          cause: e.cause,
          lost: e.lost,
        })),
      highestLoadThatHeld: me.worst
        ? { t: r1(me.worst.t), joints: me.worst.joint, load: kN(me.worst.load), capacity: kN(me.worst.cap) }
        : null,
      lost: me.parts.filter((p) => p.gone).map((p) => p.id),
      notWorking: me.parts.filter((p) => p.dead && !p.gone).map((p) => p.id),
      worn: me.parts
        .filter((p) => p.wounds.length && !p.p.type)
        .map((p) => {
          const w = p.wounds.reduce((a, b) => (b.depth > a.depth ? b : a)),
            T = f.thickness(p.p, w.n);
          return {
            part: p.id,
            deepest: r1(Math.min(w.depth, T)),
            of: r1(T),
            edge: T > 1.5 * p.p.depth,
            holes: p.wounds.filter((x) => x.open).length,
          };
        })
        .filter((w) => w.deepest > 0.3)
        .sort((a, b) => b.deepest / b.of - a.deepest / a.of),
      bent: me.parts
        .filter((p) => !p.id.includes('#') && (p.bend > 0.002 || p.base.pieces > 1))
        .map((p) => ({ part: p.id, bentBy: r1(p.bend * 1000), pieces: p.base.pieces, left: Math.round((100 * p.mass) / p.full) + '%' }))
        .sort((a, b) => b.pieces - a.pieces || b.bentBy - a.bentBy),
      components: me.parts
        .filter((p) => p.max && p.dmg > 0.05 * p.max)
        .map((p) => ({ part: p.id, damage: Math.round(100 * Math.min(1, p.dmg / p.max)) + '%' })),
    },
    program: { error: me.brainError ?? null, log: me.brainLog },
  };
  const L = [],
    t = (rows, head) => {
      L.push(`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`);
      for (const r of rows) L.push(`| ${r.join(' | ')} |`);
      L.push('');
    };
  L.push(`# ${me.name} vs ${foe.name}: ${data.fight.result} by ${data.fight.how} at ${data.fight.seconds} s`, '');
  if (me.out) L.push(`You were counted out: **${me.out.why}**.`, '');
  if (foe.out) L.push(`The enemy was counted out: ${foe.out.why}.`, '');
  if (f.points)
    L.push(
      `Judges' points, you : enemy = ${f.points.total[side]} : ${f.points.total[1 - side]} (damage ${f.points.damage[side]} of 5, aggression ${f.points.aggression[side]} of 3, control ${f.points.control[side]} of 3).`,
      ''
    );
  L.push('## Your weapons', '');
  for (const w of data.weapons)
    L.push(
      `- **${w.id}**: ${Object.entries(w)
        .filter(([k]) => k !== 'id')
        .map(([k, v]) => `${k.replace(/([A-Z])/g, ' $1').toLowerCase()} ${k === 'hardestOnEnemy' ? kJ(v) : v}`)
        .join(', ')}`
    );
  if (!data.weapons.length) L.push('- none');
  L.push('');
  if (data.youHit.length) {
    L.push('## Where you hit the enemy', '');
    t(
      data.youHit.slice(0, 12).map((x) => [x.on, x.hits, kJ(x.energy), kJ(x.hardest)]),
      ['part', 'hits', 'energy', 'hardest']
    );
  }
  if (data.hitsYouTook.length) {
    L.push('## Where you were hit', '');
    t(
      data.hitsYouTook.slice(0, 12).map((x) => [x.on, x.hits, kJ(x.energy), kJ(x.hardest)]),
      ['part', 'hits', 'energy', 'hardest']
    );
  }
  L.push('## What broke', '');
  for (const b of data.structure.broken)
    L.push(
      `- ${b.t} s: ${b.joints.join('; ')}. ${b.load ? `Load ${b.load}${b.capacity ? `, strength ${b.capacity}` : ''}${b.weakPoint.length ? ` (${b.weakPoint.join('; ')})` : ''}. ` : ''}Cause: ${b.cause}.${b.lost.length ? ` Lost: ${b.lost.join(', ')}.` : ''}`
    );
  if (!data.structure.broken.length) L.push('- no joint broke');
  if (data.structure.highestLoadThatHeld) {
    const h = data.structure.highestLoadThatHeld;
    L.push(
      `- Highest load that held: ${h.load} at ${h.t} s on ${h.joints}, ${Math.round((me.worst.load / me.worst.cap) * 100)}% of its strength`
    );
  }
  L.push('');
  if (data.structure.worn.length) {
    L.push('## Armour and frame', '');
    t(
      data.structure.worn.map((w) => [
        w.part,
        `${w.deepest} mm`,
        w.edge ? `${w.of} mm along the plate, struck on its edge` : `${w.of} mm`,
        w.holes,
      ]),
      ['part', 'deepest cut', 'to cut through', 'holes']
    );
  }
  if (data.structure.bent.length) {
    L.push('## Bent and torn metal', '');
    t(
      data.structure.bent.map((w) => [w.part, `${w.bentBy} mm`, w.pieces > 1 ? `torn into ${w.pieces}` : 'whole', w.left]),
      ['part', 'bent by', 'state', 'still on the robot']
    );
  }
  if (data.structure.components.length) {
    L.push('## Components', '');
    for (const c of data.structure.components) L.push(`- ${c.part}: ${c.damage} damaged`);
    L.push('');
  }
  const m = data.mobility;
  L.push(
    '## Driving and power',
    '',
    `- ${m.metresDriven} m driven, moving ${m.secondsMoving} s, upright ${m.secondsUpright} s, pinned ${m.secondsPinned} s`,
    `- wheels: ${Object.entries(m.wheels)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')}`,
    `- battery left ${data.power.batteryLeft}${data.power.gasLeft ? `, gas left ${data.power.gasLeft}` : ''}, motors ${Object.entries(
      data.power.motorTemperature
    )
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')}`,
    ''
  );
  L.push('## Timeline', '');
  const key = ev.filter(isKey);
  for (const e of key.slice(0, 90)) L.push(`- ${e.t.toFixed(1)} s  ${line(e, names)}`);
  if (key.length > 90) L.push(`- ... ${key.length - 90} more in the JSON report`);
  L.push('');
  if (data.program.log.length) {
    L.push("## Your program's log", '', ...data.program.log.slice(0, 60).map((x) => `    ${x}`), '');
  }
  return { data: { ...data, timeline: ev }, text: L.join('\n') };
}
