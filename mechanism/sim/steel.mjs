// The three inner loops of the impact solver, over a million rounds a second. tools/steel.mjs translates this file into WebAssembly
// (sim/steel.wasm.mjs), which does the same sums in the same order, so the bits are the same: tests/steel.test.mjs. After an edit here run that tool.
// Only what the translator knows may stand here: const, let, if, for, continue, return, + - * /, comparisons, ?:, Math.sqrt|min|max and the arrays below.
export const N = 3000,
  M = 9000; // cells and bonds at most
export const LAYOUT = {
  x: ['f', N * 3],
  v: ['f', N * 3],
  w: ['f', N * 3],
  R: ['f', N * 9],
  im: ['f', N],
  mass: ['f', N],
  I: ['f', N * 9],
  J: ['f', N * 9],
  f: ['f', N * 3],
  t: ['f', N * 3],
  low: ['f', N * 3],
  tyre: ['f', N],
  tp: ['f', N * 3],
  tu: ['f', N * 3],
  la: ['f', M * 3],
  lb: ['f', M * 3],
  B: ['f', M * 9],
  k: ['f', M * 6],
  cap: ['f', M * 6],
  d: ['f', M * 6],
  work: ['f', M],
  lim: ['f', M],
  hard: ['f', M],
  gain: ['f', M],
  peak: ['f', M],
  a: ['i', M],
  b: ['i', M],
  top: ['i', N],
  alive: ['i', N],
  on: ['b', M],
  press: ['b', M],
  free: ['b', M],
  round: ['b', N],
};
export const PLACE = {};
let end = 0;
for (const [k, [t, n]] of Object.entries(LAYOUT)) {
  PLACE[k] = { t, n, at: end };
  end += Math.ceil((n * { f: 8, i: 4, b: 1 }[t]) / 8) * 8;
} // where each array starts, in bytes
export const PAGES = Math.ceil(end / 65536);

