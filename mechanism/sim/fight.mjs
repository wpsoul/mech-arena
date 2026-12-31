// One fight: two machines, one steel box, three minutes. Everything is computed from the two robot files and a seed.
import { compile, league, materials, specific, edge, shaftLoad } from './build.mjs';
import { makeBrain } from './brain.mjs';
import { blow, entry, joints, cellAt, cellsOf, nearest, split } from './blow.mjs';
import {
  PI,
  sin,
  cos,
  atan2,
  cbrt,
  clamp,
  rng,
  add,
  sub,
  mul,
  mad,
  dot,
  cross,
  len,
  norm,
  qrot,
  qinv,
  qmul,
  qconj,
  qaxis,
  qnorm,
  qmat,
  mm,
  mt,
  mv,
  minv,
  principal,
} from './dmath.mjs';

export const HZ = 250,
  TICK = 5,
  DT = 1 / HZ; // the brains and the recording run at 50 Hz
const CATCH = 1; // friction of a weapon as a body, apart from the bites of its teeth: it is no polished roller. Without it two machines that crash head on slide up over each other's drums as over a ramp
const G9 = 9.81,
  SIDE = ['A', 'B'];
const WORLD_BIT = 1,
  BITS = [2, 4],
  DEBRIS = 8,
  SPLINTER = 110; // m/s: a splinter flies off about as fast as the tip of the weapon that made it
const groups = (member, filter) => ((member << 16) | filter) >>> 0;
const vec = (v) => ({ x: v[0], y: v[1], z: v[2] }),
  quat = (q) => ({ x: q[0], y: q[1], z: q[2], w: q[3] });
const r1 = (v) => Math.round(v * 10) / 10,
  r2 = (v) => Math.round(v * 100) / 100;

export class Fight {
  // robots: [{ blueprint, brain }], libs: { RAPIER, QuickJS: [engine, engine] }: a fresh one for each robot, so that no program can spoil the memory of another
  constructor(robots, seed, libs, opts = {}) {
    this.R = libs.RAPIER;
    this.seed = seed >>> 0;
    this.rand = rng(this.seed * 7919 + 17);
    this.t = 0;
    this.step = 0;
    this.events = [];
    this.over = null;
    this.opts = opts;
    this.seconds = opts.seconds ?? league.fight.seconds;
    const R = this.R,
      w = (this.world = new R.World({ x: 0, y: 0, z: -G9 }));
    w.timestep = DT;
    w.numSolverIterations = 4;
    this.queue = new R.EventQueue(true);
    this.meta = new Map();
    this.pairs = new Map();
    this.bodies = [];
    this.nextBody = 0;
    this.marks = [];
    this.arena();
    this.bots = robots.map((r, i) => this.enter(r, i, libs));
    this.frames = [];
    this.splits = [];
    this.shapes = [];
    this.blows = 0;
    this.record();
  }

  arena() {
    const R = this.R,
      { half: H, height, chamfer: c } = league.arena,
      g = groups(WORLD_BIT, 0xffff);
    const put = (d, kind) => {
      const col = this.world.createCollider(
        d
          .setCollisionGroups(g)
          .setFriction(kind === 'floor' ? 1 : 0.3)
          .setRestitution(0)
      );
      if (kind === 'floor') col.setFrictionCombineRule(R.CoefficientCombineRule.Multiply);
      /* what lies on the floor slides with the friction of its own material on steel */ this.meta.set(col.handle, {
        world: kind,
        body: null,
        colRef: col,
      });
      return col;
    };
    this.floor = put(R.ColliderDesc.cuboid(H + 1, H + 1, 0.5).setTranslation(0, 0, -0.5), 'floor');
    const T = 1,
      zz = height / 2;
    /* thick: nothing small and fast gets through in one step */ put(
      R.ColliderDesc.cuboid(H + 1, H + 1, T).setTranslation(0, 0, height + T),
      'wall'
    ); // the box is closed on top
    for (const [x, y, hx, hy] of [
      [H + T, 0, T, H + 1],
      [-H - T, 0, T, H + 1],
      [0, H + T, H + 1, T],
      [0, -H - T, H + 1, T],
    ])
      put(R.ColliderDesc.cuboid(hx, hy, zz).setTranslation(x, y, zz), 'wall');
    const k = H - c / 2 + T * 0.7071; // corner plates
    for (const [sx, sy] of [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ])
      put(
        R.ColliderDesc.cuboid(T, c, zz)
          .setTranslation(sx * k, sy * k, zz)
          .setRotation(quat(qaxis([0, 0, 1], (sx * sy * PI) / 4))),
        'wall'
      );
  }

  enter(r, side, libs) {
    const c = compile(r.blueprint, this.R);
    if (!c.ok) throw new Error(`${r.blueprint?.name ?? SIDE[side]}: ${c.errors[0]}`);
    const m = c.model,
      bot = {
        side,
        model: m,
        name: m.name,
        parts: [],
        links: m.links.map((l) => ({ ...l, full: l.capacity, broken: false })),
        hinges: m.hinges.map((h) => ({ ...h, broken: false, angle: 0, axis0: h.axis, Ha: mul(h.at, 0.001), Hb: mul(h.at, 0.001) })),
        rotors: [],
        wheels: [],
        rams: [],
        drives: {},
        cmd: { motors: {}, rams: {} },
        brainLog: [],
        out: null,
      };
    bot.parts = m.parts.map((p, i) => entry(bot, p, i));
    bot.part = Object.fromEntries(bot.parts.map((p) => [p.id, p]));
    for (const l of bot.links) l.joints = joints(bot, l);
    for (const [id, d] of Object.entries(m.drives)) bot.drives[id] = { ...d, id, temp: 25, power: 0, w: 0, heatCap: m.byId[id].mass * 420 };
    bot.wheels = m.wheels.map((w) => ({
      ...w,
      w: 0,
      angle: 0,
      J: 0.4 * m.byId[w.part].mass * w.radius * w.radius,
      contacts: [],
      N: 0,
      broken: false,
      axis0: w.axis,
      base: bot.part[w.on].base,
      cell: nearest(bot.part[w.on], mul(m.byId[w.part].at, 0.001)),
    }));
    bot.rotors = m.rotors.map((r) => ({
      ...r,
      w: 0,
      angle: 0,
      bent: 0,
      dead: false,
      sharp: 1,
      worn: 0,
      teeth: r.teeth.map((t) => ({ ...t })),
      C: mul(r.at, 0.001),
      axis0: r.axis,
      ref0: r.ref,
      ref20: r.ref2,
      pend: new Map(),
      slow: true,
      hits: 0,
      energy: 0,
      best: 0,
      fast: 0,
    }));
    bot.rams = m.rams.map((r) => ({
      ...r,
      A: mul(r.A, 0.001),
      B: mul(r.B, 0.001),
      lo: r.lo / 1000,
      hi: r.hi / 1000,
      len: 0,
      broken: false,
      uses: 0,
      A0: mul(r.A, 0.001),
      B0: mul(r.B, 0.001),
      baseA: bot.part[r.a].base,
      baseB: bot.part[r.b].base,
      cellA: nearest(bot.part[r.a], mul(r.A, 0.001)),
      cellB: nearest(bot.part[r.b], mul(r.B, 0.001)),
    }));
    bot.charge = m.stats.battery * 3600;
    bot.fullCharge = bot.charge;
    bot.gas = m.parts.filter((p) => p.type === 'tank').reduce((s, p) => s + p.item.gas, 0);
    bot.fullGas = bot.gas;
    bot.score = { dealt: 0, value: 0, approach: 0, moving: 0, upright: 0, pushed: 0, distance: 0 };
    bot.trail = [];
    bot.still = 0;
    bot.pinned = 0;
    bot.seenHits = [];
    const yaw = side === 0 ? 0 : PI,
      x = side === 0 ? -league.start.x : league.start.x,
      jig = this.opts.exact ? 0 : 1;
    const y = (this.rand() - 0.5) * 2.4 * jig,
      turn = (this.rand() - 0.5) * 0.3 * jig;
    const q = qaxis([0, 0, 1], yaw + turn),
      low = m.stats.min[2] / 1000;
    // one rigid body for every group that moves on its own
    const seen = new Set();
    for (const p of bot.parts)
      if (!seen.has(p.i)) {
        const comp = this.component(bot, p.i);
        comp.forEach((i) => seen.add(i));
        this.body(bot, comp, [x, y, 0.002 - low], q, [0, 0, 0], [0, 0, 0]);
      }
    this.hingeUp(bot);
    this.active(bot);
    bot.brain = makeBrain(Array.isArray(libs.QuickJS) ? libs.QuickJS[side] : libs.QuickJS, r.brain ?? '', this.seed * 31 + side);
    if (bot.brain.error) bot.brainError = bot.brain.error;
    return bot;
  }

  // Parts that are still rigidly joined to part i.
  component(bot, i) {
    const out = new Set([i]),
      todo = [i],
      near = new Map(),
      tie = (a, b) => {
        (near.get(a) ?? near.set(a, []).get(a)).push(b);
        (near.get(b) ?? near.set(b, []).get(b)).push(a);
      },
      ix = (id) => bot.part[id].i;
    for (const l of bot.links)
      if (!l.broken)
        for (const j of l.joints)
          if (!j.off) {
            const a = j.a.owner[j.ca].i,
              b = j.b.owner[j.cb].i;
            if (a !== b) tie(a, b);
          }
    for (const w of bot.wheels) if (!w.broken) tie(ix(w.part), w.base.owner[w.cell].i);
    for (const r of bot.rams) if (!r.broken) tie(ix(r.part), r.baseA.owner[r.cellA].i);
    for (const r of bot.rotors)
      if (!r.dead || !r.loose)
        for (const s of r.on)
          if (!r.lost?.includes(s)) tie(ix(r.parts[0]), bot.part[s].base.owner[((r.seat ??= {})[s] ??= nearest(bot.part[s], r.C))].i);
    while (todo.length)
      for (const j of near.get(todo.pop()) ?? [])
        if (!out.has(j)) {
          out.add(j);
          todo.push(j);
        }
    return [...out].sort((a, b) => a - b);
  }

