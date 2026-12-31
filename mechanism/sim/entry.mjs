// The door of the arena. A file from a stranger is read field by field and written anew, so nothing unknown gets in; then the tricks that a blueprint must not use; then the blueprint itself (build.mjs).
// The page, the command line and the server all let robots in through admit().
import { compile, league, materials, catalog, fasteners } from './build.mjs';
import { circle, area, selfCrosses } from './geometry.mjs';

export const LIMITS = { name: 24, agent: 40, idea: 300, holes: 80, holePoints: 60, fasten: 400, file: 200 * 1024 };
const own = Object.hasOwn,
  isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v),
  isNum = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e5;
const isPt = (v, n) => Array.isArray(v) && v.length === n && v.every(isNum),
  isId = (v) => typeof v === 'string' && /^[\w-]{1,40}$/.test(v) && !(v in {});
const plain = (v) =>
    typeof v === 'string'
      ? v
          .normalize('NFC')
          .replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, ' ')
          .trim()
      : '',
  cut = (t, n) =>
    t.length <= n
      ? t
      : `${t
          .slice(0, n - 1)
          .replace(/\s+\S*$|[\ud800-\udbff]$/, '')
          .trimEnd()}\u2026`,
  words = (v, n) => cut(plain(v), n);
export const isName = (s) =>
  typeof s === 'string' && s.length >= 2 && s.length <= LIMITS.name && /^[\p{L}\p{N}][\p{L}\p{N}\p{M} .'-]*$/u.test(s) && !/ {2}/.test(s);

// what a field may hold: a test and the words for a mistake
const num = [isNum, 'a number'],
  pt2 = [(v) => isPt(v, 2), 'two numbers [a, b]'],
  pt3 = [(v) => isPt(v, 3), 'three numbers [x, y, z]'],
  id = [isId, 'the id of a part'],
  bool = [(v) => typeof v === 'boolean', 'true or false'];
const oneOf = (list) => [(v) => list.includes(v), `one of ${list.join(', ')}`],
  outline = (n) => [
    (v) => Array.isArray(v) && v.length >= 3 && v.length <= n && v.every((p) => isPt(p, 2)),
    `3 to ${n} points [a, b] in mm`,
  ];
const xyz = oneOf(['x', 'y', 'z']),
  dir = [(v) => ['x', 'y', 'z'].includes(v) || (isPt(v, 3) && v.some((k) => Math.abs(k) > 1e-6)), 'x, y, z or a direction [x, y, z]'],
  ids = [
    (v) => Array.isArray(v) && v.length > 0 && v.length <= league.maxParts && v.every(isId) && new Set(v).size === v.length,
    'a list of ids, each of them once',
  ];
const metal = Object.keys(materials).filter((k) => !materials[k].u),
  mount = { part: id, at: pt3 };
const PLACE = { at: pt3, rot: pt3, color: [(v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v), 'a colour like #c8451b'] },
  MADE = { material: oneOf(Object.keys(materials)), ...PLACE };
const PARTS = {
  plate: { ...MADE, thickness: num, plane: oneOf(['xy', 'xz', 'yz']), outline: outline(80) },
  block: { ...MADE, size: pt3, plane: oneOf(['xy', 'xz', 'yz']) },
  rod: { ...MADE, d: num, length: num, bore: num, axis: xyz },
  tube: { ...MADE, size: pt2, d: num, wall: num, length: num, axis: xyz },
  buy: {
    ...PLACE,
    item: [(v) => typeof v === 'string' && own(catalog, v), 'an item from the catalogue'],
    axis: xyz,
    plane: oneOf(['xy', 'xz', 'yz']),
    esc: id,
  },
};
const LISTS = {
  fasten: {
    max: LIMITS.fasten,
    need: ['type', 'a', 'b'],
    is: {
      type: oneOf(['bolts', 'weld']),
      a: id,
      b: id,
      size: oneOf(Object.keys(fasteners.bolts)),
      grade: oneOf(Object.keys(fasteners.grades)),
      count: num,
      damped: bool,
      leg: num,
      length: num,
    },
  },
  wheels: { max: league.maxParts, need: ['part', 'on'], is: { part: id, on: id, motor: id, ratio: num } },
  rotors: {
    max: league.maxRotors,
    need: ['id', 'on', 'parts', 'at', 'axis', 'shaft', 'motor'],
    is: {
      id,
      on: [(v) => isId(v) || ids[0](v), 'an id or a list of ids, each of them once'],
      parts: ids,
      at: pt3,
      axis: dir,
      shaft: { material: oneOf(metal), d: num },
      motor: id,
      ratio: num,
    },
  },
  hinges: {
    max: league.maxHinges,
    need: ['id', 'a', 'b', 'at', 'axis', 'range', 'pin'],
    is: { id, a: id, b: id, at: pt3, axis: dir, range: pt2, pin: { material: oneOf(metal), d: num }, motor: id, ratio: num },
  },
  rams: { max: league.maxParts, need: ['part', 'a', 'b'], is: { part: id, tank: id, a: mount, b: mount } },
};

export function clean(raw) {
  // -> { errors, warnings, file }: the same robot with known fields only
  const errors = [],
    warnings = [],
    err = (s) => {
      if (errors.length < 24) errors.push(s);
    },
    stop = () => ({ errors, warnings, file: null });
  const take = (o, is, where, need = []) => {
    const out = {};
    if (!isObj(o)) {
      err(`${where}: must be an object {...}.`);
      return out;
    }
    for (const k of Object.keys(o))
      if (!own(is, k) && k !== 'note' && warnings.length < 12)
        warnings.push(`${where}: "${words(k, 30)}" is not a field here, it is ignored.`);
    for (const [k, rule] of Object.entries(is)) {
      if (!own(o, k) || o[k] === undefined || o[k] === null) {
        if (need.includes(k)) err(`${where}: "${k}" is missing.`);
        continue;
      }
      if (Array.isArray(rule)) {
        if (rule[0](o[k])) out[k] = o[k];
        else err(`${where}: "${k}" must be ${rule[1]}.`);
      } else out[k] = take(o[k], rule, `${where} ${k}`, Object.keys(rule));
    }
    return out;
  };
  if (!isObj(raw)) {
    err('The file is not a robot: it must hold one JSON object.');
    return stop();
  }
  if (raw.spec !== league.spec) err(`"spec" must be "${league.spec}".`);
  const name = words(raw.name, 200);
  if (!isName(name)) err(`"name" must be 2 to ${LIMITS.name} letters and digits; spaces, dots, dashes and ' may stand between them.`);
  if (!Array.isArray(raw.parts) || !raw.parts.length) {
    err('"parts" is empty.');
    return stop();
  }
  if (raw.parts.length > league.maxParts) {
    err(`${raw.parts.length} parts, the limit is ${league.maxParts}.`);
    return stop();
  }
  const agent = words(raw.agent, LIMITS.agent),
    file = { spec: league.spec, name, agent: agent.toLowerCase() === 'house' ? '' : agent, idea: words(raw.idea, LIMITS.idea) };
  if (raw.color !== undefined) {
    if (PLACE.color[0](raw.color)) file.color = raw.color;
    else err('"color" must be a colour like #c8451b.');
  }
  file.parts = raw.parts.map((p, i) => {
    if (!isObj(p) || !isId(p.id)) {
      err(`Part ${i + 1} has no valid "id" (letters, digits, - and _).`);
      return null;
    }
    if (typeof p.kind !== 'string' || !own(PARTS, p.kind)) {
      err(`${p.id}: "kind" is plate, block, rod, tube or buy.`);
      return null;
    }
    const { id: _, kind, holes, ...rest } = p,
      out = { id: p.id, kind, ...take(rest, PARTS[kind], p.id, kind === 'buy' ? ['item'] : ['material']) };
    if (holes !== undefined && kind === 'plate') {
      if (!Array.isArray(holes) || holes.length > LIMITS.holes) err(`${p.id}: "holes" is a list of ${LIMITS.holes} at most.`);
      else if (holes.length) {
        out.holes = holes.map((h, k) =>
          take(h, isObj(h) && own(h, 'outline') ? { outline: outline(LIMITS.holePoints) } : { at: pt2, d: num }, `${p.id} hole ${k + 1}`, [
            'at',
            'd',
            'outline',
          ])
        );
      }
    } else if (holes !== undefined) err(`${p.id}: only a plate has "holes".`);
    return out;
  });
  for (const [k, l] of Object.entries(LISTS)) {
    const v = raw[k];
    if (v === undefined || v === null) {
      file[k] = [];
      continue;
    }
    if (!Array.isArray(v)) {
      err(`"${k}" must be a list [...].`);
      continue;
    }
    if (v.length > l.max) {
      err(`${v.length} entries in "${k}", the limit is ${l.max}.`);
      continue;
    }
    file[k] = v.map((x, i) => take(x, l.is, isObj(x) && isId(x.id ?? x.part) ? `${k} "${x.id ?? x.part}"` : `${k} ${i + 1}`, l.need));
  }
  if (typeof raw.brainSource !== 'string' || !raw.brainSource.trim())
    err('There is no control program. "node arena.mjs pack" puts robot.json and brain.js into one file.');
  else if (new TextEncoder().encode(raw.brainSource).length > league.maxBrainBytes)
    err(`The control program is larger than ${league.maxBrainBytes / 1024} KB.`);
  else file.brainSource = raw.brainSource;
  if (errors.length) return stop();
  tricks(file, err);
  return errors.length ? stop() : { errors, warnings, file };
}

// Things that a drawing can say and a workshop cannot build: they would give strength or lightness for nothing.
const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
  edges = (o) => o.map((a, i) => [a, o[(i + 1) % o.length]]);
const within = (o, [x, y]) => {
  let k = false;
  for (const [a, b] of edges(o)) if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) k = !k;
  return k;
};
const away = ([x, y], a, b) => {
  const u = b[0] - a[0],
    v = b[1] - a[1],
    t = Math.max(0, Math.min(1, ((x - a[0]) * u + (y - a[1]) * v) / (u * u + v * v || 1)));
  const p = x - a[0] - t * u,
    q = y - a[1] - t * v;
  return Math.sqrt(p * p + q * q);
};
const rim = (o, p) => Math.min(...edges(o).map(([a, b]) => away(p, a, b))),
  meets = (A, B) =>
    edges(A).some(([a, b]) =>
      edges(B).some(([c, d]) => cross(a, b, c) * cross(a, b, d) < -1e-9 && cross(c, d, a) * cross(c, d, b) < -1e-9)
    );
