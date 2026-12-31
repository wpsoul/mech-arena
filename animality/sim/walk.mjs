// Movement that every creature gets for free: shares its weight over the feet that stand, decides which leg steps next, leaps, clings to the other one, and brings tail, claws and fangs to a place.
import { sin, cos, atan2, acos, PI } from './dmath.mjs';
import { DIRS, skin } from './shape.mjs';
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x),
  wrap = (a) => {
    while (a > PI) a -= 2 * PI;
    while (a < -PI) a += 2 * PI;
    return a;
  },
  ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x)),
  G = 9.81,
  STEP = 0.0025,
  PUSH = 0.08,
  THRUST = 32,
  RISE = 0.8,
  OFF = 1.55,
  o = new Float64Array(8);
const dist = (a, b) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
export const LEAP = [2.2, 0.12, 0.12, 60, 0.35, 0.035, 0.095]; // speed from which it leans back, nose up, more nose up, spin, weight of the attitude, time to stop the spin, lean before the leap
export const ROLL = [0.52, 0.72, 1.8, 0.2, -0.24, -3.05, -2.94, 1.36, -4.15],
  ROLL3 = [0.99, 1.01, 1.89, 0.01, -0.41, 1.47, -2.11, 2.29, -2.0, -2.41, 1.56]; // where and how hard the legs push, when they reach over, how they fold
