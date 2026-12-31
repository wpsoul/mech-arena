// From a creature file to a body: legs, tail, claws, fangs, armour. Metres, kilograms, newton metres. x is forward, y left, z up.
import { sin, cos, PI, hyp } from './dmath.mjs';
import { volume } from './shape.mjs';
import { FLOOR } from './stock.mjs';
export const METAL = {
  alu: { rho: 2800, yield: 450e6, plate: 240e6, usd: 14 },
  steel: { rho: 7850, yield: 690e6, plate: 420e6, usd: 5 },
  titanium: { rho: 4450, yield: 880e6, plate: 560e6, usd: 95 },
};
export const RAMS = {
  H1: { nm: 260, rad: 15, kg: 0.7, usd: 420 },
  H2: { nm: 520, rad: 13, kg: 1.1, usd: 560 },
  H3: { nm: 950, rad: 11.5, kg: 1.7, usd: 760 },
  H4: { nm: 1500, rad: 10.5, kg: 2.4, usd: 980 },
  H5: { nm: 2400, rad: 9.5, kg: 3.4, usd: 1350 },
  H6: { nm: 4600, rad: 7.5, kg: 5.2, usd: 1900 },
  S3: { nm: 900, rad: 22, kg: 2.0, usd: 1500 },
  S4: { nm: 1500, rad: 20, kg: 2.9, usd: 2100 },
  S5: { nm: 2600, rad: 17, kg: 4.2, usd: 2900 },
}; // hydraulic cylinders with their lever
export const LIMIT = { mass: 250, joints: 64, start: 2.2 }; // start: the circle in which it stands before the bell, half its width in metres
const tube = (D, t, L, m) => {
  const d = D - 2 * t;
  return { D, t, L, metal: m, m: (PI / 4) * (D * D - d * d) * L * METAL[m].rho, bend: (METAL[m].yield * (D * D * D - d * d * d)) / 6 };
};
const rodI = (m, L, r) => [m * ((L * L) / 12 + (r * r) / 4), (m * r * r) / 2]; // about an end-on and its own axis
const along = (d, m, L, r) => {
  const [a, b] = rodI(m, L, r),
    k = b - a;
  return [a + k * d[0] * d[0], a + k * d[1] * d[1], a + k * d[2] * d[2], k * d[0] * d[1], k * d[0] * d[2], k * d[1] * d[2]];
};
const box = (m, x, y, z) => [(m * (y * y + z * z)) / 3, (m * (x * x + z * z)) / 3, (m * (x * x + y * y)) / 3, 0, 0, 0]; // half sizes
const sum = (list) => {
  let m = 0;
  const c = [0, 0, 0];
  for (const p of list) {
    m += p.m;
    for (let k = 0; k < 3; k++) c[k] += p.m * p.c[k];
  }
  for (let k = 0; k < 3; k++) c[k] /= m;
  const I = [0, 0, 0, 0, 0, 0];
  for (const p of list) {
    const x = p.c[0] - c[0],
      y = p.c[1] - c[1],
      z = p.c[2] - c[2];
    I[0] += p.I[0] + p.m * (y * y + z * z);
    I[1] += p.I[1] + p.m * (x * x + z * z);
    I[2] += p.I[2] + p.m * (x * x + y * y);
    I[3] += p.I[3] - p.m * x * y;
    I[4] += p.I[4] - p.m * x * z;
    I[5] += p.I[5] - p.m * y * z;
  }
  return { m, c, I };
};
const shell = (s, id = 0) => ({
  k: 'shell',
  id,
  at: s.at,
  a: s.a,
  b: s.b,
  up: s.up,
  down: s.down,
  ky: s.ky ?? 0,
  kz: s.kz ?? 0,
  arch: s.arch ?? 0,
  sq: s.sq ?? 0.5,
  t: s.t ?? 0.003,
  metal: s.metal ?? 'alu',
  name: s.name ?? '',
  ...(s.scales && { slide: s.scales }),
}); // slide: how it holds on the floor when it slides ahead, back, sideways
export const mirror = (v) => [v[0], -v[1], v[2]];

