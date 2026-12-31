// Shapes for touching. A capsule may taper. A shell is a rounded, tapered, arched body; the picture is made from the same formula, so what is seen is what is hit.
export const DIRS = (() => {
  const l = [];
  for (const x of [-1, -0.5, 0, 0.5, 1])
    for (const y of [-1, 0, 1])
      for (const z of [-1, 0, 1])
        if (x || y || z) {
          const s = 1 / Math.sqrt(x * x + y * y + z * z);
          l.push([x * s, y * s, z * s]);
        }
  return l;
})();
export function level(s, x, y, z) {
  // 1 on the surface, less inside; grows evenly outwards
  const X = (x - s.at[0]) / s.a,
    Y = (y - s.at[1]) / (s.b * (1 + s.ky * X)),
    zc = s.at[2] + s.arch * X * X,
    h = z - zc,
    Z = h / ((h > 0 ? s.up : s.down) * (1 + s.kz * X)),
    x2 = X * X,
    y2 = Y * Y,
    z2 = Z * Z;
  return Math.sqrt(s.sq * Math.sqrt(x2 * x2 + y2 * y2 + z2 * z2) + (1 - s.sq) * (x2 + y2 + z2));
}
export function skin(s, d) {
  // the place of the surface in a direction, d a unit vector
  const x2 = d[0] * d[0],
    y2 = d[1] * d[1],
    z2 = d[2] * d[2],
    r = 1 / Math.sqrt(s.sq * Math.sqrt(x2 * x2 + y2 * y2 + z2 * z2) + (1 - s.sq)),
    X = d[0] * r,
    Y = d[1] * r,
    Z = d[2] * r;
  return [s.at[0] + s.a * X, s.at[1] + s.b * (1 + s.ky * X) * Y, s.at[2] + s.arch * X * X + (Z > 0 ? s.up : s.down) * (1 + s.kz * X) * Z];
}
export function away(s, x, y, z, o) {
  // o: distance to the surface (negative inside) and the way out
  const g = level(s, x, y, z),
    e = 1e-4,
    gx = (level(s, x + e, y, z) - g) / e,
    gy = (level(s, x, y + e, z) - g) / e,
    gz = (level(s, x, y, z + e) - g) / e,
    l = Math.sqrt(gx * gx + gy * gy + gz * gz) + 1e-9;
  o[0] = (g - 1) / l;
  o[1] = gx / l;
  o[2] = gy / l;
  o[3] = gz / l;
  return o;
}
export function nearest(A, B, o) {
  // two capsules in the world, [ax ay az bx by bz ra rb]: where along each, distance of the axes, way from B to A
  const ux = A[3] - A[0],
    uy = A[4] - A[1],
    uz = A[5] - A[2],
    vx = B[3] - B[0],
    vy = B[4] - B[1],
    vz = B[5] - B[2],
    wx = A[0] - B[0],
    wy = A[1] - B[1],
    wz = A[2] - B[2],
    uu = ux * ux + uy * uy + uz * uz + 1e-9,
    vv = vx * vx + vy * vy + vz * vz + 1e-9,
    uv = ux * vx + uy * vy + uz * vz,
    uw = ux * wx + uy * wy + uz * wz,
    vw = vx * wx + vy * wy + vz * wz,
    D = uu * vv - uv * uv;
  let p = D > 1e-7 * uu * vv ? (uv * vw - vv * uw) / D : 0.5;
  p = p < 0 ? 0 : p > 1 ? 1 : p;
  let q = (uv * p + vw) / vv;
  if (q < 0) {
    q = 0;
    p = -uw / uu;
  } else if (q > 1) {
    q = 1;
    p = (uv - uw) / uu;
  }
  p = p < 0 ? 0 : p > 1 ? 1 : p;
  const dx = wx + p * ux - q * vx,
    dy = wy + p * uy - q * vy,
    dz = wz + p * uz - q * vz;
  o[0] = p;
  o[1] = q;
  o[2] = Math.sqrt(dx * dx + dy * dy + dz * dz);
  o[3] = dx;
  o[4] = dy;
  o[5] = dz;
  return o;
}
export function volume(s) {
  let v = 0;
  const N = 12;
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++)
      for (let k = 0; k < N; k++) {
        const x = ((i + 0.5) / N) * 2 - 1,
          y = ((j + 0.5) / N) * 2 - 1,
          z = ((k + 0.5) / N) * 2 - 1,
          x2 = x * x,
          y2 = y * y,
          z2 = z * z;
        if (s.sq * Math.sqrt(x2 * x2 + y2 * y2 + z2 * z2) + (1 - s.sq) * (x2 + y2 + z2) < 1) v += (1 + s.ky * x) * (1 + s.kz * x);
      }
  return (v / (N * N * N)) * 4 * s.a * s.b * (s.up + s.down);
}
