// Turns a blueprint into a machine the arena can weigh, price and simulate, and checks it against the league rules.
import league from '../rules/league.json' with { type: 'json' };
import materials from '../rules/materials.json' with { type: 'json' };
import catalog from '../rules/catalog.json' with { type: 'json' };
import fasteners from '../rules/fasteners.json' with { type: 'json' };
import { sin, cos, atan2, PI, add, sub, mul, dot, cross, len, norm, qrot, qinv, qmul, qaxis, matq, mm, mt, qmat } from './dmath.mjs';
import * as G from './geometry.mjs';

export { league, materials, catalog, fasteners };
const RAD = PI / 180,
  r1 = (v) => Math.round(v * 10) / 10,
  isNum = (v) => typeof v === 'number' && Number.isFinite(v),
  isPt = (v, n) => Array.isArray(v) && v.length === n && v.every(isNum);
const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const toAxis = (a) => (AX[a] ? AX[a] : isPt(a, 3) && len(a) > 0 ? norm(a) : null);

// Specific energy to dent or cut a material, J per mm3. For metals this is the Brinell hardness.
export const specific = (m) => m.u ?? m.hb * 0.00980665;
// What it takes to break a thick chip off an edge (J/mm3). Hardness is measured in the middle of a thick block; at an edge the metal flows away to the free side,
// and a chip many millimetres thick at 100 m/s comes off in slabs along hot shear bands, where hard steel has lost most of its strength. That leaves about 0.4 of the tensile strength,
// and 0.22 J/mm3 at most: inside a glowing band all steels are about equally soft, however hard they were when cold. More than that, and a drum that catches a hardened bar throws 113 kg up like paper.
export const edge = (m) => m.u ?? Math.min(0.22, m.uts * 0.0004);

// What a weapon shaft holds, from the supports that still stand: carried on both sides of the weapon, or hanging over from one.
export function shaftLoad(s, ids) {
  const left = s.seats.filter((x) => ids.includes(x.id));
  if (!left.length) return 1;
  const lo = Math.min(...left.map((x) => x.z)),
    hi = Math.max(...left.map((x) => x.z)),
    both = lo < s.mid && hi > s.mid;
  const side = (f) => left.filter((x) => f(x.z - s.mid)).reduce((n, x) => n + x.hold, 0),
    bend = both ? (4 * s.moment) / Math.max(20, hi - lo) : s.moment / Math.max(20, Math.min(...left.map((x) => Math.abs(x.z - s.mid))));
  return Math.min(
    bend,
    s.shear * (both ? 2 : 1),
    both
      ? 2 *
          Math.min(
            side((z) => z < 0),
            side((z) => z > 0)
          )
      : side(() => true)
  );
}
// How far a pin of diameter d misses a part: beside its outline and past its ends (mm, 0 or less when it goes through).
function pinGap(p, at, axis, d) {
  const u = norm(Math.abs(axis[2]) < 0.9 ? cross(axis, [0, 0, 1]) : cross(axis, [1, 0, 0])),
    w = cross(axis, u);
  let lo = 1e9,
    hi = -1e9;
  const h = G.hull2(
    p.corners.map((c) => {
      const v = sub(c, at),
        z = dot(v, axis);
      lo = Math.min(lo, z);
      hi = Math.max(hi, z);
      return [dot(v, u), dot(v, w)];
    })
  );
  let out = -1e9;
  for (let i = 0; i < h.length; i++) {
    const a = h[i],
      b = h[(i + 1) % h.length],
      l = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
    if (l > 1e-6) out = Math.max(out, ((b[0] - a[0]) * a[1] - (b[1] - a[1]) * a[0]) / l);
  }
  return [out - d / 2 - 2, lo - 2 * d - 2, -hi - 2 * d - 2]; // the pin is four diameters long
}