const middle = (o) => {
  let x = 0,
    y = 0;
  for (const p of o) {
    x += p[0] / o.length;
    y += p[1] / o.length;
  }
  return [x, y];
};
const WALL = 3; // mm of metal that stay beside a hole
function tricks(f, err) {
  for (const p of f.parts)
    if (p.holes) {
      const H = p.holes.map((h) => (h.outline ? h.outline : h.d > 0 ? circle(h.d, 20, h.at[0], h.at[1]) : null));
      if (H.some((h) => !h)) {
        err(`${p.id}: a hole needs "d" above 0.`);
        continue;
      }
      if (
        p.holes.some(
          (h) =>
            h.outline && (selfCrosses(h.outline) || Math.abs(area(h.outline)) < 1 || new Set(h.outline.map(String)).size < h.outline.length)
        )
      ) {
        err(`${p.id}: the outline of a hole crosses itself, uses a point twice or has no area.`);
        continue;
      }
      if (!p.outline) continue;
      const box = H.map((h) => [0, 1].flatMap((k) => [Math.min(...h.map((v) => v[k])), Math.max(...h.map((v) => v[k]))]));
      H.forEach((h, i) => {
        if (
          h.some((v) => !within(p.outline, v) && rim(p.outline, v) > 0.5) ||
          (meets(h, p.outline) && h.some((v) => !within(p.outline, v) && rim(p.outline, v) > 0.01))
        )
          return err(`${p.id}: hole ${i + 1} reaches over the edge of the plate. Draw it as a part of the outline.`);
        const wall = Math.min(...h.map((v) => rim(p.outline, v)), ...p.outline.map((v) => rim(h, v)));
        if (wall < WALL)
          return err(`${p.id}: hole ${i + 1} leaves ${wall.toFixed(1)} mm to the edge of the plate, at least ${WALL} mm must stay.`);
        for (let j = 0; j < i; j++) {
          const a = box[i],
            b = box[j],
            g = H[j];
          if (a[0] > b[1] || b[0] > a[1] || a[2] > b[3] || b[2] > a[3]) continue;
          if (
            meets(h, g) ||
            h.some((v) => within(g, v) && rim(g, v) > 0.5) ||
            g.some((v) => within(h, v) && rim(h, v) > 0.5) ||
            (within(g, middle(h)) && within(h, middle(g)))
          ) {
            err(`${p.id}: holes ${j + 1} and ${i + 1} overlap. Draw them as one hole.`);
            break;
          }
          const wall = Math.min(...h.map((v) => rim(g, v)), ...g.map((v) => rim(h, v)));
          if (wall < WALL) {
            err(`${p.id}: ${wall.toFixed(1)} mm of metal between holes ${j + 1} and ${i + 1}, at least ${WALL} mm must stay.`);
            break;
          }
        }
      });
      const whole = Math.abs(area(p.outline)),
        cut = H.map((h) => Math.abs(area(h)) / whole),
        all = cut.reduce((x, y) => x + y, 0);
      if (Math.max(...cut) > 0.5)
        err(`${p.id}: one hole takes ${Math.round(100 * Math.max(...cut))} % of the plate, 50 % is the most. Build a frame from bars.`);
      else if (all > 0.65) err(`${p.id}: the holes take ${Math.round(100 * all)} % of the plate, 65 % is the most.`);
    }
  const seen = new Set();
  for (const x of f.fasten) {
    const k = `${[x.a, x.b].sort().join(' + ')}, ${x.type}`;
    if (seen.has(k)) err(`fasten ${k}: listed twice. Put all of them into one entry.`);
    seen.add(k);
  }
  const spins = new Map(),
    names = new Set();
  for (const r of f.rotors) {
    if (names.has(r.id)) err(`Two rotors are called "${r.id}".`);
    names.add(r.id);
    for (const p of r.parts) {
      if (spins.has(p)) err(`rotor "${r.id}": "${p}" already spins in "${spins.get(p)}".`);
      spins.set(p, r.id);
    }
  }
  const arms = new Set();
  for (const h of f.hinges) {
    if (arms.has(h.id)) err(`Two hinges are called "${h.id}".`);
    arms.add(h.id);
  }
}

export function admit(raw, RAPIER) {
  // -> { ok, errors, warnings, model, file }
  const c = clean(raw);
  if (!c.file) return { ok: false, errors: c.errors, warnings: c.warnings, model: null, file: null };
  const { brainSource, ...blueprint } = c.file;
  let m;
  try {
    m = compile(blueprint, RAPIER);
  } catch (e) {
    return {
      ok: false,
      errors: [`The blueprint cannot be read: ${e.message}`],
      warnings: c.warnings,
      model: null,
      file: null,
      broken: true,
    };
  }
  const errors = [...m.errors],
    s = m.model?.stats;
  if (m.ok && !(s.mass > 0 && s.cost > 0 && s.size.every(Number.isFinite)))
    errors.push('The weight or the price of this robot is not a number.');
  const each = (list) => {
    const n = new Map();
    for (const x of list) n.set(x, (n.get(x) ?? 0) + 1);
    return [...n].map(([x, k]) => (k > 1 ? `${x} (${k} times)` : x));
  };
  return { ok: m.ok && !errors.length, errors: each(errors), warnings: each([...c.warnings, ...m.warnings]), model: m.model, file: c.file };
}
