// Bodies of every kind: does the arena take them, stand them on the floor, compute them and judge them. node tests/bodies.mjs [name ...]
import fs from 'node:fs';
import { rules } from '../sim/entry.mjs';
import { build } from '../sim/design.mjs';
import { Fight } from '../sim/fight.mjs';
import { makeBrain } from '../sim/brain.mjs';
import { report, damage } from '../sim/report.mjs';
import { newQuickJSWASMModule } from 'quickjs-emscripten';
const G = (name, at, half, kg, hp) => ({ name, at, half, kg, hp });
const gear = (x = 0, z = 0) => [
  G('battery', [x - 0.02, 0, z - 0.05], [0.12, 0.08, 0.055], 17, 1300),
  G('pump', [x + 0.19, 0, z - 0.02], [0.075, 0.1, 0.08], 16, 1400),
  G('accumulator', [x - 0.24, 0, z - 0.02], [0.085, 0.09, 0.08], 22, 1500),
  G('valves', [x - 0.02, 0, z + 0.05], [0.1, 0.08, 0.035], 8, 1100),
  G('computer', [x + 0.15, 0, z + 0.085], [0.05, 0.055, 0.028], 2.5, 800),
];
const base = (name, o) => ({
  spec: 'mech-creature/0.1',
  name,
  agent: 'test',
  idea: 'A body for the tests of the arena.',
  model: 'own',
  ...o,
});
const leg = (o) => ({ rams: ['H4', 'H5', 'H4'], metal: 'steel', wall: [0.004, 0.0035], d: [0.075, 0.055], foot: 0.02, sweep: 40, ...o });
const jaw = {
  name: 'jaw',
  at: [0.42, 0, 0.02],
  pieces: [
    { name: 'neck', axis: 'pitch', dir: [1, 0, 0.3], len: 0.22, ram: 'H4', d: 0.1, wall: 0.004, lo: -0.9, hi: 0.9 },
    {
      name: 'head',
      axis: 'yaw',
      dir: [1, 0, 0],
      len: 0.2,
      ram: 'H3',
      d: 0.1,
      wall: 0.004,
      lo: -0.9,
      hi: 0.9,
      tools: [{ tool: 'spike', a: [0.18, 0, 0], b: [0.42, 0, -0.02], r: [0.025, 0.004], cone: 0.1, kg: 2 }],
    },
  ],
};
const Z = {
  dog: base('Dog', {
    stand: 0.55,
    low: 0.4,
    ride: 0.12,
    speed: 2,
    turn: 2,
    body: { shells: [{ at: [0, 0, 0], a: 0.46, b: 0.18, up: 0.18, down: 0.17, t: 0.003, sq: 0.3 }], gear: gear() },
    legs: [
      leg({ kind: 'under', sweep: 120, knee: 'back', at: [0.33, 0.14, 0], coxa: 0.06, femur: 0.34, tibia: 0.36, home: [0.33, 0.21] }),
      leg({ kind: 'under', sweep: 120, knee: 'ahead', at: [-0.33, 0.14, 0], coxa: 0.06, femur: 0.34, tibia: 0.36, home: [-0.36, 0.21] }),
    ],
    limbs: [jaw],
  }),
  milli: base('Millipede', {
    stand: 0.26,
    speed: 1.6,
    turn: 1.6,
    body: { shells: [{ at: [0, 0, 0], a: 0.95, b: 0.2, up: 0.18, down: 0.16, t: 0.002, sq: 0.7 }], gear: gear() },
    legs: Array.from({ length: 10 }, (_, i) =>
      leg({
        rams: ['H1', 'H2', 'H1'],
        at: [0.8 - i * 0.178, 0.18, 0],
        yaw: 90,
        sweep: 30,
        coxa: 0.05,
        femur: 0.2,
        tibia: 0.3,
        d: [0.05, 0.035],
        home: [0.8 - i * 0.178, 0.48],
      })
    ),
  }),
  octo: base('Octopus', {
    stand: 0.3,
    body: { shells: [{ at: [0, 0, 0.05], a: 0.4, b: 0.3, up: 0.28, down: 0.15, t: 0.003 }], gear: gear() },
    limbs: Array.from({ length: 4 }, (_, i) => {
      const y = ((22 + i * 45) * Math.PI) / 180,
        d = [Math.cos(y), Math.sin(y), 0];
      return {
        name: `arm${i + 1}`,
        pair: true,
        at: [d[0] * 0.27, d[1] * 0.25, -0.03],
        pieces: Array.from({ length: 5 }, (_, k) => ({
          name: `p${k}`,
          axis: k === 0 ? 'yaw' : 'pitch',
          dir: d,
          len: k ? 0.17 : 0.08,
          ram: ['H4', 'H4', 'H3', 'H2', 'H1'][k],
          d: 0.08 - k * 0.01,
          d2: 0.07 - k * 0.01,
          wall: 0.003,
          lo: -1.3,
          hi: 1.3,
        })),
      };
    }),
    rest: {},
  }),
  biped: base('Rooster', {
    stand: 0.8,
    speed: 1,
    body: { shells: [{ at: [0, 0, 0.05], a: 0.36, b: 0.2, up: 0.2, down: 0.18, t: 0.003 }], gear: gear() },
    legs: [leg({ kind: 'under', sweep: 120, knee: 'back', at: [0, 0.16, 0], coxa: 0.05, femur: 0.42, tibia: 0.45, home: [0, 0.2] })],
    limbs: [{ ...jaw, at: [0.3, 0, 0.1] }],
  }),
  snake: base('Snake', {
    stand: 0.1,
    body: {
      shells: [{ at: [0, 0, 0], a: 0.36, b: 0.11, up: 0.12, down: 0.1, t: 0.003, sq: 0.7, scales: [0.1, 0.8, 0.8] }],
      gear: [
        G('battery', [-0.17, 0, 0], [0.13, 0.075, 0.055], 17, 1300),
        G('accumulator', [0.13, 0, 0], [0.12, 0.08, 0.063], 22, 1500),
        G('computer', [0.285, 0, 0], [0.032, 0.055, 0.045], 2.5, 700),
      ],
    },
    limbs: [
      {
        name: 'tail',
        at: [-0.33, 0, 0],
        pieces: Array.from({ length: 26 }, (_, k) => ({
          name: `t${k}`,
          axis: k % 3 === 2 ? 'pitch' : 'yaw',
          dir: [-1, 0, 0],
          len: 0.13,
          ram: k < 10 ? 'H3' : 'H2',
          d: 0.08,
          wall: 0.003,
          lo: -0.9,
          hi: 0.9,
          bare: true,
          shells: [
            {
              at: [-0.065, 0, 0],
              a: k < 4 ? 0.12 : 0.09,
              b: k < 4 ? 0.12 : 0.08,
              up: k < 4 ? 0.1 : 0.075,
              down: k < 4 ? 0.1 : 0.07,
              t: 0.002,
              scales: [0.1, 0.8, 0.8],
            },
          ],
          ...(k === 1 && { gear: [G('pump', [-0.065, 0, 0], [0.095, 0.09, 0.07], 16, 1400)] }),
          ...(k === 3 && { gear: [G('valves', [-0.065, 0, 0], [0.07, 0.07, 0.05], 8, 1100)] }),
        })),
      },
    ],
    rest: { tail: Array.from({ length: 26 }, (_, k) => (k % 3 === 2 ? 0 : 0.42)) },
  }),
};
const P = {
  dog: 'function tick(s){const e=s.enemy;return {move:[e.distance>1?1.6:0.3,0,clamp(e.angle*2,-2,2)],limbs:{jaw:{reach:[e.at[0],e.at[1],e.height],speed:12}}}}',
  milli: 'function tick(s){const e=s.enemy;return {move:[e.distance>1?1.4:0.3,0,clamp(e.angle*2,-1.6,1.6)]}}',
  octo: "function tick(s){const t=s.time,o={limbs:{}};for(let i=1;i<=4;i++)for(const q of ['l','r']){const p=t*6+(i%2)*3.14+(q==='l'?0:3.14);o.limbs[q+'.arm'+i]={joints:[0.4*Math.sin(p),-0.1+0.35*Math.cos(p),0.5,0.4,0.2],speed:10}}return o}",
  biped:
    "function tick(s){const t=s.time,o={legs:{}};for(const [n,k] of [['l1',0],['r1',3.14]]){const p=t*5+k;o.legs[n]={joints:[0,0.45+0.3*Math.sin(p),-0.9-0.2*Math.cos(p)],speed:12}}return o}",
  snake:
    'function tick(s,m){const t=s.time;return {limbs:{tail:{joints:Array.from({length:26},(_,k)=>k%3===2?0:0.5*Math.sin(9*t+0.45*k)+(t<1?0.2:0)),speed:14}}}}',
};

