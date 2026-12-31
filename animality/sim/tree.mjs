// The motion of one jointed body: any number of links, each on a hinge of the link before it. Link 0 moves freely.
// Metres, kilograms, z up. Sums are taken about the origin of link 0, in world axes. Only + - * / and sqrt, so every computer gets the same bits.
import { sin, cos } from './dmath.mjs';
const F = (n) => new Float64Array(n),
  G = 9.81;
export const WATTS = 60000; // all motors of one robot hang on the same valves: together they never do more work a second than this
export class Tree {
  constructor(links) {
    // links: { uid, parent, at, axis, m, c, I, kp, kd, top, vmax, lo, hi, arm, drag }, a parent always stands before its children
    const n = (this.n = links.length),
      nv = (this.nv = n + 5);
    this.links = links;
    this.parent = Int32Array.from(links, (l) => l.parent);
    this.dofp = new Int32Array(nv);
    for (let i = 0; i < 6; i++) this.dofp[i] = i - 1;
    for (let i = 1; i < n; i++) this.dofp[5 + i] = 5 + this.parent[i];
    this.path = links.map((_, i) => {
      const p = [];
      for (let d = 5 + i; d >= 0; d = this.dofp[d]) p.push(d);
      return Int32Array.from(i ? p : [5, 4, 3, 2, 1, 0]);
    });
    this.kids = links.map((_, i) => {
      const k = [];
      for (let j = i; j < n; j++) {
        let p = j;
        while (p > i) p = this.parent[p];
        if (p === i) k.push(j);
      }
      return k;
    }); // kids: the link and all that hangs on it
    const flat = (k, w) => Float64Array.from(links.flatMap((l) => l[k] ?? Array(w).fill(0)));
    this.at = flat('at', 3);
    this.axis = flat('axis', 3);
    this.c = flat('c', 3);
    this.I = flat('I', 6);
    const num = (k, d = 0) => Float64Array.from(links, (l) => l[k] ?? d);
    this.m = num('m');
    this.kp = num('kp');
    this.kd = num('kd');
    this.top = num('top');
    this.vmax = num('vmax', 1);
    this.lo = num('lo', -9);
    this.hi = num('hi', 9);
    this.arm = num('arm', 0.02);
    this.drag = num('drag', 1);
    this.mass = links.reduce((s, l) => s + l.m, 0);
    this.p = F(3);
    this.o = F(4);
    this.o[3] = 1;
    this.q = F(n);
    this.v = F(nv); // place, turn (x y z w), angles, speeds: turning 3, moving 3, joints
    this.flow = 1;
    this.valves = 1;
    this.ease = 1; // ease: the walk itself opens the valves less; flow: the share of its force that a moving motor still gets when many of them move at once
    this.want = F(n);
    this.gain = F(n).fill(1);
    this.push = F(n);
    this.power = F(n).fill(1); // orders for the motors: angle, stiffness 0..1, extra torque; power: what the motor has left
    this.torque = F(n);
    this.full = new Uint8Array(n);
    this.R = F(9 * n);
    this.P = F(3 * n);
    this.S = F(6 * n);
    this.C = F(3 * n);
    this.J = F(10 * n);
    this.JC = F(10 * n);
    this.V = F(6 * n);
    this.A = F(6 * n);
    this.W = F(6 * n);
    this.H = F(nv * nv);
    this.x = F(nv);
    this.u = F(nv);
    this.acc = F(nv);
    this.load = F(6 * n);
    this.hit = F(6 * n);
    this.V0 = F(6 * n);
  }
  kin() {
    const { n, parent, at, axis, R, P, S, C, c, o, q } = this,
      x = o[0],
      y = o[1],
      z = o[2],
      w = o[3];
    R[0] = 1 - 2 * (y * y + z * z);
    R[1] = 2 * (x * y + z * w);
    R[2] = 2 * (x * z - y * w);
    R[3] = 2 * (x * y - z * w);
    R[4] = 1 - 2 * (x * x + z * z);
    R[5] = 2 * (y * z + x * w);
    R[6] = 2 * (x * z + y * w);
    R[7] = 2 * (y * z - x * w);
    R[8] = 1 - 2 * (x * x + y * y);
    for (let i = 1; i < n; i++) {
      const a = 9 * parent[i],
        r = 9 * i,
        k = 3 * i,
        ux = axis[k],
        uy = axis[k + 1],
        uz = axis[k + 2],
        e = cos(q[i]),
        s = sin(q[i]),
        t = 1 - e;
      const m0 = t * ux * ux + e,
        m1 = t * ux * uy + s * uz,
        m2 = t * ux * uz - s * uy,
        m3 = t * ux * uy - s * uz,
        m4 = t * uy * uy + e,
        m5 = t * uy * uz + s * ux,
        m6 = t * ux * uz + s * uy,
        m7 = t * uy * uz - s * ux,
        m8 = t * uz * uz + e;
      for (let d = 0; d < 3; d++) {
        const X = R[a + d],
          Y = R[a + 3 + d],
          Z = R[a + 6 + d];
        R[r + d] = X * m0 + Y * m1 + Z * m2;
        R[r + 3 + d] = X * m3 + Y * m4 + Z * m5;
        R[r + 6 + d] = X * m6 + Y * m7 + Z * m8;
        P[k + d] = P[3 * parent[i] + d] + X * at[k] + Y * at[k + 1] + Z * at[k + 2];
      }
      const ax = R[r] * ux + R[r + 3] * uy + R[r + 6] * uz,
        ay = R[r + 1] * ux + R[r + 4] * uy + R[r + 7] * uz,
        az = R[r + 2] * ux + R[r + 5] * uy + R[r + 8] * uz,
        px = P[k],
        py = P[k + 1],
        pz = P[k + 2],
        g = 6 * i;
      S[g] = ax;
      S[g + 1] = ay;
      S[g + 2] = az;
      S[g + 3] = py * az - pz * ay;
      S[g + 4] = pz * ax - px * az;
      S[g + 5] = px * ay - py * ax;
    }
    for (let i = 0; i < n; i++) {
      const r = 9 * i,
        k = 3 * i;
      for (let d = 0; d < 3; d++) C[k + d] = P[k + d] + R[r + d] * c[k] + R[r + 3 + d] * c[k + 1] + R[r + 6 + d] * c[k + 2];
    }
  }
  speeds(v = this.v, V = this.V) {
    const { n, parent, S } = this;
    for (let m = 0; m < 6; m++) V[m] = v[m];
    for (let i = 1; i < n; i++) {
      const p = 6 * parent[i],
        k = 6 * i,
        d = v[5 + i];
      for (let m = 0; m < 6; m++) V[k + m] = V[p + m] + S[k + m] * d;
    }
  }
  forces() {
    // the mass matrix, and what gravity and turning ask for
    const { n, nv, parent, R, S, C, I, m: M, J, JC, V, A, W, H, x } = this;
    A[0] = 0;
    A[1] = 0;
    A[2] = 0;
    A[3] = -(V[1] * V[5] - V[2] * V[4]);
    A[4] = -(V[2] * V[3] - V[0] * V[5]);
    A[5] = -(V[0] * V[4] - V[1] * V[3]) + G;
    for (let i = 1; i < n; i++) {
      const p = 6 * parent[i],
        k = 6 * i,
        d = this.v[5 + i],
        o0 = V[p],
        o1 = V[p + 1],
        o2 = V[p + 2],
        u0 = V[p + 3],
        u1 = V[p + 4],
        u2 = V[p + 5],
        a0 = S[k] * d,
        a1 = S[k + 1] * d,
        a2 = S[k + 2] * d,
        l0 = S[k + 3] * d,
        l1 = S[k + 4] * d,
        l2 = S[k + 5] * d;
      A[k] = A[p] + o1 * a2 - o2 * a1;
      A[k + 1] = A[p + 1] + o2 * a0 - o0 * a2;
      A[k + 2] = A[p + 2] + o0 * a1 - o1 * a0;
      A[k + 3] = A[p + 3] + o1 * l2 - o2 * l1 + u1 * a2 - u2 * a1;
      A[k + 4] = A[p + 4] + o2 * l0 - o0 * l2 + u2 * a0 - u0 * a2;
      A[k + 5] = A[p + 5] + o0 * l1 - o1 * l0 + u0 * a1 - u1 * a0;
    }
    for (let i = 0; i < n; i++) {
      const r = 9 * i,
        q = 6 * i,
        j = 10 * i,
        v = 6 * i,
        m = M[i],
        cx = C[3 * i],
        cy = C[3 * i + 1],
        cz = C[3 * i + 2],
        hx = m * cx,
        hy = m * cy,
        hz = m * cz,
        xx = I[q],
        yy = I[q + 1],
        zz = I[q + 2],
        xy = I[q + 3],
        xz = I[q + 4],
        yz = I[q + 5],
        X0 = R[r],
        X1 = R[r + 1],
        X2 = R[r + 2],
        Y0 = R[r + 3],
        Y1 = R[r + 4],
        Y2 = R[r + 5],
        Z0 = R[r + 6],
        Z1 = R[r + 7],
        Z2 = R[r + 8];
      const A0 = xx * X0 + xy * Y0 + xz * Z0,
        A1 = xx * X1 + xy * Y1 + xz * Z1,
        A2 = xx * X2 + xy * Y2 + xz * Z2,
        B0 = xy * X0 + yy * Y0 + yz * Z0,
        B1 = xy * X1 + yy * Y1 + yz * Z1,
        B2 = xy * X2 + yy * Y2 + yz * Z2,
        C0 = xz * X0 + yz * Y0 + zz * Z0,
        C1 = xz * X1 + yz * Y1 + zz * Z1,
        C2 = xz * X2 + yz * Y2 + zz * Z2;
      const Ixx = X0 * A0 + Y0 * B0 + Z0 * C0 + hy * cy + hz * cz,
        Iyy = X1 * A1 + Y1 * B1 + Z1 * C1 + hx * cx + hz * cz,
        Izz = X2 * A2 + Y2 * B2 + Z2 * C2 + hx * cx + hy * cy,
        Ixy = X0 * A1 + Y0 * B1 + Z0 * C1 - hx * cy,
        Ixz = X0 * A2 + Y0 * B2 + Z0 * C2 - hx * cz,
        Iyz = X1 * A2 + Y1 * B2 + Z1 * C2 - hy * cz;
      J[j] = m;
      J[j + 1] = hx;
      J[j + 2] = hy;
      J[j + 3] = hz;
      J[j + 4] = Ixx;
      J[j + 5] = Iyy;
      J[j + 6] = Izz;
      J[j + 7] = Ixy;
      J[j + 8] = Ixz;
      J[j + 9] = Iyz;
      const o0 = V[v],
        o1 = V[v + 1],
        o2 = V[v + 2],
        v0 = V[v + 3],
        v1 = V[v + 4],
        v2 = V[v + 5],
        a0 = A[v],
        a1 = A[v + 1],
        a2 = A[v + 2],
        l0 = A[v + 3],
        l1 = A[v + 4],
        l2 = A[v + 5];
      const L0 = Ixx * o0 + Ixy * o1 + Ixz * o2 + hy * v2 - hz * v1,
        L1 = Ixy * o0 + Iyy * o1 + Iyz * o2 + hz * v0 - hx * v2,
        L2 = Ixz * o0 + Iyz * o1 + Izz * o2 + hx * v1 - hy * v0,
        p0 = m * v0 + o1 * hz - o2 * hy,
        p1 = m * v1 + o2 * hx - o0 * hz,
        p2 = m * v2 + o0 * hy - o1 * hx;
      W[v] = Ixx * a0 + Ixy * a1 + Ixz * a2 + hy * l2 - hz * l1 + o1 * L2 - o2 * L1 + v1 * p2 - v2 * p1;
      W[v + 1] = Ixy * a0 + Iyy * a1 + Iyz * a2 + hz * l0 - hx * l2 + o2 * L0 - o0 * L2 + v2 * p0 - v0 * p2;
      W[v + 2] = Ixz * a0 + Iyz * a1 + Izz * a2 + hx * l1 - hy * l0 + o0 * L1 - o1 * L0 + v0 * p1 - v1 * p0;
      W[v + 3] = m * l0 + a1 * hz - a2 * hy + o1 * p2 - o2 * p1;
      W[v + 4] = m * l1 + a2 * hx - a0 * hz + o2 * p0 - o0 * p2;
      W[v + 5] = m * l2 + a0 * hy - a1 * hx + o0 * p1 - o1 * p0;
    }
    JC.set(J);
    H.fill(0);
    for (let i = n - 1; i > 0; i--) {
      const j = 10 * i,
        f = 6 * i,
        d = 5 + i,
        h = nv * d,
        a0 = S[f],
        a1 = S[f + 1],
        a2 = S[f + 2],
        l0 = S[f + 3],
        l1 = S[f + 4],
        l2 = S[f + 5],
        m = JC[j],
        hx = JC[j + 1],
        hy = JC[j + 2],
        hz = JC[j + 3];
      const n0 = JC[j + 4] * a0 + JC[j + 7] * a1 + JC[j + 8] * a2 + hy * l2 - hz * l1,
        n1 = JC[j + 7] * a0 + JC[j + 5] * a1 + JC[j + 9] * a2 + hz * l0 - hx * l2,
        n2 = JC[j + 8] * a0 + JC[j + 9] * a1 + JC[j + 6] * a2 + hx * l1 - hy * l0,
        f0 = m * l0 + a1 * hz - a2 * hy,
        f1 = m * l1 + a2 * hx - a0 * hz,
        f2 = m * l2 + a0 * hy - a1 * hx;
      H[h + d] = a0 * n0 + a1 * n1 + a2 * n2 + l0 * f0 + l1 * f1 + l2 * f2 + this.arm[i];
      for (let p = parent[i]; p > 0; p = parent[p]) {
        const t = 6 * p;
        H[h + 5 + p] = S[t] * n0 + S[t + 1] * n1 + S[t + 2] * n2 + S[t + 3] * f0 + S[t + 4] * f1 + S[t + 5] * f2;
      }
      H[h] = n0;
      H[h + 1] = n1;
      H[h + 2] = n2;
      H[h + 3] = f0;
      H[h + 4] = f1;
      H[h + 5] = f2;
      x[d] = a0 * W[f] + a1 * W[f + 1] + a2 * W[f + 2] + l0 * W[f + 3] + l1 * W[f + 4] + l2 * W[f + 5];
      const u = parent[i];
      for (let q = 0; q < 10; q++) JC[10 * u + q] += JC[j + q];
      for (let q = 0; q < 6; q++) W[6 * u + q] += W[f + q];
    }
    const m = JC[0],
      hx = JC[1],
      hy = JC[2],
      hz = JC[3];
    H[0] = JC[4];
    H[nv] = JC[7];
    H[nv + 1] = JC[5];
    H[2 * nv] = JC[8];
    H[2 * nv + 1] = JC[9];
    H[2 * nv + 2] = JC[6];
    H[3 * nv + 1] = hz;
    H[3 * nv + 2] = -hy;
    H[3 * nv + 3] = m;
    H[4 * nv] = -hz;
    H[4 * nv + 2] = hx;
    H[4 * nv + 4] = m;
    H[5 * nv] = hy;
    H[5 * nv + 1] = -hx;
    H[5 * nv + 5] = m;
    for (let q = 0; q < 6; q++) x[q] = W[q];
  }
  motors(dt) {
    // never more than their torque, less the faster they turn; springs and dampers are taken at the end of the step, so they cannot shake
    const { n, nv, H, x, v } = this;
    for (let q = 0; q < 6; q++) x[q] = -dt * x[q];
    for (let i = 1; i < n; i++) {
      const d = 5 + i,
        g = this.gain[i],
        q = this.q[i],
        w = v[d],
        kp = this.kp[i] * g,
        kd = this.kd[i] * g + dt * kp;
      let t = kp * (this.want[i] - q) + this.push[i],
        top = this.top[i] * this.power[i],
        D = this.drag[i],
        e = t - kd * w;
      const a = w < 0 ? -w : w;
      if (e * w > 0) {
        let f = (this.vmax[i] - a) / (0.4 * this.vmax[i]);
        top *= this.flow * this.ease * (f < 0 ? 0 : f > 1 ? 1 : f);
      }
      this.full[i] = 1;
      if (e > top) t = top;
      else if (e < -top) t = -top;
      else {
        D += kd;
        this.full[i] = 0;
      }
      this.torque[i] = t;
      let c = 0;
      const lo = this.lo[i] - q,
        hi = this.hi[i] - q,
        K = 30 * this.top[i] + 200;
      if (lo > 0) {
        c = K * lo;
        D += dt * K + 0.05 * K;
      } else if (hi < 0) {
        c = K * hi;
        D += dt * K + 0.05 * K;
      }
      x[d] = dt * (t + c - D * w - x[d]);
      H[nv * d + d] += dt * D;
    }
  }
  factor() {
    // H = L' D L along the branches; the diagonal then holds 1 / D
    const { nv, H, dofp } = this;
    for (let k = nv - 1; k >= 0; k--) {
      const K = nv * k,
        inv = 1 / H[K + k];
      for (let i = dofp[k]; i >= 0; i = dofp[i]) {
        const a = H[K + i] * inv,
          I = nv * i;
        for (let j = i; j >= 0; j = dofp[j]) H[I + j] -= a * H[K + j];
        H[K + i] = a;
      }
      H[K + k] = inv;
    }
  }
  open(dt) {
    // everything of a step up to the contacts. u: the speeds in the axes in which contacts are cheap (u = L v)
    this.kin();
    this.speeds();
    this.V0.set(this.V);
    this.hit.fill(0);
    this.forces();
    this.motors(dt);
    this.factor();
    const { nv, H, x, u, v, dofp } = this;
    for (let i = nv - 1; i >= 0; i--) {
      const a = x[i],
        I = nv * i;
      if (a !== 0) for (let j = dofp[i]; j >= 0; j = dofp[j]) x[j] -= H[I + j] * a;
    }
    for (let i = 0; i < nv; i++) x[i] *= H[nv * i + i];
    for (let i = 0; i < nv; i++) {
      const I = nv * i;
      let a = v[i] + x[i];
      for (let j = dofp[i]; j >= 0; j = dofp[j]) a += H[I + j] * v[j];
      u[i] = a;
    }
  }
  row(link, px, py, pz, dx, dy, dz, sign) {
    // adds: how the speed of a place on a link along d depends on the speeds
    const { acc, S, path } = this,
      n0 = sign * (py * dz - pz * dy),
      n1 = sign * (pz * dx - px * dz),
      n2 = sign * (px * dy - py * dx),
      f0 = sign * dx,
      f1 = sign * dy,
      f2 = sign * dz,
      p = path[link],
      l = p.length - 6;
    acc[0] += n0;
    acc[1] += n1;
    acc[2] += n2;
    acc[3] += f0;
    acc[4] += f1;
    acc[5] += f2;
    for (let k = 0; k < l; k++) {
      const d = p[k],
        s = 6 * (d - 5);
      acc[d] += S[s] * n0 + S[s + 1] * n1 + S[s + 2] * n2 + S[s + 3] * f0 + S[s + 4] * f1 + S[s + 5] * f2;
    }
  }
  close(dt) {
    // takes the new speeds, moves the body
    const { n, nv, H, u, v, dofp, p, o, q } = this;
    for (let i = 0; i < nv; i++) {
      const I = nv * i;
      let a = u[i];
      for (let j = dofp[i]; j >= 0; j = dofp[j]) a -= H[I + j] * v[j];
      v[i] = a;
    } // ancestors come first, so v already holds their new speeds
    this.speeds();
    for (let i = 1; i < n; i++) {
      if (!this.full[i]) this.torque[i] -= (this.kd[i] * this.gain[i] + dt * this.kp[i] * this.gain[i]) * v[5 + i];
    }
    if (!this.limb) {
      let W = 0;
      for (let i = 1; i < n; i++) {
        const w = this.torque[i] * v[5 + i];
        if (w > 0) W += w;
      }
      this.watts = W;
      const k = W > 1 ? (this.flow * WATTS * this.valves) / W : 1,
        f = this.flow;
      this.flow = k < 0.6 * f ? 0.6 * f : k > 1.1 * f ? (1.1 * f > 1 ? 1 : 1.1 * f) : k > 1 ? 1 : k;
    }
    for (let k = 0; k < 3; k++) p[k] += dt * v[3 + k];
    for (let i = 1; i < n; i++) q[i] += dt * v[5 + i];
    const ox = 0.5 * dt * v[0],
      oy = 0.5 * dt * v[1],
      oz = 0.5 * dt * v[2],
      x = o[0],
      y = o[1],
      z = o[2],
      w = o[3],
      X = x + ox * w + oy * z - oz * y,
      Y = y + oy * w + oz * x - ox * z,
      Z = z + oz * w + ox * y - oy * x,
      Q = w - ox * x - oy * y - oz * z,
      l = 1 / Math.sqrt(X * X + Y * Y + Z * Z + Q * Q);
    o[0] = X * l;
    o[1] = Y * l;
    o[2] = Z * l;
    o[3] = Q * l;
  }
  loads(dt) {
    // what goes through every joint: moment and force from the link before it, about the joint. Call after close()
    const { n, parent, J, V, V0, W, load, hit, P } = this,
      inv = 1 / dt;
    for (let i = 0; i < n; i++) {
      const j = 10 * i,
        k = 6 * i,
        m = J[j],
        hx = J[j + 1],
        hy = J[j + 2],
        hz = J[j + 3],
        a0 = (V[k] - V0[k]) * inv,
        a1 = (V[k + 1] - V0[k + 1]) * inv,
        a2 = (V[k + 2] - V0[k + 2]) * inv,
        l0 = (V[k + 3] - V0[k + 3]) * inv,
        l1 = (V[k + 4] - V0[k + 4]) * inv,
        l2 = (V[k + 5] - V0[k + 5]) * inv;
      load[k] = J[j + 4] * a0 + J[j + 7] * a1 + J[j + 8] * a2 + hy * l2 - hz * l1 - hit[k] * inv;
      load[k + 1] = J[j + 7] * a0 + J[j + 5] * a1 + J[j + 9] * a2 + hz * l0 - hx * l2 - hit[k + 1] * inv;
      load[k + 2] = J[j + 8] * a0 + J[j + 9] * a1 + J[j + 6] * a2 + hx * l1 - hy * l0 - hit[k + 2] * inv;
      load[k + 3] = m * l0 + a1 * hz - a2 * hy - hit[k + 3] * inv;
      load[k + 4] = m * l1 + a2 * hx - a0 * hz - hit[k + 4] * inv;
      load[k + 5] = m * l2 + a0 * hy - a1 * hx - hit[k + 5] * inv;
    }
    for (let i = n - 1; i > 0; i--) {
      const u = 6 * parent[i],
        k = 6 * i;
      for (let q = 0; q < 6; q++) load[u + q] += load[k + q];
    } // W already is the sum over each branch
    for (let i = 0; i < n; i++) {
      const k = 6 * i,
        r = 3 * i;
      for (let q = 0; q < 6; q++) load[k + q] += W[k + q];
      const f0 = load[k + 3],
        f1 = load[k + 4],
        f2 = load[k + 5];
      load[k] -= P[r + 1] * f2 - P[r + 2] * f1;
      load[k + 1] -= P[r + 2] * f0 - P[r] * f2;
      load[k + 2] -= P[r] * f1 - P[r + 1] * f0;
    }
  }
  // helpers for everybody else
  world(i, l, out = [0, 0, 0]) {
    const { R, P, p } = this,
      r = 9 * i,
      k = 3 * i;
    const a = l[0],
      b = l[1],
      c = l[2];
    out[0] = p[0] + P[k] + R[r] * a + R[r + 3] * b + R[r + 6] * c;
    out[1] = p[1] + P[k + 1] + R[r + 1] * a + R[r + 4] * b + R[r + 7] * c;
    out[2] = p[2] + P[k + 2] + R[r + 2] * a + R[r + 5] * b + R[r + 8] * c;
    return out;
  }
  local(i, w) {
    const { R, P, p } = this,
      r = 9 * i,
      k = 3 * i,
      x = w[0] - p[0] - P[k],
      y = w[1] - p[1] - P[k + 1],
      z = w[2] - p[2] - P[k + 2];
    return [R[r] * x + R[r + 1] * y + R[r + 2] * z, R[r + 3] * x + R[r + 4] * y + R[r + 5] * z, R[r + 6] * x + R[r + 7] * y + R[r + 8] * z];
  }
  dir(i, l) {
    const { R } = this,
      r = 9 * i;
    return [
      R[r] * l[0] + R[r + 3] * l[1] + R[r + 6] * l[2],
      R[r + 1] * l[0] + R[r + 4] * l[1] + R[r + 7] * l[2],
      R[r + 2] * l[0] + R[r + 5] * l[1] + R[r + 8] * l[2],
    ];
  }
  ldir(i, w) {
    const { R } = this,
      r = 9 * i;
    return [
      R[r] * w[0] + R[r + 1] * w[1] + R[r + 2] * w[2],
      R[r + 3] * w[0] + R[r + 4] * w[1] + R[r + 5] * w[2],
      R[r + 6] * w[0] + R[r + 7] * w[1] + R[r + 8] * w[2],
    ];
  }
  speed(i, w) {
    const { V, p } = this,
      k = 6 * i,
      x = w[0] - p[0],
      y = w[1] - p[1],
      z = w[2] - p[2];
    return [V[k + 3] + V[k + 1] * z - V[k + 2] * y, V[k + 4] + V[k + 2] * x - V[k] * z, V[k + 5] + V[k] * y - V[k + 1] * x];
  }
  split(i) {
    // link i breaks off with all that hangs on it: returns two bodies
    const out = this.kids[i],
      gone = new Set(out),
      stay = [];
    for (let j = 0; j < this.n; j++) if (!gone.has(j)) stay.push(j);
    const make = (list, root) => {
      const at = new Map(list.map((j, k) => [j, k])),
        t = new Tree(
          list.map((j) =>
            j === root ? { ...this.links[j], parent: -1, at: [0, 0, 0], arm: 0 } : { ...this.links[j], parent: at.get(this.parent[j]) }
          )
        );
      list.forEach((j, k) => {
        t.q[k] = k ? this.q[j] : 0;
        t.want[k] = this.want[j];
        t.gain[k] = this.gain[j];
        t.push[k] = this.push[j];
        t.power[k] = this.power[j];
        if (k) t.v[5 + k] = this.v[5 + j];
      });
      return t;
    };
    this.kin();
    this.speeds();
    const a = make(stay, 0);
    a.p.set(this.p);
    a.o.set(this.o);
    for (let k = 0; k < 6; k++) a.v[k] = this.v[k];
    const b = make(out, i),
      s = this.speed(i, this.world(i, [0, 0, 0]));
    b.p.set(this.world(i, [0, 0, 0]));
    b.o.set(quat(this.R, 9 * i));
    b.v.set([this.V[6 * i], this.V[6 * i + 1], this.V[6 * i + 2], ...s]);
    for (const t of [a, b]) {
      t.kin();
      t.speeds();
    }
    return [a, b];
  }
}
export function quat(R, r = 0) {
  // the turn of a matrix given by columns
  const a = R[r],
    b = R[r + 4],
    c = R[r + 8],
    t = a + b + c;
  let x, y, z, w;
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    w = s / 4;
    x = (R[r + 5] - R[r + 7]) / s;
    y = (R[r + 6] - R[r + 2]) / s;
    z = (R[r + 1] - R[r + 3]) / s;
  } else if (a > b && a > c) {
    const s = Math.sqrt(1 + a - b - c) * 2;
    w = (R[r + 5] - R[r + 7]) / s;
    x = s / 4;
    y = (R[r + 3] + R[r + 1]) / s;
    z = (R[r + 6] + R[r + 2]) / s;
  } else if (b > c) {
    const s = Math.sqrt(1 + b - a - c) * 2;
    w = (R[r + 6] - R[r + 2]) / s;
    x = (R[r + 3] + R[r + 1]) / s;
    y = s / 4;
    z = (R[r + 7] + R[r + 5]) / s;
  } else {
    const s = Math.sqrt(1 + c - a - b) * 2;
    w = (R[r + 1] - R[r + 3]) / s;
    x = (R[r + 6] + R[r + 2]) / s;
    y = (R[r + 7] + R[r + 5]) / s;
    z = s / 4;
  }
  return [x, y, z, w];
}
