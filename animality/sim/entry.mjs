// May this robot fight? Every rule in one place; what is wrong is said in plain words. The same check runs in the kit, on the page and on a server.
import { build, METAL, RAMS, LIMIT } from './design.mjs';
import { level } from './shape.mjs';
import { STOCK } from './stock.mjs';
import { checkModel, readGlb, skeleton, MODEL } from './model.mjs';
import { Tree } from './tree.mjs';
import { Mover, seat, extent } from './walk.mjs';
import { body as whole } from './design.mjs';
import { loose } from './joined.mjs';
import { floorOf } from './footing.mjs';
export const GEAR = {
  battery: { kg: 17, usd: 4800, hp: 77 },
  pump: { kg: 16, usd: 6200, hp: 95 },
  accumulator: { kg: 22, usd: 3600, hp: 73 },
  valves: { kg: 8, usd: 3900, hp: 138.5 },
  computer: { kg: 2.5, usd: 1500, hp: 320 },
}; // least weight, least price, most strength for each kilogram
export const RANGE = { speed: [0.1, 6], turn: [0.1, 6], stand: [0.08, 1.4], low: [0.05, 1.2], ride: [0.03, 0.6], program: 100000 };
const KEYS = {
  top: 'spec name agent idea model skin body legs limbs stand low speed turn ride rest rolling spring paint program own',
  body: 'shells gear tools',
  shell: 'name at a b up down t metal sq ky kz arch scales',
  gear: 'name at half kg usd hp',
  tool: 'tool a b r cone kg usd',
  leg: 'at kind knee yaw sweep coxa thigh femur tibia foot tip d wall rams home metal limits claw grip',
  limb: 'name on kind at pair pieces',
  piece: 'name axis dir len ram k d d2 wall metal lo hi end bare shells tools gear scales',
  skin: 'scale zero turn move pose',
};
for (const k in KEYS) KEYS[k] = new Set(KEYS[k].split(' '));
export function rules(file) {
  // the design and its program
  const e = [],
    say = (s) => {
      if (e.length < 14) e.push(s);
    },
    isO = (o) => o && typeof o === 'object' && !Array.isArray(o);
  const num = (v, a, b, what) => {
      if (typeof v !== 'number' || !(v >= a && v <= b)) {
        say(`${what} is ${v === undefined ? 'missing' : JSON.stringify(v)}: a number from ${a} to ${b} is needed.`);
        return false;
      }
      return true;
    },
    vec = (v, n, m, what) => {
      if (!Array.isArray(v) || v.length !== n || v.some((x) => typeof x !== 'number' || !(Math.abs(x) <= m))) {
        say(`${what} must be ${n} numbers between -${m} and ${m}.`);
        return false;
      }
      return true;
    },
    one = (v, list, what) => {
      if (!list.includes(v)) {
        say(`${what} is ${v === undefined ? 'missing' : JSON.stringify(v)}: use ${list.join(', ')}.`);
        return false;
      }
      return true;
    },
    known = (o, set, what) => {
      for (const k of Object.keys(o)) if (!KEYS[set].has(k)) say(`${what}: "${k}" is not a field of the format.`);
    },
    text = (v, n, what) => {
      if (typeof v !== 'string' || !v.trim() || v.length > n) say(`${what} must be a text of at most ${n} characters.`);
    },
    list = (v, a, b, what) => {
      if (!Array.isArray(v) || v.length < a || v.length > b) {
        say(
          `${what}: ${a === b ? a : `${a} to ${b}`} are needed${Array.isArray(v) ? `, there ${v.length === 1 ? 'is' : 'are'} ${v.length}` : ''}.`
        );
        return [];
      }
      return v;
    };
  if (!isO(file)) return ['This is not a robot file.'];
  known(file, 'top', 'robot.json');
  if (file.spec !== 'mech-creature/0.1') say('spec must be "mech-creature/0.1".');
  text(file.name, 24, 'name');
  text(file.agent, 40, 'agent');
  if (file.idea !== undefined) text(file.idea, 200, 'idea');
  one(file.model, ['own', 'eight', 'four'], 'model');
  if (file.paint !== undefined && !/^#[0-9a-f]{6}$/i.test(file.paint)) say('paint must be a colour such as "#c8402a".');
  if (typeof file.program !== 'string') say('The program is missing (program.js).');
  else {
    if (file.program.length > RANGE.program) say(`The program is ${file.program.length} characters long, ${RANGE.program} is the limit.`);
    if (!/\btick\b/.test(file.program)) say('The program has no function tick(s, m).');
  }
  const metal = (m, what) => m === undefined || one(m, Object.keys(METAL), `${what}.metal`),
    boxes = [],
    holds = [],
    broken = new Set(),
    scales = (v, what) => {
      if (v === undefined) return true;
      if (!Array.isArray(v) || v.length !== 3) {
        say(`${what} must be three numbers: how it holds on the floor when it slides ahead, back and sideways.`);
        return false;
      }
      return v.map((x, i) => num(x, 0.08, 1, `${what}[${i}]`)).every(Boolean);
    },
    shellOk = (s, what) => {
      if (!isO(s)) return say(`${what} is empty.`);
      known(s, 'shell', what);
      const ok = [
        vec(s.at, 3, 1.4, `${what}.at`),
        num(s.a, 0.03, 1.2, `${what}.a`),
        num(s.b, 0.03, 0.8, `${what}.b`),
        num(s.up, 0.02, 0.8, `${what}.up`),
        num(s.down, 0.02, 0.8, `${what}.down`),
        num(s.t ?? 0.003, 0.0015, 0.02, `${what}.t`),
        num(s.sq ?? 0.5, 0, 0.9, `${what}.sq`),
        num(s.ky ?? 0, -0.6, 0.6, `${what}.ky`),
        num(s.kz ?? 0, -0.6, 0.6, `${what}.kz`),
        num(s.arch ?? 0, -0.4, 0.4, `${what}.arch`),
        scales(s.scales, `${what}.scales`),
        metal(s.metal, what),
      ];
      return ok.every(Boolean);
    },
    toolOk = (q, what) => {
      if (!isO(q)) return say(`${what} is empty.`);
      known(q, 'tool', what);
      one(q.tool, ['blade', 'spike'], `${what}.tool`);
      const a = vec(q.a, 3, 1.4, `${what}.a`),
        b = vec(q.b, 3, 1.4, `${what}.b`);
      if (Array.isArray(q.r) && q.r.length === 2) {
        num(q.r[0], 0.008, 0.04, `${what}.r[0]`);
        num(q.r[1], 0.003, 0.04, `${what}.r[1]`);
      } else say(`${what}.r must be two radii.`);
      if (q.cone !== undefined && num(q.cone, 0.03, 0.4, `${what}.cone`) && q.tool === 'spike' && a && b && Array.isArray(q.r)) {
        const s = (q.r[0] - q.r[1]) / Math.max(0.04, Math.hypot(...q.a.map((x, k) => x - q.b[k])));
        if (q.cone < s * 0.75)
          say(`${what}.cone ${q.cone} is sharper than the spike itself, which widens by ${s.toFixed(2)}: 0.75 of that is the least.`);
      }
      if (q.usd !== undefined) num(q.usd, 0, 50000, `${what}.usd`);
      if (a && b) {
        const l = Math.hypot(...q.a.map((x, k) => x - q.b[k]));
        if (l < 0.04 || l > 0.6) say(`${what} is ${Math.round(l * 100)} cm long: 4 to 60 cm are allowed.`);
        num(q.kg, +Math.max(0.3, 4 * l).toFixed(2), 12, `${what}.kg`);
      }
    }; // steel: at least 4 kg a metre
  const gearOk = (g, what, shells) => {
    if (!isO(g) || !one(g.name, Object.keys(GEAR), `${what}.name`)) return;
    known(g, 'gear', what);
    const G = GEAR[g.name],
      w = g.name;
    holds.push(w);
    if (![vec(g.at, 3, 1.4, `${w}.at`), vec(g.half, 3, 0.4, `${w}.half`), num(g.kg, G.kg, G.kg * 2.5, `${w}.kg`)].every(Boolean)) return;
    if (g.usd !== undefined) num(g.usd, 0, 50000, `${w}.usd`);
    num(g.hp, 100, Math.ceil(G.hp * g.kg), `${w}.hp`);
    if (g.half.some((x) => x < 0.025)) say(`${w}.half: 0.025 is the least.`);
    else if (g.kg / (8 * g.half[0] * g.half[1] * g.half[2]) > 4700)
      say(`${w}: ${g.kg} kg do not fit into a box of ${g.half.map((x) => Math.round(x * 200)).join(' x ')} cm.`);
    boxes.push([g, shells, w]);
  };
  if (!isO(file.body)) say('body is missing.');
  else {
    known(file.body, 'body', 'body');
    const S = list(file.body.shells, 1, 12, 'body.shells').filter((s, i) => shellOk(s, `body.shells[${i}]`));
    if (S.length < (file.body.shells?.length ?? 1)) broken.add(S);
    list(file.body.gear ?? [], 0, 5, 'body.gear').forEach((g, i) => gearOk(g, `body.gear[${i}]`, S));
    list(file.body.tools ?? [], 0, 14, 'body.tools').forEach((q, i) => toolOk(q, `body.tools[${i}]`));
  }
  list(file.legs ?? [], 0, 12, 'legs (pairs)').forEach((g, i) => {
    const w = `legs[${i}]`;
    if (!isO(g)) return say(`${w} is empty.`);
    known(g, 'leg', w);
    if (vec(g.at, 3, 1, `${w}.at`) && g.at[1] < 0.02) say(`${w}.at: write the left leg (y above 0.02), the right one is its mirror image.`);
    const under = g.kind === 'under';
    if (g.kind !== undefined) one(g.kind, ['side', 'under'], `${w}.kind`);
    if (g.knee !== undefined) one(g.knee, ['ahead', 'back'], `${w}.knee`);
    if (under && g.thigh !== undefined) say(`${w}: a leg of the kind "under" has two parts, femur and tibia, no thigh.`);
    if (!under) num(g.yaw, 0, 180, `${w}.yaw`);
    num(g.sweep, 5, under ? 150 : 100, `${w}.sweep`);
    num(g.coxa, 0.02, 0.4, `${w}.coxa`);
    if (g.thigh !== undefined) num(g.thigh, 0.05, 1, `${w}.thigh`);
    num(g.femur, 0.05, 1.2, `${w}.femur`);
    num(g.tibia, 0.06, 1.2, `${w}.tibia`);
    num(g.foot, 0.01, 0.05, `${w}.foot`);
    if (g.tip !== undefined) num(g.tip, g.claw ? 0.004 : 0.01, 0.05, `${w}.tip`);
    if (Array.isArray(g.d) && g.d.length === 2) g.d.forEach((x, k) => num(x, 0.02, 0.25, `${w}.d[${k}]`));
    else say(`${w}.d must be two diameters.`);
    if (Array.isArray(g.wall) && g.wall.length === 2) g.wall.forEach((x, k) => num(x, 0.0015, 0.02, `${w}.wall[${k}]`));
    else say(`${w}.wall must be two wall thicknesses.`);
    list(g.rams, g.thigh === undefined ? 3 : 4, g.thigh === undefined ? 3 : 4, `${w}.rams`).forEach((r, k) =>
      one(r, Object.keys(RAMS), `${w}.rams[${k}]`)
    );
    vec(g.home, 2, 2, `${w}.home`);
    metal(g.metal, w);
    if (g.limits !== undefined) {
      if (!isO(g.limits)) say(`${w}.limits must be { femur: [low, high], ... }.`);
      else
        for (const [k, v] of Object.entries(g.limits))
          if (one(k, ['thigh', 'femur', 'tibia'], `${w}.limits`) && vec(v, 2, 3, `${w}.limits.${k}`) && v[0] >= v[1])
            say(`${w}.limits.${k}: the first number is the lower one.`);
    }
  });
  const names = new Set();
  list(file.limbs ?? [], 0, 24, 'limbs').forEach((L, i) => {
    const w = `limbs[${i}]`;
    if (!isO(L)) return say(`${w} is empty.`);
    known(L, 'limb', w);
    if (typeof L.name !== 'string' || !/^[a-z][a-z0-9]{0,15}$/.test(L.name) || names.has(L.name))
      say(`${w}.name must be a short word of its own in small letters.`);
    names.add(L.name);
    vec(L.at, 3, 1.4, `${w}.at`);
    if (L.on !== undefined && (typeof L.on !== 'string' || L.on.length > 40)) say(`${w}.on must be the name of a part.`);
    if (L.kind !== undefined && (typeof L.kind !== 'string' || L.kind.length > 16)) say(`${w}.kind must be a short word.`);
    list(L.pieces, 1, LIMIT.joints, `${w}.pieces`).forEach((P, k) => {
      const v = `${w}.pieces[${k}]`;
      if (!isO(P)) return say(`${v} is empty.`);
      known(P, 'piece', v);
      if (typeof P.name !== 'string' || !/^[a-z][a-z0-9]{0,15}$/.test(P.name)) say(`${v}.name must be a short word in small letters.`);
      one(P.axis, ['pitch', 'yaw', 'roll'], `${v}.axis`);
      one(P.ram, Object.keys(RAMS), `${v}.ram`);
      if (P.k !== undefined) num(P.k, 1, 3, `${v}.k`);
      if (P.dir !== undefined && vec(P.dir, 3, 1, `${v}.dir`) && Math.hypot(...P.dir) < 0.3) say(`${v}.dir has no direction.`);
      if (P.len !== undefined) num(P.len, 0.03, 1.2, `${v}.len`);
      num(P.d, 0.02, 0.35, `${v}.d`);
      if (P.d2 !== undefined) num(P.d2, 0.01, 0.35, `${v}.d2`);
      scales(P.scales, `${v}.scales`);
      num(P.wall, 0.0015, 0.02, `${v}.wall`);
      metal(P.metal, v);
      if (num(P.lo, -3, 3, `${v}.lo`) && num(P.hi, -3, 3, `${v}.hi`) && P.lo >= P.hi) say(`${v}: lo must be less than hi.`);
      if (P.end !== undefined) vec(P.end, 3, 1, `${v}.end`);
      const S = list(P.shells ?? [], 0, 6, `${v}.shells`).filter((s, q) => shellOk(s, `${v}.shells[${q}]`));
      if (S.length < (P.shells?.length ?? 0)) broken.add(S);
      list(P.tools ?? [], 0, 8, `${v}.tools`).forEach((q, n) => toolOk(q, `${v}.tools[${n}]`));
      list(P.gear ?? [], 0, 5, `${v}.gear`).forEach((g, n) => gearOk(g, `${v}.gear[${n}]`, S));
    });
  });
  for (const g of Object.keys(GEAR)) {
    const n = holds.filter((x) => x === g).length;
    if (n !== 1)
      say(`${n ? `There are ${n}` : 'There is no'} ${g}: every robot has exactly one battery, pump, accumulator, valves and computer.`);
  }
  for (const [g, S, w] of boxes) {
    if (broken.has(S)) continue;
    let worst = 0;
    for (const x of [-1, 1])
      for (const y of [-1, 1])
        for (const z of [-1, 1]) {
          let in1 = 9;
          for (const s of S)
            in1 = Math.min(
              in1,
              level({ ky: 0, kz: 0, arch: 0, sq: 0.5, ...s }, g.at[0] + x * g.half[0], g.at[1] + y * g.half[1], g.at[2] + z * g.half[2])
            );
          worst = Math.max(worst, in1);
        }
    if (worst > 1.3) say(`${w} sticks out of the shell: move it inside or make it flatter.`);
  }
  if (file.stand !== undefined || (Array.isArray(file.legs) && file.legs.length > 1)) num(file.stand, ...RANGE.stand, 'stand');
  for (const k of ['low', 'speed', 'turn', 'ride']) if (file[k] !== undefined) num(file[k], ...RANGE[k], k);
  if (
    file.rest !== undefined &&
    (!isO(file.rest) ||
      Object.values(file.rest).some(
        (v) => !Array.isArray(v) || v.length > LIMIT.joints || v.some((x) => typeof x !== 'number' || !(Math.abs(x) <= 3))
      ))
  )
    say('rest must be { limb: [angles] }.');
  for (const [k, n, m] of [
    ['rolling', 9, 6],
    ['spring', 7, 100],
  ])
    if (
      file[k] !== undefined &&
      (!Array.isArray(file[k]) ||
        file[k].length < n + (k === 'rolling' && file.legs?.some((l) => l?.thigh) ? 2 : 0) ||
        file[k].length > n + 4 ||
        file[k].some((x) => typeof x !== 'number' || !(Math.abs(x) <= m)))
    )
      say(
        k === 'rolling'
          ? 'rolling must be 9 numbers, 11 when the legs have three parts. Leave it out: walk looks for numbers that work.'
          : `${k} must be ${n} numbers.`
      );
  if (file.skin !== undefined) {
    if (!isO(file.skin)) say('skin must be { scale, turn, move, pose }.');
    else {
      known(file.skin, 'skin', 'skin');
      if (file.skin.scale !== undefined) num(file.skin.scale, 0.0001, 1000, 'skin.scale');
      if (file.skin.turn !== undefined) num(file.skin.turn, -360, 360, 'skin.turn');
      if (file.skin.move !== undefined) vec(file.skin.move, 3, 100, 'skin.move');
      if (
        file.skin.pose !== undefined &&
        (!isO(file.skin.pose) || Object.values(file.skin.pose).some((v) => typeof v !== 'number' || !(Math.abs(v) <= 180)))
      )
        say('skin.pose must be { part: degrees }.');
    }
  }
  if (e.length) return e;
  let b;
  try {
    b = build(file);
  } catch (x) {
    return [`The design cannot be built: ${x.message}`];
  }
  for (const x of b.errors) say(`${x}.`);
  for (const L of file.limbs ?? [])
    if (L.on && L.on !== 'body' && b.name[L.on] === undefined && b.name[`l.${L.on}`] === undefined)
      say(`The limb ${L.name} hangs on "${L.on}", and there is no such part.`);
  for (const L of Object.keys(file.rest ?? {}))
    if (!b.groups[L] && !b.groups[`l.${L}`]) say(`rest: there is no limb "${L}".`);
    else {
      const n = (b.groups[L] ?? b.groups[`l.${L}`]).length,
        m = file.rest[L].length;
      if (n !== m) say(`rest: ${L} has ${n} joint${n > 1 ? 's' : ''}, and ${m} angle${m === 1 ? ' is' : 's are'} given.`);
    }
  if (![b.mass, b.usd].every(Number.isFinite) || b.links.some((l) => ![...l.I, ...l.c, l.m].every(Number.isFinite) || !(l.m > 0)))
    say('The design has a part without weight.');
  if (!e.length)
    for (const q of loose(b))
      if (
        !q.link.startsWith('r.') &&
        !/^r\d/.test(q.link) &&
        q.gap > (q.what === 'joint' ? 0.2 : 0.04) /* a joint may stand on a bracket, as the hips of Maw do */
      )
        say(
          q.what === 'joint'
            ? `${q.link} begins ${Math.round(q.gap * 100)} cm away from the part that carries it: a real robot has nothing that floats.`
            : `${q.link}: its ${q.what} hangs ${Math.round(q.gap * 100)} cm away from the rest of that part. Places in a piece are counted from its joint, along the axes of the body.`
        );
  if (!b.joints) say('It has no joint: nothing in it can move.');
  if (e.length) return e;
  {
    const B = whole(file),
      bot = { body: B, tree: new Tree(B.links), at: new Map(B.links.map((l, i) => [l.uid, i])) };
    bot.move = new Mover(bot);
    seat(bot);
    const { low, reach } = extent(bot.tree);
    if (!Number.isFinite(reach)) say('The design cannot stand up: a length or an angle is not a number.');
    else {
      if (reach > LIMIT.start)
        say(
          `Before the fight it reaches ${reach.toFixed(2)} m from the middle of its body, and its place is a circle of ${LIMIT.start} m. Fold or curl it up at the start (rest), or make it smaller.`
        );
      if (low < -0.06)
        say(`At the start it stands ${Math.round(-low * 100)} cm deep in the floor: raise "stand", or lift the limbs with "rest".`);
    }
  }
  if (file.model !== 'own') {
    const d = differs(file, STOCK[file.model]);
    if (d)
      say(
        `The body "${file.model}" has a fixed skeleton, and ${d} is different. Take the numbers of ${file.model === 'eight' ? 'Orb' : 'Maw'}, or bring a model of your own ("model": "own").`
      );
  }
  return e;
}
export const shapeOf = (f) => ({
  legs: (f.legs ?? []).map((g) => ({ at: g.at, yaw: g.yaw, coxa: g.coxa, thigh: g.thigh ?? 0, femur: g.femur, tibia: g.tibia })),
  limbs: (f.limbs ?? []).map((L) => ({
    name: L.name,
    at: L.at,
    pair: !!L.pair,
    pieces: L.pieces.map((P) => ({ name: P.name, axis: P.axis, dir: P.dir ?? [1, 0, 0], len: P.len ?? 0, end: P.end ?? 0 })),
  })),
});
function differs(f, S) {
  const a = shapeOf(f),
    walk = (x, y, at) => {
      if (typeof x === 'number' && typeof y === 'number') return Math.abs(x - y) > 0.0015 * (Math.abs(y) > 5 ? 100 : 1) ? at : null;
      if (x && y && typeof x === 'object' && typeof y === 'object') {
        if (Array.isArray(x) && x.length !== y.length) return at;
        for (const k of Object.keys(y)) {
          const r = walk(x[k], y[k], Array.isArray(y) ? `${at}[${k}]` : at ? `${at}.${k}` : k);
          if (r) return r;
        }
        return null;
      }
      return x === y ? null : at;
    };
  return walk(a, S, '');
}
export function admit(files, { model = true, home = false } = {}) {
  // home: Orb and Maw themselves, the only two that wear the arena's own bodies
  // { 'robot.json', 'program.js', 'model.glb', 'model-lite.glb' }: bytes, or a design already read
  let file;
  try {
    file = files['robot.json'] instanceof Uint8Array ? JSON.parse(new TextDecoder().decode(files['robot.json'])) : files['robot.json'];
  } catch (x) {
    return { errors: [`robot.json cannot be read: ${x.message}`] };
  }
  if (!file || typeof file !== 'object') return { errors: ['There is no robot.json.'] };
  file = { ...file };
  if (files['program.js'])
    file.program = files['program.js'] instanceof Uint8Array ? new TextDecoder().decode(files['program.js']) : files['program.js'];
  delete file.own;
  delete file.floor;
  const errors = rules(file);
  if (['eight', 'four'].includes(file.model) && !(home && ['Orb', 'Maw'].includes(file.name)))
    errors.unshift(
      'Every robot needs a body of its own: "model": "own" and a 3D model made for it. The bodies of Orb and Maw belong to the arena.'
    );
  if (errors.length) return { file, errors };
  const body = build(file);
  if (model && file.model === 'own') {
    const full = files['model.glb'],
      lite = files['model-lite.glb'];
    if (!full) errors.push('The 3D model is missing (model.glb).');
    else errors.push(...checkModel(full, body, 'full'));
    if (!lite) errors.push('The light 3D model for phones is missing (model-lite.glb).');
    else errors.push(...checkModel(lite, body, 'lite'));
    if (!errors.length && [full, lite].some((b) => readGlb(b).cut !== skeleton(file)))
      errors.push(
        'The model was cut for another skeleton: a joint, the pose or skin has changed since. Cut it again. Run: node animality.mjs model <folder> <raw.glb>'
      );
    if (!errors.length) {
      file.own = { full, lite };
      file.floor = floorOf(readGlb(full), body);
    }
  }
  return { file, body, errors };
}
export { MODEL, LIMIT };