export function compile(bp, RAPIER) {
  const errors = [],
    warnings = [],
    err = (s) => errors.push(s),
    warn = (s) => warnings.push(s);
  const done = (model) => ({ ok: errors.length === 0, errors, warnings, model });
  if (!bp || typeof bp !== 'object') {
    err('The robot file is not a JSON object.');
    return done(null);
  }
  if (bp.spec !== league.spec) err(`"spec" must be "${league.spec}".`);
  if (typeof bp.name !== 'string' || !bp.name.trim() || bp.name.length > 40) err('"name" is required, up to 40 characters.');
  if (!Array.isArray(bp.parts) || !bp.parts.length) {
    err('"parts" is empty.');
    return done(null);
  }
  if (bp.parts.length > league.maxParts) {
    err(`${bp.parts.length} parts, the limit is ${league.maxParts}.`);
    return done(null);
  }

  // --- parts ---------------------------------------------------------------------------------------------------
  const parts = [],
    byId = {},
    bill = [];
  for (const p of bp.parts) {
    const id = p?.id;
    if (typeof id !== 'string' || !/^[\w-]{1,40}$/.test(id)) {
      err(`A part has no valid "id" (letters, digits, - and _): ${JSON.stringify(p)?.slice(0, 80)}`);
      continue;
    }
    if (byId[id]) {
      err(`Two parts are called "${id}".`);
      continue;
    }
    const at = p.at ?? [0, 0, 0];
    if (!isPt(at, 3) || (p.rot && !isPt(p.rot, 3))) {
      err(`${id}: "at" and "rot" are three numbers.`);
      continue;
    }
    const part = {
      id,
      kind: p.kind,
      at,
      q: G.partRotation(p),
      holes: [],
      color: typeof p.color === 'string' ? p.color : null,
      note: p.note,
    };
    let cost = 0,
      makeup = '';
    if (p.kind === 'buy') {
      const it = catalog[p.item];
      if (!it) {
        err(`${id}: "${p.item}" is not in the catalogue.`);
        continue;
      }
      Object.assign(part, { item: it, itemId: p.item, type: it.type, mass: it.mass, tough: it.tough, esc: p.esc });
      if (it.type === 'ram') {
        part.outline = G.circle(it.dia, 16);
        part.depth = it.closed;
        part.round = it.dia;
        part.ghost = true;
      } else if (it.cyl) {
        part.q = G.partRotation({ ...p, axis: p.axis ?? (it.type === 'wheel' ? 'y' : 'x') });
        part.outline = G.circle(it.cyl[0], 28);
        part.depth = it.cyl[1];
        part.round = it.cyl[0];
      } else {
        part.outline = G.rect(it.box[0], it.box[1]);
        part.depth = it.box[2];
      }
      cost = it.price;
      makeup = it.name;
    } else {
      const mat = materials[p.material];
      if (!mat) {
        err(`${id}: material "${p.material}" is not allowed. Allowed: ${Object.keys(materials).join(', ')}.`);
        continue;
      }
      part.mat = mat;
      part.material = p.material;
      const thin = (t, what) => {
        if (!(t >= league.minThickness && t <= league.maxThickness)) {
          err(`${id}: ${what} ${t} mm, allowed ${league.minThickness} to ${league.maxThickness} mm.`);
          return true;
        }
      };
      if (p.kind === 'plate') {
        if (!Array.isArray(p.outline) || p.outline.length < 3 || p.outline.length > 80 || !p.outline.every((v) => isPt(v, 2))) {
          err(`${id}: "outline" is 3 to 80 points [a, b] in mm.`);
          continue;
        }
        if (thin(p.thickness, 'thickness')) continue;
        if (G.selfCrosses(p.outline) || Math.abs(G.area(p.outline)) < 20) {
          err(`${id}: the outline crosses itself or has no area.`);
          continue;
        }
        part.outline = G.area(p.outline) < 0 ? p.outline.slice().reverse() : p.outline;
        part.depth = p.thickness;
        for (const h of p.holes ?? []) {
          if (isPt(h?.at, 2) && h.d > 0) {
            part.holes.push(G.circle(h.d, 20, h.at[0], h.at[1]));
            (part.round_holes ??= []).push({ at: h.at, d: h.d });
          } else if (Array.isArray(h?.outline) && h.outline.length > 2 && h.outline.every((v) => isPt(v, 2))) part.holes.push(h.outline);
          else err(`${id}: a hole is {"at":[a,b],"d":mm} or {"outline":[...]}.`);
        }
        makeup = `${mat.name}, ${p.thickness} mm plate`;
      } else if (p.kind === 'block') {
        if (!isPt(p.size, 3) || p.size.some((v) => v < 3)) {
          err(`${id}: "size" is [x, y, z] in mm, 3 or more.`);
          continue;
        }
        const [X, Y, Z] = p.size,
          k = Z <= X && Z <= Y ? 2 : X <= Y ? 0 : 1; // described along its thinnest side, so that a thin billet bends and tears like a plate
        part.outline = k === 2 ? G.rect(X, Y) : k === 0 ? G.rect(Y, Z) : G.rect(Z, X);
        part.depth = p.size[k];
        if (k < 2) part.q = qmul(part.q, matq(k === 0 ? [0, 0, 1, 1, 0, 0, 0, 1, 0] : [0, 1, 0, 0, 0, 1, 1, 0, 0]));
        makeup = `${mat.name}, ${p.size.join(' x ')} mm billet`;
      } else if (p.kind === 'rod') {
        if (!(p.d >= 4 && p.d <= 1500) || !(p.length >= 2)) {
          err(`${id}: a rod needs "d" (4 to 1500) and "length" (2 or more).`);
          continue;
        }
        part.outline = G.circle(p.d, 32);
        part.depth = p.length;
        part.round = p.d;
        if (p.bore) {
          if (!(p.bore > 0 && p.bore < p.d - 4)) {
            err(`${id}: the bore leaves no wall.`);
            continue;
          }
          part.holes.push(G.circle(p.bore, 24));
          part.bore = p.bore;
        }
        makeup = `${mat.name}, turned dia ${p.d} x ${p.length} mm`;
      } else if (p.kind === 'tube') {
        if (!(p.length >= 5) || thin(p.wall, 'wall')) {
          if (!(p.length >= 5)) err(`${id}: "length" is missing.`);
          continue;
        }
        const w = p.d ? p.d : p.size?.[0],
          h = p.d ? p.d : p.size?.[1];
        if (!(w > 2 * p.wall && h > 2 * p.wall)) {
          err(`${id}: a tube needs "size":[w,h] or "d", larger than two walls.`);
          continue;
        }
        if (Math.max(w, h) > 4 * Math.min(w, h)) {
          err(`${id}: no mill makes a tube of ${w} x ${h} mm, one side may be 4 times the other. Use plates.`);
          continue;
        }
        if (p.length < 0.5 * Math.max(w, h)) {
          err(`${id}: a tube is at least half as long as it is wide. Cut a ring from a plate with a hole.`);
          continue;
        }
        part.outline = p.d ? G.circle(p.d, 24) : G.rect(w, h);
        part.holes.push(p.d ? G.circle(p.d - 2 * p.wall, 20) : G.rect(w - 2 * p.wall, h - 2 * p.wall));
        part.depth = p.length;
        part.wall = p.wall;
        if (p.d) part.round = p.d;
        makeup = `${mat.name}, tube ${p.d ? `dia ${p.d}` : `${w} x ${h}`} x ${p.wall}, ${p.length} mm`;
      } else {
        err(`${id}: "kind" is plate, block, rod, tube or buy.`);
        continue;
      }
    }
    if (part.depth > 1600 || part.outline.some(([a, b]) => Math.abs(a) > 1600 || Math.abs(b) > 1600)) {
      err(`${id}: the part is larger than the robot may be.`);
      continue;
    }
    part.pieces = G.convexPieces(part.outline);
    if (!part.pieces) {
      err(`${id}: the outline cannot be cut into convex pieces, simplify it.`);
      continue;
    }
    const mp = G.prismMass(part.outline, part.holes, part.depth);
    if (!(mp.vol > 0)) {
      err(`${id}: the holes are larger than the part.`);
      continue;
    }
    if (part.mat) {
      part.mass = mp.vol * part.mat.density;
      const m = part.mat,
        gross = Math.abs(G.area(part.outline)) * part.depth * 1e-9 * m.density,
        edge = (G.perimeter(part.outline) + part.holes.reduce((s, h) => s + G.perimeter(h), 0)) / 1000;
      const skin = (edge * part.depth) / 1000 + 2 * Math.abs(G.area(part.outline)) * 1e-6;
      // blank with waste + cutting or machining + shop set-up
      cost =
        p.kind === 'plate'
          ? gross * 1.25 * m.price + edge * part.depth * 1.6 * m.work + m.setup + 20
          : p.kind === 'block'
            ? gross * 1.3 * m.price + skin * 1400 * m.work + m.setup + 90
            : p.kind === 'rod'
              ? gross * 1.3 * m.price + skin * 700 * m.work + m.setup + 50
              : part.mass * 1.2 * m.price + 16;
    }
    const dens = part.mass / mp.vol;
    part.com = mp.com;
    part.inertia = mp.inertia.map((v) => v * dens);
    part.cost = cost;
    part.makeup = makeup;
    part.index = parts.length;
    parts.push(part);
    byId[id] = part;
    bill.push({ id, what: makeup, mass: part.mass, cost });
  }
  if (errors.length) return done(null);
  const need = (id, where) => {
    const p = byId[id];
    if (!p) err(`${where}: there is no part "${id}".`);
    return p;
  };

  // --- distances between parts, measured by the physics engine -----------------------------------------------------
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 }),
    scale = 0.001;
  for (const p of parts) {
    p.cols = p.pieces.map((poly) => {
      const pts = [];
      for (const z of [-p.depth / 2, p.depth / 2]) for (const [x, y] of poly) pts.push(x * scale, y * scale, z * scale);
      const d = RAPIER.ColliderDesc.convexHull(new Float32Array(pts));
      return d && world.createCollider(d.setTranslation(...mul(p.at, scale)).setRotation({ x: p.q[0], y: p.q[1], z: p.q[2], w: p.q[3] }));
    });
    if (p.cols.some((c) => !c)) err(`${p.id}: a piece of the outline is too thin to simulate.`);
    p.corners = G.outlineCorners(p);
    p.min = [0, 1, 2].map((k) => p.corners.reduce((m, c) => Math.min(m, c[k]), 1e9));
    p.max = [0, 1, 2].map((k) => p.corners.reduce((m, c) => Math.max(m, c[k]), -1e9));
  }
  if (errors.length) {
    world.free();
    return done(null);
  }
  const gap = (a, b, reach = 60) => {
    // mm, negative when the parts are inside each other
    for (let k = 0; k < 3; k++) if (a.min[k] - reach > b.max[k] || b.min[k] - reach > a.max[k]) return 1e9;
    let best = 1e9;
    for (const c of a.cols)
      for (const d of b.cols) {
        const s = c.contactCollider(d, reach * scale);
        if (s && s.distance / scale < best) best = s.distance / scale;
      }
    return best;
  };

  const solids = (p, at = p.at, q = p.q) => p.pieces.map((poly) => G.solidOf(poly, p.depth, at, (v) => qrot(q, v)));
  const meets = (a, b, by) => [0, 1, 2].every((k) => a.max[k] - b.min[k] > by && b.max[k] - a.min[k] > by);
  const full = (p) => p.shared > league.overlapShare * Math.abs(G.area(p.outline)) * p.depth;
  const inside = (a, b, limit) => {
    for (const x of a)
      for (const y of b) {
        const d = G.depthOf(x, y, limit);
        if (d > limit) return d;
      }
    return 0;
  };

  // --- fasteners ---------------------------------------------------------------------------------------------------
  const links = [];
  let fastenCost = 0;
  const taken = new Set();
  for (const f of bp.fasten ?? []) {
    const a = need(f.a, 'fasten'),
      b = need(f.b, 'fasten');
    if (!a || !b) continue;
    const label = `${f.a} + ${f.b}`;
    if (a === b) {
      err(`fasten ${label}: a part cannot be fastened to itself.`);
      continue;
    }
    if (a.type === 'wheel' || b.type === 'wheel') {
      err(`fasten ${label}: wheels are mounted in "wheels", not fastened.`);
      continue;
    }
    if (a.type === 'ram' || b.type === 'ram') {
      err(`fasten ${label}: actuators are mounted in "rams", not fastened.`);
      continue;
    }
    const g = gap(a, b);
    if (g > league.contactTolerance) {
      err(`fasten ${label}: the parts do not touch, the gap is ${g > 1e8 ? 'more than 60' : r1(g)} mm.`);
      continue;
    }
    const over = [0, 1, 2].map((k) => Math.max(0, Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]) + 2)).sort((x, y) => y - x),
      room = 2 * (over[0] + over[1]);
    const link = {
      type: f.type,
      a: a.id,
      b: b.id,
      at: [0, 1, 2].map((k) => (Math.max(a.min[k], b.min[k]) + Math.min(a.max[k], b.max[k])) / 2),
    };
    if (f.type === 'bolts') {
      const s = fasteners.bolts[f.size],
        gr = fasteners.grades[f.grade ?? '12.9'],
        n = f.count;
      if (!s || !gr || !Number.isInteger(n) || n < 1) {
        err(
          `fasten ${label}: bolts need "size" (${Object.keys(fasteners.bolts).join(', ')}), "grade" (8.8, 10.9, 12.9) and a whole "count".`
        );
        continue;
      }
      const fit = Math.max(1, Math.floor(room / (3 * s.d)));
      if (n > fit) {
        err(`fasten ${label}: ${n} x ${f.size} do not fit, the joint has room for ${fit}.`);
        continue;
      }
      const shear = 0.6 * gr.uts * s.area,
        bear = (p) => (p.mat ? 1.5 * p.mat.uts * s.d * Math.min(p.kind === 'tube' ? p.wall : p.depth, 2.5 * s.d) : 1e9);
      const per = Math.min(shear, bear(a), bear(b));
      link.weak = per === shear ? 'bolts shear' : `holes tear in ${bear(a) < bear(b) ? a.id : b.id}`;
      link.capacity = per * n * (f.damped ? 0.6 : 1);
      link.damped = !!f.damped;
      link.text = `${n} x ${f.size} ${f.grade ?? '12.9'}${f.damped ? ' on rubber' : ''}`;
      fastenCost += n * (s.price * gr.price + (f.damped ? 4 : 0));
    } else if (f.type === 'weld') {
      if (!a.mat || !b.mat) {
        err(`fasten ${label}: bought parts cannot be welded, bolt them.`);
        continue;
      }
      if (!a.mat.weld || a.mat.weld !== b.mat.weld) {
        err(`fasten ${label}: ${a.mat.name} cannot be welded to ${b.mat.name}.`);
        continue;
      }
      const thin = Math.min(a.wall ?? a.depth, b.wall ?? b.depth);
      if (!(f.leg >= 2 && f.leg <= Math.max(3, thin)) || !(f.length > 0)) {
        err(`fasten ${label}: a weld needs "leg" (2 mm up to the thinner part, ${thin} mm) and "length" in mm.`);
        continue;
      }
      if (f.length > room) {
        err(`fasten ${label}: ${f.length} mm of weld, the joint has room for ${Math.round(room)} mm.`);
        continue;
      }
      link.capacity = 0.707 * f.leg * f.length * Math.min(a.mat.weldStrength, b.mat.weldStrength);
      link.weak = 'weld tears';
      link.text = `${f.leg} mm weld, ${f.length} mm long`;
      fastenCost += (f.length / 1000) * fasteners.weldPricePerMetre * (a.mat.weld === 'ti' ? 2 : 1) * Math.max(1, f.leg / 5);
    } else {
      err(`fasten ${label}: "type" is bolts or weld.`);
      continue;
    }
    links.push(link);
    taken.add([a.index, b.index].sort((x, y) => x - y).join());
  }

  // --- groups of parts that move together ----------------------------------------------------------------------------
  const root = parts.map((_, i) => i),
    find = (i) => {
      while (root[i] !== i) i = root[i];
      return i;
    },
    join = (a, b) => {
      root[find(b)] = find(a);
    };
  for (const l of links) join(byId[l.a].index, byId[l.b].index);
  const same = (a, b) => find(a.index) === find(b.index);

  const gearing = (ratio, item, where) => {
    if (!(ratio >= 0.25 && ratio <= 150)) {
      err(`${where}: "ratio" is motor turns per output turn, 0.25 to 150.`);
      return null;
    }
    const r = ratio < 1 ? 1 / ratio : ratio,
      stages = r <= 1.01 ? 0 : r <= 5 ? 1 : r <= 25 ? 2 : r <= 125 ? 3 : 4,
      kw = item.peak / 1000;
    return { ratio, eff: 1 - 0.04 * stages, mass: stages * (0.25 + 0.06 * kw), cost: stages * (45 + 9 * kw) };
  };
  let gearCost = 0;
  const drives = {}; // motor id -> drive
  const useMotor = (id, ratio, where) => {
    const m = need(id, where);
    if (!m) return null;
    if (m.type !== 'motor') {
      err(`${where}: "${id}" is not a motor.`);
      return null;
    }
    const e = m.esc && byId[m.esc];
    if (!e || e.type !== 'esc') {
      err(`${where}: motor "${id}" needs "esc", the id of its motor controller.`);
      return null;
    }
    if (drives[id]) {
      if (drives[id].where !== 'wheels' || where !== 'wheels' || drives[id].ratio !== ratio) {
        err(`${where}: motor "${id}" already drives something else.`);
        return null;
      }
      return drives[id];
    }
    const g = gearing(ratio, m.item, where);
    if (!g) return null;
    if (Object.values(drives).some((d) => d.esc === m.esc)) {
      err(`${where}: motor controller "${m.esc}" already runs another motor.`);
      return null;
    }
    if (e.item.peak < m.item.peak * 0.6)
      warn(`${id}: its controller gives ${e.item.peak / 1000} kW, the motor could take ${m.item.peak / 1000} kW.`);
    m.gearMass = g.mass;
    gearCost += g.cost;
    bill.push({ id: `${id} gearing`, what: `${ratio}:1 reduction`, mass: g.mass, cost: g.cost });
    const w0 = (m.item.rpm * PI) / 30,
      peak = Math.min(m.item.peak, e.item.peak);
    return (drives[id] = {
      motor: id,
      esc: m.esc,
      where,
      ...g,
      w0,
      stall: (4 * m.item.peak) / w0,
      peak,
      cont: m.item.cont,
      inertia: m.item.inertia,
    });
  };

  // --- wheels --------------------------------------------------------------------------------------------------------
  const wheels = [];
  for (const w of bp.wheels ?? []) {
    const p = need(w.part, 'wheels'),
      on = need(w.on, 'wheels');
    if (!p || !on) continue;
    if (p.type !== 'wheel') {
      err(`wheels: "${w.part}" is not a wheel.`);
      continue;
    }
    if (wheels.some((x) => x.part === p.id)) {
      err(`wheels: "${p.id}" is mounted twice.`);
      continue;
    }
    const g = gap(p, on);
    if (g > 60) {
      err(`wheels: "${p.id}" is ${g > 1e8 ? 'more than 60' : r1(g)} mm from "${on.id}", the axle reaches 60 mm.`);
      continue;
    }
    let axis = qrot(p.q, [0, 0, 1]);
    if (axis[1] < -1e-6 || (Math.abs(axis[1]) < 1e-6 && axis[0] < 0)) axis = mul(axis, -1);
    if (Math.abs(axis[2]) > 0.3) warn(`${p.id}: the axle is not level.`);
    let drive = null;
    if (w.motor) {
      drive = useMotor(w.motor, w.ratio ?? 1, 'wheels');
      if (drive && !same(byId[w.motor], on)) err(`wheels: motor "${w.motor}" is not fixed to the same frame as "${on.id}".`);
    }
    join(on.index, p.index);
    wheels.push({
      part: p.id,
      on: on.id,
      motor: drive ? w.motor : null,
      axis,
      radius: p.item.cyl[0] / 2000,
      mu: p.item.mu,
      axle: p.item.axle * 1000,
    });
  }

  // --- rotors: spinning weapons -----------------------------------------------------------------------------------------
  const rotors = [];
  if ((bp.rotors ?? []).length > league.maxRotors) err(`${bp.rotors.length} rotors, the limit is ${league.maxRotors}.`);
  for (const r of bp.rotors ?? []) {
    const where = `rotor "${r.id}"`,
      axis = toAxis(r.axis);
    if (typeof r.id !== 'string' || !axis || !isPt(r.at, 3) || !Array.isArray(r.parts) || !r.parts.length) {
      err(`${where}: needs "id", "parts", "at", "axis", "on", "shaft", "motor", "ratio".`);
      continue;
    }
    const ps = r.parts.map((id) => need(id, where)),
      on = (Array.isArray(r.on) ? r.on : [r.on]).map((id) => need(id, where));
    if (ps.some((p) => !p) || on.some((p) => !p)) continue;
    if (ps.some((p) => !p.mat)) {
      err(`${where}: only made parts can spin.`);
      continue;
    }
    if (ps.some((p) => !same(p, ps[0]))) {
      err(`${where}: its parts are not all fastened to each other.`);
      continue;
    }
    if (parts.some((p) => same(p, ps[0]) && !ps.includes(p))) {
      err(`${where}: "${parts.find((p) => same(p, ps[0]) && !ps.includes(p)).id}" is fastened to a spinning part but is not listed in it.`);
      continue;
    }
    if (on.some((p) => !same(p, on[0]))) {
      err(`${where}: its supports are not part of one frame.`);
      continue;
    }
    const sm = materials[r.shaft?.material],
      d = r.shaft?.d;
    if (!sm || sm.u || !(d >= 8 && d <= 120)) {
      err(`${where}: "shaft" needs a metal "material" and "d" from 8 to 120 mm.`);
      continue;
    }
    // profile around the axis
    let rmax = 0,
      zmin = 1e9,
      zmax = -1e9,
      mass = 0,
      J = 0;
    const prof = [],
      first = [0, 0, 0];
    const ref = Math.abs(axis[2]) < 0.9 ? norm(cross(axis, [0, 0, 1])) : norm(cross([0, 1, 0], axis)),
      ref2 = cross(axis, ref);
    for (const p of ps) {
      for (const c of p.corners) {
        const v = sub(c, r.at),
          z = dot(v, axis),
          rad = len(sub(v, mul(axis, z)));
        prof.push([rad, z]);
        rmax = Math.max(rmax, rad);
        zmin = Math.min(zmin, z);
        zmax = Math.max(zmax, z);
      }
      const c = sub(add(p.at, qrot(p.q, mul(p.com, 1000))), r.at),
        off = mul(sub(c, mul(axis, dot(c, axis))), 0.001);
      mass += p.mass;
      for (let k = 0; k < 3; k++) first[k] += off[k] * p.mass;
      const a = qinv(p.q, axis),
        I = p.inertia;
      J +=
        a[0] * (I[0] * a[0] + I[1] * a[1] + I[2] * a[2]) +
        a[1] * (I[3] * a[0] + I[4] * a[1] + I[5] * a[2]) +
        a[2] * (I[6] * a[0] + I[7] * a[1] + I[8] * a[2]) +
        p.mass * dot(off, off);
    }
    // teeth: runs of angle where the rim comes close to the full radius
    const N = 720,
      rim = new Array(N).fill(0),
      who = new Array(N).fill(null);
    for (const p of ps)
      for (const z of [-p.depth / 2, 0, p.depth / 2])
        for (let i = 0; i < p.outline.length; i++) {
          const A = p.outline[i],
            B = p.outline[(i + 1) % p.outline.length],
            L = Math.sqrt((A[0] - B[0]) ** 2 + (A[1] - B[1]) ** 2),
            n = Math.max(1, Math.ceil(L / 2));
          for (let k = 0; k <= n; k++) {
            const v = sub(add(p.at, qrot(p.q, [A[0] + ((B[0] - A[0]) * k) / n, A[1] + ((B[1] - A[1]) * k) / n, z])), r.at),
              x = dot(v, ref),
              y = dot(v, ref2),
              rad = Math.sqrt(x * x + y * y);
            const j = Math.floor((atan2(y, x) / (2 * PI) + 1) * N) % N;
            if (rad > rim[j]) {
              rim[j] = rad;
              who[j] = p;
            }
          }
        }
    for (let pass = 0; pass < 3; pass++)
      for (let i = 0; i < N; i++)
        if (!rim[i]) {
          rim[i] = rim[(i + N - 1) % N];
          who[i] = who[(i + N - 1) % N];
        }
    const lim = rmax * 0.97,
      high = rim.map((v) => v >= lim),
      teeth = [];
    if (!high.every(Boolean)) {
      const s = high.findIndex((v, i) => v && !high[(i + N - 1) % N]);
      for (let i = s; i < s + N;) {
        if (!high[i % N]) {
          i++;
          continue;
        }
        let j = i,
          top = i;
        while (high[j % N] && j < s + N) {
          if (rim[j % N] > rim[top % N]) top = j;
          j++;
        }
        teeth.push({ angle: (2 * PI * ((top % N) + 0.5)) / N, part: who[top % N]?.id });
        i = j;
      }
    }
    const low = Math.min(...rim),
      toothPart = byId[teeth[0]?.part] ?? ps[0];
    let tz0 = 1e9,
      tz1 = -1e9;
    for (const p of ps)
      for (const c of p.corners) {
        const v = sub(c, r.at),
          z = dot(v, axis),
          rad = len(sub(v, mul(axis, z)));
        if (rad > rmax * 0.93) {
          tz0 = Math.min(tz0, z);
          tz1 = Math.max(tz1, z);
        }
      }
    const drive = r.motor ? useMotor(r.motor, r.ratio ?? 1, where) : null;
    if (!drive) {
      if (!r.motor) err(`${where}: "motor" is missing.`);
      continue;
    }
    if (!same(byId[r.motor], on[0])) err(`${where}: motor "${r.motor}" is not fixed to the frame that carries it.`);
    // supports must sit on the axis
    const seats = [];
    for (const p of on) {
      let lo = 1e9,
        hi = -1e9;
      const boxes = p.corners.map((c) => {
          const v = sub(c, r.at),
            z = dot(v, axis);
          lo = Math.min(lo, z);
          hi = Math.max(hi, z);
          return [dot(v, ref), dot(v, ref2)];
        }),
        h = G.hull2(boxes);
      const inside = h.every((q, i) => {
        const n = h[(i + 1) % h.length];
        return (n[0] - q[0]) * (0 - q[1]) - (n[1] - q[1]) * (0 - q[0]) >= -d;
      });
      if (!inside) err(`${where}: its axis does not pass through the support "${p.id}".`);
      seats.push({
        id: p.id,
        z: (lo + hi) / 2,
        hold: p.mat ? 1.5 * p.mat.uts * d * Math.min(hi - lo, p.wall ? 2 * p.wall : 1e9, 2.5 * d) : 1e9,
      });
    }
    const mid = (tz0 + tz1) / 2,
      zs = seats.map((x) => x.z),
      cantilever = !(Math.min(...zs) < mid && Math.max(...zs) > mid),
      span = cantilever ? Math.max(...zs.map((z) => Math.abs(z - mid))) : Math.max(...zs) - Math.min(...zs),
      shaft = {
        d,
        span,
        cantilever,
        mid,
        seats,
        moment: (PI * d * d * d * sm.yield * 1.6) / 32,
        shear: ((PI * d * d) / 4) * 0.577 * sm.yield,
      };
    if (zmin > 100 || zmax < -100)
      err(`${where}: "at" is ${Math.round(Math.max(zmin, -zmax))} mm beside the spinning parts. Put it between them, on the axis.`);
    if (span > 700) err(`${where}: the shaft is ${Math.round(span)} mm between supports, the limit is 700.`);
    const shaftMass = ((PI * d * d) / 4) * (span + 60) * 1e-9 * sm.density,
      shaftCost = shaftMass * 1.3 * sm.price + sm.setup + 40 + d * 3.2;
    on[0].gearMass = (on[0].gearMass ?? 0) + shaftMass;
    gearCost += shaftCost;
    bill.push({ id: `${r.id} shaft`, what: `${sm.name}, dia ${d}, with bearings`, mass: shaftMass, cost: shaftCost });
    const off = len(first) / mass,
      w = drive.w0 / drive.ratio,
      tip = (w * rmax) / 1000,
      shake = mass * off * w * w;
    if (tip > league.maxTipSpeed)
      err(
        `${where}: tip speed ${r1(tip)} m/s at full speed, the limit is ${league.maxTipSpeed}. Raise the ratio to ${r1((drive.ratio * tip) / league.maxTipSpeed + 0.1)}.`
      );
    if (shake > 15000)
      err(`${where}: out of balance by ${(off * 1000).toFixed(2)} mm, it would shake with ${Math.round(shake / 1000)} kN.`);
    else if (shake > 1500) warn(`${where}: out of balance by ${(off * 1000).toFixed(2)} mm, it shakes with ${r1(shake / 1000)} kN.`);
    if (!teeth.length) warn(`${where}: a smooth rim has nothing to bite with.`);
    rotors.push({
      id: r.id,
      parts: ps.map((p) => p.id),
      on: on.map((p) => p.id),
      at: r.at,
      axis,
      ref,
      ref2,
      drive: r.motor,
      J: J + drive.inertia * drive.ratio * drive.ratio,
      bladeJ: J,
      mass,
      rmax: rmax / 1000,
      width: Math.max(2, tz1 - tz0),
      teeth,
      toothHeight: Math.max(1, rmax - low),
      toothPart: toothPart.id,
      profile: G.hull2(
        prof.concat([
          [0, zmin],
          [0, zmax],
        ])
      ),
      top: w,
      tip,
      shaft: {
        ...shaft,
        load: shaftLoad(
          shaft,
          on.map((p) => p.id)
        ),
      },
    });
    for (const p of ps) p.rotor = r.id;
  }

  // --- hinges and rams --------------------------------------------------------------------------------------------------
  const hinges = [];
  if ((bp.hinges ?? []).length > league.maxHinges) err(`${bp.hinges.length} hinges, the limit is ${league.maxHinges}.`);
  for (const h of bp.hinges ?? []) {
    const where = `hinge "${h.id}"`,
      axis = toAxis(h.axis),
      a = need(h.a, where),
      b = need(h.b, where);
    if (!a || !b) continue;
    if (
      typeof h.id !== 'string' ||
      !axis ||
      !isPt(h.at, 3) ||
      !isPt(h.range, 2) ||
      !(h.range[0] <= 0 && h.range[1] >= 0 && h.range[1] - h.range[0] <= 360)
    ) {
      err(`${where}: needs "id", "a", "b", "at", "axis" and "range":[min, max] degrees around the drawn position (min <= 0 <= max).`);
      continue;
    }
    if (same(a, b)) {
      err(`${where}: "${a.id}" and "${b.id}" are also fixed to each other, it cannot turn.`);
      continue;
    }
    if (a.rotor || b.rotor) {
      err(`${where}: a spinning part cannot carry a hinge.`);
      continue;
    }
    const pm = materials[h.pin?.material],
      d = h.pin?.d;
    if (!pm || pm.u || !(d >= 5 && d <= 80)) {
      err(`${where}: "pin" needs a metal "material" and "d" from 5 to 80 mm.`);
      continue;
    }
    const off = [a, b].map((p) => [p, Math.max(...pinGap(p, h.at, axis, d))]).find(([, g]) => g > 0);
    if (off) {
      err(`${where}: the pin misses "${off[0].id}" by ${Math.round(off[1])} mm. It has to go through both parts.`);
      continue;
    }
    const drive = h.motor ? useMotor(h.motor, h.ratio ?? 1, where) : null;
    if (h.motor && !drive) continue;
    const cost = 25 + d * 2 + pm.setup * 0.5,
      pinMass = PI * d * d * d * 1e-9 * pm.density;
    gearCost += cost;
    a.gearMass = (a.gearMass ?? 0) + pinMass;
    bill.push({ id: `${h.id} pin`, what: `${pm.name}, dia ${d}, length ${4 * d}`, mass: pinMass, cost });
    hinges.push({
      id: h.id,
      a: a.id,
      b: b.id,
      at: h.at,
      axis,
      range: [h.range[0] * RAD, h.range[1] * RAD],
      round: h.range[1] - h.range[0] === 360,
      drive: drive ? h.motor : null,
      capacity: (2 * 0.6 * pm.uts * PI * d * d) / 4,
    });
  }
  const rams = [];
  for (const r of bp.rams ?? []) {
    const where = `ram "${r.part}"`,
      p = need(r.part, where),
      a = need(r.a?.part, where),
      b = need(r.b?.part, where);
    if (!p || !a || !b) continue;
    if (p.type !== 'ram' || !isPt(r.a.at, 3) || !isPt(r.b.at, 3)) {
      err(`${where}: needs a ram part and two mounts {"part", "at"}.`);
      continue;
    }
    if (rams.some((x) => x.part === p.id)) {
      err(`${where}: mounted twice.`);
      continue;
    }
    const h = hinges.find((x) => (same(byId[x.a], a) && same(byId[x.b], b)) || (same(byId[x.a], b) && same(byId[x.b], a)));
    if (!h) {
      err(`${where}: no hinge joins the two parts it pushes apart.`);
      continue;
    }
    const tank = p.item.gas ? need(r.tank, where) : null;
    if (p.item.gas && tank?.type !== 'tank') {
      err(`${where}: a pneumatic cylinder needs "tank".`);
      continue;
    }
    const away = (m, q) => q.corners && [0, 1, 2].every((k) => m[k] > q.min[k] - 60 && m[k] < q.max[k] + 60);
    if (!away(r.a.at, a) || !away(r.b.at, b)) {
      err(`${where}: a mount is more than 60 mm away from the part it is bolted to.`);
      continue;
    }
    const flip = !same(byId[h.a], a),
      A = flip ? r.b.at : r.a.at,
      B = flip ? r.a.at : r.b.at,
      lo = p.item.closed,
      hi = lo + p.item.stroke;
    const length = (ang) => len(sub(add(h.at, qrot(qaxis(h.axis, ang), sub(B, h.at))), A)),
      L0 = length(0);
    if (L0 < lo - 1 || L0 > hi + 1) {
      err(`${where}: its mounts are ${r1(L0)} mm apart, it works from ${lo} to ${hi} mm.`);
      continue;
    }
    const reach = (dir) => {
      const end = dir > 0 ? h.range[1] : h.range[0];
      let x = 0;
      for (let i = 1; i <= 400; i++) {
        const y = (end * i) / 400,
          L = length(y);
        if (L < lo - 1 || L > hi + 1) break;
        x = y;
      }
      return x;
    };
    h.range = [reach(-1), reach(1)];
    for (const x of hinges)
      if (x !== h) {
        const turned =
            same(byId[x.a], byId[h.a]) && same(byId[x.b], byId[h.b])
              ? 1
              : same(byId[x.a], byId[h.b]) && same(byId[x.b], byId[h.a])
                ? -1
                : 0,
          way = turned * Math.sign(dot(x.axis, h.axis));
        if (way) x.range = way > 0 ? [...h.range] : [-h.range[1], -h.range[0]];
      } // two pins of one joint stop together
    p.at = mul(add(A, B), 0.5);
    const ax = norm(sub(B, A)),
      s1 = norm(Math.abs(ax[2]) < 0.9 ? cross(ax, [0, 0, 1]) : cross(ax, [1, 0, 0])),
      s2 = cross(ax, s1);
    p.q = matq([s1[0], s2[0], ax[0], s1[1], s2[1], ax[1], s1[2], s2[2], ax[2]]);
    p.depth = L0;
    p.corners = G.outlineCorners(p);
    p.min = [0, 1, 2].map((k) => Math.min(...p.corners.map((c) => c[k])));
    p.max = [0, 1, 2].map((k) => Math.max(...p.corners.map((c) => c[k])));
    join((flip ? b : a).index, p.index);
    rams.push({
      part: p.id,
      hinge: h.id,
      a: (flip ? b : a).id,
      b: (flip ? a : b).id,
      A,
      B,
      lo,
      hi,
      tank: tank?.id ?? null,
      force: p.item.force,
      speed: p.item.speed,
      power: p.item.power ?? 0,
      area: p.item.force / 7e6,
    });
  }
  for (const p of parts) if (p.type === 'ram' && !rams.some((r) => r.part === p.id)) err(`${p.id}: the actuator is not mounted in "rams".`);
  for (const p of parts)
    if (p.type === 'wheel' && !wheels.some((w) => w.part === p.id)) err(`${p.id}: the wheel is not mounted in "wheels".`);

  // --- everything must hang together ---------------------------------------------------------------------------------------
  const whole = root.slice(),
    find2 = (i) => {
      while (whole[i] !== i) i = whole[i];
      return i;
    };
  for (const r of rotors) whole[find2(byId[r.parts[0]].index)] = find2(byId[r.on[0]].index);
  for (const h of hinges) whole[find2(byId[h.b].index)] = find2(byId[h.a].index);
  const pcs = parts.filter((p) => p.type === 'computer'),
    bats = parts.filter((p) => p.type === 'battery');
  if (!pcs.length) err('The robot needs a "computer".');
  if (!bats.length) err('The robot needs a battery.');
  if (pcs.length) for (const p of parts) if (find2(p.index) !== find2(pcs[0].index)) err(`${p.id}: not fastened to the rest of the robot.`);
  if (!wheels.some((w) => w.motor) && !hinges.length) err('The robot has no driven wheels and no driven legs, it cannot move.');

  // --- overlaps, at rest and through every movement ----------------------------------------------------------------------------
  const solid = parts.filter((p) => !p.ghost);
  let clashes = 0;
  for (let i = 0; i < solid.length; i++)
    for (let j = i + 1; j < solid.length && clashes < 12; j++) {
      // twelve are enough to say
      const a = solid[i],
        b = solid[j];
      if (!meets(a, b, 0.2)) continue;
      a.body ??= solids(a);
      b.body ??= solids(b);
      const g = Math.max(-gap(a, b, 0.5), inside(a.body, b.body, league.overlapTolerance));
      if (g > league.overlapTolerance) {
        if (clashes++ < 12) err(`${a.id} and ${b.id} are inside each other by ${r1(g)} mm.`);
        continue;
      }
      if (full(a) && full(b)) continue;
      let v = 0;
      for (const x of a.body) for (const y of b.body) if (G.depthOf(x, y, 0.2) > 0.2) v += G.sharedVolume(x, y);
      a.shared = (a.shared ?? 0) + v;
      b.shared = (b.shared ?? 0) + v; // thin sheets inside the tolerance add up
    }
  for (const p of solid)
    if (full(p) && clashes++ < 12)
      err(
        `${p.id}: ${Math.round((100 * p.shared) / Math.abs(G.area(p.outline)) / p.depth)} % of its place, or more, is taken by other parts.`
      );
  for (let i = 0; i < rams.length; i++)
    for (let j = 0; j < i; j++) {
      const a = byId[rams[j].part],
        b = byId[rams[i].part],
        g = meets(a, b, league.overlapTolerance) ? inside(solids(a), solids(b), league.overlapTolerance) : 0;
      if (g && clashes++ < 12) err(`${a.id} and ${b.id} are inside each other by ${r1(g)} mm.`);
    }
  const swing = (moving, rest, at, axis, angles, what) => {
    const hit = new Set();
    for (const ang of angles) {
      const q = qaxis(axis, ang);
      for (const p of moving) {
        const np = mul(add(at, qrot(q, sub(p.at, at))), scale),
          nq = qmul(q, p.q);
        const here = solids(p, mul(np, 1 / scale), nq);
        for (const c of p.cols) {
          c.setTranslation({ x: np[0], y: np[1], z: np[2] });
          c.setRotation({ x: nq[0], y: nq[1], z: nq[2], w: nq[3] });
        }
        for (const o of rest) {
          if (hit.has(p.id + o.id)) continue;
          for (const c of p.cols)
            for (const d of o.cols) {
              const s = c.contactCollider(d, 0);
              if (!s) continue;
              const deep = Math.max(
                -s.distance / scale,
                -s.distance / scale > league.overlapTolerance + 1
                  ? 0
                  : G.depthOf(here[p.cols.indexOf(c)], (o.body ??= solids(o))[o.cols.indexOf(d)], league.overlapTolerance + 1)
              );
              if (deep > league.overlapTolerance + 1) {
                if (!hit.has(p.id + o.id) && clashes++ < 12)
                  err(`${what}: "${p.id}" hits "${o.id}" when it moves (${r1(ang / RAD)} degrees, ${r1(deep)} mm).`);
                hit.add(p.id + o.id);
              }
            }
        }
      }
    }
    for (const p of moving)
      for (const c of p.cols) {
        c.setTranslation({ x: p.at[0] * scale, y: p.at[1] * scale, z: p.at[2] * scale });
        c.setRotation({ x: p.q[0], y: p.q[1], z: p.q[2], w: p.q[3] });
      }
  };
  if (!errors.length) {
    for (const r of rotors)
      swing(
        r.parts.map((id) => byId[id]),
        solid.filter((p) => p.rotor !== r.id),
        r.at,
        r.axis,
        Array.from({ length: 24 }, (_, i) => (2 * PI * i) / 24),
        `rotor "${r.id}"`
      );
    for (const h of hinges) {
      const from = (id) => find(byId[id].index),
        group = (p) => {
          const r = p.rotor && rotors.find((x) => x.id === p.rotor);
          return r ? from(r.on[0]) : find(p.index);
        }; // what a rotor turns on carries it
      const beyond = new Set([from(h.b)]);
      for (let more = true; more;) {
        more = false;
        for (const k of hinges)
          if (k !== h)
            for (const [x, y] of [
              [k.a, k.b],
              [k.b, k.a],
            ])
              if (beyond.has(from(x)) && !beyond.has(from(y)) && from(y) !== from(h.a)) {
                beyond.add(from(y));
                more = true;
              }
      } // side b, and everything further out on it: that turns along and has angles of its own, so it is not tested here
      const moving = solid.filter((p) => group(p) === from(h.b)),
        others = solid.filter((p) => !beyond.has(group(p)) && !hinges.some((k) => k !== h && from(k.b) === group(p)));
      swing(
        moving,
        others,
        h.at,
        h.axis,
        [0.25, 0.5, 0.75, 1].flatMap((k) => [h.range[0] * k, h.range[1] * k]),
        `hinge "${h.id}"`
      );
    }
  }
  world.free();
  for (const p of parts) {
    delete p.cols;
    delete p.body;
    delete p.shared;
  }

  // --- weight, size, and what each part is worth (the judges weigh damage by it; there is no budget) --------------------------------------------------------------------------------------------------------
  const labour = links.length * 18 + Object.keys(drives).length * 90 + 250;
  const mass = parts.reduce((s, p) => s + p.mass + (p.gearMass ?? 0), 0),
    cost = parts.reduce((s, p) => s + p.cost, 0) + fastenCost + gearCost + labour;
  bill.push(
    { id: 'fasteners', what: `${links.length} joints, bolts and welds`, mass: 0, cost: fastenCost },
    { id: 'assembly', what: 'Drilling, wiring and assembly', mass: 0, cost: labour }
  );
  const min = [0, 1, 2].map((k) => Math.min(...parts.map((p) => p.min[k]))),
    max = [0, 1, 2].map((k) => Math.max(...parts.map((p) => p.max[k]))),
    size = sub(max, min);
  if (mass > league.maxMass) err(`The robot weighs ${r1(mass)} kg, the limit is ${league.maxMass} kg.`);
  size.forEach((v, k) => {
    if (v > league.maxSize[k]) err(`The robot is ${Math.round(v)} mm along ${'xyz'[k]}, the limit is ${league.maxSize[k]} mm.`);
  });
  const com = [0, 0, 0];
  for (const p of parts) {
    const c = add(p.at, qrot(p.q, mul(p.com, 1000))),
      m = p.mass + (p.gearMass ?? 0);
    for (let k = 0; k < 3; k++) com[k] += (c[k] * m) / mass;
  }
  const top = Math.max(0, ...wheels.filter((w) => w.motor).map((w) => (drives[w.motor].w0 / drives[w.motor].ratio) * w.radius));
  const low = wheels.length
    ? Math.min(...parts.filter((p) => p.type !== 'wheel' && !p.ghost).map((p) => p.min[2])) -
      Math.min(...wheels.map((w) => byId[w.part].min[2]))
    : 0;
  if (wheels.length && low < 0)
    warn(
      `${parts.filter((p) => p.type !== 'wheel' && !p.ghost).sort((a, b) => a.min[2] - b.min[2])[0].id} is ${r1(-low)} mm lower than the wheels, it drags on the floor.`
    );
  // --- an active weapon: something driven that can strike with at least league.minWeapon joules ---------------------------------
  const arms = hinges.map((h) => {
    // what the arm can hand over in one stroke of at most half a second; a joint between two halves of the chassis is no weapon
    const free = [h.a, h.b].some(
        (id) => !parts.some((p) => find(p.index) === find(byId[id].index) && ['computer', 'battery', 'wheel'].includes(p.type))
      ),
      span = h.range[1] - h.range[0],
      ram = rams.find((r) => r.hinge === h.id);
    let E = 0;
    if (ram) {
      const it = byId[ram.part].item;
      let lo = 1e9,
        hi = 0;
      for (let i = 0; i <= 40; i++) {
        const L = len(sub(add(h.at, qrot(qaxis(h.axis, h.range[0] + (span * i) / 40), sub(ram.B, h.at))), ram.A));
        lo = Math.min(lo, L);
        hi = Math.max(hi, L);
      }
      E = Math.min(
        (ram.force * (hi - lo)) / 1000,
        it.gas ? 1e9 : it.power * (it.force >= 15000 ? 2 : 0.5)
      ); /* a strong hydraulic ram does not hit, it crushes, and takes its time */
    } else if (h.drive) {
      const m = drives[h.drive];
      E = Math.min(m.peak * 0.5, 0.5 * m.stall * m.ratio * span);
    }
    return { id: h.id, by: ram ? ram.part : h.drive, energy: free ? E : 0 };
  });
  // Two machines of 113 kg cannot take more than this from each other and stay on the floor: in 24 first clashes with 65 kJ one of them was thrown more than 0.6 m up seven times, with 38 kJ never.
  const spin = rotors.reduce((s, r) => s + 0.5 * r.J * r.top * r.top, 0),
    blades = rotors.reduce((s, r) => s + 0.5 * r.bladeJ * r.top * r.top, 0),
    slower = Math.sqrt(blades / Math.max(1000, league.maxSpinEnergy - (spin - blades))); // the motor itself turns as fast as before
  if (spin > league.maxSpinEnergy)
    err(
      `Weapons: the rotors hold ${r1(spin / 1000)} kJ at full speed${rotors.length > 1 ? ' together' : ''}, the limit is ${league.maxSpinEnergy / 1000}. Raise the ratio to about ${rotors.map((r) => `${(Math.ceil(drives[r.drive].ratio * slower * 1000 + 1) / 1000).toFixed(3)} (${r.id})`).join(', ')}, or make them lighter.`
    );
  const strongest = Math.max(0, ...rotors.map((r) => (r.teeth.length ? 0.5 * r.J * r.top * r.top : 0)), ...arms.map((a) => a.energy));
  if (strongest < league.minWeapon)
    err(
      `No active weapon: the rules ask for a spinner, a powered hammer or a powered flipper that can strike with ${league.minWeapon / 1000} kJ, ${strongest > 0 ? `the strongest here gives ${r1(strongest / 1000)} kJ` : 'this robot has none'}.`
    );
  const stats = {
    mass,
    cost,
    size,
    com,
    min,
    topSpeed: top,
    clearance: low,
    weapon: strongest,
    arms,
    rotors: rotors.map((r) => {
      const d = drives[r.drive],
        E = 0.5 * r.J * r.top * r.top;
      return {
        id: r.id,
        tip: r.tip,
        rpm: (r.top * 30) / PI,
        energy: E,
        spinUp: (0.81 * E) / (0.7 * d.peak),
        teeth: r.teeth.length,
        toothHeight: r.toothHeight,
        width: r.width,
        shaft: r.shaft.load,
      };
    }),
    battery: bats.reduce((s, p) => s + p.item.wh, 0),
  };
  return done({
    name: bp.name.trim(),
    agent: typeof bp.agent === 'string' ? bp.agent.slice(0, 40) : '',
    idea: typeof bp.idea === 'string' ? bp.idea.slice(0, 240) : '',
    color: typeof bp.color === 'string' ? bp.color : null,
    parts,
    byId,
    links,
    wheels,
    rotors,
    hinges,
    rams,
    drives,
    bill,
    stats,
  });
}
