// One fight: two creatures, their programs, the steel that gives way, and the referee.
import { body } from './design.mjs';
import { Tree } from './tree.mjs';
import { World, DT } from './world.mjs';
import { Mover, seat } from './walk.mjs';
import { sin, cos, atan2, clamp } from './dmath.mjs';
export const TICK = 0.02,
  HALL = { half: 5.4, chamfer: 3.16 },
  RULE = { time: 120, count: 10, calm: 25 };
const r3 = (x) => Math.round(x * 1000) / 1000,
  V3 = (a) => [r3(a[0]), r3(a[1]), r3(a[2])],
  len = (a) => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]),
  num = (x, d = 0) => (typeof x === 'number' && x === x && x < 1e9 && x > -1e9 ? x : d),
  vec = (v) =>
    Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every((x) => typeof x === 'number' && x === x)
      ? v.slice(0, 3).map((x) => clamp(x, -20, 20))
      : null;
const THROUGH = 0.2; // metres: how far behind the point of a tool a machine still feels the blow
let made = 0;
export class Fight {
  constructor({ files, brains, seed = 1, record = true, drill = false }) {
    // drill: nobody counts, for looking at how one robot moves
    this.seed = seed;
    this.t = 0;
    this.step = 0;
    this.events = [];
    this.frames = [];
    this.record = record;
    this.over = null;
    this.drill = drill;
    this.world = new World(HALL);
    this.brains = brains;
    this.lastHurt = 0;
    this.shown = [];
    this.states = [];
    const turn = (((seed * 2654435761) >>> 0) % 1000) / 1000 - 0.5;
    this.bots = files.map((file, k) => {
      const b = body(file),
        tree = new Tree(b.links),
        bot = {
          team: k,
          file,
          body: b,
          tree,
          at: new Map(b.links.map((l, i) => [l.uid, i])),
          next: 900,
          pressure: 1,
          oil: 1,
          leak: 0,
          alive: true,
          down: 0,
          dealt: 0,
          limbs: 0,
          note: '',
          logs: [],
          say: null,
          touch: -9,
          stats: { hits: [], tries: [], took: [], jumps: 0, holds: 0, travel: 0 },
        },
        a = k ? Math.PI : 0,
        y = (k ? -1 : 1) * turn * 1.6;
      this.join(tree, bot);
      bot.move = new Mover(bot);
      seat(bot, k ? 3.1 : -3.1, y, a);
      this.world.add(tree, k);
      bot.cost = 0;
      return bot;
    });
    this.bots.forEach((b, k) => {
      b.foe = this.bots[1 - k];
      b.move.host = b.foe;
      b.move.holds = (l) => {
        const g = this.world.grips.get(l.tibia + b.tree.team * 5000);
        return g
          ? g.B.world(
              g.B.links.findIndex((q) => q.uid === g.ub),
              g.lb
            )
          : null;
      };
      b.gear = () => {
        const l = [];
        for (const L of b.tree.links) for (const g of L.gear ?? []) l.push(g);
        return l;
      };
      b.all = b.gear();
    });
    this.world.slip = (g) => {
      const b = g.A.bot,
        l = b?.move.legs.find((q) => q.tibia === g.ua);
      if (l) l.wait = this.t + 0.35;
      this.event('slip', { who: b?.team, at: V3(g.A.p) });
    };
    this.world.wound = (w, grow, top, at, tear) => this.wound(w, grow, top, at, tear);
    this.world.broke = (w, q) => this.opened(w, q);
  }
  join(tree, bot) {
    tree.id = made++ % 1e6;
    tree.bot = bot;
    tree.coils = bot.body.chain > 4;
    bot.tree = tree;
    bot.at = new Map(tree.links.map((l, i) => [l.uid, i]));
    this.fresh = true;
  }
  event(type, o) {
    this.events.push({ t: r3(this.t), type, ...o });
  }
  // --- metal that gives way
  wound(w, grow, top, at, tear) {
    const J = grow * top,
      bot = w.V.bot,
      by = w.T.bot,
      link = w.V.links[w.u.link];
    if (!bot || !by || bot === by) return;
    by.dealt += J;
    this.lastHurt = this.t;
    w.J = (w.J ?? 0) + J;
    if (!w.told) {
      w.told = { t: r3(this.t), by: w.T.links[w.g.link].name, tool: w.g.s.tool, on: link.name, part: w.u.s.name, J: 0, depth: 0 };
      by.stats.hits.push(w.told);
      const v = w.T.speed(w.g.link, at),
        u = w.V.speed(w.u.link, at);
      w.told.speed = r3(len([v[0] - u[0], v[1] - u[1], v[2] - u[2]]));
      this.event('bite', {
        who: by.team,
        by: w.told.by,
        tool: w.told.tool,
        on: link.name,
        uid: link.uid,
        at: V3(at),
        speed: w.told.speed,
        n: V3(w.scar.n),
        scar: link.scars.length - 1,
      });
    }
    if (tear && w.scar.len > (w.shown ?? 0) + 0.06) {
      w.shown = w.scar.len;
      this.event('tear', {
        who: by.team,
        uid: link.uid,
        a: V3(w.scar.s0),
        b: V3(w.scar.s1),
        n: V3(w.scar.n),
        scar: link.scars.indexOf(w.scar),
      });
    }
    w.told.J = Math.round(w.J);
    w.told.depth = r3(w.scar.h);
    if (w.u.s.k !== 'shell' || !link.gear) return;
    const tip = w.V.local(w.u.link, [w.g.w[3], w.g.w[4], w.g.w[5]]);
    let most = 0;
    for (const g of link.gear) {
      if (g.hp <= 0) continue;
      const x = Math.max(0, Math.abs(tip[0] - g.at[0]) - g.half[0]),
        y = Math.max(0, Math.abs(tip[1] - g.at[1]) - g.half[1]),
        z = Math.max(0, Math.abs(tip[2] - g.at[2]) - g.half[2]),
        out = Math.sqrt(x * x + y * y + z * z);
      if (out > THROUGH) continue;
      const part = (1 - out / THROUGH) ** 2,
        h = J * 2.5 * part;
      g.hp -= h;
      if (part > 0.25 && h > most) {
        most = h;
        w.told.gear = g.name;
      }
      if (g.hp <= 0) {
        g.hp = 0;
        this.broke(bot, g, at);
      }
    } /* a plate that is driven in strikes what stands behind it: the nearer, the harder */
  }
  opened(w, q) {
    const L = w.V.links[w.u.link],
      bot = w.V.bot;
    if (!bot) return;
    this.event('open', {
      who: bot.team,
      on: L.name,
      part: w.u.s.name,
      uid: L.uid,
      at: V3(w.V.world(w.u.link, q.at)),
      n: V3(q.n),
      r: r3(q.r),
    });
    if (w.told) w.told.open = true;
  } // a piece of armour is gone
  broke(bot, g, at) {
    this.event('gear', { who: bot.team, name: g.name, at: V3(at) });
    if (g.name === 'accumulator') {
      bot.leak += 0.25;
    }
    if (g.name === 'pump' || g.name === 'valves') bot.leak += 0.04;
  }
  health(bot, name) {
    const g = bot.all.find((x) => x.name === name);
    return g ? (bot.gear().includes(g) ? g.hp / g.full : 0) : 1;
  }
  breaking() {
    // bending against what the tube can still bear
    for (const t of this.world.trees.slice()) {
      if (t.asleep || t.limb) continue;
      for (let i = 1; i < t.n; i++) {
        const L = t.links[i],
          T = L.tube,
          k = 6 * i,
          l = t.load,
          S = t.S;
        if (!T) continue;
        const a = l[k] * S[k] + l[k + 1] * S[k + 1] + l[k + 2] * S[k + 2],
          M = [l[k] - a * S[k], l[k + 1] - a * S[k + 1], l[k + 2] - a * S[k + 2]];
        let worst = len(M) / (T.bend * 1.15),
          x = 0;
        if (L.scars) {
          const d = t.dir(i, L.dir),
            F = [l[k + 3], l[k + 4], l[k + 5]];
          for (const c of L.scars) {
            if (c.id !== 0 || !L.shapes[0] || L.shapes[0].k !== 'cap' || L.shapes[0].tool === 'spike') continue;
            const s = c.x * T3(L.shapes[0].b);
            let lost = 0;
            for (const e of L.scars)
              if (e.id === 0 && Math.abs(e.x - c.x) * T.L < 0.06) lost += ((e.kind === 'blade' ? 1 : 0.55) * e.h) / T.D;
            const left = lost > 0.97 ? 0 : (1 - lost) * Math.sqrt(1 - lost),
              r = [d[0] * s, d[1] * s, d[2] * s],
              m = [l[k] - r[1] * F[2] + r[2] * F[1], l[k + 1] - r[2] * F[0] + r[0] * F[2], l[k + 2] - r[0] * F[1] + r[1] * F[0]],
              bend = left ? len(m) / (T.bend * left) : 9;
            if (bend > worst) {
              worst = bend;
              x = s;
            }
          }
        }
        L.tired = worst > 1 ? (L.tired ?? 0) + (worst * worst - 1) * DT : 0;
        if (worst > 3 || L.tired > 0.008) {
          this.sever(t, i, x);
          break;
        }
      }
    }
  }
  sever(t, i, x) {
    // a limb comes off: at the joint, or where the tube was cut
    const bot = t.bot,
      L = t.links[i],
      cap = L.shapes[0],
      long = T3(cap?.b);
    let tree = t,
      cut = i;
    if (x > 0.05 && x < long - 0.05) {
      // the tube itself parts: a stub stays
      const f = x / long,
        d = L.dir,
        m = L.tube.m,
        uid = bot.next++,
        piece = (a, b, share) => {
          const M = L.m * share,
            c = d.map((v) => (v * (b - a)) / 2),
            k = (M * (b - a) * (b - a)) / 12,
            e = 0.002 * M;
          return {
            m: M,
            c,
            I: [
              e + k * (1 - d[0] * d[0]),
              e + k * (1 - d[1] * d[1]),
              e + k * (1 - d[2] * d[2]),
              -k * d[0] * d[1],
              -k * d[0] * d[2],
              -k * d[1] * d[2],
            ],
          };
        },
        rm = cap.r0 + (cap.r1 - cap.r0) * f,
        end = d.map((v) => v * x),
        stub = {
          ...L,
          ...piece(0, x, f),
          shapes: [{ ...cap, b: end, r1: rm, tool: undefined }],
          tube: { ...L.tube, L: x },
          scars: [],
          cut: [0, x],
        },
        rest = {
          ...L,
          ...piece(x, long, 1 - f),
          uid,
          of: L.uid,
          name: L.name,
          parent: i,
          at: end,
          axis: [0, 1, 0],
          arm: 0,
          scars: [],
          shapes: [{ ...cap, b: d.map((v) => v * (long - x)), r0: rm }],
          tube: { ...L.tube, L: long - x },
          cut: [x, long],
        };
      const links = [],
        q = [],
        v = [],
        keep = (j) => (j <= i ? j : j + 1);
      t.links.forEach((l, j) => {
        if (j === i) {
          links.push(stub, rest);
          q.push(j, -1);
          return;
        }
        const a =
          l.parent === i
            ? { ...l, parent: i + 1, at: l.at.map((z, n) => z - end[n]) }
            : { ...l, parent: l.parent < 0 ? -1 : keep(l.parent) };
        links.push(a);
        q.push(j);
      });
      tree = new Tree(links);
      q.forEach((j, n) => {
        if (j < 0) return;
        tree.q[n] = t.q[j];
        tree.want[n] = t.want[j];
        tree.gain[n] = t.gain[j];
        tree.push[n] = t.push[j];
        if (n) tree.v[5 + n] = t.v[5 + j];
      });
      tree.p.set(t.p);
      tree.o.set(t.o);
      for (let n = 0; n < 6; n++) tree.v[n] = t.v[n];
      cut = i + 1;
    }
    const at = t.world(
        i,
        L.dir.map((v) => v * x)
      ),
      [a, b] = tree.split(cut);
    b.limb = true;
    b.id = made++ % 1e6;
    b.gain.fill(0);
    b.power.fill(0);
    b.push.fill(0);
    for (let k = 0; k < b.n; k++) b.drag[k] *= 6;
    /* the oil stays in its cylinders: the joints give way slowly */ this.join(a, bot);
    this.world.swap(t, [
      [a, t.team],
      [b, t.team],
    ]);
    let foot = false;
    for (const q of bot.move.legs)
      if (x > 0.05 && q.tibia === L.uid) {
        if (x < 0.45 * q.b) q.ok = false;
        q.b = Math.min(q.b, x);
        foot = q.ok;
      }
    /* it goes on walking on the stump: only the foot is gone */ bot.oil = Math.max(0, bot.oil - 0.05);
    bot.leak += 0.05;
    {
      const G = (bot.gone ??= new Set()),
        n = G.size;
      G.add(L.leg ?? L.name);
      if (G.size > n) bot.cost += Math.max(12, Math.round((60 * b.mass) / bot.body.mass));
      bot.limbs = G.size;
    }
    /* a leg that breaks twice is one leg; a big piece of the body counts more than a leg */ bot.foe.dealt += 3000;
    this.lastHurt = this.t;
    this.event('limb', {
      who: bot.team,
      part: L.name,
      uid: L.uid,
      at: V3(at),
      x: r3(x),
      how: x ? 'cut' : 'bent',
      ...(foot ? { foot } : {}),
    });
  }
  // --- oil: every motor lives from it
  hydraulics(bot, dt) {
    const t = bot.tree,
      W = t.watts ?? 0,
      pump = this.health(bot, 'pump') > 0 && this.health(bot, 'battery') > 0 ? 0.35 + 0.65 * this.health(bot, 'pump') : 0;
    bot.oil = Math.max(0, bot.oil - bot.leak * dt * 0.12);
    bot.leak = Math.max(0, bot.leak - dt * 0.045);
    bot.pressure = clamp(bot.pressure + ((pump * 16000 - W - 1500) * dt) / 60000, 0, bot.oil);
    const valves = 0.6 + 0.4 * this.health(bot, 'valves'),
      k = (0.42 + 0.58 * bot.pressure) * valves * (bot.pressure < 0.04 ? bot.pressure / 0.04 : 1);
    bot.brain = this.health(bot, 'computer') > 0;
    bot.force = bot.alive && bot.brain ? k : 0.02;
    t.power.fill(bot.force);
    t.valves = valves;
  }
  // --- what the program sees, and what it may order
  sense(b) {
    const t = b.tree,
      f = b.foe,
      e = f.tree,
      h = b.move.heading(),
      c = cos(h),
      s = sin(h),
      rel = (w) => {
        const x = w[0] - t.p[0],
          y = w[1] - t.p[1];
        return [r3(c * x + s * y), r3(c * y - s * x), r3(w[2])];
      },
      turnIn = (v) => [r3(c * v[0] + s * v[1]), r3(c * v[1] - s * v[0]), r3(v[2])],
      press = (i) => Math.round(len([t.hit[6 * i + 3], t.hit[6 * i + 4], t.hit[6 * i + 5]]) / DT),
      legs = (z) =>
        z.move.legs.map((l) => {
          const o = { name: l.name, ok: l.ok };
          if (l.ok) {
            const i = z.at.get(l.coxa),
              k = z.at.get(l.tibia);
            o.hip = rel(z.tree.world(i, [0, 0, 0]));
            o.knee = rel(z.tree.world(k, [0, 0, 0]));
            o.foot = rel(z.move.tip(l));
            o.state = l.state;
            if (z === b) {
              o.joints = l.J.map((u) => r3(z.tree.q[z.at.get(u)]));
              o.press = Math.round(l.J.length ? press(k) : 0);
            }
          }
          return o;
        }),
      limbs = (z) => {
        const o = {};
        for (const [n, ids] of Object.entries(z.body.groups)) {
          const left = ids.filter((u) => z.at.has(u));
          if (!left.length) {
            o[n] = { ok: false };
            continue;
          }
          const u = left[left.length - 1],
            i = z.at.get(u),
            L = z.tree.links[i],
            T = L.shapes.find((q) => q.tool);
          o[n] = {
            ok: left.length === ids.length,
            base: rel(z.tree.world(z.at.get(left[0]), [0, 0, 0])),
            tip: rel(z.tree.world(i, T ? T.b : L.dir.map((v) => v * (L.len || 0.1)))),
            joints: left.map((q) => r3(z.tree.q[z.at.get(q)])),
          };
          if (left.length > 2) o[n].places = [...left.map((q) => rel(z.tree.world(z.at.get(q), [0, 0, 0]))), o[n].tip];
          if (z === b) o[n].press = left.map((q) => press(z.at.get(q)));
          const w = [...this.world.stuck.values(), ...this.world.cuts.values()].find((q) => q.T === z.tree && ids.includes(q.g.uid));
          if (w) o[n].in = { part: w.V.links[w.u.link].name, depth: r3(w.scar.h) };
        }
        return o;
      },
      p = rel(e.p),
      eh = f.move.heading();
    let y = eh - h;
    while (y > Math.PI) y -= 2 * Math.PI;
    while (y < -Math.PI) y += 2 * Math.PI;
    const v = [t.v[3], t.v[4], t.v[5]],
      u = [e.v[3], e.v[4], e.v[5]],
      gear = (z) => Object.fromEntries(z.all.map((g) => [g.name, r3(z.gear().includes(g) ? g.hp / g.full : 0)]));
    const wall = (dx, dy) => {
        let m = 99;
        for (const P of this.world.planes.slice(1)) {
          const n = P[0] * dx + P[1] * dy;
          if (n < -1e-6) m = Math.min(m, (P[3] - P[0] * t.p[0] - P[1] * t.p[1]) / n);
        }
        return r3(m);
      },
      spots = (z) => {
        const g = (q) => {
          const G = z.all.find((x) => x.name === q),
            i = z.tree.links.findIndex((l) => l.gear?.includes(G));
          return i < 0 ? null : rel(z.tree.world(i, G.at));
        };
        return Object.fromEntries(z.all.map((x) => [x.name, g(x.name)]));
      };
    return {
      time: r3(this.t),
      me: {
        pos: V3(t.p),
        heading: r3(h),
        up: r3(t.R[8]),
        height: r3(t.p[2]),
        speed: turnIn(v),
        turning: r3(t.v[2]),
        tilt: [r3(atan2(t.R[2], Math.sqrt(t.R[0] * t.R[0] + t.R[1] * t.R[1]))), r3(atan2(t.R[5], t.R[8]))],
        spin: turnIn([t.v[0], t.v[1], t.v[2]]),
        mode: b.move.mode,
        pressure: r3(b.pressure),
        oil: r3(b.oil),
        press: press(0),
        legs: legs(b),
        limbs: limbs(b),
        gear: gear(b),
        touching: this.t - b.touch < 0.06,
        feetHolding: b.move.mode === 'cling' ? b.move.legs.filter((l) => l.ok && b.move.holds(l)).length : 0,
      },
      enemy: {
        at: p,
        distance: r3(Math.sqrt(p[0] * p[0] + p[1] * p[1])),
        angle: r3(atan2(p[1], p[0])),
        heading: r3(y),
        up: r3(e.R[8]),
        height: r3(e.p[2]),
        speed: turnIn(u),
        turning: r3(e.v[2]),
        mode: f.move.mode,
        pressure: r3(f.pressure),
        legs: legs(f),
        limbs: limbs(f),
        gear: gear(f),
        inside: spots(f),
      },
      wall: { front: wall(c, s), back: wall(-c, -s), left: wall(-s, c), right: wall(s, -c), center: rel([0, 0, 0]) },
    };
  }
  order(b, o) {
    if (!o || typeof o !== 'object') return;
    const m = b.move,
      c = m.cmd,
      k = b.body,
      mv = Array.isArray(o.move) ? o.move : [0, 0, 0];
    let x = num(mv[0]),
      y = num(mv[1]);
    const l = Math.sqrt(x * x + y * y),
      top = b.file.speed ?? 3;
    if (l > top) {
      x *= top / l;
      y *= top / l;
    }
    c.x = x;
    c.y = y;
    {
      const w = b.file.turn ?? 3;
      c.turn = clamp(num(mv[2]), -w, w);
    }
    c.height = clamp(num(o.height, k.stand), k.stand * 0.45, k.stand * 1.35);
    c.pitch = clamp(num(o.pitch), -0.5, 0.6);
    c.roll = clamp(num(o.roll), -0.4, 0.4);
    const e = Array.isArray(o.lean) ? o.lean : [0, 0];
    c.lx = clamp(num(e[0]), -0.22, 0.22);
    c.ly = clamp(num(e[1]), -0.16, 0.16);
    c.wide = clamp(num(o.wide, 1), 0.7, 1.25);
    const h = m.heading(),
      C = cos(h),
      S = sin(h),
      t = b.tree,
      out = (p) => [t.p[0] + C * p[0] - S * p[1], t.p[1] + S * p[0] + C * p[1], p[2]];
    if (o.jump) {
      const to = vec(o.jump.to);
      if (to) {
        const T = clamp(num(o.jump.time, 0.45), 0.25, 0.6);
        if (m.jump(out(to), T)) {
          m.leap.grab = !!o.jump.grab;
          b.stats.jumps++;
          this.event('jump', { who: b.team });
        }
      }
    }
    if (o.letGo && m.mode === 'cling') m.drop();
    if (o.pull !== undefined) m.pull = clamp(num(o.pull), 0, 1);
    m.slide = Array.isArray(o.slide) ? [clamp(num(o.slide[0]), -0.3, 0.3), clamp(num(o.slide[1]), -0.3, 0.3)] : null;
    for (const q of m.legs) {
      const a = o.legs?.[q.name],
        at = a && vec(a.at);
      q.own =
        !q.ok || !a
          ? null
          : Array.isArray(a.joints)
            ? {
                joints: a.joints.slice(0, 4).map((v) => (typeof v === 'number' && v === v ? v : null)),
                speed: clamp(num(a.speed, 8), 0.1, 40),
                strength: clamp(num(a.strength, 1), 0.05, 1),
              }
            : at
              ? { at, speed: clamp(num(a.speed, 4), 0.2, 14) }
              : null;
      if (!q.own && q.state === 'free') {
        q.state = m.mode === 'walk' ? 'swing' : 'fly';
        q.s = 0;
        q.from = m.tip(q);
        q.was = null;
      }
    }
    const inBody = (p) => {
      const w = out(p);
      return t.local(0, w);
    };
    for (const [n, a] of Object.entries(o.limbs ?? {})) {
      const ids = k.groups[n];
      if (!ids || !a) continue;
      const speed = clamp(num(a.speed, 6), 0.1, 40),
        strength = clamp(num(a.strength, 1), 0.05, 1);
      if (Array.isArray(a.joints))
        ids.forEach((u, i) => {
          if (typeof a.joints[i] === 'number') m.set(u, num(a.joints[i]), Array.isArray(a.speed) ? num(a.speed[i], 6) : speed, strength);
        });
      if (typeof a.finger === 'number') m.set(ids[ids.length - 1], num(a.finger), speed * 2, 1);
      const p = vec(a.reach);
      if (p) {
        const use = a.keep ? ids.slice(0, -num(a.keep)) : ids,
          u = use[use.length - 1],
          L = k.links[u],
          T = L.shapes.find((z) => z.tool),
          at = T ? T.b : (L.end ?? L.dir.map((v) => v * (L.len || 0.12))),
          to = inBody(p),
          jobs = [{ link: u, at, to }],
          d = vec(a.point);
        if (d && T) {
          const g = 1 / (len(d) || 1),
            w = out([d[0] * g, d[1] * g, 0]),
            e0 = out([0, 0, 0]),
            z = t.ldir(0, [w[0] - e0[0], w[1] - e0[1], d[2] * g]),
            q = Math.sqrt(T.b.reduce((s, v, i) => s + (v - T.a[i]) ** 2, 0));
          jobs.push({ link: u, at: T.a, to: to.map((v, i) => v - z[i] * q), w: 0.4 });
        }
        const miss = m.bring(use, jobs, { speed, strength });
        (b.miss ??= {})[n] = r3(miss);
      }
    }
    if (typeof o.say === 'string') {
      const w = o.say.trim().slice(0, 24);
      if (w && w !== b.say && this.t - (b.spoke ?? -1) >= 0.4) {
        b.say = w;
        b.spoke = this.t;
        this.event('say', { who: b.team, text: w });
      }
    }
  }
  // --- one tick of the programs, eight steps of the world
  tick() {
    if (this.over) return false;
    for (const b of this.bots) {
      this.hydraulics(b, TICK);
      if (b.move.mode !== 'cling' || !b.alive || !b.brain)
        for (const [k, g] of this.world.grips) if (g.A === b.tree) this.world.grips.delete(k);
      if (!b.alive || !b.brain) {
        b.move.cmd.x = b.move.cmd.y = b.move.cmd.turn = 0;
        continue;
      }
      const r = this.brains[b.team].tick(this.sense(b));
      if (!r) continue;
      if (r.error) {
        if (!b.note) {
          b.note = r.error;
          this.event('program', { who: b.team, error: r.error });
        }
        b.move.cmd.x = b.move.cmd.y = b.move.cmd.turn = 0;
        continue;
      }
      if (r.logs) b.logs.push(...r.logs.slice(0, 20).map((x) => `${r3(this.t)} ${x}`));
      this.order(b, r.out);
    }
    for (let k = 0; k < 8; k++) {
      if (k % 2 === 0)
        for (const b of this.bots) {
          b.move.touching = this.t - b.touch < 0.05;
          if (b.brain && b.alive) b.move.run(2 * DT);
        }
      this.world.step();
      this.t += DT;
      this.step++;
      this.feel();
      this.breaking();
      if (this.record && this.step % 4 === 0) this.shoot();
    }
    if (this.record)
      this.states.push(
        this.bots.flatMap((b) => [
          b.brain && b.alive ? 1 : 0,
          r3(b.pressure),
          r3(b.all.reduce((a, g) => a + (b.gear().includes(g) ? g.hp / g.full : 0), 0) / b.all.length),
          this.left(b),
          r3(b.down),
          r3(b.leak),
        ])
      );
    if (this.drill) return true;
    this.judge();
    return !this.over;
  }
  feel() {
    // blows, for the picture and for the reports
    for (const c of this.world.list) {
      if (!c.B || c.A === c.B) {
        if (!c.B && c.f[0] > 25 && c.v0 < -1.2 && !c.A.limb) this.knock(c, 'floor');
        continue;
      }
      const a = c.A.bot,
        b = c.B.bot;
      if (a && b && a !== b) {
        a.touch = b.touch = this.t;
        for (const [m, T, g, V, u] of [
          [a, c.A, c.ga, c.B, c.gb],
          [b, c.B, c.gb, c.A, c.ga],
        ])
          if (g.s?.tool === 'foot' && m.move.mode === 'cling' && c.f[0] > 0.5 && m.body.grip) {
            const l = m.move.legs.find((q) => q.tibia === g.uid);
            if (l?.ok && !l.own && l.wait < this.t && !this.world.grips.has(g.uid + T.team * 5000)) {
              const tip = m.move.tip(l);
              if ((tip[0] - c.at[0]) ** 2 + (tip[1] - c.at[1]) ** 2 + (tip[2] - c.at[2]) ** 2 < 0.0036) {
                this.world.grip(T, g, 0, V, u, [...c.at], m.body.grip);
                l.wait = this.t + 0.1;
              }
            }
          }
        for (const [m, T, g, V, u] of [
          [a, c.A, c.ga, c.B, c.gb],
          [b, c.B, c.gb, c.A, c.ga],
        ])
          if (c.v0 < -2 && (g.s?.tool === 'blade' || g.s?.tool === 'spike') && m.stats.tries.length < 600) {
            const by = T.links[g.link].name,
              on = V.links[u.link].name,
              l = m.stats.tries.findLast((q) => q.by === by && q.on === on);
            if (!l || this.t - l.t > 0.4) m.stats.tries.push({ t: r3(this.t), by, on, speed: r3(-c.v0) });
          }
        if (c.f[0] > 10 && c.v0 < -1.5) this.knock(c, 'blow');
      }
    }
  }
  knock(c, type) {
    const k = c.key,
      last = (this.knocks ??= new Map()).get(k) ?? -1;
    if (this.t - last < 0.15) return;
    this.knocks.set(k, this.t);
    if (this.knocks.size > 400) this.knocks.clear();
    this.event(type, {
      at: V3(c.at),
      n: V3(c.n),
      speed: r3(-c.v0),
      push: Math.round(c.f[0]),
      hard: c.ga.s.tool === 'spike' || c.ga.s.tool === 'blade' || c.gb?.s.tool === 'spike' || c.gb?.s.tool === 'blade' ? 1 : 0,
      who: c.A.bot?.team ?? c.A.team,
    });
  }
  shoot() {
    // what the picture needs: every body's place, turn and joints
    if (this.fresh) {
      this.fresh = false;
      this.bodies = this.world.trees.map((t) => ({
        id: t.id,
        team: t.team,
        limb: !!t.limb,
        links: t.links.map((l) => ({ uid: l.uid, of: l.of, parent: l.parent, at: l.at, axis: l.axis, cut: l.cut })),
      }));
      this.event('bodies', { from: this.frames.length, list: this.bodies });
    }
    const f = [];
    for (const t of this.world.trees) f.push(t.p[0], t.p[1], t.p[2], t.o[0], t.o[1], t.o[2], t.o[3], ...t.q.subarray(1));
    this.frames.push(Float32Array.from(f));
  }
  left(b) {
    const L = b.move.legs;
    if (L.length) return L.filter((l) => l.ok).length;
    const { chain, count } = b.body;
    return chain ? Math.ceil((count.n * b.tree.links.filter((l) => l.limb).length) / chain) : 1;
  } // legs that are left, or for a body without legs how much of it
  score(b) {
    const f = b.foe;
    return (
      f.cost +
      Math.round(25 * f.all.reduce((a, g) => a + 1 - (f.gear().includes(g) ? g.hp / g.full : 0), 0)) +
      Math.min(30, b.stats.hits.filter((h) => h.depth > 0.03).length)
    );
  } // what the judges count: 12 for a leg or limb, more for a big piece of the body, 25 for a destroyed machine inside, 1 for a deep stab or bite
  judge() {
    for (const b of this.bots) {
      const L = b.move.legs,
        legs = L.filter((l) => l.ok).length,
        need = L.length < 4 ? 0 : Math.max(3, Math.ceil(L.length / 2)),
        t = b.tree,
        whole = t.mass > 0.5 * b.body.mass,
        able = b.brain && !b.note && b.force > 0.1 && legs >= need && whole,
        p = b.was ?? (b.was = [t.p[0], t.p[1], this.t]);
      if (Math.sqrt((t.p[0] - p[0]) ** 2 + (t.p[1] - p[1]) ** 2) > 0.4) {
        b.stats.travel += Math.sqrt((t.p[0] - p[0]) ** 2 + (t.p[1] - p[1]) ** 2);
        b.was = [t.p[0], t.p[1], this.t];
      }
      b.flat = L.length && t.R[8] < 0.3 && b.move.mode !== 'cling' ? (b.flat ?? 0) + TICK : 0;
      const stuck = b.flat > 6 && this.t - b.was[2] > 3,
        /* a body without legs has no back, and one that gets along on its back is not beaten */ still =
          this.t - b.was[2] > 9 && this.t - b.touch > 4;
      if (!able || stuck || still) {
        if (!b.down)
          this.event('down', {
            who: b.team,
            why: !b.brain
              ? 'computer'
              : b.note
                ? 'program'
                : legs < need
                  ? 'legs'
                  : !whole
                    ? 'half'
                    : stuck
                      ? 'on its back'
                      : still
                        ? 'stands'
                        : 'no pressure',
          });
        b.down += TICK;
      } else b.down = 0;
      if (b.down && Math.floor(b.down) > Math.floor(b.down - TICK)) this.event('count', { who: b.team, n: Math.floor(b.down) });
    }
    const out = this.bots.map((b) => b.down >= RULE.count),
      end = (winner, how) => {
        this.over = { winner, how, time: r3(this.t), points: this.bots.map((b) => this.score(b)) };
        this.event('end', this.over);
      };
    if (out[0] && out[1]) return end(-1, 'both out');
    if (out[0] || out[1]) return end(out[0] ? 1 : 0, 'knockout');
    if (this.t >= RULE.time - 1e-6) {
      const d = this.score(this.bots[0]) - this.score(this.bots[1]);
      end(!d ? -1 : d > 0 ? 0 : 1, 'points');
    }
  }
}
const T3 = (b) => (b ? Math.sqrt(b[0] * b[0] + b[1] * b[1] + b[2] * b[2]) : 0);
