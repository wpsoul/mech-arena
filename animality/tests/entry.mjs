import fs from 'node:fs';
import { admit, rules } from '../sim/entry.mjs';
const f = (n) => ({
    ...JSON.parse(fs.readFileSync(new URL(`../creatures/${n}.json`, import.meta.url))),
    program: fs.readFileSync(new URL(`../creatures/${n}.js`, import.meta.url), 'utf8'),
  }),
  copy = (o) => JSON.parse(JSON.stringify(o));
let bad = 0;
const want = (what, list, re) => {
  const ok = re ? list.some((x) => re.test(x)) : !list.length;
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'BAD ', what, ok && re ? `-> ${list.find((x) => re.test(x))}` : list.join(' | '));
};
for (const n of ['orb', 'maw']) {
  want(`${n} may fight`, admit({ 'robot.json': f(n) }, { home: true }).errors);
  want(`${n} brought by somebody else`, admit({ 'robot.json': f(n) }).errors, /body of its own/);
  want(`a robot in the body of ${n}`, admit({ 'robot.json': { ...f(n), name: 'Rust' } }, { home: true }).errors, /body of its own/);
}
const o = f('orb'),
  t = (g, what, re) => {
    const c = copy(o);
    g(c);
    want(what, rules(c), re);
  };
{
  const free = (n) => {
      const d = new URL(`robots/${n}/`, import.meta.url);
      return { ...JSON.parse(fs.readFileSync(new URL('robot.json', d))), program: fs.readFileSync(new URL('program.js', d), 'utf8') };
    },
    w = free('lamprey'),
    v = (g, what, re) => {
      const c = copy(w);
      g(c);
      want(what, rules(c), re);
    };
  want('a worm without legs', rules(w));
  v((c) => {
    for (const g of c.body.gear) g.usd = 40000;
  }, 'a worm with dear parts: nobody counts the money');
  v((c) => {
    delete c.stand;
    delete c.rest;
  }, 'a worm that does not say how high it lies');
  v((c) => {
    c.legs = [];
  }, 'an empty list of legs');
  v(
    (c) => {
      for (const s of c.body.shells) s.t = 0.02;
      for (const L of c.limbs) for (const P of L.pieces) for (const s of P.shells ?? []) s.t = 0.02;
    },
    'a worm of 300 kg',
    /250 kg is the limit/
  );
  v(
    (c) => {
      c.limbs[1].pieces.push(...Array.from({ length: 6 }, (_, k) => ({ ...copy(c.limbs[1].pieces[6]), name: `more${k}` })));
      delete c.rest;
    },
    'a long worm stretched out at the start',
    /circle/
  );
  v((c) => {
    const P = c.limbs[1].pieces;
    P.push(...Array.from({ length: 6 }, (_, k) => ({ ...copy(P[6]), name: `more${k}` })));
    c.rest = { rear: P.map((p) => (p.axis === 'yaw' ? 0.6 : 0)) };
  }, 'the same worm curled up');
  v(
    (c) => {
      c.body.shells[0].scales = [0.01, 1, 1];
    },
    'scales as slippery as ice',
    /scales/
  );
  v(
    (c) => {
      c.rest = { wing: [0] };
    },
    'a rest for a limb it does not have',
    /no limb/
  );
  v(
    (c) => {
      c.limbs = [];
      for (const g of ['pump', 'battery', 'valves'])
        c.body.gear.push({
          ...w.limbs[1].pieces.flatMap((p) => p.gear ?? []).find((x) => x.name === g),
          half: [0.3, 0.3, 0.3],
          at: [0, 0, 0],
        });
      c.body.shells[0] = { at: [0, 0, 0], a: 0.9, b: 0.7, up: 0.7, down: 0.7, t: 0.0015 };
    },
    'a stone that cannot move',
    /no joint/
  );
}
t(
  (c) => {
    c.body.gear[0].hp = 1e9;
  },
  'an unbreakable battery',
  /battery\.hp/
);
t(
  (c) => {
    c.body.gear[0].kg = 1;
  },
  'a battery of 1 kg',
  /battery\.kg/
);
t(
  (c) => {
    c.body.gear[0].half = [0.03, 0.03, 0.03];
  },
  'a battery as small as a cup',
  /do not fit/
);
t(
  (c) => {
    c.body.gear[1].at = [0.6, 0, 0.3];
  },
  'a computer in the air',
  /sticks out/
);
t(
  (c) => {
    c.body.gear.pop();
  },
  'no valves',
  /no valves/
);
t(
  (c) => {
    c.legs[0].wall = [0.03, 0.03];
  },
  'thick walls',
  /wall/
);
t(
  (c) => {
    c.legs[0].femur = 0.5;
  },
  'another skeleton under the stock body',
  /fixed skeleton/
);
t(
  (c) => {
    c.legs[1].rams[1] = 'X9';
  },
  'an unknown cylinder',
  /rams/
);
t(
  (c) => {
    c.speed = 30;
  },
  'too fast',
  /speed/
);
t(
  (c) => {
    c.gun = 1;
  },
  'a field that does not exist',
  /gun/
);
t(
  (c) => {
    c.legs = null;
  },
  'no legs',
  /legs/
);
t(
  (c) => {
    c.program = 'x';
  },
  'no tick',
  /tick/
);
t(
  (c) => {
    c.legs[0].at = ['a', NaN, null];
  },
  'words in place of numbers',
  /at must/
);
t(
  (c) => {
    c.model = 'own';
  },
  'own body without a model passes the design',
  null
);
want('own body without a model', admit({ 'robot.json': { ...copy(o), model: 'own' } }).errors, /missing/);
for (const x of [null, 1, 'a', [], {}, { spec: 'mech-creature/0.1', legs: [{}, {}], body: { shells: [{}] }, limbs: [{ pieces: [{}] }] }])
  want(`rubbish ${JSON.stringify(x)?.slice(0, 30)}`, rules(x), /./);
t(
  (c) => {
    c.model = 'own';
    c.limbs.push({
      name: 'fin',
      at: [2.4 / 2, 0, 0.9],
      pieces: [{ name: 'f1', axis: 'yaw', len: 0.2, ram: 'H3', d: 0.05, wall: 0.003, lo: -1, hi: 1 }],
    });
  },
  'a limb that begins in the air',
  /fin\.f1 begins \d+ cm away/
);
t(
  (c) => {
    c.model = 'own';
    c.limbs[0].pieces[0].shells = [...(c.limbs[0].pieces[0].shells ?? []), { at: [0, 0.9, 0], a: 0.05, b: 0.05, up: 0.05, down: 0.05 }];
  },
  'a plate that floats',
  /hangs \d+ cm away/
);
t(
  (c) => {
    c.rest = { [`${c.limbs[0].name}`]: [0, 0, 0, 0, 0, 0, 0, 0, 0] };
  },
  'too many angles at the start',
  /9 angles are given/
);
{
  const c = copy(o);
  c.model = 'own';
  c.body.shells[0].scales = [2, 1, 1];
  const e = rules(c);
  if (e.some((x) => /sticks out/.test(x))) {
    bad++;
    console.log('BAD  a wrong scales value also blames the gear:', e);
  }
}
console.log(bad ? `${bad} BAD` : 'all good');
process.exit(bad ? 1 : 0);
