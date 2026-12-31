// The impact solver: the first milliseconds of a blow, in steps of a few microseconds.
// Every cell of metal is a small rigid body. Bonds between cells carry pull, shear, twist and bending. A bond that is loaded past its
// yield surface flows (the work goes into bent metal), and it tears when it has taken as much work as the material can. The same idea is used by
// bonded discrete elements (Lu et al., Implicit Bonded Discrete Element Method, arXiv 2308.10459), with metal plasticity added; crash codes step the same way.
// Only + - * / and sqrt are used, so every computer gets the same bits.

import { minv } from './dmath.mjs';
import * as steel from './steel.mjs';
import { CODE } from './steel.wasm.mjs';

let code;
const compiled = () => (code ??= new WebAssembly.Module(Uint8Array.from(atob(CODE), (c) => c.charCodeAt(0))));

export class Crash {
  constructor(plain = false) {
    // plain: the inner loops as they stand in steel.mjs, not their translation; the same bits, three times slower
    this.n = 0;
    this.m = 0;
    let mem;
    try {
      if (!plain) mem = new WebAssembly.Memory({ initial: steel.PAGES, maximum: steel.PAGES });
    } catch {
      /* no memory to be had: the plain loops do */
    }
    const buf = mem?.buffer ?? new ArrayBuffer(steel.PAGES * 65536),
      go = mem && new WebAssembly.Instance(compiled(), { a: { m: mem } }).exports;
    for (const [k, { t, n, at }] of Object.entries(steel.PLACE))
      this[k] = new { f: Float64Array, i: Int32Array, b: Uint8Array }[t](buf, at, n);
    this.bonds = go ? go.bonds : (m, dt, bent) => steel.bonds(this, m, dt, bent);
    this.ground = go ? go.ground : (n, dt, down) => steel.ground(this, n, dt, down);
    this.move = go ? go.move : (n, dt, G) => steel.move(this, n, dt, G);
    this.tops = [];
    this.ref = [];
    this.who = [];
  }
  // mass, inverse inertia (3x3, world), centre, velocity, spin, lowest point below the centre
  node(mass, inv, x, v, w, low, who, J, round = false, axis = null) {
    if (this.n >= steel.N) throw new Error('too many pieces of metal in one blow');
    const i = this.n++,
      _ = (this.round[this.n - 1] = round ? 1 : 0),
      q = i * 3,
      r = i * 9;
    this.mass[i] = mass;
    this.im[i] = 1 / mass;
    for (let k = 0; k < 9; k++) {
      this.I[r + k] = inv[k];
      this.J[r + k] = J[k];
    }
    this.R.fill(0, r, r + 9);
    this.R[r] = this.R[r + 4] = this.R[r + 8] = 1;
    for (let k = 0; k < 3; k++) {
      this.x[q + k] = x[k];
      this.v[q + k] = v[k];
      this.w[q + k] = w[k];
      this.low[q + k] = low[k];
    }
    this.who[i] = who;
    this.top[i] = -1;
    this.tyre[i] = 0;
    if (axis) {
      this.top[i] = this.tops.length;
      this.tops.push({ i, u0: axis.u, u: axis.u.slice(), Ja: axis.Ja, Jt: axis.Jt, L: [0, 0, 0], s: 0, p: [0, 0, 0] });
    }
    return i;
  }
  clear() {
    this.n = 0;
    this.m = 0;
    this.tops.length = 0;
  }
  spin(o, T0, T1, T2) {
    // a spinning rotor keeps its angular momentum: it is a top, and leans only as far as the bearings force it to
    const r = o.i * 9,
      R = this.R,
      u0 = o.u0,
      L = o.L,
      u = o.u;
    L[0] += T0;
    L[1] += T1;
    L[2] += T2;
    for (let k = 0; k < 3; k++) u[k] = R[r + k * 3] * u0[0] + R[r + k * 3 + 1] * u0[1] + R[r + k * 3 + 2] * u0[2];
    const a = L[0] * u[0] + L[1] * u[1] + L[2] * u[2],
      s = (o.s = a / o.Ja);
    for (let k = 0; k < 3; k++) {
      this.tp[o.i * 3 + k] = o.p[k] = (L[k] - a * u[k]) / o.Jt;
      this.tu[o.i * 3 + k] = u[k];
      this.w[o.i * 3 + k] = o.p[k] + s * u[k];
    }
    for (let k = 0; k < 3; k++)
      for (let j = 0; j < 3; j++) {
        const uu = u[k] * u[j],
          d = k === j ? 1 : 0;
        this.J[r + k * 3 + j] = d * o.Jt + (o.Ja - o.Jt) * uu;
        this.I[r + k * 3 + j] = d / o.Jt + (1 / o.Ja - 1 / o.Jt) * uu;
      }
  }
  // P: where the bond sits (world), n: across the joint, z: normal of the sheet
  bond(a, b, P, n, z, s, ref, work = 0, press = false) {
    if (this.m >= steel.M) throw new Error('too many joints in one blow');
    const i = this.m++,
      A = a * 3,
      B = b * 3,
      q = i * 3,
      r = i * 9,
      c = i * 6;
    this.a[i] = a;
    this.b[i] = b;
    const l = Math.sqrt(z[0] * z[0] + z[1] * z[1] + z[2] * z[2]);
    z = [z[0] / l, z[1] / l, z[2] / l];
    const e = [z[1] * n[2] - z[2] * n[1], z[2] * n[0] - z[0] * n[2], z[0] * n[1] - z[1] * n[0]];
    for (let k = 0; k < 3; k++) {
      this.la[q + k] = P[k] - this.x[A + k];
      this.lb[q + k] = P[k] - this.x[B + k];
      this.B[r + k] = n[k];
      this.B[r + 3 + k] = e[k];
      this.B[r + 6 + k] = z[k];
    }
    for (let k = 0; k < 6; k++) {
      this.k[c + k] = s.k[k];
      this.cap[c + k] = s.cap[k] > 0 ? 1 / s.cap[k] : 0;
      this.d[c + k] = 0;
    }
    this.work[i] = work;
    this.gain[i] = 0;
    this.peak[i] = 0;
    this.lim[i] = s.work;
    this.hard[i] = s.hard ?? 0;
    this.on[i] = 1;
    this.press[i] = press ? 1 : 0;
    this.free[i] = this.top[b] >= 0 && !s.fixed ? 1 : 0;
    /* a bearing lets it turn; metal of the spinning part itself does not */ this.ref[i] = ref;
    return i;
  }
  step(goal = 4e-6) {
    // light cells with stiff joints would force tiny steps: they get a little more inertia, or their joints a little more give
    const s = new Float64Array(this.n),
      r = new Float64Array(this.n),
      top = 1.5625 / (goal * goal),
      give = new Float64Array(this.n).fill(1);
    const sum = () => {
      s.fill(0);
      r.fill(0);
      for (let i = 0; i < this.m; i++) {
        const c = i * 6,
          q = i * 3,
          kt = Math.max(this.k[c], this.k[c + 1], this.k[c + 2]),
          kr = Math.max(this.k[c + 3], this.k[c + 4], this.k[c + 5]),
          A = this.a[i],
          B = this.b[i],
          l = this.la,
          h = this.lb;
        s[A] += kt;
        s[B] += kt;
        r[A] += kr + kt * (l[q] * l[q] + l[q + 1] * l[q + 1] + l[q + 2] * l[q + 2]);
        r[B] += kr + kt * (h[q] * h[q] + h[q + 1] * h[q + 1] + h[q + 2] * h[q + 2]);
      }
    };
    sum();
    let soft = false;
    for (let i = 0; i < this.n; i++) {
      const w = 2 * s[i] * this.im[i];
      if (w > top) {
        give[i] = top / w;
        soft = true;
      }
    }
    if (soft) {
      for (let i = 0; i < this.m; i++) {
        const g = Math.min(give[this.a[i]], give[this.b[i]]);
        if (g < 1) for (let k = 0; k < 6; k++) this.k[i * 6 + k] *= g;
      }
      sum();
    }
    for (let i = 0; i < this.n; i++) {
      const j = i * 9,
        need = (2 * r[i]) / top;
      if (need * (this.I[j] + this.I[j + 4] + this.I[j + 8]) > 1) {
        for (const k of [0, 4, 8]) this.J[j + k] += need;
        const inv = minv([...this.J.subarray(j, j + 9)]);
        for (let k = 0; k < 9; k++) this.I[j + k] = inv[k];
        if (this.top[i] >= 0) {
          const o = this.tops[this.top[i]];
          o.Ja += need;
          o.Jt += need;
        }
      }
    }
    return goal;
  }
  // hit: { r (rotor node), at, dir, out, R, w, b, u } a tooth, or { load: node, at, dir, J, T } a push of J newton seconds in T seconds
  run(hit, opts = {}) {
    const { n, m, x, v, w, im, I, f, t, a, b, on, alive } = this,
      dt = (this.dt = this.step()),
      G = 9.81,
      max = opts.max ?? 0.007,
      tail = opts.tail ?? 0.0018,
      targets = hit.targets ?? [],
      film = opts.film;
    let time = 0,
      over = -1,
      s = 0,
      way = 0,
      foe = 0,
      away = 0,
      el = 0,
      cut = 0,
      imp = 0,
      top = 0,
      on1 = hit.first ?? hit.load,
      feet = 0,
      down = 1,
      steps = 0,
      bent = 0,
      last = 0,
      lastCheck = 0;
    const [dx, dy, dz] = hit.dir,
      [ox, oy, oz] = hit.out ?? [0, 0, 0],
      N0 = (dx + 0.3 * ox) / 1.044030650891055,
      N1 = (dy + 0.3 * oy) / 1.044030650891055,
      N2 = (dz + 0.3 * oz) / 1.044030650891055, // the face of the tooth: it pushes forward and a little outward
      P = hit.at,
      r0 = hit.r * 3,
      soft = 0.16 / (dt * dt);
    alive.fill(0, 0, n);
    for (let i = 0; i < m; i++)
      if (on[i]) {
        alive[a[i]]++;
        alive[b[i]]++;
      }
    const { tops } = this;
    for (const o of tops) {
      const q = o.i * 3,
        r = o.i * 9,
        J = this.J;
      for (let k = 0; k < 3; k++) o.L[k] = J[r + k * 3] * w[q] + J[r + k * 3 + 1] * w[q + 1] + J[r + k * 3 + 2] * w[q + 2];
      this.spin(o, 0, 0, 0);
    }
    let px = P[0],
      py = P[1],
      pz = P[2];
    const yields = (i, X, Y, Z) => {
      const j = i * 9,
        a0 = Y * N2 - Z * N1,
        a1 = Z * N0 - X * N2,
        a2 = X * N1 - Y * N0;
      return (
        im[i] +
        a0 * (I[j] * a0 + I[j + 1] * a1 + I[j + 2] * a2) +
        a1 * (I[j + 3] * a0 + I[j + 4] * a1 + I[j + 5] * a2) +
        a2 * (I[j + 6] * a0 + I[j + 7] * a1 + I[j + 8] * a2)
      );
    };
    const stiff = (i) =>
      Math.min(
        (hit.u * hit.w * Math.max(0.6, hit.b) * 1e3) / 0.0007,
        soft /
          (yields(i, px - x[i * 3], py - x[i * 3 + 1], pz - x[i * 3 + 2]) + yields(hit.r, P[0] - x[r0], P[1] - x[r0 + 1], P[2] - x[r0 + 2]))
      );
    let kc = hit.load !== undefined ? 0 : stiff(on1);
    const e0 = this.energy();
    while (time < max) {
      f.fill(0, 0, n * 3);
      t.fill(0, 0, n * 3);
      bent = this.bonds(m, dt, bent);
      // --- the tooth, or a push from outside
      if (over < 0) {
        if (hit.load !== undefined) {
          if (time >= hit.T) over = time;
          else {
            const u = time / hit.T,
              F = ((6 * hit.J) / hit.T) * u * (1 - u),
              q = hit.load * 3,
              X = P[0] - hit.c[0],
              Y = P[1] - hit.c[1],
              Z = P[2] - hit.c[2];
            imp += F * dt;
            f[q] += F * dx;
            f[q + 1] += F * dy;
            f[q + 2] += F * dz;
            t[q] += F * (Y * dz - Z * dy);
            t[q + 1] += F * (Z * dx - X * dz);
            t[q + 2] += F * (X * dy - Y * dx);
          }
        } else {
          const q = on1 * 3,
            X = px - x[q],
            Y = py - x[q + 1],
            Z = pz - x[q + 2],
            ex = P[0] - x[r0],
            ey = P[1] - x[r0 + 1],
            ez = P[2] - x[r0 + 2];
          const vx = v[r0] + w[r0 + 1] * ez - w[r0 + 2] * ey,
            vy = v[r0 + 1] + w[r0 + 2] * ex - w[r0] * ez,
            vz = v[r0 + 2] + w[r0] * ey - w[r0 + 1] * ex,
            tx = v[q] + w[q + 1] * Z - w[q + 2] * Y,
            ty = v[q + 1] + w[q + 2] * X - w[q] * Z,
            tz = v[q + 2] + w[q] * Y - w[q + 1] * X;
          const rel = (vx - tx) * N0 + (vy - ty) * N1 + (vz - tz) * N2,
            tip = vx * dx + vy * dy + vz * dz;
          s += ((vx - tx) * dx + (vy - ty) * dy + (vz - tz) * dz) * dt;
          way += tip * dt;
          foe += (tx * dx + ty * dy + tz * dz) * dt;
          away += ((tx - v[r0]) * ox + (ty - v[r0 + 1]) * oy + (tz - v[r0 + 2]) * oz) * dt;
          px += tip * dx * dt;
          py += tip * dy * dt;
          pz += tip * dz * dt;
          let depth = hit.b - away * 1000 - (way * way * 500) / hit.R - (hit.R2 ? (foe * foe * 500) / hit.R2 : 0);
          el += rel * dt;
          if (depth > hit.H) {
            // no tooth goes in deeper than it is high: then the metal lies on the rim, which pushes it straight out
            const go = (tx - vx) * ox + (ty - vy) * oy + (tz - vz) * oz,
              F = Math.min(hit.u * hit.w * hit.H * 2e3, kc * (depth - hit.H) * 0.001) * (go > 0 ? 0.4 : 1),
              X1 = F * ox,
              Y1 = F * oy,
              Z1 = F * oz;
            depth = hit.H;
            f[q] += X1;
            f[q + 1] += Y1;
            f[q + 2] += Z1;
            t[q] += Y * Z1 - Z * Y1;
            t[q + 1] += Z * X1 - X * Z1;
            t[q + 2] += X * Y1 - Y * X1;
            f[r0] -= X1;
            f[r0 + 1] -= Y1;
            f[r0 + 2] -= Z1;
            t[r0] -= ey * Z1 - ez * Y1;
            t[r0 + 1] -= ez * X1 - ex * Z1;
            t[r0 + 2] -= ex * Y1 - ey * X1;
          }
          if (depth <= 0 || el < -0.012 || s > hit.L || time > 0.0035) over = time;
          else if (el <= 0) {
            /* it was knocked ahead of the tooth and is not touched for now */
          } else {
            const Fm = hit.u * hit.w * depth * 1e3;
            let F = kc * el;
            if (F > Fm) {
              el = Fm / kc;
              F = Fm;
              if (rel > 0) cut += F * rel * dt;
            }
            if (F > top) top = F;
            imp += F * dt;
            const X1 = F * N0,
              Y1 = F * N1,
              Z1 = F * N2;
            f[q] += X1;
            f[q + 1] += Y1;
            f[q + 2] += Z1;
            t[q] += Y * Z1 - Z * Y1;
            t[q + 1] += Z * X1 - X * Z1;
            t[q + 2] += X * Y1 - Y * X1;
            f[r0] -= X1;
            f[r0 + 1] -= Y1;
            f[r0 + 2] -= Z1;
            t[r0] -= ey * Z1 - ez * Y1;
            t[r0 + 1] -= ez * X1 - ex * Z1;
            t[r0 + 2] -= ex * Y1 - ey * X1;
            if ((steps & 3) === 0) {
              const was = on1;
              let best = 1e9;
              for (const i of targets) {
                if (!alive[i]) continue;
                const j = i * 3,
                  g0 = x[j] - px,
                  g1 = x[j + 1] - py,
                  g2 = x[j + 2] - pz,
                  l = g0 * g0 + g1 * g1 + g2 * g2;
                if (l < best) {
                  best = l;
                  on1 = i;
                }
              }
              if (targets.length > 1 && best > 0.008) over = time;
              const F0 = Math.max(0, kc * el);
              kc = stiff(on1);
              el = on1 !== was && !alive[was] ? 0 : Math.min(el, F0 / kc);
            }
          }
        }
      }
      // --- floor, then move everything
      if (feet > down) down = feet;
      feet = opts.floor ? this.ground(n, dt, down) : 0;
      for (const o of tops) {
        const q = o.i * 3;
        this.spin(o, t[q] * dt, t[q + 1] * dt, t[q + 2] * dt);
      }
      this.move(n, dt, G);
      time += dt;
      steps++;
      if ((steps & 63) === 0) this.square();
      if (film && time >= film.next) {
        film.next += film.every;
        film.take(time);
      }
      if (over >= 0 && time - lastCheck > 0.0004) {
        const p = bent - last;
        last = bent;
        lastCheck = time;
        if (time - over > tail && p < 0.015 * (bent + cut)) break;
      }
    }
    this.square();
    return { e0, e1: this.energy(), time, steps, dt, cut, bent, impulse: imp, peak: top, slid: s, contact: over < 0 ? time : over };
  }
  energy() {
    let E = 0;
    for (let i = 0; i < this.n; i++) {
      const q = i * 3,
        r = i * 9,
        w = this.w,
        J = this.J,
        v = this.v,
        a = w[q],
        b = w[q + 1],
        c = w[q + 2];
      E +=
        0.5 * this.mass[i] * (v[q] * v[q] + v[q + 1] * v[q + 1] + v[q + 2] * v[q + 2]) +
        0.5 *
          (a * (J[r] * a + J[r + 1] * b + J[r + 2] * c) +
            b * (J[r + 3] * a + J[r + 4] * b + J[r + 5] * c) +
            c * (J[r + 6] * a + J[r + 7] * b + J[r + 8] * c));
    }
    return E;
  }
  square() {
    // keeps the rotations true
    const R = this.R;
    for (let i = 0; i < this.n; i++) {
      const r = i * 9;
      let a = R[r],
        b = R[r + 3],
        c = R[r + 6],
        l = 1 / Math.sqrt(a * a + b * b + c * c);
      a *= l;
      b *= l;
      c *= l;
      let d = R[r + 1],
        e = R[r + 4],
        f = R[r + 7];
      const k = a * d + b * e + c * f;
      d -= k * a;
      e -= k * b;
      f -= k * c;
      l = 1 / Math.sqrt(d * d + e * e + f * f);
      d *= l;
      e *= l;
      f *= l;
      R[r] = a;
      R[r + 3] = b;
      R[r + 6] = c;
      R[r + 1] = d;
      R[r + 4] = e;
      R[r + 7] = f;
      R[r + 2] = b * f - c * e;
      R[r + 5] = c * d - a * f;
      R[r + 8] = a * e - b * d;
    }
  }
}