export const UNDER = [2.72, -0.59, 0.99, 0.25, 0.26, -1.71, 2.15, -0.57, 0.86]; // legs under the body: hip, thigh and knee of the side that pushes, how fast, hip, thigh and knee of the other side, where it lets go, strength
export class Mover {
  constructor(bot) {
    // bot: { tree, body: the built design, at: uid -> place in the tree }
    this.bot = bot;
    const b = bot.body,
      h = b.stand;
    this.spring = b.spring ?? LEAP;
    this.legs = b.legs.map((l, n) => ({
      ...l,
      n,
      state: 'stand',
      s: 0,
      load: 1,
      foot: [0, 0, 0],
      from: null,
      was: null,
      miss: 0,
      need: 0,
      off: 0,
      lost: 0,
      touch: 0,
      ok: true,
      spot: null,
      own: null,
      wait: 0,
    }));
    for (const l of this.legs)
      l.rival = this.legs.filter(
        (k) => k !== l && ((k.side === l.side && Math.abs(k.i - l.i) === 1) || (k.side !== l.side && k.i === l.i))
      );
    this.cmd = { x: 0, y: 0, turn: 0, height: h, pitch: 0, roll: 0, lx: 0, ly: 0, wide: 1 };
    this.now = { ...this.cmd };
    this.ref = [0, 0, 0];
    this.yaw = 0;
    this.mode = 'walk';
    this.goal = new Map();
    this.time = 0;
    this.air = 0;
    this.leap = null;
    this.host = null;
    this.chains = {};
    for (const [k, l] of Object.entries(b.groups)) this.chains[k] = l;
  }
  i(uid) {
    return this.bot.at.get(uid);
  }
  reset() {
    const t = this.bot.tree;
    t.kin();
    this.ref = [t.p[0], t.p[1], t.p[2]];
    this.yaw = this.heading();
    for (const l of this.legs)
      if (l.ok) {
        l.foot = this.tip(l);
        l.state = 'stand';
        l.load = 1;
        l.was = null;
      }
  }
  heading() {
    const R = this.bot.tree.R;
    return atan2(R[1], R[0]);
  }
  tip(l) {
    return this.bot.tree.world(this.i(l.tibia), [l.dir[0] * l.b, l.dir[1] * l.b, l.dir[2] * l.b]);
  }
  center() {
    const { tree: t } = this.bot,
      c = [0, 0, 0],
      v = [0, 0, 0],
      V = t.V;
    for (let i = 0; i < t.n; i++) {
      const m = t.m[i],
        x = t.C[3 * i],
        y = t.C[3 * i + 1],
        z = t.C[3 * i + 2],
        k = 6 * i;
      c[0] += m * x;
      c[1] += m * y;
      c[2] += m * z;
      v[0] += m * (V[k + 3] + V[k + 1] * z - V[k + 2] * y);
      v[1] += m * (V[k + 4] + V[k + 2] * x - V[k] * z);
      v[2] += m * (V[k + 5] + V[k] * y - V[k + 1] * x);
    }
    const cx = c[0] / t.mass,
      cy = c[1] / t.mass,
      cz = c[2] / t.mass,
      L = (this.L = [0, 0, 0]);
    for (let i = 0; i < t.n; i++) {
      const m = t.m[i],
        x = t.C[3 * i] - cx,
        y = t.C[3 * i + 1] - cy,
        z = t.C[3 * i + 2] - cz,
        k = 6 * i,
        X = t.C[3 * i],
        Y = t.C[3 * i + 1],
        Z = t.C[3 * i + 2],
        a = m * (V[k + 3] + V[k + 1] * Z - V[k + 2] * Y),
        b = m * (V[k + 4] + V[k + 2] * X - V[k] * Z),
        d = m * (V[k + 5] + V[k] * Y - V[k + 1] * X);
      L[0] += y * d - z * b;
      L[1] += z * a - x * d;
      L[2] += x * b - y * a;
    }
    return [[0, 1, 2].map((k) => c[k] / t.mass + t.p[k]), v.map((x) => x / t.mass)];
  }
  // --- one leg
  ik(l, p) {
    // the angles of its joints that bring the foot to a place in the axes of the body, and how far the leg is stretched
    if (l.under) {
      const X = p[0] - l.at[0],
        y = p[1] - l.at[1],
        z = p[2] - l.at[2],
        { c, a, b, side } = l,
        h = y * y + z * z - c * c,
        Z = Math.sqrt(h > 1e-6 ? h : 1e-6),
        D = Math.sqrt(X * X + Z * Z),
        e = clamp(D, Math.abs(a - b) + 0.03, (a + b) * 0.995),
        q = acos(clamp((a * a + e * e - b * b) / (2 * a * e), -1, 1)),
        f = acos(clamp((a * a + b * b - e * e) / (2 * a * b), -1, 1)),
        k = atan2(X, Z);
      return [wrap(atan2(z, y) - atan2(-Z, side * c)), k + l.under * q, l.under * (f - PI), D / (a + b)];
    } // a leg under the body: the hip rolls, thigh and shin swing ahead and back
    const x = p[0] - l.at[0],
      y = p[1] - l.at[1],
      h = Math.sqrt(x * x + y * y),
      { c, t, a, b } = l;
    let z = p[2] - l.at[2],
      w = h < 0.05 ? 0 : wrap(atan2(y, x) - l.yaw),
      r = h - c,
      up = 0;
    if (w > 1.9 || w < -1.9) {
      w = wrap(w + PI);
      r = -h - c;
    }
    const all = t + a + b,
      D = Math.sqrt(r * r + z * z) || 1e-6;
    if (t) {
      const T = this.bot.tree,
        i = this.i(l.thigh),
        s = 1 - (D * D) / (all * all);
      up = clamp(
        atan2(z, r) + Math.min(1.35, 1.3 * Math.sqrt(s > 0 ? s : 0)),
        i === undefined ? -0.7 : T.lo[i],
        i === undefined ? 1.4 : T.hi[i]
      );
      r -= t * cos(up);
      z -= t * sin(up);
    }
    const d = Math.sqrt(r * r + z * z) || 1e-6,
      e = clamp(d, Math.abs(a - b) + 0.03, (a + b) * 0.995),
      q = acos(clamp((a * a + e * e - b * b) / (2 * a * e), -1, 1)),
      f = acos(clamp((a * a + b * b - e * e) / (2 * a * b), -1, 1)),
      k = wrap(atan2(z, r) + q - up);
    return t ? [w, up, k, f - PI, D / all] : [w, k, f - PI, D / all];
  }
  aim(l, p, v, g) {
    // leg motors towards a place in the world that moves with speed v. Returns how far the leg is stretched, 1 is straight
    const t = this.bot.tree,
      q = this.ik(l, t.local(0, p)),
      h = 0.01,
      q2 = v ? this.ik(l, t.local(0, [p[0] + v[0] * h, p[1] + v[1] * h, p[2] + v[2] * h])) : null;
    l.J.forEach((u, k) => {
      const i = this.i(u);
      t.want[i] = clamp(q[k], t.lo[i], t.hi[i]);
      t.gain[i] = g;
      t.push[i] = v ? (t.kd[i] + STEP * t.kp[i]) * g * clamp(wrap(q2[k] - q[k]) / h, -12, 12) : 0;
    });
    return q[l.J.length];
  }
  hold(l, f) {
    // motor torques with which the foot is pushed up by the ground with force f
    const t = this.bot.tree,
      x = l.foot[0] - t.p[0],
      y = l.foot[1] - t.p[1],
      z = l.foot[2] - t.p[2],
      n0 = y * f[2] - z * f[1],
      n1 = z * f[0] - x * f[2],
      n2 = x * f[1] - y * f[0],
      S = t.S;
    for (const u of l.J) {
      const i = this.i(u),
        k = 6 * i;
      t.push[i] -= S[k] * n0 + S[k + 1] * n1 + S[k + 2] * n2 + S[k + 3] * f[0] + S[k + 4] * f[1] + S[k + 5] * f[2];
    }
  }
  share(F, M, c, feet) {
    // forces of the feet that together give force F and moment M about c. Feet can only push, and not slide
    const n = feet.length,
      out = feet.map(() => [0, 0, 0]),
      use = feet.map((l) => l.load);
    if (!n) return out;
    const J = feet.map((l) => {
      const x = l.foot[0] - c[0],
        y = l.foot[1] - c[1],
        z = l.foot[2] - c[2];
      return [
        [1, 0, 0, 0, z, -y],
        [0, 1, 0, -z, 0, x],
        [0, 0, 1, y, -x, 0],
      ];
    });
    for (let pass = 0; pass < 3; pass++) {
      const A = new Float64Array(36),
        b = [...F, ...M];
      J.forEach((r, i) => {
        for (let k = 0; k < 3; k++) {
          const w = use[i] * (k < 2 ? 0.6 : 1);
          if (w) for (let a = 0; a < 6; a++) for (let d = 0; d < 6; d++) A[6 * a + d] += w * r[k][a] * r[k][d];
        }
      });
      for (let a = 0; a < 6; a++) A[7 * a] += 0.004;
      for (let a = 0; a < 6; a++) {
        for (let d = 0; d <= a; d++) {
          let s = A[6 * a + d];
          for (let k = 0; k < d; k++) s -= A[6 * a + k] * A[6 * d + k];
          A[6 * a + d] = a === d ? Math.sqrt(s > 1e-9 ? s : 1e-9) : s / A[7 * d];
        }
      }
      for (let a = 0; a < 6; a++) {
        for (let k = 0; k < a; k++) b[a] -= A[6 * a + k] * b[k];
        b[a] /= A[7 * a];
      }
      for (let a = 5; a >= 0; a--) {
        for (let k = a + 1; k < 6; k++) b[a] -= A[6 * k + a] * b[k];
        b[a] /= A[7 * a];
      }
      let bad = false;
      J.forEach((r, i) => {
        for (let k = 0; k < 3; k++) {
          let s = 0;
          for (let a = 0; a < 6; a++) s += r[k][a] * b[a];
          out[i][k] = s * use[i] * (k < 2 ? 0.6 : 1);
        }
        if (out[i][2] < 0) {
          out[i] = [0, 0, 0];
          if (use[i]) {
            use[i] = 0;
            bad = true;
          }
        }
      });
      if (!bad) break;
    }
    for (const f of out) {
      f[2] = Math.min(f[2], 5200);
      const m = 0.75 * f[2],
        h = Math.sqrt(f[0] * f[0] + f[1] * f[1]);
      if (h > m) {
        f[0] *= m / h;
        f[1] *= m / h;
      }
    }
    return out;
  }
  // --- 200 times a second
  run(dt) {
    const { cmd, now, bot } = this,
      t = bot.tree,
      k = (r) => 1 - 1 / (1 + dt * r);
    this.time += dt;
    t.ease = 1;
    for (const a of ['x', 'y']) now[a] += clamp((cmd[a] - now[a]) * k(10), -16 * dt, 16 * dt);
    for (const [a, r] of [
      ['turn', 12],
      ['height', 9],
      ['pitch', 9],
      ['roll', 9],
      ['lx', 8],
      ['ly', 8],
      ['wide', 6],
    ])
      now[a] += (cmd[a] - now[a]) * k(r);
    for (const l of this.legs) {
      l.ok = l.ok && this.i(l.tibia) !== undefined;
      if (!l.ok) continue;
      const h = 6 * this.i(l.tibia),
        H = t.hit;
      l.touch = Math.sqrt(H[h + 3] * H[h + 3] + H[h + 4] * H[h + 4] + H[h + 5] * H[h + 5]) / STEP;
    }
    for (const l of this.legs)
      if (!l.ok)
        l.J.forEach((u, n) => {
          const i = this.i(u);
          if (i === undefined) return;
          t.want[i] = clamp(n === 0 ? 0 : n === l.J.length - 1 ? -1.4 : n === 1 ? 0.9 : 0.1, t.lo[i], t.hi[i]);
          t.gain[i] = 0.4;
          t.push[i] = 0;
        });
    if (this.legs.length < 4 || this.legs.every((l) => !l.ok || l.own?.joints)) {
      this.mode = 'free';
      this.leap = null;
      this.onBack = 0;
      for (const l of this.legs) if (l.ok && l.own) this.free(l, dt);
      this.limbs(dt);
      return;
    }
    /* the program moves everything itself */ if (this.mode === 'free') this.drop();
    const [C, V] = this.center();
    this.C = C;
    this.Vc = V;
    if (this.leap) this.jumping(C, V, dt);
    this.onBack = t.R[8] < 0.25 && this.mode !== 'cling' ? (this.onBack ?? 0) + dt : 0;
    if (this.onBack > 0.25 && this.mode !== 'roll') {
      this.mode = 'roll';
      this.leap = null;
      this.rolled = 0;
      this.way = t.v[0] * t.R[0] + t.v[1] * t.R[1] + t.v[2] * t.R[2] > 0 ? 1 : -1;
    }
    if (this.mode === 'roll') this.roll(dt);
    else if (this.mode === 'cling') this.cling(dt);
    else if (this.mode === 'fly') this.fly(C, V, dt);
    else this.walk(C, V, dt);
    this.limbs(dt);
  }
  walk(C, V, dt) {
    const { now, ref } = this,
      t = this.bot.tree,
      yaw = this.heading(),
      all = this.legs.filter((l) => l.ok && !l.own);
    this.yaw += now.turn * dt;
    this.yaw = yaw + clamp(wrap(this.yaw - yaw), -0.35, 0.35);
    const c = cos(this.yaw),
      s = sin(this.yaw),
      vx = c * now.x - s * now.y,
      vy = s * now.x + c * now.y,
      speed = Math.sqrt(now.x * now.x + now.y * now.y) + Math.abs(now.turn) * 0.6,
      T = clamp(0.27 - 0.035 * speed, 0.165, 0.27),
      down = all.filter((l) => l.state === 'stand'),
      floor = down.length ? down.reduce((a, l) => a + l.foot[2], 0) / down.length : 0;
    ref[0] = t.p[0] + clamp(ref[0] + vx * dt - t.p[0], -0.12, 0.12);
    ref[1] = t.p[1] + clamp(ref[1] + vy * dt - t.p[1], -0.12, 0.12);
    ref[2] = Math.max(-0.05, floor) + now.height;
    for (const l of all) {
      // where the foot would like to be, and how badly
      const hx = l.home[0] * now.wide - now.lx,
        hy = l.home[1] * now.wide - now.ly,
        ox = c * hx - s * hy,
        oy = s * hx + c * hy,
        wx = vx - now.turn * oy,
        wy = vy + now.turn * ox,
        sp = Math.sqrt(wx * wx + wy * wy);
      l.ideal = [t.p[0] + ox, t.p[1] + oy];
      if (l.under) {
        const g = Math.sqrt(Math.max(0.1, now.height) / G);
        l.ideal[0] += clamp((V[0] - vx) * g, -0.3, 0.3);
        l.ideal[1] += clamp((V[1] - vy) * g, -0.3, 0.3);
      }
      /* high on its legs: it steps where it is falling to */ l.ahead = [wx, wy];
      const ex = l.foot[0] - l.ideal[0],
        ey = l.foot[1] - l.ideal[1];
      l.miss = Math.sqrt(ex * ex + ey * ey);
      l.need = sp > 0.15 ? (ex * wx + ey * wy < 0 ? l.miss : l.miss * 0.35) / Math.max(0.05, 0.42 * sp * T) : l.miss / 0.075;
      if (l.far > 0.97) l.need += 2;
      if (l.lost > 0.12) l.need += 2;
    }
    let flying = all.length - down.length;
    const four = this.legs.length < 6,
      most = four
        ? all.length > 3
          ? speed > 0.25 || down.some((l) => l.need > 1.6)
            ? 2
            : 1
          : all.length > 2
            ? 1
            : 0
        : Math.max(0, Math.min(Math.floor(all.length / 2), all.length - 3));
    if (this.mode === 'walk')
      for (const l of down.slice().sort((a, b) => b.need - a.need || a.n - b.n)) {
        if (flying >= most) break;
        if (l.need < 1 || l.off > this.time || l.rival.some((k) => k.ok && k.state === 'swing')) continue;
        l.state = 'swing';
        l.s = 0;
        l.from = l.foot.slice();
        l.was = null;
        l.load = 0;
        flying++;
      }
    for (const l of all)
      if (l.state === 'swing') {
        // through the air
        l.s += dt / T;
        const u = Math.min(1, l.s),
          left = (1 - u) * T,
          e = ease((u - 0.06) / 0.86),
          lift = (0.1 + 0.05 * Math.min(1, speed / 2.5)) * (l.i ? 1 : 1.3),
          z = u < 0.4 ? ease(u / 0.4) : 1 - ease((u - 0.4) / 0.6),
          tx = l.ideal[0] + l.ahead[0] * (left + 0.5 * T),
          ty = l.ideal[1] + l.ahead[1] * (left + 0.5 * T),
          p = [
            l.from[0] + (tx - l.from[0]) * e,
            l.from[1] + (ty - l.from[1]) * e,
            l.from[2] * (1 - e) + (l.foot0 ?? 0.017) * e + lift * z - Math.max(0, l.s - 1) * T * 1.4,
          ],
          v = l.was ? [0, 1, 2].map((k) => clamp((p[k] - l.was[k]) / dt, -14, 14)) : null;
        l.was = p;
        this.aim(l, p, v, 1);
        const tip = this.tip(l);
        if ((l.s > 0.55 && l.touch > 60) || l.s > 1.7) {
          l.state = 'stand';
          l.foot = tip;
          l.load = 0.15;
          l.was = null;
          l.lost = 0;
          l.off = this.time + 0.04;
        }
      }
    const stand = all.filter((l) => l.state === 'stand'),
      [F, M] = this.leap ? this.throwing(C, V) : this.steady(C, V, vx, vy),
      f = this.share(F, M, C, stand);
    this.air = stand.some((l) => l.touch > 30) ? 0 : this.air + dt;
    stand.forEach((l, i) => {
      // on the ground: a soft spring to where the foot stands, and the force it has to give
      const tip = this.tip(l);
      if (l.touch < 20) {
        l.lost += dt;
        if (l.lost > 0.02) l.foot[2] = Math.max(-0.15, l.foot[2] - 0.8 * dt);
      } else {
        l.lost = 0;
        for (let k = 0; k < 3; k++) l.foot[k] += (tip[k] - l.foot[k]) * 0.25;
      }
      l.load = Math.min(1, l.load + dt / 0.035);
      const g = this.leap ? 0 : 0.16;
      l.far = this.aim(
        l,
        [l.foot[0] - 0.4 * (ref[0] - t.p[0]), l.foot[1] - 0.4 * (ref[1] - t.p[1]), l.foot[2] - 0.4 * (ref[2] - t.p[2])],
        [-V[0] * 0, 0, 0],
        g
      );
      if (this.air < 0.03) this.hold(l, f[i]);
    });
    for (const l of this.legs) if (l.ok && l.own) this.free(l, dt);
  }
  free(l, dt) {
    const t = this.bot.tree;
    if (l.own.joints) {
      l.state = 'free';
      l.was = null;
      l.J.forEach((u, k) => {
        const i = this.i(u),
          w = l.own.joints[k],
          m = l.own.speed * dt;
        if (typeof w === 'number') t.want[i] += clamp(clamp(w, t.lo[i], t.hi[i]) - t.want[i], -m, m);
        t.gain[i] = l.own.strength;
        t.push[i] = 0;
      });
      return;
    }
    const p = l.own.at,
      w = this.toWorld(p);
    l.state = 'free';
    const v = l.was ? [0, 1, 2].map((k) => clamp((w[k] - l.was[k]) / dt, -12, 12)) : null;
    const q = l.was ? [0, 1, 2].map((k) => l.was[k] + clamp(w[k] - l.was[k], -l.own.speed * dt, l.own.speed * dt)) : this.tip(l);
    l.was = q;
    this.aim(l, q, v && l.own.speed > 20 ? null : null, 0.9);
  } // a leg that the program uses for itself
  toWorld(p) {
    const t = this.bot.tree,
      h = this.heading(),
      c = cos(h),
      s = sin(h);
    return [t.p[0] + c * p[0] - s * p[1], t.p[1] + s * p[0] + c * p[1], p[2]];
  }
  steady(C, V, vx, vy) {
    // the force and the moment that keep the body where it should be
    const { now, ref } = this,
      t = this.bot.tree,
      W = t.mass,
      K = 60,
      D = 13,
      up = V[2] < -1 ? 6 : 2.4;
    return [
      [
        W * clamp(K * 0.35 * (ref[0] - t.p[0]) + D * (vx - V[0]), -10, 10),
        W * clamp(K * 0.35 * (ref[1] - t.p[1]) + D * (vy - V[1]), -10, 10),
        W * clamp(G + K * 1.6 * (ref[2] - t.p[2]) - D * 1.5 * V[2], 0.3 * G, up * G),
      ],
      this.level(this.yaw, now.pitch, now.roll, now.turn),
    ];
  }
  level(yaw, pitch, roll, turn) {
    // turns the body to this attitude; pitch: nose up is positive, roll: left side up
    const t = this.bot.tree,
      R = t.R,
      cy = cos(yaw),
      sy = sin(yaw),
      cp = cos(pitch),
      sp = sin(pitch),
      cr = cos(roll),
      sr = sin(roll),
      X = [cy * cp, sy * cp, sp],
      Y0 = [-sy, cy, 0],
      Z0 = [-cy * sp, -sy * sp, cp],
      Y = [0, 1, 2].map((k) => Y0[k] * cr + Z0[k] * sr),
      Z = [0, 1, 2].map((k) => Z0[k] * cr - Y0[k] * sr),
      e = [0, 0, 0];
    [X, Y, Z].forEach((a, i) => {
      const x = R[3 * i],
        y = R[3 * i + 1],
        z = R[3 * i + 2];
      e[0] += 0.5 * (y * a[2] - z * a[1]);
      e[1] += 0.5 * (z * a[0] - x * a[2]);
      e[2] += 0.5 * (x * a[1] - y * a[0]);
    });
    const I = t.JC,
      w = t.v,
      k = 110,
      d = 17,
      m = Math.max(I[4], I[5]);
    return [
      m * clamp(k * e[0] - d * w[0], -60, 60),
      m * clamp(k * e[1] - d * w[1], -60, 60),
      I[6] * clamp(k * 0.8 * e[2] + d * (turn - w[2]), -45, 45),
    ];
  }
  // --- a leap: crouch, throw the body with all legs, fly, land or cling
  jump(to, T = 0.5) {
    if (this.leap || (this.mode !== 'walk' && this.mode !== 'cling')) return false;
    if (this.mode === 'cling') {
      this.side = undefined;
      this.now.height = this.bot.body.low;
      for (const l of this.legs)
        if (l.ok) {
          l.state = l.touch > 25 ? 'stand' : 'swing';
          l.foot = this.tip(l);
          l.from = l.foot.slice();
          l.s = 0;
          l.was = null;
          l.load = 1;
          l.spot = null;
        }
      this.ref = [...this.bot.tree.p];
      this.yaw = this.heading();
      this.leap = { to: to.slice(), T, t: 0, phase: 'push' };
      this.mode = 'crouch';
      return true;
    }
    this.leap = { to: to.slice(), T, t: 0, phase: 'crouch' };
    this.mode = 'crouch';
    return true;
  }
  throwing(C, V) {
    const L = this.leap,
      W = this.bot.tree.mass;
    if (L.phase !== 'push') {
      const F = this.steady(C, V, 0, 0);
      return F;
    }
    const v = (L.v = [
        (L.to[0] - C[0]) / L.T,
        (L.to[1] - C[1]) / L.T,
        (L.to[2] - Math.max(C[2], OFF * this.bot.body.stand)) / L.T + 0.5 * G * L.T,
      ]),
      a = [0, 1, 2].map((k) => clamp((v[k] - V[k]) / PUSH, -THRUST, THRUST));
    const vh = Math.sqrt(v[0] * v[0] + v[1] * v[1]),
      over = clamp(vh - this.spring[0], 0, 1.8),
      M = this.level(this.yaw, this.spring[1] + this.spring[2] * over, 0, 0),
      spin = vh > 0.1 ? [(v[1] / vh) * this.spring[3] * over, (-v[0] / vh) * this.spring[3] * over, 0] : [0, 0, 0];
    return [
      [W * a[0], W * a[1], W * (Math.max(-3, a[2]) + G)],
      [0, 1, 2].map((k) => this.spring[4] * M[k] + (spin[k] - this.L[k]) / this.spring[5]),
    ];
  }
  jumping(C, V, dt) {
    const L = this.leap,
      n = this.now;
    L.t += dt;
    if (L.phase === 'crouch') {
      L.from ??= C.slice();
      const dx = L.to[0] - L.from[0],
        dy = L.to[1] - L.from[1],
        far = Math.sqrt(dx * dx + dy * dy) || 1,
        need = Math.min(0.36, (this.spring[6] * far) / L.T),
        gone = ((C[0] - L.from[0]) * dx + (C[1] - L.from[1]) * dy) / far,
        g = clamp((need - gone) * 9, 0, 1.8) / far,
        h = this.heading(),
        c = cos(h),
        s = sin(h);
      n.x = g * (c * dx + s * dy);
      n.y = g * (c * dy - s * dx);
      n.turn = 0;
      n.height += (this.bot.body.low - n.height) * 0.06;
      if ((L.t > 0.2 && this.legs.every((l) => !l.ok || l.state === 'stand')) || L.t > 0.45) {
        L.phase = 'push';
        L.t = 0;
      }
    } else if (L.phase === 'push') {
      const v = L.v ?? [0, 0, 1],
        q = v[0] * v[0] + v[1] * v[1] + v[2] * v[2],
        got = (V[0] * v[0] + V[1] * v[1] + V[2] * v[2]) / q;
      if (got > 0.97 || L.t > 0.35 || this.air > 0.015) {
        L.phase = 'fly';
        L.t = 0;
        L.got = got;
        this.mode = 'fly';
        for (const l of this.legs) {
          l.state = 'fly';
          l.was = null;
        }
      }
    }
  }
  fly(C, V, dt) {
    // legs spread to catch the ground, or whatever is there
    const t = this.bot.tree,
      L = this.leap;
    if (L) L.t += dt;
    let n = 0;
    for (const l of this.legs) {
      if (!l.ok) continue;
      const u = L ? L.t / L.T : 1,
        k = L ? ease((u - 0.2) / 0.55) : 1,
        out = L?.grab ? [l.home[0] * 0.82, l.home[1] * 0.75, -0.46] : [l.home[0] * 0.95, l.home[1] * 0.95, -this.bot.body.stand * 0.95],
        tuck = [l.home[0] * 0.55, l.home[1] * 0.6, -0.12],
        reach = [0, 1, 2].map((n) => tuck[n] + (out[n] - tuck[n]) * k);
      this.aim(l, t.world(0, reach), null, 0.35 + 0.25 * k);
      if (l.touch > 80) n++;
    }
    if ((L?.t ?? 1) < 0.08) return;
    const host = this.host;
    if (L?.grab && host && this.over(host)) {
      this.leap = null;
      this.mode = 'cling';
      this.t0 = this.time;
      this.side = undefined;
      for (const l of this.legs) l.spot = null;
      return;
    }
    if (n >= 2 || (L?.t ?? 1) > 1.6) {
      this.leap = null;
      this.mode = 'walk';
      const q = this.now;
      q.x = V[0];
      q.y = V[1];
      q.x = q.y = 0;
      q.height = this.bot.body.stand * 0.68;
      this.ref = [t.p[0], t.p[1], t.p[2]];
      this.yaw = this.heading();
      for (const l of this.legs)
        if (l.ok) {
          l.state = 'stand';
          l.foot = this.tip(l);
          l.foot[2] = Math.min(l.foot[2], 0.02);
          l.load = 0.3;
          l.lost = 0;
          l.off = this.time + 0.03;
        }
    }
  }
  roll(dt) {
    // on its back: the legs of one side push the floor away, the others fold in, and the body goes over them
    const t = this.bot.tree,
      R = t.R;
    if (this.legs[0].under) return this.rollUnder(dt);
    const Z = this.bot.body.rolling ?? (this.legs[0].t ? ROLL3 : ROLL);
    this.rolled += dt;
    if (R[8] > 0.35) {
      this.mode = 'fly';
      return;
    }
    if (this.rolled > 1.1) {
      this.rolled = 0;
      this.way *= -1;
    }
    const k = ease(this.rolled / Z[3]),
      hy = Math.sqrt(R[3] * R[3] + R[4] * R[4]) || 1,
      hx = Math.sqrt(R[0] * R[0] + R[1] * R[1]) || 1;
    t.ease = clamp(1 - (this.Vc[2] - RISE) / 0.5, 0.1, 1);
    /* it wants to go over, not up */ if (R[8] > Z[4]) this.tip2 = true;
    if (this.rolled < 0.05) this.tip2 = false;
    for (const l of this.legs) {
      if (!l.ok) continue;
      l.state = 'fly';
      if (l.side === this.way && !this.tip2) {
        const w = t.world(0, [l.at[0], l.at[1], 0]),
          a = l.side * (Z[0] + (Z[1] - Z[0]) * k),
          p = [
            w[0] + (R[3] / hy) * a + (R[0] / hx) * l.home[0] * 0.4,
            w[1] + (R[4] / hy) * a + (R[1] / hx) * l.home[0] * 0.4,
            0.05 - Z[2] * k,
          ];
        this.aim(l, p, null, 1);
      } else {
        const A = l.side === this.way;
        (l.t
          ? [
              [l.coxa, 0],
              [l.thigh, A ? Z[5] : Z[7]],
              [l.femur, A ? Z[9] : Z[10]],
              [l.tibia, A ? Z[6] : Z[8]],
            ]
          : [
              [l.coxa, 0],
              [l.femur, A ? Z[5] : Z[7]],
              [l.tibia, A ? Z[6] : Z[8]],
            ]
        ).forEach(([u, a]) => {
          const i = this.i(u);
          t.want[i] = clamp(a, t.lo[i], t.hi[i]);
          t.gain[i] = 0.8;
          t.push[i] = 0;
        });
      }
    }
  }
  rollUnder(dt) {
    // legs under the body: those of one side swing out to the floor and push, the others fold in
    const t = this.bot.tree,
      up = t.R[8],
      Z = this.bot.body.rolling ?? UNDER;
    this.rolled += dt;
    if (up > 0.5) {
      this.mode = 'fly';
      return;
    }
    if (this.rolled > 1.3) {
      this.rolled = 0;
      this.way *= -1;
    }
    const k = ease(this.rolled / Math.max(0.05, Z[3])),
      done = up > Z[7];
    t.ease = clamp(1 - (this.Vc[2] - RISE) / 0.5, 0.1, 1);
    for (const l of this.legs) {
      if (!l.ok) continue;
      l.state = 'fly';
      const A = l.side === this.way && !done,
        want = A ? [l.side * Z[0] * k, Z[1], l.under * -Z[2]] : [l.side * Z[4], l.under * Z[5], l.under * -Z[6]];
      l.J.forEach((u, n) => {
        const i = this.i(u);
        t.want[i] = clamp(want[n], t.lo[i], t.hi[i]);
        t.gain[i] = A ? 1 : Z[8];
        t.push[i] = 0;
      });
    }
  }
  over(h) {
    const p = h.tree.local(0, [...this.bot.tree.p]);
    return this.touching && Math.abs(p[0]) < 0.75 && Math.abs(p[1]) < 0.5 && p[2] > 0.12;
  }
  // --- holding on to the other one: the feet go round the edge of its shell, and the legs pull the body flat onto it
  cling(dt) {
    const t = this.bot.tree,
      h = this.host?.tree;
    if (!h) {
      this.drop();
      return;
    }
    const p = h.local(0, [...t.p]),
      age = this.time - this.t0;
    t.ease = clamp(1 - (this.Vc[2] - h.v[5] - RISE) / 0.5, 0.1, 1);
    /* legs that slip must not throw it off */ if (
      Math.abs(p[0]) > 1.15 ||
      Math.abs(p[1]) > 0.85 ||
      p[2] < -0.05 ||
      (age > 0.5 && !this.touching)
    ) {
      this.drop();
      return;
    }
    const shells = h.shapes.filter((g) => g.link === 0 && g.pts);
    if (this.side === undefined || age < 0.02) {
      const a = h.ldir(0, [t.R[0], t.R[1], t.R[2]]);
      this.side = atan2(a[1], a[0]);
      this.at0 = [p[0], p[1]];
    }
    const slide = this.slide ?? [0, 0],
      k = Math.min(1, age / 0.35),
      quarter = (Math.round(this.side / (PI / 2)) * PI) / 2,
      a = this.side + (quarter - this.side) * Math.min(1, age / 0.8),
      c = cos(a),
      s = sin(a); // the attitude to reach: flat on the roof, along it or across it
    const top = Math.max(...shells.map((g) => g.s.at[2] + g.s.up)),
      z = top + (this.bot.body.ride ?? 0.16) - 0.05 * (this.pull ?? 0.5),
      W = this.at0;
    W[0] = clamp(W[0] + clamp(p[0] + c * slide[0] - s * slide[1] - W[0], -0.5 * dt, 0.5 * dt), -0.55, 0.45);
    W[1] = clamp(W[1] + clamp(p[1] + s * slide[0] + c * slide[1] - W[1], -0.4 * dt, 0.4 * dt), -0.2, 0.2);
    const P = [W[0], W[1], p[2] + (z - p[2]) * (0.35 + 0.65 * k)];
    const places = [];
    for (let i = 0; i < h.n; i++) {
      const L = h.links[i],
        g = L.shapes[0];
      if (L.kind !== 'femur' || g?.k !== 'cap') continue;
      for (const f of [0.25, 0.6]) places.push([i, [0, 1, 2].map((n) => g.a[n] + (g.b[n] - g.a[n]) * f)]);
    }
    for (const g of shells)
      for (const [x, y] of [
        [-0.6, 0.75],
        [0, 0.95],
        [0.6, 0.75],
        [-0.6, -0.75],
        [0, -0.95],
        [0.6, -0.75],
      ])
        places.push([0, [g.s.at[0] + g.s.a * x, g.s.at[1] + g.s.b * y, g.s.at[2] + 0.02]]);
    for (const l of this.legs) {
      // a foot that has not got hold looks for a leg or an edge of the other one and clamps on it; a foot that holds pulls the body to its seat
      if (!l.ok || l.own) {
        if (l.ok) this.free(l, dt);
        continue;
      }
      const hold = this.holds(l);
      let m;
      if (hold) {
        m = h.local(0, hold);
        l.spot = null;
        l.try = 0;
      } else {
        l.try = (l.try ?? 0) + dt;
        if (!l.spot || l.try > 0.45 || !h.links[l.spot[0]]) {
          l.try = 0;
          l.turn = (l.turn ?? -1) + 1;
          const r = 0.62,
            x = P[0] + c * l.home[0] * r - s * l.home[1] * r,
            y = P[1] + s * l.home[0] * r + c * l.home[1] * r,
            far = places
              .map((q) => {
                const w = h.local(0, h.world(q[0], q[1]));
                return [
                  (w[0] - x) ** 2 +
                    (w[1] - y) ** 2 +
                    0.3 * (w[2] - 0.05) ** 2 +
                    (this.legs.some((k) => k !== l && k.spot && k.spot[0] === q[0] && k.spot[1][0] === q[1][0]) ? 0.1 : 0) +
                    ((-s * (w[0] - P[0]) + c * (w[1] - P[1])) * l.side < 0.12 ? 0.4 : 0),
                  q,
                ];
              })
              .sort((a, b) => a[0] - b[0]);
          l.spot = far[l.turn % 3][1];
        }
        m = h.local(0, h.world(l.spot[0], l.spot[1]));
        m[2] += Math.max(0, 0.15 - l.try);
      }
      const x = m[0] - P[0],
        y = m[1] - P[1],
        q = this.ik(l, [c * x + s * y, c * y - s * x, m[2] - P[2]]);
      l.J.forEach((u, n) => {
        const i = this.i(u);
        t.want[i] = clamp(q[n], t.lo[i], t.hi[i]);
        const err = Math.abs(t.want[i] - t.q[i]);
        t.gain[i] = hold ? Math.min(0.7, (0.55 * t.top[i]) / (t.kp[i] * err + 1)) : 0.5;
        t.push[i] = 0;
      });
      l.state = 'grip';
    }
  }
  drop() {
    this.side = undefined;
    this.mode = 'fly';
    this.leap = null;
    for (const l of this.legs) {
      l.state = 'fly';
      l.spot = null;
      l.was = null;
    }
  }
  // --- tail, claws, fangs
  limbs(dt) {
    const t = this.bot.tree;
    for (const [u, g] of this.goal) {
      const i = this.i(u);
      if (i === undefined) {
        this.goal.delete(u);
        continue;
      }
      const d = g.angle - t.want[i],
        m = g.speed * dt;
      t.want[i] = clamp(t.want[i] + (Math.abs(d) < m ? d : d > 0 ? m : -m), t.lo[i], t.hi[i]);
      t.gain[i] = g.strength;
      t.push[i] = g.push ?? 0;
    }
  }
  set(uid, angle, speed = 5, strength = 1, push = 0) {
    this.goal.set(uid, { angle, speed, strength, push });
  }
  bring(chain, tasks, { speed = 5, strength = 1, ease: soft = 0.002, stay = 0 } = {}) {
    // tasks: [{ link, at, to, w }]: these places of a chain go to places in the axes of the body. Returns how much is missing
    const t = this.bot.tree,
      ids = chain.map((u) => this.i(u)),
      gone = ids.findIndex((i) => i === undefined),
      list = gone < 0 ? ids : ids.slice(0, gone),
      n = list.length,
      q = list.map((i, k) => this.goal.get(chain[k])?.angle ?? t.want[i]),
      q0 = q.slice();
    const jobs = tasks.map((j) => ({ ...j, k: list.indexOf(this.i(j.link)) })).filter((j) => j.k >= 0);
    if (!jobs.length) return 9;
    let miss = 9;
    for (let r = 0; r < 12; r++) {
      const P = [],
        A = [],
        Q = [];
      let R = [1, 0, 0, 0, 1, 0, 0, 0, 1],
        p = [0, 0, 0];
      list.forEach((i, k) => {
        const a = t.at.subarray(3 * i, 3 * i + 3),
          x = t.axis.subarray(3 * i, 3 * i + 3);
        p = [0, 1, 2].map((d) => p[d] + R[d] * a[0] + R[3 + d] * a[1] + R[6 + d] * a[2]);
        P.push(p);
        A.push([0, 1, 2].map((d) => R[d] * x[0] + R[3 + d] * x[1] + R[6 + d] * x[2]));
        const c = cos(q[k]),
          s = sin(q[k]),
          u = 1 - c,
          M = [
            u * x[0] * x[0] + c,
            u * x[0] * x[1] + s * x[2],
            u * x[0] * x[2] - s * x[1],
            u * x[0] * x[1] - s * x[2],
            u * x[1] * x[1] + c,
            u * x[1] * x[2] + s * x[0],
            u * x[0] * x[2] + s * x[1],
            u * x[1] * x[2] - s * x[0],
            u * x[2] * x[2] + c,
          ],
          N = [];
        for (let m = 0; m < 3; m++) for (let d = 0; d < 3; d++) N.push(R[d] * M[3 * m] + R[3 + d] * M[3 * m + 1] + R[6 + d] * M[3 * m + 2]);
        R = N;
        Q.push(R);
      });
      const H = new Float64Array(n * n),
        g = new Float64Array(n);
      miss = 0;
      for (const j of jobs) {
        const S = Q[j.k],
          o0 = P[j.k],
          z = j.at,
          end = [0, 1, 2].map((d) => o0[d] + S[d] * z[0] + S[3 + d] * z[1] + S[6 + d] * z[2]),
          E = [j.to[0] - end[0], j.to[1] - end[1], j.to[2] - end[2]],
          w = j.w ?? 1,
          l = Math.sqrt(E[0] * E[0] + E[1] * E[1] + E[2] * E[2]);
        if (w === 1) miss = Math.max(miss, l);
        const cut = l > 0.4 ? 0.4 / l : 1,
          J = [];
        for (let k = 0; k <= j.k; k++) {
          const x = end[0] - P[k][0],
            y = end[1] - P[k][1],
            v = end[2] - P[k][2],
            a = A[k];
          J.push([a[1] * v - a[2] * y, a[2] * x - a[0] * v, a[0] * y - a[1] * x]);
        }
        for (let a = 0; a <= j.k; a++) {
          g[a] += w * cut * (J[a][0] * E[0] + J[a][1] * E[1] + J[a][2] * E[2]);
          for (let b = 0; b <= a; b++) H[n * a + b] += w * (J[a][0] * J[b][0] + J[a][1] * J[b][1] + J[a][2] * J[b][2]);
        }
      }
      for (let a = 0; a < n; a++) {
        H[n * a + a] += soft + stay;
        g[a] += stay * (q0[a] - q[a]);
      }
      for (let a = 0; a < n; a++)
        for (let b = 0; b <= a; b++) {
          let s = H[n * a + b];
          for (let k = 0; k < b; k++) s -= H[n * a + k] * H[n * b + k];
          H[n * a + b] = a === b ? Math.sqrt(s > 1e-12 ? s : 1e-12) : s / H[n * b + b];
        }
      for (let a = 0; a < n; a++) {
        for (let k = 0; k < a; k++) g[a] -= H[n * a + k] * g[k];
        g[a] /= H[n * a + a];
      }
      for (let a = n - 1; a >= 0; a--) {
        for (let k = a + 1; k < n; k++) g[a] -= H[n * k + a] * g[k];
        g[a] /= H[n * a + a];
      }
      list.forEach((i, k) => {
        q[k] = clamp(q[k] + clamp(g[k], -0.4, 0.4), t.lo[i], t.hi[i]);
      });
      if (miss < 0.004 && jobs.length === 1) break;
    }
    list.forEach((i, k) => this.set(chain[k], q[k], speed, strength));
    return miss;
  }
}
export function seat(bot, x = 0, y = 0, yaw = 0) {
  // puts a robot on the floor the way it begins a fight: feet at home, limbs at rest. One that has no walk of its own lies down on its lowest place
  const { tree: t, body: b, move: m } = bot;
  t.p.set([x, y, b.stand]);
  t.o.set([0, 0, sin(yaw / 2), cos(yaw / 2)]);
  for (const l of m.legs) {
    const q = m.ik(l, [l.home[0], l.home[1], -b.stand + 0.012]);
    l.J.forEach((i, n) => {
      t.q[i] = t.want[i] = clamp(q[n], t.lo[i], t.hi[i]);
    });
  }
  for (const [name, rest] of Object.entries(b.file.rest ?? {}))
    [b.groups[name], b.groups[`l.${name}`], b.groups[`r.${name}`]].forEach((g) =>
      g?.forEach((u, n) => {
        t.q[u] = t.want[u] = clamp(rest[n] ?? 0, t.lo[u], t.hi[u]);
      })
    );
  for (let i = 1; i < t.n; i++) if (!b.links[i].leg) m.set(b.links[i].uid, t.q[i], 5, 1);
  t.kin();
  if (m.legs.length < 4) {
    t.p[2] -= extent(t).low - 0.004;
    t.kin();
  }
  t.speeds();
  m.reset();
  if (m.legs.length < 4) m.mode = 'free';
  return bot;
}
export function extent(t) {
  // the lowest place of a body, and how far it reaches from its middle
  let low = 9,
    reach = 0;
  const see = (p, r) => {
    if (p[2] - r < low) low = p[2] - r;
    const h = Math.sqrt((p[0] - t.p[0]) ** 2 + (p[1] - t.p[1]) ** 2) + r;
    if (h > reach) reach = h;
  };
  t.links.forEach((l, i) => {
    for (const s of l.shapes ?? [])
      if (s.k === 'shell') for (const d of DIRS) see(t.world(i, skin(s, d)), 0);
      else {
        see(t.world(i, s.a), s.r0);
        see(t.world(i, s.b), s.r1);
      }
  });
  return { low, reach };
}