export function build(file) {
  const links = [],
    name = {},
    legs = [],
    groups = {};
  let usd = 9000; // computer, sensors, wiring
  const add = (l) => {
    l.uid = links.length;
    name[l.name] = links.length;
    links.push(l);
    return l.uid;
  };
  const drive = (ram, k = 1) => {
    const r = RAMS[ram];
    usd += r.usd * k;
    return {
      ram,
      top: r.nm * k,
      vmax: r.rad,
      kp: r.nm * k * 7,
      kd: r.nm * k * 0.16,
      arm: r.nm * 0.00022,
      drag: 3 + r.nm * 0.002,
      steel: r.kg * k,
    };
  };
  const plates = (s) => {
    const v = volume(s),
      w = { ...s, a: s.a - s.t, b: s.b - s.t, up: s.up - s.t, down: s.down - s.t },
      M = METAL[s.metal],
      m = (v - volume(w)) * M.rho;
    usd += m * M.usd * 6;
    return { m, c: s.at, I: box(m, s.a * 0.8, s.b * 0.8, (s.up + s.down) * 0.4) };
  };
  // the trunk
  const trunk = file.body,
    sh = trunk.shells.map((s, i) => shell(s, i)),
    gear = (trunk.gear ?? []).map((g) => ({ m: g.kg, c: g.at, I: box(g.kg, ...g.half) }));
  for (const g of trunk.gear ?? []) usd += g.usd ?? 4000;
  const horns = (trunk.tools ?? []).map((q, i) => ({
    k: 'cap',
    id: sh.length + i,
    a: q.a,
    b: q.b,
    r0: q.r[0],
    r1: q.r[1],
    tool: q.tool,
    cone: q.cone,
    grip: 0.5,
  }));
  for (const q of trunk.tools ?? []) {
    usd += q.usd ?? 200;
    gear.push({ m: q.kg, c: q.a, I: box(q.kg, 0.05, 0.05, 0.05) });
  }
  add({
    name: 'body',
    parent: -1,
    at: [0, 0, 0],
    axis: [0, 0, 1],
    ...sum([...sh.map(plates), ...gear]),
    shapes: [...sh, ...horns],
    gear: (trunk.gear ?? []).map((g) => ({ ...g, full: g.hp, hp: g.hp })),
    kind: 'body',
  });
  const seg = (o) => {
    const d = o.dir,
      M = METAL[o.tube.metal];
    usd += o.tube.m * M.usd * 5 + 60;
    const list = [
      { m: o.tube.m, c: d.map((x) => (x * o.tube.L) / 2), I: along(d, o.tube.m, o.tube.L, o.tube.D / 2) },
      { m: o.pivot ?? 0.5, c: [0, 0, 0], I: [0.001, 0.001, 0.001, 0, 0, 0] },
    ];
    if (o.load) for (const w of o.load) list.push({ m: w.m, c: w.c ?? d.map((x) => x * w.at), I: box(w.m, 0.04, 0.04, 0.04) });
    return sum(list);
  };
  // legs, in pairs
  for (const [i, g] of (file.legs ?? []).entries())
    for (const s of [1, -1]) {
      const under = g.kind === 'under',
        yaw = under ? 0 : (s * g.yaw * PI) / 180,
        d = under ? [0, 0, -1] : [cos(yaw), sin(yaw), 0],
        p = under ? [0, -1, 0] : [sin(yaw), -cos(yaw), 0],
        d0 = under ? [0, s, 0] : d,
        bend = !under ? [-2.8, -0.12] : g.knee === 'back' ? [0.05, 2.7] : [-2.7, -0.05],
        n = `${s > 0 ? 'l' : 'r'}${i + 1}`,
        metal = g.metal ?? 'alu',
        T1 = tube(g.d[0], g.wall[0], g.femur, metal),
        T2 = tube(g.d[1], g.wall[1], g.tibia, metal),
        at = s > 0 ? g.at : mirror(g.at),
        r1 = g.d[0] / 2,
        r2 = g.d[1] / 2;
      const T0 = g.thigh ? tube(g.d[0], g.wall[0], g.thigh, metal) : null,
        rams = g.rams,
        R = rams.length,
        lim = g.limits ?? {},
        claw = !!g.claw,
        tip = g.tip ?? g.foot;
      if (g.grip) usd += 420;
      if (claw) usd += 600;
      const c = add({
        name: `${n}.coxa`,
        parent: 0,
        at,
        axis: under ? [1, 0, 0] : [0, 0, 1],
        ...drive(rams[0]),
        lo: (-g.sweep * PI) / 180,
        hi: (g.sweep * PI) / 180,
        tube: tube(g.d[0] * 1.15, g.wall[0] * 1.5, g.coxa, metal),
        dir: d0,
        kind: 'coxa',
        leg: n,
        shapes: [{ k: 'cap', id: 0, a: [0, 0, 0], b: d0.map((x) => x * g.coxa), r0: r1 * 1.15, r1: r1 * 1.15 }],
      });
      Object.assign(links[c], seg({ tube: links[c].tube, dir: d0, load: [{ m: links[c].steel, at: 0 }] }));
      let up = c,
        at1 = d0.map((x) => x * g.coxa),
        h = -1;
      if (T0) {
        h = add({
          name: `${n}.thigh`,
          parent: c,
          at: at1,
          axis: p,
          ...drive(rams[1]),
          lo: lim.thigh?.[0] ?? -0.7,
          hi: lim.thigh?.[1] ?? 1.4,
          tube: T0,
          dir: d,
          kind: 'thigh',
          leg: n,
          shapes: [{ k: 'cap', id: 0, a: [0, 0, 0], b: d.map((x) => x * g.thigh), r0: r1, r1: r1 * 0.95 }],
        });
        up = h;
        at1 = d.map((x) => x * g.thigh);
      }
      const f = add({
          name: `${n}.femur`,
          parent: up,
          at: at1,
          axis: p,
          ...drive(rams[R - 2]),
          lo: lim.femur?.[0] ?? -1.35,
          hi: lim.femur?.[1] ?? 1.45,
          tube: T1,
          dir: d,
          kind: 'femur',
          leg: n,
          shapes: [{ k: 'cap', id: 0, a: [0, 0, 0], b: d.map((x) => x * g.femur), r0: r1, r1: r1 * 0.85 }],
        }),
        t = add({
          name: `${n}.tibia`,
          parent: f,
          at: d.map((x) => x * g.femur),
          axis: p,
          ...drive(rams[R - 1]),
          lo: lim.tibia?.[0] ?? bend[0],
          hi: lim.tibia?.[1] ?? bend[1],
          tube: T2,
          dir: d,
          kind: 'tibia',
          leg: n,
          shapes: [
            {
              k: 'cap',
              id: 0,
              a: [0, 0, 0],
              b: d.map((x) => x * (g.tibia - tip)),
              r0: r2,
              r1: tip,
              tool: claw ? 'spike' : 'foot',
              cone: claw ? 0.09 : undefined,
              foot: true,
              grip: 1.0,
            },
          ],
        });
      if (T0)
        Object.assign(
          links[h],
          seg({
            tube: T0,
            dir: d,
            load: [
              { m: links[h].steel, at: 0.06 },
              { m: links[f].steel, at: g.thigh * 0.6 },
            ],
          })
        );
      Object.assign(
        links[f],
        seg({
          tube: T1,
          dir: d,
          load: [
            { m: T0 ? 0.3 : links[f].steel, at: 0.06 },
            { m: links[t].steel, at: g.femur * 0.55 },
          ],
        })
      );
      Object.assign(links[t], seg({ tube: T2, dir: d, load: [{ m: claw ? 1.4 : g.grip ? 0.75 : 0.3, at: g.tibia - g.foot }] }));
      legs.push({
        name: n,
        side: s,
        i,
        coxa: c,
        thigh: h,
        femur: f,
        tibia: t,
        J: h < 0 ? [c, f, t] : [c, h, f, t],
        at,
        yaw,
        c: g.coxa,
        t: g.thigh ?? 0,
        a: g.femur,
        b: g.tibia - tip,
        foot: tip,
        claw,
        under: under && (g.knee === 'back' ? -1 : 1),
        dir: d,
        home: s > 0 ? g.home : mirror(g.home),
      });
    }
  // chains: a tail, an abdomen, arms. Every piece: { name, len, axis, turn, ram, d, wall, lo, hi, shells, tool }
  for (const L of file.limbs ?? [])
    for (const s of L.pair ? [1, -1] : [1]) {
      const pre = L.pair ? (s > 0 ? 'l.' : 'r.') : '',
        flip = (v) => (s > 0 ? v : mirror(v)),
        list = (groups[pre + L.name] = []);
      let up = name[pre + L.on] ?? name[L.on] ?? 0,
        at = flip(L.at);
      for (const P of L.pieces) {
        const turnsLeft = P.axis === 'yaw',
          axis = P.axis === 'pitch' ? [0, -1, 0] : turnsLeft ? [0, 0, s] : [s, 0, 0],
          d = flip(P.dir ?? [1, 0, 0]),
          l = hyp(...d),
          dir = d.map((x) => x / l),
          T = P.len ? tube(P.d, P.wall, P.len, P.metal ?? 'alu') : null,
          D = drive(P.ram, P.k ?? 1),
          shapes = [],
          load = [{ m: D.steel, c: [0, 0, 0] }]; // pitch: up is positive; yaw: outwards is positive
        if (T && !P.bare)
          shapes.push({
            k: 'cap',
            id: 0,
            a: [0, 0, 0],
            b: dir.map((x) => x * P.len),
            r0: P.d / 2,
            r1: (P.d2 ?? P.d) / 2,
            ...(P.scales && { slide: P.scales }),
          });
        for (const q of P.shells ?? []) {
          const z = shell({ ...q, at: flip(q.at) }, shapes.length);
          shapes.push(z);
          const w = plates(z);
          load.push({ m: w.m, c: w.c });
        }
        for (const q of P.tools ?? []) {
          shapes.push({
            k: 'cap',
            id: shapes.length,
            a: flip(q.a),
            b: flip(q.b),
            r0: q.r[0],
            r1: q.r[1],
            tool: q.tool,
            cone: q.cone,
            grip: 0.5,
          });
          load.push({ m: q.kg, c: flip(q.a.map((x, k) => x * 0.6 + q.b[k] * 0.4)) });
          usd += q.usd ?? 300;
        }
        for (const g of P.gear ?? []) {
          load.push({ m: g.kg, c: g.at });
          usd += g.usd ?? 4000;
        }
        const id = add({
          name: `${pre}${L.name}.${P.name}`,
          parent: up,
          at,
          axis,
          ...D,
          lo: P.lo,
          hi: P.hi,
          tube: T ?? tube(P.d, P.wall, 0.08, P.metal ?? 'alu'),
          dir,
          kind: L.kind ?? L.name,
          limb: pre + L.name,
          shapes,
          gear: (P.gear ?? []).map((g) => ({ ...g, full: g.hp, hp: g.hp })),
        });
        if (T) Object.assign(links[id], seg({ tube: T, dir, load }));
        else Object.assign(links[id], sum(load.map((w) => ({ m: w.m + 0.2, c: w.c, I: box(w.m, 0.05, 0.05, 0.05) }))));
        links[id].len = P.len ?? 0;
        list.push(id);
        up = id;
        at = P.end ? flip(P.end) : dir.map((x) => x * (P.len ?? 0));
      }
    }
  const mass = links.reduce((a, l) => a + l.m, 0),
    joints = links.length - 1,
    errors = [];
  if (mass > LIMIT.mass) errors.push(`${mass.toFixed(1)} kg: ${LIMIT.mass} kg is the limit`);
  if (joints > LIMIT.joints) errors.push(`${joints} joints: ${LIMIT.joints} is the limit`);
  const chain = Object.values(groups).flat().length,
    count = legs.length ? { word: 'legs', n: legs.length } : { word: 'body', n: Math.max(1, Math.min(8, chain)) }; // what the bar over the picture counts
  return { file, links, name, legs, groups, mass, usd, joints, errors, chain, count };
}
export function body(file) {
  const b = build(file),
    rests = file.floor ?? FLOOR[file.model];
  if (rests) for (const l of b.links) if (rests[l.name]) l.floor = rests[l.name];
  b.stand = file.stand ?? (b.legs.length ? 0.45 : 0.2);
  b.low = file.low ?? b.stand * 0.6;
  b.rolling = file.rolling;
  b.spring = file.spring;
  b.grip = file.legs?.some((g) => g.grip) ? 3200 : 0;
  b.ride = file.ride ?? Math.max(...file.body.shells.map((x) => x.down - x.at[2])) + 0.07;
  return b;
}
