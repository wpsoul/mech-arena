// Maths that gives the same bits on every computer: only + - * / and sqrt are used.
// Math.sin, Math.cos, Math.atan2, Math.hypot, Math.pow (also written **) and Math.cbrt may differ between browsers, so the arena never calls them. tests/same.mjs checks it.
export const PI = 3.141592653589793;
const P2H = 1.5707963267948966,
  P2L = 6.123233995736766e-17;

function ksin(x) {
  const z = x * x;
  return (
    x +
    x *
      z *
      (-0.16666666666666632 +
        z *
          (0.00833333333332249 +
            z * (-0.0001984126982985795 + z * (0.0000027557313707070068 + z * (-2.5050760253406863e-8 + z * 1.58969099521155e-10)))))
  );
}
function kcos(x) {
  const z = x * x;
  return (
    1 -
    0.5 * z +
    z *
      z *
      (0.0416666666666666 +
        z *
          (-0.001388888888887411 +
            z * (0.00002480158728947673 + z * (-2.7557314351390663e-7 + z * (2.087572321298175e-9 - z * 1.1359647557788195e-11)))))
  );
}
export function sin(x) {
  const n = Math.round(x / P2H),
    r = x - n * P2H - n * P2L,
    q = ((n % 4) + 4) % 4;
  return q === 0 ? ksin(r) : q === 1 ? kcos(r) : q === 2 ? -ksin(r) : -kcos(r);
}
export function cos(x) {
  const n = Math.round(x / P2H),
    r = x - n * P2H - n * P2L,
    q = ((n % 4) + 4) % 4;
  return q === 0 ? kcos(r) : q === 1 ? -ksin(r) : q === 2 ? -kcos(r) : ksin(r);
}
function katan(x) {
  // |x| <= 1
  let a = 0;
  if (x > 0.4142135623730951) {
    a = 0.7853981633974483;
    x = (x - 1) / (x + 1);
  }
  const z = x * x;
  let s = 0;
  for (let k = 25; k >= 1; k -= 2) s = z * ((k % 4 === 1 ? 1 : -1) / k + s);
  return a + (z === 0 ? x : (x * s) / z);
}
export function atan2(y, x) {
  if (x === 0 && y === 0) return 0;
  const ay = Math.abs(y),
    ax = Math.abs(x);
  let a = ay <= ax ? katan(ay / ax) : P2H - katan(ax / ay);
  if (x < 0) a = PI - a;
  return y < 0 ? -a : a;
}
export const acos = (c) => {
  c = c < -1 ? -1 : c > 1 ? 1 : c;
  return atan2(Math.sqrt(1 - c * c), c);
};
export function cbrt(x) {
  if (x === 0) return 0;
  const s = x < 0 ? -1 : 1;
  x = Math.abs(x);
  let y = x > 1 ? x : 1;
  while (y * y * y > x * 8) y *= 0.5;
  for (let i = 0; i < 12; i++) y = (2 * y + x / (y * y)) / 3;
  return s * y;
}
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// Vectors are arrays [x, y, z], quaternions [x, y, z, w].
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const mad = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.sqrt(dot(a, a));
export const norm = (a) => {
  const l = len(a);
  return l > 1e-12 ? mul(a, 1 / l) : [0, 0, 0];
};
export const dist = (a, b) => len(sub(a, b));

export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qconj = (q) => [-q[0], -q[1], -q[2], q[3]];
export const qaxis = (ax, ang) => {
  const s = sin(ang / 2);
  return [ax[0] * s, ax[1] * s, ax[2] * s, cos(ang / 2)];
};
export const qrot = (q, v) => {
  const u = [q[0], q[1], q[2]],
    t = mul(cross(u, v), 2);
  return add(add(v, mul(t, q[3])), cross(u, t));
};
export const qinv = (q, v) => qrot(qconj(q), v);
export const qnorm = (q) => {
  const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};
export const qmat = (q) => {
  const x = qrot(q, [1, 0, 0]),
    y = qrot(q, [0, 1, 0]),
    z = qrot(q, [0, 0, 1]);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
};
export function matq(m) {
  // row-major rotation matrix to quaternion
  const [a, b, c, d, e, f, g, h, i] = m,
    t = a + e + i;
  let q;
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    q = [(h - f) / s, (c - g) / s, (d - b) / s, s / 4];
  } else if (a > e && a > i) {
    const s = Math.sqrt(1 + a - e - i) * 2;
    q = [s / 4, (b + d) / s, (c + g) / s, (h - f) / s];
  } else if (e > i) {
    const s = Math.sqrt(1 + e - a - i) * 2;
    q = [(b + d) / s, s / 4, (f + h) / s, (c - g) / s];
  } else {
    const s = Math.sqrt(1 + i - a - e) * 2;
    q = [(c + g) / s, (f + h) / s, s / 4, (d - b) / s];
  }
  return qnorm(q);
}
export const mv = (m, v) => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
export const mm = (a, b) => {
  const r = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]);
  return r;
};
export const mt = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
export function minv(m) {
  const [a, b, c, d, e, f, g, h, i] = m,
    A = e * i - f * h,
    B = c * h - b * i,
    C = b * f - c * e,
    D = a * A + d * B + g * C,
    k = 1 / D;
  return [
    A * k,
    B * k,
    C * k,
    (f * g - d * i) * k,
    (a * i - c * g) * k,
    (c * d - a * f) * k,
    (d * h - e * g) * k,
    (b * g - a * h) * k,
    (a * e - b * d) * k,
  ];
}
// Principal axes of a symmetric 3x3 matrix (Jacobi). Returns { values, q }: q turns the principal frame into the given one.
export function principal(m) {
  let A = m.slice(),
    V = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (let it = 0; it < 24; it++) {
    let p = 0,
      q = 1,
      big = Math.abs(A[1]);
    if (Math.abs(A[2]) > big) {
      p = 0;
      q = 2;
      big = Math.abs(A[2]);
    }
    if (Math.abs(A[5]) > big) {
      p = 1;
      q = 2;
      big = Math.abs(A[5]);
    }
    if (big < 1e-14 * (Math.abs(A[0]) + Math.abs(A[4]) + Math.abs(A[8]))) break;
    const th = (A[q * 4] - A[p * 4]) / (2 * A[p * 3 + q]);
    const t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1)),
      c = 1 / Math.sqrt(t * t + 1),
      s = t * c;
    const R = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    R[p * 4] = c;
    R[q * 4] = c;
    R[p * 3 + q] = s;
    R[q * 3 + p] = -s;
    A = mm(mm(mt(R), A), R);
    V = mm(V, R);
  }
  const det = V[0] * (V[4] * V[8] - V[5] * V[7]) - V[1] * (V[3] * V[8] - V[5] * V[6]) + V[2] * (V[3] * V[7] - V[4] * V[6]);
  if (det < 0) {
    V[2] = -V[2];
    V[5] = -V[5];
    V[8] = -V[8];
  }
  return { values: [A[0], A[4], A[8]], q: matq(V) };
}
// Small seeded generator (mulberry32).
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const hyp = (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z);
