import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { admit, isName } from '../sim/entry.mjs';
import { grid } from '../sim/grid.mjs';
await RAPIER.init();
const read = (n) => ({
  ...JSON.parse(fs.readFileSync(new URL(`../robots/${n}/robot.json`, import.meta.url))),
  brainSource: fs.readFileSync(new URL(`../robots/${n}/brain.js`, import.meta.url), 'utf8'),
});
const errs = (f, n = 'anvil') => {
    const r = read(n);
    f(r);
    return admit(r, RAPIER).errors.join('\n');
  },
  part = (b, id) => b.parts.find((p) => p.id === id);
test('the robots of the arena pass', () => {
  for (const n of fs.readdirSync(new URL('../robots', import.meta.url)))
    if (n !== 'sonnet2') assert.deepEqual(admit(read(n), RAPIER).errors, [], n);
});
test('unknown fields are dropped, known ones stay', () => {
  const r = read('anvil');
  r.secret = { x: 1 };
  part(r, 'sideL').mass = 0.001;
  r.idea = 'a\u202Eb\n\nc';
  const c = admit(r, RAPIER);
  assert.ok(c.ok);
  assert.equal(c.file.secret, undefined);
  assert.equal(part(c.file, 'sideL').mass, undefined);
  assert.equal(c.file.idea, 'a b c');
  assert.equal(c.file.agent, '');
  assert.match(c.warnings.join(), /mass/);
});
test('strength for nothing is refused', () => {
  const H =
      (...holes) =>
      (b) => {
        part(b, 'top').holes = holes;
      },
    O = part(read('anvil'), 'top').outline,
    mid = [0, 1].map((k) => O.reduce((s, p) => s + p[k], 0) / O.length);
  assert.equal(errs(H({ at: mid, d: 20 })), '');
  assert.match(errs(H({ at: mid, d: 20 }, { at: mid, d: 20 })), /overlap/);
  assert.match(errs(H({ at: mid, d: 20 }, { at: [mid[0] + 9, mid[1]], d: 20 })), /overlap/);
  assert.match(errs(H({ at: mid, d: 30 }, { at: mid, d: 10 })), /overlap/);
  assert.match(errs(H({ at: [5000, 0], d: 20 })), /over the edge/);
  assert.match(errs(H({ at: O[0], d: 20 })), /over the edge/);
  const q = [
    [0, 0],
    [20, 0],
    [20, 20],
    [0, 20],
  ].map((p) => [p[0] + mid[0], p[1] + mid[1]]);
  assert.equal(errs(H({ outline: q })), '');
  assert.match(errs(H({ outline: [...q, ...q] })), /twice/);
  assert.match(
    errs((b) => {
      b.rotors[0].parts = ['disc', 'disc', 'disc'];
    }),
    /each of them once/
  );
  assert.match(
    errs((b) => {
      b.rotors[0].on = ['forkL', 'forkL'];
    }),
    /each of them once/
  );
  assert.match(
    errs((b) => {
      b.rotors.push({ ...b.rotors[0], id: 'two' });
    }),
    /already spins/
  );
  assert.match(
    errs((b) => {
      b.fasten.push({ ...b.fasten[0] });
    }),
    /listed twice/
  );
  assert.match(
    errs((b) => {
      b.fasten.push({ ...b.fasten[0], a: b.fasten[0].b, b: b.fasten[0].a });
    }),
    /listed twice/
  );
});
test('names of built-in things and odd values are no way in', () => {
  for (const x of ['constructor', '__proto__', 'toString']) {
    assert.match(
      errs((b) => {
        part(b, 'pack').item = x;
      }),
      /catalogue/
    );
    assert.match(
      errs((b) => {
        part(b, 'sideL').material = x;
      }),
      /material/
    );
    assert.match(
      errs((b) => {
        b.fasten[0].a = x;
      }),
      /must be the id/
    );
    assert.match(
      errs((b) => {
        b.rotors[0].axis = x;
      }),
      /axis/
    );
    assert.match(
      errs((b) => {
        b.rotors[0].shaft.material = x;
      }),
      /material/
    );
  }
  assert.match(
    errs((b) => {
      part(b, 'sideL').thickness = '10';
    }),
    /must be a number/
  );
  assert.match(
    errs((b) => {
      part(b, 'sideL').at = [0, NaN, 0];
    }),
    /three numbers/
  );
  assert.match(
    errs((b) => {
      part(b, 'sideL').at = [0, 1e300, 0];
    }),
    /three numbers/
  );
  assert.match(
    errs((b) => {
      part(b, 'sideL').color = 'red;background:url(x)';
    }),
    /colour/
  );
  assert.match(
    errs((b) => {
      b.brainSource = ' ';
    }),
    /no control program/
  );
  assert.match(
    errs((b) => {
      b.brainSource = 'я'.repeat(40000);
    }),
    /larger than 64 KB/
  );
  assert.match(
    errs((b) => {
      b.fasten = Array(500).fill(b.fasten[0]);
    }),
    /limit is 400/
  );
  for (const x of [
    null,
    5,
    'x',
    [],
    {},
    { spec: 'mech-arena/1', name: 'Ab', parts: [null, [], { id: 'a' }, { id: 'b', kind: 'plate' }] },
    { spec: 'mech-arena/1', name: 'Ab', parts: [{ id: 'a', kind: 'constructor' }], rotors: 5, hinges: [7] },
  ])
    assert.equal(admit(x, RAPIER).ok, false);
  for (const s of ['Turnstile', 'Молот', 'R2-D2', "O'Neil 3", '鉄人']) assert.ok(isName(s), s);
  for (const s of ['', 'a', '<b>x</b>', 'a\nb', 'x'.repeat(25), '  ab', 'a  b', '`rm`', 'a|b']) assert.ok(!isName(s), s);
});
test('two parts cannot be in one place', () => {
  const twin =
    (id, o = {}) =>
    (b) => {
      b.parts.push({ ...structuredClone(part(b, id)), id: 'twin', ...o });
      b.fasten.push({ a: 'twin', b: id, type: 'weld', leg: 2, length: 100 });
    };
  assert.match(errs(twin('front')), /front and twin are inside each other by 10 mm/);
  assert.match(errs(twin('back', { at: [-354, 50, 0] })), /inside each other/);
  assert.match(errs(twin('front', { thickness: 1.8 })), /inside each other|of its place/);
  assert.match(
    errs((b) => {
      for (const id of ['s1', 's2'])
        b.parts.push({
          id,
          kind: 'plate',
          material: 'ar500',
          thickness: 1.8,
          plane: 'xy',
          at: [0, 0, 700],
          outline: [
            [0, 0],
            [200, 0],
            [200, 200],
            [0, 200],
          ],
        });
      b.fasten.push({ a: 's1', b: 's2', type: 'weld', leg: 1, length: 100 });
    }),
    /s1: 100 % of its place, or more, is taken/
  );
  assert.match(
    errs((b) => {
      b.parts.push({ ...structuredClone(part(b, 'cyl')), id: 'cylB' });
      b.rams.push({ ...structuredClone(b.rams[0]), part: 'cylB' });
    }, 'shovel'),
    /cyl and cylB are inside each other/
  );
});
test('a pin goes through both parts, a shaft hangs over when both supports stand on one side', () => {
  for (const at of [
    [-1500, 0, 165],
    [205, 0, 90000],
    [205, 400, 165],
  ])
    assert.match(
      errs((b) => {
        b.hinges[0].at = at;
      }, 'shovel'),
      /the pin misses/
    );
  const r = read('anvil'),
    full = admit(r, RAPIER).model.rotors[0].shaft.load;
  r.rotors[0].on = ['forkL'];
  const one = admit(r, RAPIER).model.rotors[0].shaft.load;
  r.parts.push({
    id: 'ear',
    kind: 'plate',
    material: 'ar500',
    thickness: 3,
    plane: 'xz',
    at: [0, 73, 0],
    outline: [
      [440, 160],
      [500, 160],
      [500, 238],
      [440, 238],
    ],
  });
  r.fasten.push({ a: 'ear', b: 'forkL', type: 'bolts', size: 'M8', count: 2 });
  r.rotors[0].on = ['forkL', 'ear'];
  const c = admit(r, RAPIER);
  assert.deepEqual(c.errors, []);
  assert.equal(c.model.rotors[0].shaft.load, one);
  assert.ok(one < full * 0.6);
});
test('armour bends and tears whatever it is called', () => {
  const as = (o) => {
      const r = read('anvil'),
        i = r.parts.findIndex((p) => p.id === 'back');
      r.parts[i] = { id: 'back', material: 'ar500', at: [-354, 0, 100], ...o };
      return r;
    },
    cells = (r) => {
      const m = admit(r, RAPIER);
      assert.deepEqual(m.errors, []);
      return grid(m.model.parts.find((p) => p.id === 'back')).cells.length;
    },
    plate = cells(read('anvil'));
  assert.ok(plate > 20);
  assert.equal(cells(as({ kind: 'block', size: [8, 420, 128] })), plate);
  assert.match(admit(as({ kind: 'tube', size: [420, 12], wall: 4, length: 300 }), RAPIER).errors.join(), /no mill makes/);
  assert.match(admit(as({ kind: 'tube', d: 300, wall: 8, length: 40 }), RAPIER).errors.join(), /half as long/);
  assert.match(
    errs((b) => {
      part(b, 'back').holes = [
        {
          outline: [
            [-209, 37],
            [209, 37],
            [209, 163],
            [-209, 163],
          ],
        },
      ];
    }),
    /must stay/
  );
  assert.match(
    errs((b) => {
      part(b, 'back').holes = [
        {
          outline: [
            [-200, 41],
            [200, 41],
            [200, 159],
            [-200, 159],
          ],
        },
      ];
    }),
    /50 % is the most/
  );
});