// Every bond of the metal: how far it is stretched and turned, what it pushes back with, whether it flows or tears. Gives back the work done on bent metal so far.
export function bonds(
  { x, v, w, R, f, t, la, lb, B, k, cap, d, work, lim, hard, gain, peak, a, b, alive, on, press, free, tp, tu },
  m,
  dt,
  bent
) {
  for (let i = 0; i < m; i++) {
    if (!on[i]) continue;
    const A = a[i] * 3,
      C = b[i] * 3,
      Ra = a[i] * 9,
      Rb = b[i] * 9,
      q = i * 3,
      e = i * 9,
      c = i * 6;
    const l0 = la[q],
      l1 = la[q + 1],
      l2 = la[q + 2],
      g0 = lb[q],
      g1 = lb[q + 1],
      g2 = lb[q + 2];
    const R0 = R[Ra],
      R1 = R[Ra + 1],
      R2 = R[Ra + 2],
      R3 = R[Ra + 3],
      R4 = R[Ra + 4],
      R5 = R[Ra + 5],
      R6 = R[Ra + 6],
      R7 = R[Ra + 7],
      R8 = R[Ra + 8];
    const ax = R0 * l0 + R1 * l1 + R2 * l2,
      ay = R3 * l0 + R4 * l1 + R5 * l2,
      az = R6 * l0 + R7 * l1 + R8 * l2;
    const bx = R[Rb] * g0 + R[Rb + 1] * g1 + R[Rb + 2] * g2,
      by = R[Rb + 3] * g0 + R[Rb + 4] * g1 + R[Rb + 5] * g2,
      bz = R[Rb + 6] * g0 + R[Rb + 7] * g1 + R[Rb + 8] * g2;
    const wax = w[A],
      way = w[A + 1],
      waz = w[A + 2],
      wbx = w[C],
      wby = w[C + 1],
      wbz = w[C + 2];
    // the speeds belong to the middle of the last step and the turn to its end: the arms go back half a step, or a drum at 12000 rpm creeps together and gains speed out of nothing
    const o = dt * 0.5,
      pa = way * az - waz * ay,
      qa = waz * ax - wax * az,
      ra = wax * ay - way * ax,
      pb = wby * bz - wbz * by,
      qb = wbz * bx - wbx * bz,
      rb = wbx * by - wby * bx;
    const ux = v[C] + pb - o * (wby * rb - wbz * qb) - v[A] - pa + o * (way * ra - waz * qa),
      uy = v[C + 1] + qb - o * (wbz * pb - wbx * rb) - v[A + 1] - qa + o * (waz * pa - wax * ra),
      uz = v[C + 2] + rb - o * (wbx * qb - wby * pb) - v[A + 2] - ra + o * (wax * qa - way * pa);
    let qx = wbx - wax,
      qy = wby - way,
      qz = wbz - waz;
    if (free[i]) {
      qx = tp[C] - wax;
      qy = tp[C + 1] - way;
      qz = tp[C + 2] - waz;
    } // the spin itself does not load a bearing
    // into the frame of the first cell, then along the joint
    const lx = R0 * ux + R3 * uy + R6 * uz,
      ly = R1 * ux + R4 * uy + R7 * uz,
      lz = R2 * ux + R5 * uy + R8 * uz,
      mx = R0 * qx + R3 * qy + R6 * qz,
      my = R1 * qx + R4 * qy + R7 * qz,
      mz = R2 * qx + R5 * qy + R8 * qz;
    const n0 = B[e],
      n1 = B[e + 1],
      n2 = B[e + 2],
      e0 = B[e + 3],
      e1 = B[e + 4],
      e2 = B[e + 5],
      z0 = B[e + 6],
      z1 = B[e + 7],
      z2 = B[e + 8];
    const o0 = d[c],
      o1 = d[c + 1],
      o2 = d[c + 2],
      o3 = d[c + 3],
      o4 = d[c + 4],
      o5 = d[c + 5];
    let d0 = o0 + dt * (lx * n0 + ly * n1 + lz * n2),
      d1 = o1 + dt * (lx * e0 + ly * e1 + lz * e2),
      d2 = o2 + dt * (lx * z0 + ly * z1 + lz * z2),
      d3 = o3 + dt * (mx * n0 + my * n1 + mz * n2),
      d4 = o4 + dt * (mx * e0 + my * e1 + mz * e2),
      d5 = o5 + dt * (mx * z0 + my * z1 + mz * z2);
    let F0 = k[c] * d0,
      F1 = k[c + 1] * d1,
      F2 = k[c + 2] * d2,
      F3 = k[c + 3] * d3,
      F4 = k[c + 4] * d4,
      F5 = k[c + 5] * d5;
    const h = 1 / (1 + (hard[i] * work[i]) / lim[i]),
      y0 = press[i] && F0 < 0 ? 0 : F0 * cap[c],
      y1 = F1 * cap[c + 1],
      y2 = F2 * cap[c + 2],
      y3 = F3 * cap[c + 3],
      y4 = F4 * cap[c + 4],
      y5 = F5 * cap[c + 5],
      phi = (y0 * y0 + y1 * y1 + y2 * y2 + y3 * y3 + y4 * y4 + y5 * y5) * h * h;
    if (phi > peak[i]) {
      peak[i] = phi;
    }
    if (phi > 1) {
      // it flows: back to the yield surface, the rest is lost as work
      const g = 1 / Math.sqrt(phi),
        j = g * (1 - g);
      let W = (F1 * d1 + F2 * d2 + F3 * d3 + F4 * d4 + F5 * d5) * j;
      d1 *= g;
      d2 *= g;
      d3 *= g;
      d4 *= g;
      d5 *= g;
      F1 *= g;
      F2 *= g;
      F3 *= g;
      F4 *= g;
      F5 *= g;
      if (y0 !== 0) {
        W += F0 * d0 * j;
        d0 *= g;
        F0 *= g;
      }
      work[i] += W;
      gain[i] += W;
      bent += W;
      if (work[i] > lim[i]) {
        on[i] = 0;
        alive[a[i]] -= 1;
        alive[b[i]] -= 1;
        continue;
      }
    }
    // springing back it gives only 0.4 of the push: this metal gives two to four times too far before it yields (see grid.mjs), and frames of bolts and welds swallow vibration
    if (F0 * (d0 - o0) < 0) F0 *= 0.4;
    if (F1 * (d1 - o1) < 0) F1 *= 0.4;
    if (F2 * (d2 - o2) < 0) F2 *= 0.4;
    if (F3 * (d3 - o3) < 0) F3 *= 0.4;
    if (F4 * (d4 - o4) < 0) F4 *= 0.4;
    if (F5 * (d5 - o5) < 0) F5 *= 0.4;
    d[c] = d0;
    d[c + 1] = d1;
    d[c + 2] = d2;
    d[c + 3] = d3;
    d[c + 4] = d4;
    d[c + 5] = d5;
    const p0 = F0 * n0 + F1 * e0 + F2 * z0,
      p1 = F0 * n1 + F1 * e1 + F2 * z1,
      p2 = F0 * n2 + F1 * e2 + F2 * z2,
      s0 = F3 * n0 + F4 * e0 + F5 * z0,
      s1 = F3 * n1 + F4 * e1 + F5 * z1,
      s2 = F3 * n2 + F4 * e2 + F5 * z2;
    const fx = R0 * p0 + R1 * p1 + R2 * p2,
      fy = R3 * p0 + R4 * p1 + R5 * p2,
      fz = R6 * p0 + R7 * p1 + R8 * p2;
    let tx = R0 * s0 + R1 * s1 + R2 * s2,
      ty = R3 * s0 + R4 * s1 + R5 * s2,
      tz = R6 * s0 + R7 * s1 + R8 * s2;
    if (free[i]) {
      const o = tx * tu[C] + ty * tu[C + 1] + tz * tu[C + 2];
      tx -= o * tu[C];
      ty -= o * tu[C + 1];
      tz -= o * tu[C + 2];
    }
    f[A] += fx;
    f[A + 1] += fy;
    f[A + 2] += fz;
    f[C] -= fx;
    f[C + 1] -= fy;
    f[C + 2] -= fz;
    t[A] += ay * fz - az * fy + tx;
    t[A + 1] += az * fx - ax * fz + ty;
    t[A + 2] += ax * fy - ay * fx + tz;
    t[C] -= by * fz - bz * fy + tx;
    t[C + 1] -= bz * fx - bx * fz + ty;
    t[C + 2] -= bx * fy - by * fx + tz;
  }
  return bent;
}