const at = (p) => new URL(p, import.meta.url),
  read = (dir) => ({ ...JSON.parse(fs.readFileSync(at(`${dir}/robot.json`))), program: fs.readFileSync(at(`${dir}/program.js`), 'utf8') }),
  home = (n) => ({
    ...JSON.parse(fs.readFileSync(at(`../creatures/${n}.json`))),
    program: fs.readFileSync(at(`../creatures/${n}.js`), 'utf8'),
  });
export const all = {
  lamprey: read('robots/lamprey'),
  opabinia: read('robots/opabinia'),
  ...Object.fromEntries(Object.entries(Z).map(([n, f]) => [n, { ...f, program: P[n] }])),
};
const who = process.argv.slice(2);
let bad = 0;
for (const [n, f] of Object.entries(all)) {
  if (who.length && !who.includes(n)) continue;
  const b = build(f),
    e = rules(f),
    say = [];
  for (const rival of ['orb', 'maw']) {
    const files = [f, home(rival)],
      sums = [];
    for (let again = 0; again < 2; again++) {
      const Q = await Promise.all([newQuickJSWASMModule(), newQuickJSWASMModule()]),
        F = new Fight({ files, brains: files.map((x, i) => makeBrain(Q[i], x.program, i)), seed: 3 }),
        low = [];
      let t = 0;
      while (F.t < 12 && F.tick()) if (t++ < 25) low.push(F.bots[0].tree.p[2]);
      const p = F.bots.flatMap((x) => [...x.tree.p]);
      if (p.some((x) => !Number.isFinite(x) || Math.abs(x) > 7)) e.push(`${rival}: it left the hall or fell apart: ${p}`);
      if (Math.max(...low) > b.file.stand + 0.35) e.push(`${rival}: it jumps up at the start, the floor throws it: ${Math.max(...low)}`);
      if (F.bots[0].note) e.push(F.bots[0].note);
      F.over ??= { winner: -1, how: 'points', time: F.t, points: F.bots.map((x) => F.score(x)) };
      const words = report(F, 0) + report(F, 1) + JSON.stringify([damage(F, 0), damage(F, 1)]);
      if (/NaN|undefined|null/.test(words)) e.push(`the report has a hole: ${/.{0,40}(NaN|undefined|null).{0,20}/.exec(words)?.[0]}`);
      sums.push(F.frames.slice(-1)[0].join());
      if (!again) say.push(`${rival} ${F.score(F.bots[0])}:${F.score(F.bots[1])}`);
    }
    if (sums[0] !== sums[1]) e.push(`${rival}: the same fight went another way the second time`);
  }
  if (e.length) bad++;
  console.log(
    e.length ? 'BAD ' : 'ok  ',
    n.padEnd(9),
    `${b.mass.toFixed(0)} kg, ${b.joints} joints, ${b.legs.length} legs, after 12 s: ${say.join(', ')}`,
    e.join(' | ')
  );
}
process.exitCode = bad ? 1 : 0;