  // Creates a rigid body in the blueprint's own frame.
  body(bot, comp, pos, q, v, w) {
    const R = this.R,
      parts = comp.map((i) => bot.parts[i]);
    let M = 0,
      C = [0, 0, 0];
    for (const p of parts) {
      M += p.mass;
      C = mad(C, p.c, p.mass);
    }
    C = mul(C, 1 / M);
    const I = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const p of parts) {
      const k = p.J,
        d = sub(p.c, C),
        dd = dot(d, d);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) I[i * 3 + j] += k[i * 3 + j] + p.mass * ((i === j ? dd : 0) - d[i] * d[j]);
    }
    const pr = principal(I),
      pi = pr.values.map((x) => Math.max(x, 1e-6));
    const rb = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(...pos)
        .setRotation(quat(q))
        .setLinvel(...v)
        .setAngvel(vec(w))
        .setCanSleep(false)
        .setCcdEnabled(true)
        .setAdditionalMassProperties(M, vec(C), vec(pi), quat(pr.q))
        .setAngularDamping(0.05)
        .setLinearDamping(0.02)
    );
    const b = {
      id: this.nextBody++,
      bot,
      side: bot.side,
      rb,
      parts,
      M,
      C,
      I,
      cols: [],
      q,
      pos,
      v: v.slice(),
      w: w.slice(),
      debris: false,
      born: this.t,
    };
    for (const p of parts) p.body = b;
    for (const p of parts) {
      if (p.p.ghost) continue;
      if (p.own) {
        const turns = bot.rotors.find((r) => r.parts.includes(p.id) && !r.loose);
        for (const pts of this.lumps(p)) {
          const d = pts.every(Number.isFinite) ? R.ColliderDesc.convexHull(pts) : null;
          if (!d) continue;
          const c = this.collider(b, d, p, turns ? CATCH : (p.p.mat?.friction ?? 0.35));
          if (turns) {
            c.rotor = turns;
            c.local = { at: [0, 0, 0], q: [0, 0, 0, 1] };
          }
        }
        continue;
      }
      const rotor = bot.rotors.find((r) => r.parts.includes(p.id) && !r.loose),
        wheel = bot.wheels.find((x) => x.part === p.id && !x.broken);
      for (const poly of p.p.pieces) {
        const made = this.shape(p.p, poly);
        if (!made) continue;
        const { d, off, turn } = made,
          at = add(p.at, qrot(p.q, off)),
          q0 = turn ? qmul(p.q, turn) : p.q;
        d.setTranslation(...at).setRotation(quat(q0));
        const col = this.collider(b, d, p, wheel ? 0 : rotor ? CATCH : (p.p.mat?.friction ?? 0.35));
        col.wheel = wheel ?? null;
        col.rotor = rotor ?? null;
        col.local = { at, q: q0 };
      }
    }
    for (const r of bot.rotors)
      if (!r.loose && parts.includes(bot.part[r.parts[0]])) {
        const pts = [];
        for (const [rad, z] of r.profile)
          for (let i = 0; i < 24; i++) {
            const a = (2 * PI * i) / 24,
              k = add(mul(r.ref, cos(a) * rad), mul(r.ref2, sin(a) * rad));
            const v = mad(k, r.axis, z);
            pts.push(v[0] / 1000, v[1] / 1000, v[2] / 1000);
            if (rad < 1e-6) break;
          }
        const d = R.ColliderDesc.convexHull(new Float32Array(pts));
        d.setTranslation(...r.C);
        const col = this.collider(b, d, bot.part[r.toothPart], CATCH);
        col.rotor = r;
        col.swept = true;
        col.c.setEnabled(false);
        r.body = b;
        r.slow = true;
      }
    this.bodies.push(b);
    this.derive(b);
    return b;
  }
  lumps(e) {
    // a bent or torn piece collides as a few convex lumps
    const g = e.base.g,
      set = new Map(),
      t = e.p.depth / 2;
    for (const k of cellsOf(e)) {
      const c = g.cells[k],
        key = g.mode === 'sheet' ? `${Math.floor(c.x / 110)},${Math.floor(c.y / 110)}` : `${k >> 1}`;
      (set.get(key) ?? set.set(key, []).get(key)).push(k);
    }
    return [...set.values()].map((ks) => {
      const pts = [];
      for (const k of ks) {
        const c = g.cells[k],
          m = cellAt(e, k),
          rim = g.mode === 'sheet' ? g.rim(k) : e.p.outline,
          h = g.mode === 'sheet' ? t : g.h / 2;
        for (const [x, y] of rim)
          for (const z of [-h, h]) {
            const v = add(m.at, qrot(m.q, [(x - c.x) / 1000, (y - c.y) / 1000, z / 1000]));
            pts.push(v[0], v[1], v[2]);
          }
      }
      return new Float32Array(pts);
    });
  }
  shape(p, poly) {
    // boxes and cylinders are far quicker to collide than general shapes
    const R = this.R,
      xs = poly.map((v) => v[0]),
      ys = poly.map((v) => v[1]),
      x0 = Math.min(...xs),
      x1 = Math.max(...xs),
      y0 = Math.min(...ys),
      y1 = Math.max(...ys),
      h = p.depth / 2000;
    if (p.round && p.pieces.length === 1)
      return { d: R.ColliderDesc.cylinder(h, p.round / 2000), off: [0, 0, 0], turn: [0.7071067811865476, 0, 0, 0.7071067811865476] };
    if (poly.length === 4 && poly.every(([x, y]) => (x === x0 || x === x1) && (y === y0 || y === y1)))
      return { d: R.ColliderDesc.cuboid((x1 - x0) / 2000, (y1 - y0) / 2000, h), off: [(x0 + x1) / 2000, (y0 + y1) / 2000, 0], turn: null };
    const pts = [];
    for (const z of [-h, h]) for (const [x, y] of poly) pts.push(x / 1000, y / 1000, z);
    const d = R.ColliderDesc.convexHull(new Float32Array(pts));
    return d && { d, off: [0, 0, 0], turn: null };
  }
  collider(b, desc, part, friction) {
    const R = this.R;
    desc
      .setDensity(0)
      .setFriction(friction)
      .setRestitution(0)
      .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS)
      .setCollisionGroups(groups(BITS[b.side], WORLD_BIT | BITS[1 - b.side] | DEBRIS));
    if (friction === 0) desc.setFrictionCombineRule(R.CoefficientCombineRule.Min);
    const c = this.world.createCollider(desc, b.rb),
      m = { c, body: b, part, swept: false };
    b.cols.push(m);
    this.meta.set(c.handle, m);
    return m;
  }
  setDebris(b) {
    b.debris = true;
    b.dirty = true; // flush() looks at its speed
    b.rb.setLinearDamping(0.1);
    b.rb.setAngularDamping(0.4);
    for (const m of b.cols) m.c.setCollisionGroups(groups(DEBRIS, WORLD_BIT | DEBRIS | BITS[1 - b.side])); // it leaves its own robot alone until it is clear of it
    b.shy = true;
  }
  derive(b) {
    // state used by our own impulses
    b.x = add(b.pos, qrot(b.q, b.C));
    const m = qmat(b.q);
    b.Iw = mm(mm(m, b.I), mt(m));
    b.inv = minv(b.Iw);
    b.dirty = false;
  }
  sync(b) {
    const p = b.rb.translation(),
      q = b.rb.rotation(),
      v = b.rb.linvel(),
      w = b.rb.angvel();
    b.pos = [p.x, p.y, p.z];
    b.q = [q.x, q.y, q.z, q.w];
    b.v = [v.x, v.y, v.z];
    b.w = [w.x, w.y, w.z];
    this.derive(b);
  }
  flush(b) {
    if (b.dirty) {
      if (b.debris) {
        const v = len(b.v);
        if (v > SPLINTER) b.v = mul(b.v, SPLINTER / v);
        const w = len(b.w);
        if (w > 150) b.w = mul(b.w, 150 / w);
      }
      b.rb.setLinvel(vec(b.v), true);
      b.rb.setAngvel(vec(b.w), true);
      b.dirty = false;
    }
  }
  toWorld(b, p) {
    return add(b.pos, qrot(b.q, p));
  }
  toLocal(b, p) {
    return qinv(b.q, sub(p, b.pos));
  }
  velAt(b, p, pre) {
    return b ? add(pre ? b.v0 : b.v, cross(pre ? b.w0 : b.w, sub(p, b.x))) : [0, 0, 0];
  }
  invAt(b, p, n) {
    if (!b) return 0;
    const r = cross(sub(p, b.x), n);
    return 1 / b.M + dot(r, mv(b.inv, r));
  }
  push(b, p, J) {
    if (!b) return;
    b.v = mad(b.v, J, 1 / b.M);
    b.w = add(b.w, mv(b.inv, cross(sub(p, b.x), J)));
    b.dirty = true;
  }
  twist(b, T) {
    b.w = add(b.w, mv(b.inv, T));
    b.dirty = true;
  }

  hingeUp(bot) {
    // (re)creates the joints between a robot's bodies
    for (const h of bot.hinges) {
      const a = bot.part[h.a].body,
        b = bot.part[h.b].body;
      if (h.joint && (h.ja !== a || h.jb !== b || h.broken)) {
        if (h.joint.isValid()) this.world.removeImpulseJoint(h.joint, true);
        h.joint = null;
      }
      if (h.broken || h.joint || a === b) continue;
      const j = this.world.createImpulseJoint(this.R.JointData.revolute(vec(h.Ha), vec(h.Hb), vec(h.axis)), a.rb, b.rb, true);
      j.setContactsEnabled(false);
      if (!h.round) j.setLimits(h.range[0], h.range[1]);
      h.joint = j;
      h.ja = a;
      h.jb = b;
    }
  }
  active(bot) {
    // which bodies still belong to the machine, and which parts still have power
    const pc = bot.parts.filter((p) => p.p.type === 'computer' && !p.dead),
      main = pc[0]?.body ?? bot.main ?? bot.parts.reduce((s, p) => (p.body.M > s.M ? p.body : s), bot.parts[0].body);
    const own = new Set([main]);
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
    bot.main = main;
    bot.own = own;
    for (const p of bot.parts) p.gone = !own.has(p.body);
    for (const b of this.bodies) if (b.bot === bot && !b.debris && !own.has(b)) this.setDebris(b);
    bot.packs = bot.parts.filter((p) => p.p.type === 'battery' && !p.gone && !p.dead);
    bot.alive = pc.some((p) => !p.gone);
    bot.power = bot.packs.length > 0 && bot.charge > 0;
    bot.supply = bot.packs.reduce((s, p) => s + p.p.item.peak, 0);
    const cap = bot.packs.reduce((s, p) => s + p.p.item.wh * 3600, 0);
    if (bot.cap && cap < bot.cap) bot.charge *= cap / bot.cap;
    bot.cap = cap; // a lost pack takes its charge along
    for (const d of Object.values(bot.drives)) {
      const m = bot.part[d.id],
        e = bot.part[d.esc];
      d.ok = !m.gone && !m.dead && !e.gone && !e.dead;
    }
    for (const r of bot.rams) {
      r.ok =
        !r.broken &&
        !bot.part[r.part].dead &&
        !bot.part[r.a].gone &&
        !bot.part[r.b].gone &&
        (!r.tank || (!bot.part[r.tank].gone && !bot.part[r.tank].dead));
    }
  }

  log(e) {
    const x = { t: Math.round(this.t * 1000) / 1000, ...e };
    this.events.push(x);
    return x;
  }

  // --- structure ---------------------------------------------------------------------------------------------------------
  // Peak force F passes from the struck parts to the rest of the machine. The weakest ring of joints on the way gives.
  strain(bot, start, F, cause, tau) {
    const body = start[0].body,
      inside = new Set(start);
    let massIn = start.reduce((s, p) => s + p.mass, 0);
    const joints = () => {
      const out = [];
      for (const l of bot.links)
        if (!l.broken) {
          const a = inside.has(bot.part[l.a]),
            b = inside.has(bot.part[l.b]);
          if (a !== b) out.push({ l, other: a ? bot.part[l.b] : bot.part[l.a], cap: l.capacity });
        }
      for (const w of bot.wheels)
        if (!w.broken) {
          const a = inside.has(bot.part[w.part]),
            b = inside.has(bot.part[w.on]);
          if (a !== b) out.push({ w, other: a ? bot.part[w.on] : bot.part[w.part], cap: w.axle });
        }
      for (const h of bot.hinges)
        if (!h.broken) {
          const a = inside.has(bot.part[h.a]),
            b = inside.has(bot.part[h.b]);
          if (a !== b) out.push({ h, other: a ? bot.part[h.b] : bot.part[h.a], cap: h.capacity });
        }
      return out;
    };
    let passed = F;
    for (let ring = 0; ring < 6; ring++) {
      const js = joints();
      if (!js.length) break;
      const total = bot.parts.reduce((s, p) => s + (p.gone ? 0 : p.mass), 0),
        rest = Math.max(0, 1 - massIn / total),
        load = F * rest,
        cap = js.reduce((s, j) => s + j.cap, 0);
      if (rest < 0.45) break;
      if (load > cap) {
        passed = Math.min(passed, cap / Math.max(rest, 0.2));
        for (const j of js) this.snap(j);
        this.separate(bot, js, { load, cap, cause, from: start[0].id });
        break;
      }
      const k = load / cap;
      if (k > 0.5)
        for (const j of js)
          if (j.l) {
            j.l.capacity *= 1 - 0.3 * (k - 0.5);
            j.l.peak = Math.max(j.l.peak ?? 0, k);
          }
      if (k > (bot.worst?.k ?? 0)) bot.worst = { k, t: this.t, joint: js.map((j) => this.jointName(j)).join(', '), load, cap };
      const next = js.reduce((a, b) => (b.cap > a.cap ? b : a)).other;
      if (inside.has(next)) break;
      inside.add(next);
      massIn += next.mass;
    }
    return passed;
  }
  snap(j) {
    const x = j.l ?? j.w ?? j.h;
    x.broken = true;
    if (j.l) for (const k of j.l.joints) k.off = true;
  }
  jointName(j) {
    return j.l ? `${j.l.a} + ${j.l.b} (${j.l.text})` : j.w ? `axle of ${j.w.part}` : `pin of hinge ${j.h.id}`;
  }
  separate(bot, js, info) {
    for (const j of js) if (j.w) j.w.w = 0;
    const before = new Set(bot.parts.filter((p) => !p.gone).map((p) => p.id));
    this.rebuild(bot);
    const lost = bot.parts.filter((p) => p.gone && before.has(p.id)).map((p) => p.id);
    const names = js.map((j) => this.jointName(j)),
      weak = js.map((j) => j.l?.weak).filter(Boolean);
    this.log({
      type: 'broke',
      side: SIDE[bot.side],
      joints: names,
      weak: [...new Set(weak)],
      load: Math.round(info.load),
      capacity: Math.round(info.cap),
      cause: info.cause,
      lost,
    });
    if (lost.length) for (const id of lost) ((bot.lostAt ??= {}), (bot.lostAt[id] = this.t));
  }
  rebuild(bot) {
    for (const r of bot.rotors)
      if (!r.loose) {
        // a rotor needs at least one support
        const body = bot.part[r.parts[0]].body;
        r.lost = r.on.filter((id) => {
          const comp = this.component(bot, bot.part[r.on.find((x) => !bot.part[x].gone) ?? r.on[0]].i);
          return !comp.includes(bot.part[id].i) && r.on.length > 1;
        });
        if (r.shattered || r.on.every((id) => r.lost.includes(id))) {
          r.loose = true;
          r.dead = true;
          r.lost = r.on.slice();
        } else if (r.lost.length) {
          r.bent = Math.max(r.bent, 1.2);
          this.bear(r);
        }
        if (r.loose) {
          const b = body;
          r.throwSpin = clamp(r.w, -150, 150);
          r.w = 0;
        }
      }
    const old = [...new Set(bot.parts.map((p) => p.body))].filter((b) => !b.dropped);
    for (const b of old) {
      const comps = [],
        seen = new Set();
      for (const p of b.parts)
        if (!seen.has(p.i)) {
          const c = this.component(bot, p.i).filter((i) => bot.parts[i].body === b);
          c.forEach((i) => seen.add(i));
          comps.push(c);
        }
      if (comps.length < 2 && !b.stale) continue;
      const st = { pos: b.pos, q: b.q, v: b.v, w: b.w, x: b.x, debris: b.debris };
      this.drop(b);
      for (const c of comps) {
        const nb = this.body(bot, c, st.pos, st.q, st.v, st.w);
        nb.v = add(st.v, cross(st.w, sub(nb.x, st.x)));
        nb.v0 = nb.v;
        nb.w0 = nb.w;
        const loose = bot.rotors.find((r) => r.loose && r.throwSpin && c.includes(bot.part[r.parts[0]].i));
        if (loose) {
          nb.w = add(nb.w, mul(qrot(nb.q, loose.axis), loose.throwSpin));
          loose.throwSpin = 0;
        }
        nb.dirty = true;
        this.flush(nb);
        if (st.debris) this.setDebris(nb);
        this.splits.push({ frame: this.frames.length, body: nb.id, side: bot.side, parts: c });
      }
    }
    this.hingeUp(bot);
    this.active(bot);
  }

  drop(b) {
    // takes a body out of the world, its parts stay
    for (const h of b.bot.hinges)
      if (h.joint && (h.ja === b || h.jb === b)) {
        if (h.joint.isValid()) this.world.removeImpulseJoint(h.joint, true);
        h.joint = null;
      }
    for (const m of b.cols) {
      this.meta.delete(m.c.handle);
      for (const [k, pr] of this.pairs) if (pr.a === m || pr.b === m) this.pairs.delete(k);
    }
    this.world.removeRigidBody(b.rb);
    this.bodies.splice(this.bodies.indexOf(b), 1);
    b.dropped = true;
  }
  move(b, pos, q) {
    b.pos = pos;
    b.q = q;
    b.rb.setTranslation(vec(pos), true);
    b.rb.setRotation(quat(q), true);
    this.derive(b);
  }
  shaped(bot, e) {
    // tells the viewer how a piece looks now
    const s = { frame: this.frames.length, t: this.t, side: bot.side, i: e.i, base: e.base.first.i, at: e.at.slice(), q: e.q.slice() };
    if (e.cells) {
      const ks = cellsOf(e),
        d = new Float32Array(ks.length * 7);
      ks.forEach((k, n) => {
        const c = e.cells.get(k);
        d.set(c.at, n * 7);
        d.set(c.q, n * 7 + 3);
      });
      s.own = ks.slice();
      s.cells = d;
      s.off = [...e.base.off.keys()].filter((k) => e.base.off[k]);
      if (e.base.hub !== undefined && e.cells.has(e.base.hub)) {
        const k = e.base.hub,
          c = e.cells.get(k),
          g = e.base.g.cells[k],
          q = qnorm(qmul(c.q, qconj(e.p.q)));
        s.hub = [
          ...add(c.at, qrot(q, sub(mul(e.p.at, 0.001), add(mul(e.p.at, 0.001), qrot(e.p.q, [g.x / 1000, g.y / 1000, g.z / 1000]))))),
          ...q,
        ];
      }
    }
    this.shapes.push(s);
  }
  bear(r) {
    r.shaft = {
      ...r.shaft,
      load: shaftLoad(
        r.shaft,
        r.on.filter((id) => !r.lost?.includes(id))
      ),
    };
  } // a shaft that lost a support holds less
  refit(bot) {
    // shafts, axles, pins and rods follow the bent frame
    const go = (e) => {
      const dq = qnorm(qmul(e.q, qconj(e.p.q))),
        a0 = mul(e.p.at, 0.001);
      return { p: (x) => add(e.at, qrot(dq, sub(x, a0))), d: (x) => qrot(dq, x) };
    };
    const on = (base, k, x) => {
      const e = base.owner[k],
        c = cellAt(e, k),
        g = base.g.cells[k],
        a0 = add(mul(e.p.at, 0.001), qrot(e.p.q, [g.x / 1000, g.y / 1000, g.z / 1000]));
      return add(c.at, qrot(qmul(c.q, qconj(e.p.q)), sub(x, a0)));
    };
    for (const r of bot.rotors)
      if (!r.loose) {
        const own = r.parts.map((id) => bot.part[id]).find((e) => e.cells && e.base.hub !== undefined);
        if (own) {
          const k = own.base.hub,
            dq = qnorm(qmul(own.cells.get(k).q, qconj(own.p.q)));
          r.C = on(own.base, k, mul(r.at, 0.001));
          r.axis = qrot(dq, r.axis0);
          r.ref = qrot(dq, r.ref0);
          r.ref2 = qrot(dq, r.ref20);
          continue;
        }
        /* a bent weapon still turns round its shaft */ const T = go(bot.part[r.parts[0]]);
        r.C = T.p(mul(r.at, 0.001));
        r.axis = T.d(r.axis0);
        r.ref = T.d(r.ref0);
        r.ref2 = T.d(r.ref20);
      }
    for (const w of bot.wheels) w.axis = go(bot.part[w.part]).d(w.axis0);
    for (const h of bot.hinges)
      if (!h.broken) {
        const H = mul(h.at, 0.001),
          a = bot.part[h.a],
          b = bot.part[h.b];
        h.ka ??= nearest(a, h.Ha);
        h.kb ??= nearest(b, h.Hb);
        h.Ha = on(a.base, h.ka, H);
        h.Hb = on(b.base, h.kb, H);
        h.axis = go(a).d(h.axis0);
        if (h.joint) {
          if (h.joint.isValid()) this.world.removeImpulseJoint(h.joint, true);
          h.joint = null;
        }
      }
    for (const r of bot.rams)
      if (!r.broken) {
        r.A = on(r.baseA, r.cellA, r.A0);
        r.B = on(r.baseB, r.cellB, r.B0);
      }
  }
  // Runs the impact solver on a blow, then sorts out what is still part of the machine.
  crash(s, cause) {
    const before = this.bots.map((b) => new Set(b.parts.filter((p) => !p.gone).map((p) => p.id))),
      t0 = this.opts.clock?.();
    this.record();
    this.fine = this.t + 0.16;
    const res = blow(this, s);
    if (!res) return null;
    this.blows++;
    for (const bot of s.bots) {
      for (const r of bot.rotors)
        if (!r.loose && r.on.every((id) => r.lost?.includes(id))) {
          r.loose = true;
          r.dead = true;
          r.throwSpin = clamp(r.w, -150, 150);
          r.w = 0;
          bot.part[r.parts[0]].body.stale = true;
        }
      for (const r of bot.rotors)
        if (!r.dead && r.bent > 1.5) {
          r.dead = true;
          this.log({
            type: 'shaft',
            side: SIDE[bot.side],
            weapon: r.id,
            load: Math.round((r.peakLoad ?? 1) * r.shaft.load),
            capacity: Math.round(r.shaft.load),
            state: 'broken',
          });
        }
      this.rebuild(bot);
      const js = res.broke.filter((x) => x.bot === bot),
        torn = res.torn.filter((x) => x.bot === bot).map((x) => x.e),
        lost = bot.parts.filter((p) => p.gone && (before[bot.side].has(p.id) || torn.includes(p))).map((p) => p.id);
      for (const id of lost) {
        bot.lostAt ??= {};
        bot.lostAt[id] ??= this.t;
      }
      if (js.length || torn.length)
        this.log({
          type: 'broke',
          side: SIDE[bot.side],
          joints: js
            .map((x) => (x.ram ? `mount of ${x.ram.part}` : x.r ? `bearing of ${x.r.id} in ${x.x}` : this.jointName(x)))
            .concat([...new Set(torn.map((e) => e.base.first.id))].map((id) => `${id} (torn)`)),
          weak: [
            ...new Set(
              js
                .map((x) => x.l?.weak)
                .concat(torn.map(() => 'metal tears'))
                .filter(Boolean)
            ),
          ],
          load: Math.round(res.peak || ((s.J ?? 0) * 1.5) / (s.T ?? 1)),
          capacity: Math.round(Math.max(0, ...js.map((x) => x.l?.capacity ?? x.w?.axle ?? x.h?.capacity ?? 0))),
          cause,
          lost,
        });
      for (const l of bot.links)
        if (!l.broken && (l.peak ?? 0) > (bot.worst?.k ?? 0))
          bot.worst = { k: l.peak, t: this.t, joint: this.jointName({ l }), load: l.peak * l.capacity, cap: l.capacity };
    }
    let small = this.bodies.filter((b) => b.debris && b.M < 1.5);
    while (small.length > 44) {
      const b = small.shift();
      this.drop(b);
      for (const h of b.bot.hinges) if (!h.broken && (b.bot.part[h.a].body === b || b.bot.part[h.b].body === b)) h.broken = true;
      for (const r of b.bot.rams) if (b.bot.part[r.a].body === b || b.bot.part[r.b].body === b) r.broken = true;
      /* what hung on it is free: a joint to a body that is gone stops the physics engine */ this.splits.push({
        frame: this.frames.length,
        body: -1,
        side: b.side,
        parts: b.parts.map((p) => p.i),
      });
    }
    if (t0 !== undefined) (this.clock ??= []).push(this.opts.clock() - t0);
    return res;
  }

  // --- damage ----------------------------------------------------------------------------------------------------------------
  harm(bot, part, E, by) {
    // energy into a bought component
    if (part.dead || !part.max) return;
    part.dmg += E;
    const k = part.dmg / part.max,
      type = part.p.type;
    if (k >= 1) {
      part.dead = true;
      this.log({ type: 'dead', side: SIDE[bot.side], part: part.id, what: part.p.item.name, by });
      if (type === 'wheel') {
        const w = bot.wheels.find((x) => x.part === part.id);
        if (w) w.mu *= 0.25;
      }
      this.active(bot);
    }
  }
  span(p, n) {
    // size (mm) of a part along a direction in its own frame
    let lo = 1e9,
      hi = -1e9;
    for (const [x, y] of p.outline) {
      const k = x * n[0] + y * n[1];
      if (k < lo) lo = k;
      if (k > hi) hi = k;
    }
    return hi - lo + Math.abs(n[2]) * p.depth;
  }
  thickness(p, n) {
    return Math.abs(n[2]) > 0.6
      ? p.depth / Math.abs(n[2])
      : p.wall
        ? p.wall
        : (() => {
            let lo = 1e9,
              hi = -1e9;
            for (const [x, y] of p.outline) {
              const k = x * n[0] + y * n[1];
              if (k < lo) lo = k;
              if (k > hi) hi = k;
            }
            return hi - lo;
          })();
  }
  localDir(part, d) {
    return qinv(part.q, qinv(part.body.q, d));
  }
  // A cut or dent `depth` mm deep, `w` x `L` mm wide, going along `into`.
  wound(bot, part, at, into, depth, w, L, E, by, along = null) {
    const loc = sub(this.toLocal(part.body, at), part.at),
      pl = qinv(part.q, loc),
      n = this.localDir(part, into),
      T = this.thickness(part.p, n),
      reach = (w + L) / 2500;
    let k = part.wounds.find((x) => len(sub(x.p, pl)) < reach && dot(x.n, n) > 0.5);
    const fresh = !k;
    if (!k) {
      k = { p: pl, n, depth: 0, w, L, open: false, t: this.t };
      part.wounds.push(k);
    }
    k.depth += depth;
    k.w = Math.max(k.w, w);
    k.L = Math.max(k.L, L);
    const mark = {
      t: this.t,
      side: bot.side,
      part: part.i,
      p: pl.map((v) => Math.round(v * 1e4) / 1e4),
      n: n.map(r2),
      d: along ? this.localDir(part, along).map(r2) : null,
      depth: r2(Math.min(k.depth, T)),
      w: r1(k.w),
      L: r1(k.L),
      open: k.depth >= T * 0.98,
    };
    this.marks.push(mark);
    const res = { depth: k.depth, of: T, open: false };
    if (k.depth >= T * 0.98) {
      res.open = true;
      const first = !k.open;
      k.open = true;
      if (part.p.type) return res;
      const left = E * (first ? 0.35 : 0.65); // what gets through goes into whatever is behind the hole
      const ray = new this.R.Ray(vec(mad(at, into, 0.004)), vec(into)),
        hit = this.world.castRay(ray, 0.45, true, undefined, undefined, undefined, undefined, (c) => {
          const m = this.meta.get(c.handle);
          return !!m && !m.world && m.body.bot === bot && m.part !== part && !m.swept && c.isEnabled();
        });
      if (hit) {
        const m = this.meta.get(hit.collider.handle),
          q = m.part;
        res.behind = q.id;
        if (q.max) this.harm(bot, q, left, by);
        else {
          const u = specific(q.p.mat) * 1e9,
            d2 = ((left / u) * 1e9) / Math.max(200, w * Math.min(L, 80));
          this.wound(
            bot,
            q,
            mad(
              ray.origin instanceof Array ? ray.origin : [ray.origin.x, ray.origin.y, ray.origin.z],
              into,
              hit.timeOfImpact ?? hit.toi ?? 0
            ),
            into,
            d2,
            w,
            L,
            left,
            by
          );
        }
      }
      if (first) this.log({ type: 'hole', side: SIDE[bot.side], part: part.id, depth: r1(T), by, behind: res.behind });
    }
    this.weaken(bot, part, pl, depth, Math.max(w, L), T, by);
    return res;
  }
  weaken(bot, part, at, depth, size, T, by) {
    // a notch takes strength from the metal around it; cut far enough, the piece tears off
    const base = part.base,
      g = base.g;
    if (g.mode !== 'sheet' || part.body.dropped) return;
    let gone = false;
    const r = size / 2 + 14;
    g.bonds.forEach((b, k) => {
      if (base.off[k] || base.owner[b.a] !== part) return;
      const d = Math.sqrt((b.x - at[0] * 1000) ** 2 + (b.y - at[1] * 1000) ** 2);
      if (d > r) return;
      base.weak[k] *= clamp(1 - (0.8 * depth) / T, 0, 1);
      if (base.weak[k] < 0.1) {
        base.off[k] = 1;
        gone = true;
      }
    });
    if (!gone) return;
    const torn = split(bot, base);
    for (const e of new Set(base.owner)) if (e.cells) this.shaped(bot, e);
    if (!torn.length) return;
    const before = new Set(bot.parts.filter((p) => !p.gone && !torn.includes(p)).map((p) => p.id));
    this.rebuild(bot);
    const lost = bot.parts.filter((p) => p.gone && (before.has(p.id) || torn.includes(p))).map((p) => p.id);
    this.log({
      type: 'broke',
      side: SIDE[bot.side],
      joints: [`${base.first.id} (cut through)`],
      weak: ['metal tears'],
      load: 0,
      capacity: 0,
      cause: by,
      lost,
    });
  }

  // A tooth that cannot cut cannot stay either. On its circle it comes `bite` mm deep into the place where the other metal is, at up to 40 m/s straight at it, and knocks both machines apart.
  // Only the weapon and the struck part meet in that third of a millisecond; the frames get the push through the bearings. Without it a drum at full speed leans on a plate like a smooth roller.
  knock(r, m, at, out, hub, R, bite, foeR, dir) {
    const come = -dot(sub(this.velAt(m.body, at, true), this.velAt(r.body, hub, true)), out);
    if (come <= 0.05 || (foeR && this.met === this.t)) return;
    if (foeR) this.met = this.t; // speeds from before this step. They are already moving apart: the next tooth finds nothing. And two weapons strike each other once, not once for each of them
    const part = m.part,
      b = clamp(
        Math.min(bite, (come * 6283) / Math.max(1, Math.abs(r.w) * Math.max(1, r.teeth.length))),
        0.05,
        1.5
      ) /* a tooth reaches only into what has come in since the last one; what comes in faster than that is stopped by the crash of the two bodies */,
      Re = foeR ? (R * foeR.rmax) / (R + foeR.rmax) : R,
      vn = Math.min(0.6, Math.sqrt((2 * b) / (Re * 1000))) * Math.abs(r.w) * R,
      tm = part.p.mat,
      tool = specific(r.body.bot.part[r.toothPart].p.mat);
    const me =
        1 / (1 / r.mass + 1 / Math.max(0.5, foeR ? foeR.mass : part.mass) + this.invAt(r.body, hub, out) + this.invAt(m.body, at, out)),
      E = 0.5 * me * vn * vn,
      dent = Math.min(tool, tm ? specific(tm) : 0.5) * Math.min(r.width, 55) * b * 2 * Math.sqrt(2 * Re * 1000 * b) * 0.667;
    const p = dent >= E ? me * vn * 1.1 : me * (vn - Math.sqrt(vn * vn - (2 * dent) / me));
    this.push(m.body, at, mul(out, p));
    this.push(r.body, hub, mul(out, -p));
    const spent = Math.min(E, dent);
    r.w -= Math.sign(r.w) * Math.min(Math.abs(r.w) * 0.2, spent / (r.J * Math.max(1, Math.abs(r.w))));
    if (!foeR || spent < 150) return;
    const bot = r.body.bot,
      tb = m.body.bot; // weapon on weapon: sparks and a line in the log. A hard one is fighting for the referee, but no blow: nothing gave way, and a program should try another side
    this.log({
      type: 'hit',
      side: SIDE[bot.side],
      weapon: r.id,
      on: part.id,
      foe: SIDE[tb.side],
      debris: false,
      slide: false,
      clash: true,
      energy: Math.round(spent),
      impulse: Math.round(p),
      tip: Math.round(Math.abs(r.w) * R),
      bite: r1(b),
      at: at.map(r2),
      dir: dir.map(r2),
      out: out.map(r2),
    });
    if (spent >= league.fight.blow && this.t - (this.blow ?? 0) < 25) {
      this.clashed = this.t;
      this.empty = 0;
    }
  }
  // The tooth of rotor r (robot bot) meets `m`: a part of the other robot, debris, the floor or a wall.
  // Is there more of the same metal behind the point of contact, where the tooth comes from? Then it slides over a flat face. It only catches on an edge, a corner or a hole.
  smooth(m, at, n, dir, R, bite) {
    if (m.world) return true;
    if (m.rotor || m.part.p.type || m.part.body !== m.body) return false;
    const e = m.part,
      p = e.p,
      h = p.depth / 2000,
      put = (v) => sub(qinv(e.q, sub(this.toLocal(e.body, v), e.at)), [0, 0, 0]),
      s = Math.sqrt((2 * R * bite) / 1000);
    const inside = (v) => {
      if (Math.abs(v[2]) > h) return false;
      const x = v[0] * 1000,
        y = v[1] * 1000,
        o = p.outline;
      let c = false;
      for (let i = 0, j = o.length - 1; i < o.length; j = i++)
        if (o[i][1] > y !== o[j][1] > y && x < ((o[j][0] - o[i][0]) * (y - o[i][1])) / (o[j][1] - o[i][1]) + o[i][0]) c = !c;
      return c;
    };
    const l = put(at);
    if (e.wounds.some((w) => w.open && len(sub(w.p, l)) < (w.w + w.L) / 2000 + s)) return false;
    for (let d = 0.001; d < 0.03; d += 0.003) if (inside(put(mad(at, n, d)))) return inside(put(mad(mad(at, n, d), dir, -s)));
    return false;
  }
  bite(bot, r, m, at, bite, touch) {
    const A = r.body,
      target = m.world ? null : m.body,
      tb = target && !target.debris ? target.bot : null,
      ax = qrot(A.q, r.axis),
      c = this.toWorld(A, r.C),
      rel = sub(at, c),
      z = dot(rel, ax),
      out = norm(mad(rel, ax, -z));
    if (len(out) < 0.5) return;
    const hub = mad(c, ax, clamp(z, -r.width / 1000, r.width / 1000)),
      dir = mul(cross(ax, out), r.w >= 0 ? 1 : -1),
      R = r.rmax;
    const foeR = m.rotor && !m.rotor.dead ? m.rotor : null;
    let vt = this.velAt(target, at),
      extra = 0;
    if (foeR) {
      const fx = qrot(target.q, foeR.axis),
        arm = sub(at, this.toWorld(target, foeR.C));
      vt = add(vt, mul(cross(fx, arm), foeR.w));
      const k = dot(cross(arm, dir), fx);
      extra = (k * k) / foeR.J;
    }
    const v = Math.abs(r.w) * R + dot(sub(this.velAt(A, hub), vt), dir);
    if (foeR && v < 0.5 * Math.abs(r.w) * R) return this.knock(r, m, at, out, hub, R, bite, foeR, dir);
    /* two drums that turn against each other like a pair of gears */ if (v < 2) return;
    const mI = (R * R) / r.J + this.invAt(A, hub, dir) + this.invAt(target, at, dir) + extra,
      me = 1 / mI,
      Eav = 0.5 * me * v * v;
    const tool = bot.part[r.toothPart].p.mat,
      tp = m.part?.p,
      tm = tp?.mat,
      ut = m.world === 'floor' ? 1.5 : m.world ? 1.5 : tm ? edge(tm) : 0.9,
      uw = edge(tool),
      spring = tm?.spring ?? (tp?.type === 'wheel' ? 0.5 : 0);
    const h0 = bite;
    bite = clamp(bite, 0.15, r.toothHeight * 0.8) * r.sharp * Math.min(1, uw / ut);
    const lx = tp ? this.span(tp, this.localDir(m.part, ax)) : 1e3,
      ly = tp ? this.span(tp, this.localDir(m.part, dir)) : 1e3,
      w = Math.min(r.width, lx, 55),
      e = 0.12,
      slide = this.smooth(m, at, touch.n, dir, R, bite);
    let L = Math.min(2 * Math.sqrt(2 * R * 1000 * bite), ly + 4),
      chip = ut * w * bite * L * 0.667;
    if (slide) {
      const most = 0.12 * touch.J,
        E = most * v - (most * most) / (2 * me);
      if (most < me * v && E < chip) {
        const k = cbrt(E / (ut * w * 1.333 * Math.sqrt(2 * R * 1000)));
        chip = E;
        bite = k * k;
        L = Math.min(2 * Math.sqrt(2 * R * 1000 * bite), ly + 4);
      }
    } // steel on steel at 100 m/s: friction is about 0.12 of the force that presses the two together
    let p, D;
    if (chip >= Eav) {
      p = me * v * (1 + e);
      D = Eav * (1 - e * e);
    } else {
      p = me * (v - Math.sqrt(v * v - (2 * chip) / me));
      D = chip;
    }
    if (D < 3) {
      r.w -= (Math.sign(r.w) * p * R) / r.J;
      return;
    }
    if (tb && !slide && m.part.body === target && D > 350 && !bot.part[r.parts[0]].gone) {
      /* a weapon that was torn off with its holder and still turns is no longer a machine: its blow is a plain push and a cut */ this.smash(
        bot,
        tb,
        r,
        m,
        { slide, at, dir, out, R, w, b: bite, L, v, ut, uw, spring }
      );
      return;
    }
    if (tb && m.part.body === target) this.knock(r, m, at, out, hub, R, h0, foeR, dir); // a flat face, or a chip thinner than the edge of the tooth: it rides over it
    r.hits++;
    r.energy += D;
    r.best = Math.max(r.best, D);
    // the blow, as a force on both frames
    const soft = tp?.type === 'wheel' ? 0.004 : tm?.u ? 0.003 : 0.0015,
      F = p / soft;
    let given = p;
    const ev = this.log({
      type: 'hit',
      side: SIDE[bot.side],
      weapon: r.id,
      on: m.world ?? m.part.id,
      foe: tb ? SIDE[tb.side] : null,
      debris: !!target?.debris,
      slide,
      energy: Math.round(D),
      impulse: Math.round(p),
      tip: Math.round(v),
      bite: r1(bite),
      at: at.map(r2),
      dir: dir.map(r2),
      out: out.map(r2),
    });
    r.w -= (Math.sign(r.w) * p * R) / r.J;
    if (foeR) {
      const fx = qrot(target.q, foeR.axis),
        arm = sub(at, this.toWorld(target, foeR.C));
      foeR.w += dot(cross(arm, mul(dir, p)), fx) / foeR.J;
    }
    const sT = uw / (uw + ut),
      Et = D * sT * (1 - spring),
      Ew = D * (1 - sT);
    if (tb) {
      const cause = `${bot.name}'s ${r.id}, ${r1(D / 1000)} kJ at ${Math.round(v)} m/s`,
        held = tb.links.filter((l) => !l.broken && (l.a === m.part.id || l.b === m.part.id)),
        damp = held.length && held.every((l) => l.damped) ? 0.45 : 1;
      if (tp.type) {
        this.harm(tb, m.part, Et, bot.name);
        this.wound(tb, m.part, at, mul(out, 1), Math.min(20, bite), w, Math.min(L, 60), Et, bot.name, dir);
      } else {
        const V = Math.min(w * bite * L * 0.667, Et / ut),
          k = cbrt(V / (w * 1.333 * Math.sqrt(2 * R * 1000))),
          res = this.wound(tb, m.part, at, out, k * k, w, L, Et, cause, dir);
        ev.depth = r1(res.depth);
        ev.thick = r1(res.of);
      }
      this.felt(D);
      bot.score.dealt += Et;
      tb.seenHits.push({ by: 'foe', part: m.part.id, energy: Math.round(D) });
      bot.seenHits.push({ by: 'me', part: m.part.id, energy: Math.round(D) });
      if (m.part.body === target) {
        const passed = this.strain(tb, [m.part], F * damp, cause);
        given = Math.min(p, (passed * soft) / damp);
      }
    } else if (m.world) this.marks.push({ t: this.t, floor: m.world, at: at.map(r2), dir: dir.map(r2), L: r1(L), w: r1(w) });
    const body = tb ? m.part.body : target; // the struck part may have come off in this very blow
    if (body) {
      const J = add(mul(dir, body === target ? given : p * 0.5), mul(out, 0.12 * given));
      this.push(body, at, J);
      if (body !== target && target.parts.length) this.push(tb.main, at, mul(dir, given));
      this.limit(body);
    }
    this.push(A, hub, add(mul(dir, -p), mul(out, -0.12 * p)));
    // what the weapon itself takes
    const cut = Ew / uw,
      tooth = Math.max(300, r.width * r.toothHeight * r.toothHeight * 1.1);
    r.worn += cut * 0.5;
    r.sharp = clamp(1 - (0.7 * r.worn) / tooth, 0.3, 1);
    if (r.worn > tooth && r.teeth.length) {
      r.teeth.pop();
      r.worn = 0;
      r.sharp = 0.8;
      this.log({ type: 'tooth', side: SIDE[bot.side], weapon: r.id, left: r.teeth.length });
    }
    this.jolt(bot, r, F, 'its own blow', `recoil of its own ${r.id}`);
    if (m.rotor && tb && !m.rotor.loose)
      this.jolt(tb, m.rotor, given / soft, `${bot.name}'s ${r.id}`, `${bot.name}'s ${r.id} on ${m.rotor.id}`);
  }
  smash(bot, tb, r, m, h) {
    // a real blow: worked out by the impact solver
    const part = m.part,
      tp = part.p,
      cause = `${bot.name}'s ${r.id} at ${Math.round(h.v)} m/s`,
      ev = this.log({
        type: 'hit',
        side: SIDE[bot.side],
        weapon: r.id,
        on: part.id,
        foe: SIDE[tb.side],
        debris: false,
        slide: h.slide,
        energy: 0,
        impulse: 0,
        tip: Math.round(h.v),
        bite: r1(h.b),
        at: h.at.map(r2),
        dir: h.dir.map(r2),
        out: h.out.map(r2),
      });
    const res = this.crash(
      {
        bots: [bot, tb],
        part,
        rotor: r,
        at: h.at,
        dir: h.dir,
        out: h.out,
        R: h.R,
        w: h.w,
        b: h.b,
        u: Math.min(h.ut, h.uw),
        L: h.L / 1000,
        H: r.toothHeight,
        R2: m.rotor && !m.rotor.loose ? m.rotor.rmax : 0,
      },
      cause
    );
    if (!res) return;
    const bent = res.by.get(tb) ?? 0,
      E = res.cut + bent,
      sT = h.uw / (h.uw + h.ut),
      Et = res.cut * sT;
    Object.assign(ev, {
      energy: Math.round(res.cut + res.bent),
      impulse: Math.round(res.impulse),
      force: Math.round(res.peak),
      ms: r2(res.contact * 1000),
      bent: Math.round(bent),
    });
    r.struck = this.t;
    r.hits++;
    r.energy += E;
    r.best = Math.max(r.best, E);
    this.felt(E);
    bot.score.dealt += E;
    tb.seenHits.push({ by: 'foe', part: part.id, energy: Math.round(E) });
    bot.seenHits.push({ by: 'me', part: part.id, energy: Math.round(E) });
    if (!part.body.dropped && !m.rotor) {
      if (tp.type) {
        this.harm(tb, part, Et, bot.name);
        this.wound(tb, part, h.at, h.out, Math.min(20, h.b), h.w, Math.min(h.L, 60), Et, bot.name, h.dir);
      } else {
        const V = Math.min(h.w * h.b * h.L * 0.667, Et / h.ut),
          k = cbrt(V / (h.w * 1.333 * Math.sqrt(2 * h.R * 1000))),
          w = this.wound(tb, part, h.at, h.out, k * k, h.w, h.L, Et, cause, h.dir);
        ev.depth = r1(w.depth);
        ev.thick = r1(w.of);
      }
    }
    const cut = (res.cut * (1 - sT)) / h.uw,
      tooth = Math.max(300, r.width * r.toothHeight * r.toothHeight * 1.1);
    r.worn += cut * 0.5;
    r.sharp = clamp(1 - (0.7 * r.worn) / tooth, 0.3, 1);
    if (r.worn > tooth && r.teeth.length) {
      r.teeth.pop();
      r.worn = 0;
      r.sharp = 0.8;
      this.log({ type: 'tooth', side: SIDE[bot.side], weapon: r.id, left: r.teeth.length });
    }
  }
  jolt(bot, r, F, by, cause) {
    // a blow runs from the weapon through its shaft into the supports, whoever strikes
    const load = F / r.shaft.load;
    if (load > (r.peakLoad ?? 0)) r.peakLoad = load;
    if (load > 1) {
      r.bent += (load - 1) * 0.8;
      this.log({
        type: 'shaft',
        side: SIDE[bot.side],
        weapon: r.id,
        load: Math.round(F),
        capacity: Math.round(r.shaft.load),
        state: r.bent > 1.5 ? 'broken' : 'bent',
      });
      if (r.bent > 1.5 && !r.dead) {
        r.dead = true;
        if (r.bent > 3) {
          r.shattered = true;
          this.rebuild(bot);
          this.log({
            type: 'broke',
            side: SIDE[bot.side],
            joints: [`shaft of ${r.id}`],
            weak: ['shaft snaps'],
            load: Math.round(F),
            capacity: Math.round(r.shaft.load),
            cause: by,
            lost: r.parts,
          });
        }
      }
    }
    const sup = r.on.filter((id) => !r.lost?.includes(id)).map((id) => bot.part[id]);
    if (sup.length && !r.loose) this.strain(bot, sup, F * 0.8, cause);
  }
  limit(b) {
    const v = len(b.v);
    if (v > 40) b.v = mul(b.v, 40 / v);
    const w = len(b.w);
    const top = b.debris ? 150 : 60;
    if (w > top) b.w = mul(b.w, top / w);
  }

  // Blow or crush between two ordinary parts, from the impulse the physics engine needed.
  bump(pr, J, at, n) {
    const { a, b } = pr,
      A = a.body,
      B = b.world ? null : b.body,
      me = 1 / (this.invAt(A, at, n) + this.invAt(B, at, n)),
      come = Math.max(0, dot(sub(this.velAt(A, at, true), this.velAt(B, at, true)), n)),
      whole = (b) => (b ? 1 / (b.debris ? b.M : b.bot.model.stats.mass) : 0),
      all = 1 / (whole(A) + whole(B));
    if (come > 1) J = Math.min(J, 2 * all * come);
    const E = Math.min((0.5 * J * J) / me, 0.5 * J * (come + 0.02)),
      F = J / 0.003; // the energy of a blow is what the two brought along: a leg pushed by a whole machine brings more than its own mass, a splinter in a corner no more than its speed
    if (b.world === 'floor' && !A.debris && A !== A.bot.main) A.bot.stood = this.t; // a foot on the floor
    pr.soft = (pr.soft ?? 0) * 0.9 + J * 0.1;
    if (J < 6 && E < 4) return;
    const botA = A.debris ? null : A.bot,
      botB = B && !B.debris ? B.bot : null;
    if (!botA && !botB) return;
    const side = (m, dirOut) => {
      if (m.world) return { area: () => 2500, u: 1.5, yield: 355 };
      const p = m.part.p,
        l = this.localDir(m.part, dirOut);
      return { area: (d) => this.tip(p, l, d), u: p.mat ? specific(p.mat) : 0.9, yield: p.mat?.yield ?? 250, spring: p.mat?.spring ?? 0 };
    };
    const sa = side(a, n),
      sb = side(b, mul(n, -1)),
      patch = Math.min(sa.area(1), sb.area(1)),
      press = F / patch; // N/mm2
    const blow = E > 25 && J > 3 * pr.soft;
    const hurt = (m, me2, other, dir, from) => {
      if (m.world || m.body.debris) return 0;
      const bot = m.body.bot;
      let Eg = 0,
        depth = 0;
      if (blow) {
        if (press < me2.yield && !m.part.max) {
          Eg = 0;
        } else Eg = ((E * other.u) / (other.u + me2.u)) * (1 - (me2.spring ?? 0)) * 0.7;
      } else if (press > 3 * me2.yield) {
        depth = clamp(press / (3 * me2.yield) - 1, 0, 1) * 60 * DT;
        Eg = (F * depth) / 1000;
        if (Eg > 0 && !other.world) this.squeezed = this.t;
      } // steady crushing
      if (Eg <= 0) return 0;
      if (m.part.max) this.harm(bot, m.part, Eg * (blow ? 0.6 : 1), from);
      if (blow) {
        let V = Eg / me2.u;
        while (V > 0 && depth < 150) {
          V -= Math.min(sa.area(depth + 1), sb.area(depth + 1)) * 0.5;
          depth += 0.5;
        }
        if (depth <= 0.5) depth = Math.min(0.5, Eg / me2.u / patch);
      }
      const s = Math.sqrt(patch),
        res = this.wound(bot, m.part, at, dir, depth, clamp(s, 4, 60), clamp(s, 4, 60), Eg, from);
      m.last = res;
      return Eg;
    };
    const nameA = botA?.name ?? 'debris',
      nameB = b.world ? `the ${b.world}` : (botB?.name ?? 'debris');
    const ga = hurt(a, sa, sb, mul(n, -1), nameB),
      gb = hurt(b, sb, sa, n, nameA);
    if (botA && botB) {
      botA.score.dealt += gb;
      botB.score.dealt += ga;
      if (blow) this.felt(E >= league.fight.blow ? E : ga + gb);
    } // a machine that lands on the other, or rams it, has struck a blow
    if (E > 150) {
      const last = pr.ev;
      if (last && this.t - last.t < 0.12) {
        last.energy = Math.max(last.energy, Math.round(E));
      } else
        pr.ev = this.log({
          type: b.world ? 'slam' : 'bump',
          side: botA ? SIDE[botA.side] : null,
          part: a.part.id,
          on: b.world ?? b.part.id,
          foe: botB ? SIDE[botB.side] : null,
          energy: Math.round(E),
          at: at.map(r2),
          dir: n.map(r2),
        });
      const knock = (bot, part, body, dir, by) => {
        if (!bot || part.body !== body || body.dropped || part.gone) return;
        if (E > 500 && J > 120 && this.t - (bot.knocked ?? -1) > 0.03) {
          bot.knocked = this.t;
          this.crash({ bots: [bot], part, at, dir, J, T: 0.004 }, `impact with ${by}`);
        } else this.strain(bot, [part], F * 0.5, `impact with ${by}`);
      };
      knock(botA, a.part, A, mul(n, -1), nameB);
      knock(botB, b.part, B, n, nameA);
    }
  }
  tip(p, n, d) {
    // contact patch (mm2) of a part pressed `d` mm deep in direction n
    if (Math.abs(n[2]) > 0.6) return 2500;
    if (p.round && Math.abs(n[2]) < 0.3) return Math.min(2500, Math.sqrt(4 * p.round * d) * Math.min(60, p.depth));
    let top = -1e9;
    for (const [x, y] of p.outline) top = Math.max(top, x * n[0] + y * n[1]);
    let lo = 1e9,
      hi = -1e9;
    const o = p.outline,
      see = (x, y) => {
        const k = -x * n[1] + y * n[0];
        if (k < lo) lo = k;
        if (k > hi) hi = k;
      };
    for (let i = 0; i < o.length; i++) {
      const a = o[i],
        b = o[(i + 1) % o.length],
        ka = a[0] * n[0] + a[1] * n[1] - top + d,
        kb = b[0] * n[0] + b[1] * n[1] - top + d;
      if (ka >= 0) see(a[0], a[1]);
      if (ka * kb < 0) {
        const s = ka / (ka - kb);
        see(a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s);
      }
    }
    return clamp(Math.max(3, hi - lo) * Math.min(60, p.depth), 9, 2500);
  }

  // --- one step of the machines ------------------------------------------------------------------------------------------------
  drive(bot) {
    for (const d of Object.values(bot.drives)) d.temp -= ((d.temp - 25) * DT) / 240; // air cools a motor, slowly
    const useful = bot.power && bot.alive && !bot.brainError,
      sag = bot.supply
        ? clamp(1 - (0.25 * (bot.load ?? 0)) / bot.supply, 0.4, 1) * (0.88 + (0.12 * bot.charge) / (bot.cap || bot.fullCharge))
        : 0;
    let load = 0;
    const torque = (d, cmd, w) => {
      // motor torque at the output shaft for output speed w
      d.power = 0;
      if (!d.ok || !useful || !cmd) {
        return -clamp(w * 0.002, -0.05, 0.05) * d.ratio;
      }
      const hot = d.temp > 110 ? clamp((150 - d.temp) / 40, 0, 1) : 1,
        wm = w * d.ratio,
        w0 = d.w0 * sag,
        lim = d.stall * hot;
      let T = d.stall * (cmd - wm / w0) * hot;
      T = clamp(T, -lim, lim);
      if (T * wm > 0 && T * wm > d.peak * hot) T = (d.peak * hot) / wm;
      const cap = (d.peak / d.w0) * 4;
      T = clamp(T, -cap, cap);
      const mech = T * wm,
        loss = (T / d.stall) * (T / d.stall) * d.peak * 1.4 + 20;
      d.power = Math.max(0, mech) + loss;
      load += d.power;
      d.temp += (loss * DT) / d.heatCap;
      if (d.temp > 150 && !bot.part[d.id].dead) {
        bot.part[d.id].dead = true;
        this.log({ type: 'dead', side: SIDE[bot.side], part: d.id, what: bot.part[d.id].p.item.name, by: 'overheating' });
        this.active(bot);
      }
      return T * d.ratio * d.eff;
    };
    // wheels
    const cmd = bot.cmd.motors,
      sets = new Map();
    for (const w of bot.wheels)
      if (!w.broken) {
        const k = w.motor ?? w.part;
        (sets.get(k) ?? sets.set(k, []).get(k)).push(w);
      }
    for (const [k, ws] of sets) {
      const d = bot.drives[k],
        J = ws.reduce((s, w) => s + w.J, 0) + (d ? d.inertia * d.ratio * d.ratio : 0);
      let w = ws[0].w;
      const body = bot.part[ws[0].part].body;
      if (d) {
        const T = torque(d, clamp(cmd[k] ?? 0, -1, 1), w);
        const f = (T * DT) / J,
          top = d.w0 / d.ratio;
        w = clamp(w + f, -top * 1.3, top * 1.3);
      } else w *= 0.999;
      for (const x of ws)
        for (const c of x.contacts) {
          const ax = qrot(body.q, x.axis),
            t = norm(cross(ax, c.n));
          if (len(t) < 0.5) continue;
          const s = cross(c.n, t),
            o = c.body,
            v = sub(this.velAt(body, c.at), this.velAt(o, c.at)),
            share = 1 / Math.max(1, x.contacts.length);
          const mt2 = 1 / (this.invAt(body, c.at, t) + this.invAt(o, c.at, t) + (x.radius * x.radius) / J),
            ms = 1 / (this.invAt(body, c.at, s) + this.invAt(o, c.at, s)),
            slip = dot(v, t) - w * x.radius;
          let pt = -slip * mt2 * 0.35 * share,
            ps = -dot(v, s) * ms * 0.25 * share;
          if (d && d.power > 0 && Math.abs(cmd[k] ?? 0) > 0.05) bot.drove = this.t;
          const max = x.mu * league.arena.floorFrictionTyre * c.J,
            l = Math.sqrt(pt * pt + ps * ps);
          if (l > max) {
            pt *= max / l;
            ps *= max / l;
          }
          const J3 = add(mul(t, pt), mul(s, ps));
          this.push(body, c.at, J3);
          if (o) this.push(o, c.at, mul(J3, -1));
          w -= (pt * x.radius) / J;
        }
      for (const x of ws) {
        x.w = w;
        x.angle += w * DT;
      }
      if (d) d.w = w;
    }
    // rotors
    for (const r of bot.rotors) {
      if (r.loose) continue;
      const b = r.body,
        d = bot.drives[r.drive],
        ax = qrot(b.q, r.axis);
      let T = r.dead ? 0 : torque(d, clamp(cmd[r.drive] ?? 0, -1, 1), r.w);
      const drag =
        0.15 +
        0.4 * Math.min(r.bent, 1.5) * Math.abs(r.w) * r.J +
        0.06 * r.w * r.w * r.rmax * r.rmax * r.rmax * r.rmax * (r.rmax + r.width / 1000) +
        (r.dead ? 25 * r.J : 0);
      const w0 = r.w;
      r.w += (T * DT) / r.J;
      r.w -= Math.sign(r.w) * Math.min(Math.abs(r.w), (drag * DT) / r.J);
      const dw = r.w - w0;
      this.twist(b, mul(ax, -dw * r.J));
      r.angle += r.w * DT;
      if (r.angle > 1e4) r.angle -= 2 * PI * Math.floor(r.angle / (2 * PI));
      if (Math.abs(r.w) * r.rmax > 0.6 * r.tip) r.fast += DT;
      // gyroscope: I (w' - w) = dt [H]x (w + w') / 2. The middle of the step: it cannot blow up, and it takes no energy, so a thrown machine keeps wobbling until it lands
      const H = mul(ax, (r.J * r.w * DT) / 2),
        S = [0, -H[2], H[1], H[2], 0, -H[0], -H[1], H[0], 0];
      b.w = mv(
        minv(b.Iw.map((x, i) => x - S[i])),
        mv(
          b.Iw.map((x, i) => x + S[i]),
          b.w
        )
      );
      b.dirty = true;
      this.gear(bot, r);
    }
    // hinges with motors
    for (const h of bot.hinges) {
      if (h.broken) continue;
      const a = bot.part[h.a].body,
        b = bot.part[h.b].body,
        ax = qrot(a.q, h.axis),
        rel = qmul([-a.q[0], -a.q[1], -a.q[2], a.q[3]], b.q),
        s = dot([rel[0], rel[1], rel[2]], h.axis);
      h.angle = 2 * atan2(s, rel[3]);
      if (h.angle > PI) h.angle -= 2 * PI;
      if (h.angle < -PI) h.angle += 2 * PI;
      h.w = dot(sub(b.w, a.w), ax);
      if (h.drive) {
        const d = bot.drives[h.drive],
          T = torque(d, clamp(cmd[h.drive] ?? 0, -1, 1), h.w),
          inv = dot(ax, mv(a.inv, ax)) + dot(ax, mv(b.inv, ax)),
          Jm = d.inertia * d.ratio * d.ratio;
        /* a leg that swings free takes most of the torque to speed up the motor itself; a leg that carries the machine hardly turns, and all of it arrives. How freely it turns is seen from the step before */ if (
          h.gave
        )
          h.free += (clamp((h.w - h.was) / h.gave, 0, inv) - h.free) * 0.25;
        else h.free ??= inv;
        h.free = Math.min(h.free, inv);
        const k = 1 / (1 + Jm * h.free);
        let P = T * DT * k;
        const top = d.w0 / d.ratio,
          target = clamp(h.w + P * inv, -top * 1.05, top * 1.05);
        P = (target - h.w) / inv;
        h.gave = Math.abs(P) > 1e-4 ? P : 0;
        h.was = h.w;
        this.twist(b, mul(ax, P));
        this.twist(a, mul(ax, -P));
        if (Math.abs(cmd[h.drive] ?? 0) > 0.05 && Math.abs(h.w) > 0.2 && this.t - (bot.stood ?? -9) < 0.3)
          bot.drove = this.t; /* legs at work */
      }
    }
    // rams
    for (const r of bot.rams) {
      const a = bot.part[r.a].body,
        b = bot.part[r.b].body;
      if (!r.ok || a === b) continue;
      const A = this.toWorld(a, r.A),
        B = this.toWorld(b, r.B);
      r.v0 = dot(sub(this.velAt(b, B), this.velAt(a, A)), norm(sub(B, A)));
    } // speeds from before any of them pushes: standing still costs no air
    for (const r of bot.rams) {
      const a = bot.part[r.a].body,
        b = bot.part[r.b].body;
      if (!r.ok || a === b) {
        r.on = 0;
        continue;
      }
      const A = this.toWorld(a, r.A),
        B = this.toWorld(b, r.B),
        d = sub(B, A),
        L = len(d),
        n = mul(d, 1 / L),
        v = dot(sub(this.velAt(b, B), this.velAt(a, A)), n);
      r.len = L;
      const c = useful ? clamp(bot.cmd.rams[r.part] ?? 0, -1, 1) : 0;
      let F = 0;
      if (r.tank) {
        if (c > 0.1 && bot.gas > 0 && L < r.hi) {
          F = r.force * clamp(1 - v / r.speed, 0, 1) * clamp(bot.gas / 4000, 0, 1);
          bot.gas -= Math.max(0, r.v0) * DT * r.force * 1.15 + (r.on ? 0 : 60);
          if (!r.on) r.uses++;
          r.on = 1;
        } else {
          r.on = 0;
          if (c < -0.1 && L > r.lo) F = -400 * clamp(1 + v / 1.5, 0, 1);
        }
      } else {
        const want = Math.abs(c) > 0.05 ? c * r.speed : 0,
          miss = (want - v) / (this.invAt(a, A, n) + this.invAt(b, B, n)) / DT;
        r.keep = clamp((r.keep ?? 0) + 0.2 * miss, -r.force, r.force);
        /* the pressure that stays in the cylinder: a load that does not move meets the full force, and one that hangs on it does not sink */ F =
          clamp(r.keep + 0.8 * miss, -r.force, r.force);
        if (want) load += Math.abs(F * want) * 1.6 + 60;
      }
      if (F) {
        this.push(b, B, mul(n, F * DT));
        this.push(a, A, mul(n, -F * DT));
      }
    }
    for (const p of bot.parts)
      if (p.p.type === 'magnet' && !p.gone && !p.dead) {
        const low = this.toWorld(p.body, p.at),
          flat = Math.abs(dot(qrot(p.body.q, qrot(p.q, [0, 0, 1])), [0, 0, 1])),
          z = low[2] - p.p.depth / 2000;
        if (flat > 0.98 && z < p.p.item.gap / 1000) this.push(p.body, low, [0, 0, -p.p.item.pull * DT]);
      }
    bot.load = load;
    bot.charge = Math.max(0, bot.charge - load * DT);
    if (bot.charge === 0 && bot.power) {
      bot.power = false;
      this.log({ type: 'dead', side: SIDE[bot.side], part: 'battery', what: 'Battery is empty', by: 'use' });
    }
  }
  gear(bot, r) {
    // fast rotors collide as the volume they sweep, slow ones as their real shape
    const tip = Math.abs(r.w) * r.rmax,
      busy = this.t - (r.touch ?? -9) < 0.1;
    if (r.slow && tip > 7 && !busy) {
      r.slow = false;
      for (const m of r.body.cols) if (m.rotor === r) m.c.setEnabled(m.swept);
    } else if (!r.slow && tip < 4) {
      r.slow = true;
      for (const m of r.body.cols) if (m.rotor === r) m.c.setEnabled(!m.swept);
    }
    if (r.slow) {
      const q = qaxis(r.axis, r.angle);
      for (const m of r.body.cols)
        if (m.rotor === r && !m.swept) {
          m.c.setTranslationWrtParent(vec(add(r.C, qrot(q, sub(m.local.at, r.C)))));
          m.c.setRotationWrtParent(quat(qnorm(qmul(q, m.local.q))));
        }
    }
  }

  tyres() {
    // rubber gives: under its share of the weight a tyre is pressed 7 mm flat, so a wheel that hangs a few millimetres over the floor, because the frame is bent or another wheel is gone, still grips a little
    const S = league.arena.tyreGive / 1000;
    for (const bot of this.bots)
      for (const w of bot.wheels) {
        const e = bot.part[w.part],
          b = e.body;
        if (w.broken || e.gone || e.dead || b.debris) continue;
        const c = this.toWorld(b, e.at),
          a = qrot(b.q, w.axis);
        if (Math.abs(a[2]) > 0.8) continue;
        const R = e.p.item.cyl[0] / 2000,
          H = e.p.item.cyl[1] / 2000,
          k = Math.sqrt(Math.max(0, 1 - a[2] * a[2])),
          low = c[2] - R * k - H * Math.abs(a[2]);
        if (low >= S || low < -0.05) continue;
        const load = (bot.model.stats.mass * G9) / bot.wheels.length,
          stiff = load / S,
          sg = a[2] > 0 ? 1 : -1,
          at = [
            c[0] + (R * a[2] * a[0]) / Math.max(k, 0.2) - H * sg * a[0] * Math.abs(a[2]),
            c[1] + (R * a[2] * a[1]) / Math.max(k, 0.2) - H * sg * a[1] * Math.abs(a[2]),
            Math.max(0, low),
          ];
        const N = Math.min(2.5 * load, stiff * Math.min(S, S - low) - this.velAt(b, at)[2] * 0.7 * Math.sqrt((stiff * load) / G9));
        if (N <= 0) continue;
        const J = N * DT;
        this.push(b, at, [0, 0, J]);
        const on = w.contacts.find((x) => !x.body && x.n[2] > 0.9);
        if (on) on.J += J;
        else w.contacts.push({ at, n: [0, 0, 1], J, body: null });
      }
  }
  contacts() {
    this.queue.drainCollisionEvents((h1, h2, on) => {
      const k = h1 < h2 ? `${h1}|${h2}` : `${h2}|${h1}`;
      if (!on) {
        this.pairs.delete(k);
        return;
      }
      let a = this.meta.get(h1),
        b = this.meta.get(h2);
      if (!a || !b) return;
      if (a.world) [a, b] = [b, a];
      if (a.world) return;
      this.pairs.set(k, { a, b, since: this.t });
    });
    for (const bot of this.bots) for (const w of bot.wheels) w.contacts.length = 0;
    const touching = [false, false],
      jobs = [];
    this.foes = false;
    for (const pr of this.pairs.values()) {
      const { a, b } = pr;
      let J = 0,
        at = [0, 0, 0],
        n = null;
      this.world.contactPair(a.c, b.c ?? b.colRef, (m, flipped) => {
        const nn = m.normal();
        let n1 = flipped ? [-nn.x, -nn.y, -nn.z] : [nn.x, nn.y, nn.z];
        const first = flipped ? b : a;
        for (let i = 0; i < m.numContacts(); i++) {
          const j = m.contactImpulse(i);
          if (j <= 0) continue;
          const l = m.localContactPoint1(i),
            lp = [l.x, l.y, l.z];
          const c = first.world ? first.colRef : first.c,
            tr = c.translation(),
            ro = c.rotation();
          at = mad(at, add([tr.x, tr.y, tr.z], qrot([ro.x, ro.y, ro.z, ro.w], lp)), j);
          J += j;
          n = n1;
        }
      });
      if (J <= 0) continue;
      at = mul(at, 1 / J);
      if (!b.world && a.body.bot !== b.body.bot && !a.body.debris && !b.body.debris) {
        this.foes = true;
        touching[0] = touching[1] = true;
        for (const m of [a, b])
          if (!m.rotor && !m.wheel && m.body !== m.body.bot.main && m.body.bot.hinges.length) m.body.bot.armed = this.t;
      }
      if (a.wheel) a.wheel.contacts.push({ at, n: mul(n, -1), J, body: b.world ? null : b.body });
      if (b.wheel) b.wheel.contacts.push({ at, n, J, body: a.body });
      if (a.rotor && !a.rotor.loose) jobs.push([a, b, at, n, J]);
      if (b.rotor && !b.rotor.loose) jobs.push([b, a, at, mul(n, -1), J]);
      if (!(a.rotor && !a.rotor.loose) && !(b.rotor && !b.rotor.loose) && !(a.wheel && b.world)) jobs.push([pr, J, at, n]);
    }
    this.tyres();
    for (const j of jobs) {
      if (j[0].a) {
        const pr = j[0];
        if (pr.a.part.body !== pr.a.body || (!pr.b.world && pr.b.part.body !== pr.b.body)) continue;
        this.bump(pr, j[1], j[2], j[3]);
        continue;
      }
      const [me, other, at, n, Jn] = j,
        r = me.rotor;
      if (r.loose || r.body !== me.body) continue;
      r.touch = this.t;
      const key = other.world ?? `${other.body.id}:${other.part.i}`;
      if (r.pend.has(key)) {
        const h = r.pend.get(key);
        h.at = at;
        h.seen = this.t;
        h.J += Jn;
        continue;
      }
      const tb = other.world ? null : other.body,
        close = Math.max(0, dot(sub(this.velAt(me.body, at, true), this.velAt(tb, at, true)), n)),
        teeth = r.teeth.length;
      if (!teeth) continue;
      // time until the next tooth comes round to the point of contact
      const ax = qrot(me.body.q, r.axis),
        rel = sub(at, this.toWorld(me.body, r.C)),
        az = atan2(dot(rel, qrot(me.body.q, r.ref2)), dot(rel, qrot(me.body.q, r.ref))),
        dirn = r.w >= 0 ? 1 : -1;
      let wait = 9;
      for (const t of r.teeth) {
        let d = ((az - (t.angle + r.angle)) * dirn) / (2 * PI);
        d -= Math.floor(d);
        wait = Math.min(wait, (d * 2 * PI) / Math.max(1, Math.abs(r.w)));
      }
      r.pend.set(key, { m: other, at, close, n, J: Jn, due: this.t + wait, wait, seen: this.t });
    }
    for (const bot of this.bots)
      for (const r of bot.rotors)
        for (const [k, h] of r.pend)
          if (this.t >= h.due) {
            r.pend.delete(k);
            if (r.loose || (!h.m.world && h.m.part.body !== h.m.body) || this.t - h.seen > 0.02 || (!h.m.world && r.struck === this.t))
              continue;
            /* one tooth strikes one real blow at a time */ this.bite(
              bot,
              r,
              h.m.world ? h.m : this.outer(r, h.m, h.at),
              h.at,
              h.close * h.wait * 1000,
              h
            );
          }
  }

  outer(r, m, at) {
    // the tooth comes from outside: a whole plate in front of the part takes the blow
    const hub = this.toWorld(r.body, r.C),
      ax = qrot(r.body.q, r.axis),
      rel = sub(at, hub),
      from = mad(hub, ax, dot(rel, ax)),
      d = sub(at, from),
      L = len(d);
    if (L < 0.01) return m;
    const dir = mul(d, 1 / L),
      ray = new this.R.Ray(vec(from), vec(dir)),
      tried = new Set();
    for (let i = 0; i < 4; i++) {
      const hit = this.world.castRay(ray, L + 0.02, true, undefined, undefined, undefined, undefined, (c) => {
        const x = this.meta.get(c.handle);
        return !!x && !x.world && x.body === m.body && !x.swept && !x.rotor && !tried.has(x.part) && c.isEnabled();
      });
      if (!hit) return m;
      const x = this.meta.get(hit.collider.handle);
      if (x.part === m.part) return m;
      const p = mad(from, dir, hit.timeOfImpact),
        l = qinv(x.part.q, sub(this.toLocal(x.part.body, p), x.part.at));
      if (x.part.wounds.some((w) => w.open && len(sub(w.p, l)) < (w.w + w.L) / 2000 + 0.015)) {
        tried.add(x.part);
        continue;
      }
      return x;
    }
    return m;
  }

  sense(bot) {
    const me = bot.main,
      foe = this.bots[1 - bot.side],
      f = foe.main,
      fx = qrot(me.q, [1, 0, 0]),
      up = qrot(me.q, [0, 0, 1]),
      ff = qrot(f.q, [1, 0, 0]),
      fu = qrot(f.q, [0, 0, 1]);
    const heading = atan2(fx[1], fx[0]),
      noise = () => (this.rand() - 0.5) * 0.03,
      old = (foe.trail2 ??= []);
    old.push({ x: f.x[0], y: f.x[1], h: atan2(ff[1], ff[0]), vx: f.v[0], vy: f.v[1], up: fu[2] });
    if (old.length > 3) old.shift();
    const o = old[0],
      x = o.x + noise(),
      y = o.y + noise(),
      dx = x - me.x[0],
      dy = y - me.x[1],
      wrap = (a) => (a > PI ? a - 2 * PI : a < -PI ? a + 2 * PI : a),
      H = league.arena.half;
    const s = {
      t: r2(this.t),
      left: r2(this.seconds - this.t),
      quiet: r2(this.t - (this.blow ?? 0)),
      restarts: this.restarts ?? 0,
      me: {
        x: r2(me.x[0]),
        y: r2(me.x[1]),
        z: r2(me.x[2]),
        heading,
        up: r2(up[2]),
        vx: r2(me.v[0]),
        vy: r2(me.v[1]),
        forward: r2(dot(me.v, fx)),
        spin: r2(me.w[2]),
        count: bot.still,
      },
      foe: {
        x: r2(x),
        y: r2(y),
        heading: o.h,
        up: r2(o.up),
        vx: r2(o.vx),
        vy: r2(o.vy),
        dist: r2(Math.sqrt(dx * dx + dy * dy)),
        bearing: wrap(atan2(dy, dx) - heading),
        count: foe.still,
      },
      wall: r2(Math.min(H - Math.abs(me.x[0]), H - Math.abs(me.x[1]))),
      arena: H,
      motors: Object.fromEntries(Object.values(bot.drives).map((d) => [d.id, { ok: d.ok, temp: Math.round(d.temp) }])),
      wheels: Object.fromEntries(bot.wheels.map((w) => [w.part, !w.broken && !bot.part[w.part].dead && !bot.part[w.part].gone])),
      rotors: Object.fromEntries(
        bot.rotors.map((r) => [r.id, { ok: !r.dead, rpm: Math.round((r.w * 30) / PI), speed: r2(Math.abs(r.w) / r.top) }])
      ),
      hinges: Object.fromEntries(bot.hinges.map((h) => [h.id, { ok: !h.broken, angle: r1((h.angle * 180) / PI) }])),
      rams: Object.fromEntries(bot.rams.map((h) => [h.part, { ok: h.ok, out: r2(clamp((h.len - h.lo) / (h.hi - h.lo), 0, 1)) }])),
      battery: r2(bot.charge / bot.fullCharge),
      gas: bot.fullGas ? r2(Math.max(0, bot.gas) / bot.fullGas) : 0,
      lost: bot.parts.filter((p) => p.gone).map((p) => p.id),
      hits: bot.seenHits.splice(0),
    };
    return s;
  }
  think() {
    for (const bot of this.bots) {
      if (bot.out || !bot.alive || bot.brainError) {
        bot.cmd = { motors: {}, rams: {} };
        if (bot.brainError && !bot.toldBrain) {
          bot.toldBrain = true;
          this.log({ type: 'brain', side: SIDE[bot.side], error: bot.brainError });
        }
        continue;
      }
      const r = bot.brain.tick(this.sense(bot));
      if (r?.error) {
        bot.brainError = r.error;
        continue;
      }
      if (r?.logs) for (const l of r.logs) if (bot.brainLog.length < 400) bot.brainLog.push(`${r2(this.t)}  ${l}`);
      const c = r?.out ?? {},
        clean = (o) =>
          Object.fromEntries(
            Object.entries(o && typeof o === 'object' ? o : {}).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
          );
      bot.cmd = { motors: clean(c.motors), rams: clean(c.rams) };
    }
  }

  felt(E) {
    this.small = (this.small ?? 0) + E;
    if (this.small >= league.fight.blow) this.struck();
  } // one blow, or many small bites that add up to it
  struck() {
    this.small = 0;
    this.blow = this.t;
    this.empty = 0;
    for (const bot of this.bots) bot.round = [];
  } // a real blow: they are fighting
  judge() {
    // once a second: who is out, and must the referee step in?
    const F = league.fight,
      C = F.circle,
      touch = this.touchTime ?? 0;
    for (const bot of this.bots) {
      if (bot.out) continue;
      const p = bot.main.x,
        up = qrot(bot.main.q, [0, 0, 1])[2],
        fx = qrot(bot.main.q, [1, 0, 0]);
      bot.trail.push([p[0], p[1], atan2(fx[1], fx[0])]);
      if (bot.trail.length > 3) bot.trail.shift();
      const a = bot.trail[0],
        d = Math.max(...bot.trail.map((o) => Math.sqrt((p[0] - o[0]) ** 2 + (p[1] - o[1]) ** 2))),
        last = bot.trail[bot.trail.length - 1];
      let turn = Math.abs(last[2] - a[2]);
      if (turn > PI) turn = 2 * PI - turn;
      const n = bot.trail.length,
        pr = bot.trail[n - 2];
      if (pr) bot.score.distance += Math.sqrt((p[0] - pr[0]) ** 2 + (p[1] - pr[1]) ** 2);
      const R = (bot.round ??= []);
      R.push([p[0], p[1], bot.yaw ?? 0]);
      if (R.length > C.seconds + 1) R.shift();
      const circling =
        touch < 0.5 &&
        R.length > C.seconds &&
        Math.abs(R[R.length - 1][2] - R[0][2]) > C.turns * 2 * PI &&
        R.every((q) => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 < C.reach ** 2); // round and round on one spot is not driving
      const able = bot.alive && bot.power && !bot.brainError,
        tries = Object.values(bot.cmd.motors)
          .concat(Object.values(bot.cmd.rams))
          .some((v) => Math.abs(v) > 0.1),
        own = this.t - (bot.drove ?? 0) < 1 || (tries && !(touch > 0)),
        moved = (d > F.moveDistance || turn > 0.35) && able && own && !circling;
      if (moved) bot.score.moving++;
      if (up > 0.5) bot.score.upright++;
      const held = touch > 0.5 && bot.pinned < F.pinLimit;
      if (moved && this.t > 2) bot.still = 0;
      else if (this.t > 2) {
        if (held && able) bot.pinned++;
        else bot.still++;
      }
      if (bot.still === 1) bot.stillFrom = this.t;
      bot.circling = circling;
      if (up < 0 && !bot.over) {
        bot.over = true;
        this.log({ type: 'flipped', side: SIDE[bot.side] });
      } else if (up > 0.3 && bot.over) {
        bot.over = false;
        this.log({ type: 'righted', side: SIDE[bot.side] });
      }
    }
    // An arm that lifts the other machine off its wheels, or crushes it, is at work and not stuck: each hold gets its ten seconds.
    const grips =
      touch > 0.5 &&
      this.bots.some((x, i) => {
        const o = this.bots[1 - i];
        o.rest = this.t < 2 ? o.main.x[2] : (o.rest ?? o.main.x[2]);
        return this.t - (x.armed ?? -9) < 0.5 && (o.main.x[2] > o.rest + 0.05 || this.t - (this.squeezed ?? -9) < 1);
      });
    this.hold = grips ? (this.hold ?? 0) + 1 : touch > 0.05 ? (this.hold ?? 0) : 0;
    const works = grips && this.hold <= F.hold;
    if (works) this.clashed = this.t;
    this.lockedFor = works ? 0 : Math.max(0, (this.lockedFor ?? 0) + (touch > 0.5 ? 1 : touch > 0.05 ? 0 : -1));
    this.touchTime = 0; // rubbing along with short breaks is still being stuck together
    const [a, b] = this.bots,
      apart = Math.sqrt((a.main.x[0] - b.main.x[0]) ** 2 + (a.main.x[1] - b.main.x[1]) ** 2);
    if ((this.apart ?? 0) - apart > 0.2 && apart > 1.2 && this.t - (this.blow ?? 0) < F.quiet * 2) this.nearing = this.t - F.quiet * 0.6;
    this.apart = apart;
    /* a slow machine on its way to the other one is not idle */ const quiet =
        this.t - Math.max(this.blow ?? 0, this.clashed ?? 0, this.nearing ?? 0),
      left = (this.restarts ?? 0) < F.restarts && (this.empty ?? 0) < F.empty,
      count = Math.max(a.still, b.still),
      dull = quiet >= F.quiet && (count < 3 || (quiet >= F.quiet * 1.5 && count < 7)),
      armed = this.bots.some((x) => x.rotors.some((r) => !r.dead && !r.loose) || x.rams.some((r) => r.ok));
    if (left && !a.out && !b.out && this.t > 5) {
      // stuck together, both helpless at the same moment, or no blow for a while and nobody being counted
      if (this.lockedFor >= F.locked && (quiet >= F.locked || this.lockedFor >= F.locked * 2)) return this.restart('stuck together');
      const drives = (x) =>
        x.alive &&
        x.power &&
        (x.wheels.some((w) => w.motor && !w.broken && !x.part[w.part].gone && !x.part[w.part].dead && x.drives[w.motor].ok) ||
          x.hinges.filter((h) => h.drive && !h.broken && x.drives[h.drive].ok).length > 3);
      if (!this.helped && a.still >= F.countdown / 2 && b.still >= F.countdown / 2 && (drives(a) || drives(b))) {
        this.helped = true;
        return this.restart('neither moves');
      }
      if (dull && armed) return this.restart('no blow');
    }
    for (const bot of this.bots)
      if (!bot.out && bot.still >= F.countdown) {
        bot.out = { t: r2(this.t), why: this.whyOut(bot) };
        this.log({ type: 'out', side: SIDE[bot.side], why: bot.out.why });
      }
    const out = this.bots.map((x) => !!x.out);
    if (out[0] || out[1]) {
      this.end ??= this.t + (out[0] && out[1] ? 0 : 2);
      if (this.t >= this.end || (out[0] && out[1])) this.finish(out[0] && out[1] ? null : out[0] ? 1 : 0, 'knockout');
    } else if (this.t >= this.seconds - 0.01 || (dull && !(left && armed))) this.finish(null, 'judges');
  }
  // The referee stops the fight, brakes the weapons and puts both machines back on their marks the right way up, bent and torn as they are. Nothing is repaired.
  restart(why) {
    this.restarts = (this.restarts ?? 0) + 1;
    this.empty = (this.empty ?? 0) + 1;
    this.blow = this.t;
    this.small = 0;
    this.lockedFor = 0;
    this.nearing = 0;
    this.apart = 0;
    this.last = -1;
    /* the new places are a picture of their own */ const scrap = this.bodies.filter((b) => b.debris);
    const near = Math.max(league.start.near, league.start.x * (0.85 - 0.15 * this.restarts)),
      aside = (this.rand() - 0.5) * 2.4; // each time closer together and on another line: the same places would only bring the same seconds again
    const put = (b, pos, q) => {
      b.rb.setTranslation(vec(pos), true);
      b.rb.setRotation(quat(qnorm(q)), true);
      b.rb.setLinvel(vec([0, 0, 0]), true);
      b.rb.setAngvel(vec([0, 0, 0]), true);
      this.sync(b);
    };
    for (const bot of this.bots) {
      const m = bot.main,
        x = (bot.side ? 1 : -1) * near,
        clear = (y) => Math.min(9, ...scrap.map((b) => Math.sqrt((b.x[0] - x) ** 2 + (b.x[1] - y) ** 2))),
        y = [0, 1.3, -1.3, 2.6, -2.6]
          .map((o) => clamp(o + aside, -3.4, 3.4))
          .reduce((o, v) => (clear(o) > 1 || clear(v) <= clear(o) ? o : v), clamp(aside, -3.4, 3.4));
      let q = qaxis([0, 0, 1], (bot.side ? PI : 0) + (this.rand() - 0.5) * 0.3),
        dq = qnorm(qmul(q, qconj(m.q))),
        x0 = m.x,
        own = this.bodies.filter((b) => b.bot === bot && !b.debris);
      let low = 1e9;
      const to = own.map((b) => [b, qrot(dq, sub(b.pos, x0)), qnorm(qmul(dq, b.q))]);
      for (const [b, pos, bq] of to) for (const p of b.parts) low = Math.min(low, pos[2] + this.bottom(p, bq));
      for (const [b, pos, bq] of to) put(b, [x + pos[0], y + pos[1], pos[2] - low + 0.005], bq);
      for (const b of scrap) {
        const dx = b.x[0] - x,
          dy = b.x[1] - y,
          d = Math.sqrt(dx * dx + dy * dy);
        if (d < 0.8) {
          const k = d > 0.01 ? 0.95 / d : 0;
          put(b, add(b.pos, [k ? dx * (k - 1) : 0, k ? dy * (k - 1) : 0.95, 0.03]), b.q);
        }
      } // scrap is pushed out of the way
      for (const r of bot.rotors)
        if (!r.loose) {
          r.w = 0;
          r.pend.clear();
        }
      for (const w of bot.wheels) w.w = 0;
      for (const d of Object.values(bot.drives)) d.w = 0;
      Object.assign(bot, { trail: [], trail2: [], round: [], still: 0, pinned: 0, drove: this.t });
    }
    this.log({ type: 'restart', why, n: this.restarts, frame: this.frames.length }); // the first picture after it
  }
  bottom(p, q) {
    // how far the lowest point of a part lies below the origin of its body turned by q
    let low = 1e9;
    const see = (v) => {
      const z = qrot(q, v)[2];
      if (z < low) low = z;
    };
    if (p.cells || p.own) {
      for (const k of cellsOf(p)) see(cellAt(p, k).at);
      return low - 0.02;
    }
    for (const [u, v] of p.p.outline)
      for (const h of [-p.p.depth / 2, p.p.depth / 2]) see(add(p.at, qrot(p.q, [u / 1000, v / 1000, h / 1000])));
    return low;
  }
  wheelLow(bot, w) {
    const p = bot.part[w.part].p,
      b = bot.part[w.part].body,
      c = this.toWorld(b, bot.part[w.part].at),
      a = qrot(b.q, w.axis);
    if (Math.abs(a[2]) > 0.8) return 1;
    /* lying on its side a wheel does not drive */ return (
      c[2] - (p.item.cyl[0] / 2000) * Math.sqrt(Math.max(0, 1 - a[2] * a[2])) - (p.item.cyl[1] / 2000) * Math.abs(a[2])
    );
  }
  whyOut(bot) {
    if (bot.brainError) return `control program stopped: ${bot.brainError}`;
    if (!bot.alive) return 'the control computer was lost';
    if (!bot.packs.length) return 'the battery was lost';
    if (!bot.power) return 'the battery ran empty';
    const w = bot.wheels.filter((x) => x.motor),
      up = w.filter((x) => !x.broken && !bot.part[x.part].gone),
      ok = up.filter((x) => bot.drives[x.motor].ok);
    if (w.length && !up.length) return 'all driven wheels are gone';
    if (w.length && !ok.length) return 'no drive motor works any more';
    const tilt = Math.abs(qrot(bot.main.q, [0, 0, 1])[2]),
      reach = ok.some((x) => this.wheelLow(bot, x) < 0.02);
    if (!reach) return tilt < 0.6 ? 'stands on its side, no driven wheel reaches the floor' : 'no driven wheel reaches the floor';
    if (bot.circling) return 'can only turn on the spot';
    if (ok.length <= w.length / 2) return `only ${ok.length} of ${w.length} driven wheels still work`;
    return 'did not move for ten seconds';
  }
  finish(winner, how) {
    const J = league.judges,
      [a, b] = this.bots,
      share = (x, y) => (x + y > 0 ? x / (x + y) : 0.5),
      hurt = (bot) =>
        bot.parts.reduce(
          (s, p) =>
            s +
            (p.gone
              ? p.p.cost
              : p.dead
                ? p.p.cost * 0.9
                : p.p.cost * Math.min(0.6, p.wounds.reduce((q, w) => q + (w.open ? 0.2 : 0.03), 0) + (p.max ? (0.5 * p.dmg) / p.max : 0))),
          0
        ) / bot.parts.reduce((s, p) => s + p.p.cost, 0); // the share of the machine that is lost, so a dear robot is not punished for its price
    a.score.value = hurt(b);
    b.score.value = hurt(a);
    const pts = {
      damage: share(a.score.value, b.score.value) * J.damage,
      aggression: share(a.score.approach, b.score.approach) * J.aggression,
      control:
        share(
          a.score.pushed + a.score.moving * 0.2 + a.score.upright * 0.2,
          b.score.pushed + b.score.moving * 0.2 + b.score.upright * 0.2
        ) * J.control,
    };
    const A = pts.damage + pts.aggression + pts.control,
      all = J.damage + J.aggression + J.control;
    this.points = {
      damage: [r1(pts.damage), r1(J.damage - pts.damage)],
      aggression: [r1(pts.aggression), r1(J.aggression - pts.aggression)],
      control: [r1(pts.control), r1(J.control - pts.control)],
      total: [r1(A), r1(all - A)],
    };
    if (winner === null) {
      winner = A >= all / 2 ? 0 : 1;
      if (how === 'knockout') how = 'both out, judges';
    }
    this.over = { winner: SIDE[winner], how, t: r2(this.t) };
    this.log({ type: 'end', winner: SIDE[winner], how });
  }

  record() {
    // one frame: every body's pose, then the machines' dials. 50 a second; the moment of a blow and the time right after it are kept in full
    if (this.last === this.t) return;
    this.last = this.t;
    if (this.opts.noFrames) {
      this.frames.length++;
      return;
    }
    const f = {
      t: this.t,
      b: this.bodies.map((b) => [b.id, ...b.pos, ...b.q]),
      r: this.bots.map((bot) => ({
        rotors: bot.rotors.map((r) => [r.angle, r.w]),
        wheels: bot.wheels.map((w) => w.angle),
        rams: bot.rams.map((r) => r.len),
        battery: bot.charge / bot.fullCharge,
        gas: bot.fullGas ? Math.max(0, bot.gas) / bot.fullGas : 0,
        speed: len(bot.main.v),
        still: bot.still,
      })),
    };
    if (this.opts.onFrame) this.opts.onFrame(f);
    else this.frames.push(f);
    if (this.opts.onFrame) this.frames.length++;
  }
  advance() {
    // 1/50 s
    if (this.over) return false;
    if (this.step === 0)
      for (const b of this.bodies) {
        b.v0 = b.v;
        b.w0 = b.w;
      }
    this.think();
    for (let i = 0; i < TICK; i++) {
      for (const b of this.bodies)
        if (b.shy && this.t - b.born > 0.6) {
          b.shy = false;
          for (const m of b.cols) m.c.setCollisionGroups(groups(DEBRIS, 0xffff));
        }
      for (const bot of this.bots) this.drive(bot);
      for (const b of this.bodies) {
        this.flush(b);
        b.v0 = b.v;
        b.w0 = b.w;
      }
      try {
        this.world.step(this.queue);
      } catch (e) {
        this.log({ type: 'stopped', why: String(e?.message ?? e).slice(0, 80) });
        this.finish(null, 'judges');
        return false; /* the physics engine gave up: the judges decide on what there was */
      }
      this.step++;
      this.t = this.step * DT;
      for (const b of this.bodies) this.sync(b);
      this.contacts();
      for (const b of this.bodies) this.flush(b);
      if (this.foes) this.touchTime = (this.touchTime ?? 0) + DT;
      if (this.t <= this.fine) this.record();
    }
    const [a, b] = this.bots,
      d = sub(b.main.x, a.main.x),
      n = norm([d[0], d[1], 0]);
    a.score.approach += Math.max(0, dot(a.main.v, n)) * 0.02 * (a.out ? 0 : 1);
    b.score.approach += Math.max(0, -dot(b.main.v, n)) * 0.02 * (b.out ? 0 : 1);
    if (this.foes) {
      const rel = dot(add(a.main.v, b.main.v), n) * 0.02;
      if (rel > 0) a.score.pushed += rel;
      else b.score.pushed -= rel;
    }
    for (const x of this.bots) x.yaw = (x.yaw ?? 0) + x.main.w[2] * 0.02;
    if (this.step % HZ === 0) this.judge();
    this.record();
    return !this.over;
  }
  run() {
    while (this.advance());
    return this;
  }
  hash() {
    // fingerprint of the whole state, to prove that two computers saw the same fight
    let h = 2166136261;
    const f = new Float64Array(1),
      u = new Uint8Array(f.buffer),
      eat = (x) => {
        f[0] = x;
        for (const k of u) {
          h ^= k;
          h = Math.imul(h, 16777619);
        }
      };
    for (const b of this.bodies) [...b.pos, ...b.q, ...b.v, ...b.w].forEach(eat);
    for (const bot of this.bots) {
      eat(bot.charge);
      bot.rotors.forEach((r) => eat(r.w));
    }
    eat(this.events.length);
    return (h >>> 0).toString(16).padStart(8, '0');
  }
  free() {
    for (const b of this.bots) b.brain.dispose();
    this.queue.free();
    this.world.free();
  }
}