// The lowest corner of a cell may touch the floor: a steel plate on beams, it gives a few millimetres and swallows most of the energy. Gives back how many cells touch it.
export function ground({ x, v, w, R, im, I, f, t, low, tyre, round }, n, dt, down) {
  let feet = 0;
  for (let i = 0; i < n; i++) {
    const q = i * 3,
      r = i * 9;
    if (!(x[q + 2] < 0.6)) continue;
    const l0 = low[q],
      l1 = low[q + 1],
      l2 = low[q + 2],
      ball = round[i],
      X = ball ? l0 : R[r] * l0 + R[r + 1] * l1 + R[r + 2] * l2,
      Y = ball ? l1 : R[r + 3] * l0 + R[r + 4] * l1 + R[r + 5] * l2,
      Z = ball ? l2 : R[r + 6] * l0 + R[r + 7] * l1 + R[r + 8] * l2,
      pen = -(x[q + 2] + Z);
    if (pen > 0) {
      feet += 1;
      const a0 = v[q] + w[q + 1] * Z - w[q + 2] * Y,
        a1 = v[q + 1] + w[q + 2] * X - w[q] * Z,
        a2 = v[q + 2] + w[q] * Y - w[q + 1] * X,
        own = 1 / (im[i] + I[r] * Y * Y - 2 * I[r + 1] * X * Y + I[r + 4] * X * X);
      const F = tyre[i]
          ? Math.max(0, pen * tyre[i] - a2 * Math.sqrt(tyre[i]) * 2.8)
          : Math.max(0, pen * Math.min(4.5e7 / down, 6e9 * own) - a2 * Math.min(7e4 / down, 7.5e4 * own)),
        h = Math.min(
          (0.4 * F) / (Math.sqrt(a0 * a0 + a1 * a1) + 0.05),
          0.4 / dt / (im[i] + (X * X + Y * Y + Z * Z) * (I[r] + I[r + 4] + I[r + 8]))
        ),
        fx = -h * a0,
        fy = -h * a1;
      f[q] += fx;
      f[q + 1] += fy;
      f[q + 2] += F;
      t[q] += Y * F - Z * fy;
      t[q + 1] += Z * fx - X * F;
      t[q + 2] += X * fy - Y * fx;
    }
  }
  return feet;
}

// Forces into speed, speed into place and turn. A spinning rotor (top) has got its new spin already.
export function move({ x, v, w, R, im, I, f, t, top }, n, dt, G) {
  for (let i = 0; i < n; i++) {
    const q = i * 3,
      r = i * 9,
      p = im[i] * dt;
    v[q] += f[q] * p;
    v[q + 1] += f[q + 1] * p;
    v[q + 2] += f[q + 2] * p - G * dt;
    if (top[i] < 0) {
      const T0 = t[q] * dt,
        T1 = t[q + 1] * dt,
        T2 = t[q + 2] * dt;
      w[q] += I[r] * T0 + I[r + 1] * T1 + I[r + 2] * T2;
      w[q + 1] += I[r + 3] * T0 + I[r + 4] * T1 + I[r + 5] * T2;
      w[q + 2] += I[r + 6] * T0 + I[r + 7] * T1 + I[r + 8] * T2;
    }
    const a0 = w[q] * dt,
      a1 = w[q + 1] * dt,
      a2 = w[q + 2] * dt;
    x[q] += v[q] * dt;
    x[q + 1] += v[q + 1] * dt;
    x[q + 2] += v[q + 2] * dt;
    for (let j = 0; j < 3; j++) {
      const X = R[r + j],
        Y = R[r + 3 + j],
        Z = R[r + 6 + j],
        c0 = a1 * Z - a2 * Y,
        c1 = a2 * X - a0 * Z,
        c2 = a0 * Y - a1 * X;
      R[r + j] = X + c0 + 0.5 * (a1 * c2 - a2 * c1);
      R[r + 3 + j] = Y + c1 + 0.5 * (a2 * c0 - a0 * c2);
      R[r + 6 + j] = Z + c2 + 0.5 * (a0 * c1 - a1 * c0);
    }
  }
  return 0;
}
