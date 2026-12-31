// The outside of a robot: a 3D model that is cut at the joints and hung on the links of the design.
import { readGlb, writeGlb } from './glb.mjs';
import { away } from './shape.mjs';
export const MODEL = {
  full: { triangles: 40000, picture: 1024, mb: 10 },
  lite: { triangles: 15000, picture: 512, mb: 4 },
  materials: 4,
  reach: 0.3,
}; // picture: the side of a square picture; twice that when the whole robot has only one material
export function poseOf(file) {
  // how the joints stand in the raw model, in radians; written for the left side, the right one is its mirror image
  const o = {};
  for (const [k, v] of Object.entries(file.skin?.pose ?? {})) {
    const w = (v * Math.PI) / 180;
    o[k] = w;
    const m = /^l(\d\.\w+|\..+)$/.exec(k);
    if (m && file.skin.pose[`r${m[1]}`] === undefined) o[`r${m[1]}`] = /coxa$/.test(k) ? -w : w;
  }
  return o;
}
// // reach: how far the model may stand away from the shapes that the fight is reckoned with, m
export function posed(body, pose = {}) {
  // where every link is when the joints stand as in the model: [R (9, by rows), t]
  const F = [];
  for (const l of body.links) {
    if (l.parent < 0) {
      F.push({ R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] });
      continue;
    }
    const p = F[l.parent],
      w = pose[l.name] ?? 0,
      [x, y, z] = l.axis,
      c = Math.cos(w),
      s = Math.sin(w),
      k = 1 - c,
      r = [
        c + x * x * k,
        x * y * k - z * s,
        x * z * k + y * s,
        y * x * k + z * s,
        c + y * y * k,
        y * z * k - x * s,
        z * x * k - y * s,
        z * y * k + x * s,
        c + z * z * k,
      ],
      R = new Array(9).fill(0),
      t = p.t.slice();
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) {
        t[i] += p.R[i * 3 + j] * l.at[j];
        for (let q = 0; q < 3; q++) R[i * 3 + j] += p.R[i * 3 + q] * r[q * 3 + j];
      }
    F.push({ R, t });
  }
  return F;
}
export function skeleton(file) {
  // a short name for the places of all joints and the way the model stands on them: a model that was cut for other places does not fit any more
  const leg = (g) => [g.at, g.kind === 'under' ? 'under' : g.yaw, g.coxa, g.thigh ?? 0, g.femur, g.tibia],
    limb = (L) => [L.name, L.at, L.on ?? 'body', !!L.pair, L.pieces.map((P) => [P.name, P.axis, P.dir ?? 0, P.len ?? 0, P.end ?? 0])],
    k = file.skin ?? {},
    s = JSON.stringify([
      (file.legs ?? []).map(leg),
      (file.limbs ?? []).map(limb),
      k.scale ?? 1,
      k.turn ?? 0,
      k.move ?? 0,
      Object.entries(k.pose ?? {}).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    ]);
  let a = 2166136261,
    b = 5381;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619) >>> 0;
    b = (Math.imul(b, 33) + c) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}
const inv = (F, p, o) => {
  const x = p[0] - F.t[0],
    y = p[1] - F.t[1],
    z = p[2] - F.t[2],
    R = F.R;
  o[0] = R[0] * x + R[3] * y + R[6] * z;
  o[1] = R[1] * x + R[4] * y + R[7] * z;
  o[2] = R[2] * x + R[5] * y + R[8] * z;
  return o;
};
export function off(link, p, o = [0, 0, 0, 0]) {
  // how far a point in the axes of the link is from its shapes
  let best = 1e9;
  for (const s of link.shapes) {
    let d;
    if (s.k === 'shell') d = away(s, p[0], p[1], p[2], o)[0];
    else {
      const ux = s.b[0] - s.a[0],
        uy = s.b[1] - s.a[1],
        uz = s.b[2] - s.a[2],
        x = p[0] - s.a[0],
        y = p[1] - s.a[1],
        z = p[2] - s.a[2];
      let t = (x * ux + y * uy + z * uz) / (ux * ux + uy * uy + uz * uz + 1e-9);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      d = Math.hypot(x - t * ux, y - t * uy, z - t * uz) - (s.r0 + (s.r1 - s.r0) * t);
    }
    if (d < best) best = d;
  }
  return best;
}
export function place(glb, m = {}) {
  // the source model in the axes and metres of the robot
  const a = ((m.turn ?? 0) * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    k = m.scale ?? 1,
    [X, Y, Z] = m.move ?? [0, 0, 0];
  for (const p of glb.prims)
    for (let i = 0; i < p.P.length; i += 3) {
      const x = p.P[i] * k,
        y = p.P[i + 1] * k;
      p.P[i] = c * x - s * y + X;
      p.P[i + 1] = s * x + c * y + Y;
      p.P[i + 2] = p.P[i + 2] * k + Z;
      const u = p.N[i],
        v = p.N[i + 1];
      p.N[i] = c * u - s * v;
      p.N[i + 1] = s * u + c * v;
    }
  return glb;
}
function crumbs(P, I, who) {
  // a small piece that a cut leaves hanging alone goes to the neighbour it grows on
  for (let round = 0; round < 3; round++) {
    const T = who.length,
      { id } = rims(P, []),
      E = new Map(),
      up = Int32Array.from({ length: T }, (_, i) => i),
      root = (i) => {
        while (up[i] !== i) i = up[i] = up[up[i]];
        return i;
      },
      size = new Float64Array(T),
      seams = [];
    for (let t = 0; t < T; t++)
      for (let k = 0; k < 3; k++) {
        const a = id[I[3 * t + k]],
          b = id[I[3 * t + ((k + 1) % 3)]];
        if (a === b) continue;
        const q = a < b ? a * 4194304 + b : b * 4194304 + a,
          o = E.get(q);
        if (o === undefined) E.set(q, t);
        else if (who[o] === who[t]) up[root(o)] = root(t);
        else seams.push([o, t, Math.hypot(...[0, 1, 2].map((i) => P[3 * I[3 * t + k] + i] - P[3 * I[3 * t + ((k + 1) % 3)] + i]))]);
      }
    for (let t = 0; t < T; t++) {
      const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((i) => P[3 * I[3 * t + k] + i])),
        x = b.map((v, i) => v - a[i]),
        y = c.map((v, i) => v - a[i]);
      size[root(t)] += Math.hypot(x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]) / 2;
    }
    const main = new Map();
    for (let t = 0; t < T; t++) if (root(t) === t && size[t] > (main.get(who[t]) ?? 0)) main.set(who[t], size[t]);
    const next = new Map();
    for (const [o, t, l] of seams)
      for (const [x, y] of [
        [root(o), root(t)],
        [root(t), root(o)],
      ])
        if (size[x] < 0.06 * main.get(who[x]) && size[y] > size[x]) {
          const m = next.get(x) ?? next.set(x, new Map()).get(x);
          m.set(who[y], (m.get(who[y]) ?? 0) + l);
        }
    if (!next.size) return;
    const to = new Map([...next].map(([x, m]) => [x, [...m].sort((a, b) => b[1] - a[1])[0][0]])),
      roots = Array.from({ length: T }, (_, t) => root(t));
    for (let t = 0; t < T; t++) {
      const w = to.get(roots[t]);
      if (w !== undefined) who[t] = w;
    }
  }
}
function slice(p, nearest, dist) {
  // cuts the triangles themselves where two links are equally near, so that a cut is a clean line and not a row of teeth
  const n = p.P.length / 3,
    P = Array.from(p.P),
    N = Array.from(p.N),
    U = Array.from(p.U),
    I = [],
    who = [],
    own = new Int16Array(n),
    made = new Map(),
    at = (v) => [P[3 * v], P[3 * v + 1], P[3 * v + 2]];
  let far = 0;
  for (let v = 0; v < n; v++) {
    const [w, d] = nearest(at(v));
    own[v] = w;
    if (d > MODEL.reach) far++;
  }
  const { id, open } = rims(p.P, p.I),
    edge = new Set(open.map(([a, b]) => `${Math.min(id[a], id[b])},${Math.max(id[a], id[b])}`)),
    torn = new Set(open.flat().map((v) => id[v])),
    rim = Array.from({ length: n }, (_, v) => (torn.has(id[v]) ? 1 : 0)),
    rimmed = (a, b) => (a < n && b < n ? edge.has(`${Math.min(id[a], id[b])},${Math.max(id[a], id[b])}`) : rim[a] && rim[b]);
  const between = (a, b, t, A, B) => {
    if (a > b) {
      [a, b] = [b, a];
      t = 1 - t;
    }
    const key = `${a},${b},${Math.min(A, B)},${Math.max(A, B)}`;
    let v = made.get(key);
    if (v !== undefined) return v;
    v = P.length / 3;
    made.set(key, v);
    rim[v] = rimmed(a, b) ? 1 : 0;
    for (const [L, k] of [
      [P, 3],
      [N, 3],
      [U, 2],
    ])
      for (let i = 0; i < k; i++) L.push(L[k * a + i] * (1 - t) + L[k * b + i] * t);
    const l = Math.hypot(N[3 * v], N[3 * v + 1], N[3 * v + 2]) || 1;
    for (let i = 0; i < 3; i++) N[3 * v + i] /= l;
    return v;
  };
  const part = (t, A, B) => {
    const f = t.map((v) => {
      const m = at(v),
        d = dist(m, A) - dist(m, B);
      return Math.abs(d) < 2e-4 ? 0 : d;
    });
    if (!f.some((x) => x < 0) || !f.some((x) => x > 0)) return [t];
    const less = [],
      more = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      if (f[i] <= 0) less.push(t[i]);
      if (f[i] >= 0) more.push(t[i]);
      if (f[i] * f[j] < 0) {
        const v = between(t[i], t[j], f[i] / (f[i] - f[j]), A, B);
        less.push(v);
        more.push(v);
      }
    }
    return [less, more].flatMap((L) =>
      L.length === 4
        ? [
            [L[0], L[1], L[2]],
            [L[0], L[2], L[3]],
          ]
        : L.length === 3
          ? [L]
          : []
    );
  };
  for (let k = 0; k < p.I.length; k += 3) {
    const t = [p.I[k], p.I[k + 1], p.I[k + 2]],
      L = [...new Set(t.map((v) => own[v]))];
    if (L.length === 1) {
      I.push(...t);
      who.push(L[0]);
      continue;
    }
    let list = [t];
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) list = list.flatMap((x) => part(x, L[i], L[j]));
    for (const x of list) {
      const [a, b, c] = x.map(at),
        m = [0, 1, 2].map((i) => (a[i] + b[i] + c[i]) / 3);
      let w = L[0],
        best = 1e9;
      for (const l of L) {
        const d = dist(m, l);
        if (d < best) {
          best = d;
          w = l;
        }
      }
      I.push(...x);
      who.push(w);
    }
  }
  crumbs(P, I, who);
  return {
    P: Float32Array.from(P),
    N: Float32Array.from(N),
    U: Float32Array.from(U),
    I: Uint32Array.from(I),
    who: Int16Array.from(who),
    rim,
    of: n,
    far,
  };
}
function rims(P, I) {
  // the open edges of a surface: [[a, b]], and one number for all corners at the same place
  const name = new Map(),
    id = new Int32Array(P.length / 3);
  for (let v = 0; v < id.length; v++) {
    const k = `${Math.round(P[3 * v] * 2e4)},${Math.round(P[3 * v + 1] * 2e4)},${Math.round(P[3 * v + 2] * 2e4)}`;
    if (!name.has(k)) name.set(k, name.size);
    id[v] = name.get(k);
  }
  const E = new Map();
  for (let t = 0; t < I.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = I[t + k],
        b = I[t + ((k + 1) % 3)],
        x = id[a],
        y = id[b];
      if (x === y) continue;
      const back = `${y},${x}`;
      if (E.has(back)) {
        const L = E.get(back);
        L.pop();
        if (!L.length) E.delete(back);
      } else {
        const q = `${x},${y}`;
        (E.get(q) ?? E.set(q, []).get(q)).push([a, b]);
      }
    }
  return { id, open: [...E.values()].flat() };
}
function close(p, rim) {
  // a part that was cut open gets a lid on every cut; rim: the corners at edges that were open in the model itself, those stay open
  const { id, open } = rims(p.P, p.I);
  const from = new Map();
  for (const [a, b] of open) if (!(rim[a] && rim[b])) (from.get(id[a]) ?? from.set(id[a], []).get(id[a])).push([a, b]);
  const P = Array.from(p.P),
    N = Array.from(p.N),
    U = Array.from(p.U),
    I = Array.from(p.I);
  for (const [k0, list] of from)
    while (list.length) {
      const loop = [];
      let e = list.pop(),
        long = 0;
      while (e) {
        loop.push(e[0]);
        long += Math.hypot(...[0, 1, 2].map((i) => p.P[3 * e[0] + i] - p.P[3 * e[1] + i]));
        if (id[e[1]] === k0) break;
        e = from.get(id[e[1]])?.pop();
      }
      if (!e || loop.length < 3 || long < 0.02) continue;
      const c = [0, 1, 2].map((i) => loop.reduce((a, v) => a + p.P[3 * v + i], 0) / loop.length),
        n = [0, 0, 0];
      loop.forEach((a, i) => {
        const b = loop[(i + 1) % loop.length],
          x = [0, 1, 2].map((q) => p.P[3 * b + q] - c[q]),
          y = [0, 1, 2].map((q) => p.P[3 * a + q] - c[q]);
        n[0] += x[1] * y[2] - x[2] * y[1];
        n[1] += x[2] * y[0] - x[0] * y[2];
        n[2] += x[0] * y[1] - x[1] * y[0];
      });
      const l = Math.hypot(...n) || 1,
        first = P.length / 3,
        near = loop.reduce((a, v) =>
          Math.hypot(p.P[3 * v], p.P[3 * v + 1], p.P[3 * v + 2]) < Math.hypot(p.P[3 * a], p.P[3 * a + 1], p.P[3 * a + 2]) ? v : a
        ); // one colour for the lid: that of the edge nearest to the joint
      for (const v of [...loop, -1]) {
        P.push(...(v < 0 ? c : [p.P[3 * v], p.P[3 * v + 1], p.P[3 * v + 2]]));
        N.push(n[0] / l, n[1] / l, n[2] / l);
        U.push(p.U[2 * near], p.U[2 * near + 1]);
      }
      loop.forEach((_, i) => I.push(first + ((i + 1) % loop.length), first + i, first + loop.length));
    }
  return { ...p, P: Float32Array.from(P), N: Float32Array.from(N), U: Float32Array.from(U), I: Uint32Array.from(I) };
}
export function cut(glb, body, pose = {}) {
  // [{ name, P, N, U, I, mat, link }] in the axes of the links, joints at zero
  const F = posed(body, pose),
    links = body.links,
    byName = new Map(links.map((l, i) => [l.name, i])),
    out = [],
    q = [0, 0, 0],
    o = [0, 0, 0, 0],
    far = [],
    stray = { n: 0, of: 0 };
  const box = links.map((l) => {
    let r = 0;
    for (const s of l.shapes)
      r = Math.max(
        r,
        ...(s.k === 'shell'
          ? [Math.hypot(...s.at) + Math.max(s.a, s.b, s.up, s.down)]
          : [Math.hypot(...s.a) + s.r0, Math.hypot(...s.b) + s.r1])
      );
    return r;
  });
  for (const p of glb.prims) {
    const own = p.names
      .map((n) => byName.get(n) ?? byName.get(n.replace(/_/g, '.')) ?? byName.get(n.replace(/[.\s]\d+$/, '')))
      .find((x) => x !== undefined);
    let who, rim;
    if (own !== undefined) who = new Int16Array(p.I.length / 3).fill(own);
    else {
      const nearest = (m) => {
          let best = 1e9,
            w = 0;
          for (let i = 0; i < links.length; i++) {
            const d0 = Math.hypot(m[0] - F[i].t[0], m[1] - F[i].t[1], m[2] - F[i].t[2]) - box[i];
            if (d0 > best) continue;
            const d = off(links[i], inv(F[i], m, q), o);
            if (d < best) {
              best = d;
              w = i;
            }
          }
          return [w, best];
        },
        r = slice(p, nearest, (m, i) => off(links[i], inv(F[i], m, q), o));
      p.P = r.P;
      p.N = r.N;
      p.U = r.U;
      p.I = r.I;
      who = r.who;
      rim = r.rim;
      stray.of += r.of;
      stray.n += r.far;
    }
    const T = p.I.length / 3;
    const sets = new Map();
    for (let t = 0; t < T; t++) (sets.get(who[t]) ?? sets.set(who[t], []).get(who[t])).push(t);
    for (const [i, ts] of sets) {
      const map = new Map(),
        P = [],
        N = [],
        U = [],
        I = [],
        R = F[i].R;
      for (const t of ts)
        for (let k = 0; k < 3; k++) {
          const v = p.I[3 * t + k];
          let j = map.get(v);
          if (j === undefined) {
            j = map.size;
            map.set(v, j);
            const w = glb.ready ? [p.P[3 * v], p.P[3 * v + 1], p.P[3 * v + 2]] : inv(F[i], [p.P[3 * v], p.P[3 * v + 1], p.P[3 * v + 2]], q),
              x = p.N[3 * v],
              y = p.N[3 * v + 1],
              z = p.N[3 * v + 2];
            P.push(w[0], w[1], w[2]);
            if (glb.ready) N.push(x, y, z);
            else N.push(R[0] * x + R[3] * y + R[6] * z, R[1] * x + R[4] * y + R[7] * z, R[2] * x + R[5] * y + R[8] * z);
            U.push(p.U[2 * v], p.U[2 * v + 1]);
          }
          I.push(j);
        }
      const part = {
        name: links[i].name,
        link: i,
        mat: p.mat,
        P: Float32Array.from(P),
        N: Float32Array.from(N),
        U: Float32Array.from(U),
        I: Uint32Array.from(I),
      };
      out.push(
        rim
          ? close(
              part,
              [...map.keys()].map((v) => rim[v])
            )
          : part
      );
    }
  }
  return { parts: join(out), stray: stray.of ? stray.n / stray.of : 0 };
}
export function join(list) {
  const g = new Map();
  for (const p of list) (g.get(`${p.name}|${p.mat}`) ?? g.set(`${p.name}|${p.mat}`, []).get(`${p.name}|${p.mat}`)).push(p);
  return [...g.values()].map((L) => {
    if (L.length === 1) return L[0];
    const n = L.reduce((a, p) => a + p.P.length / 3, 0),
      P = new Float32Array(n * 3),
      N = new Float32Array(n * 3),
      U = new Float32Array(n * 2),
      I = new Uint32Array(L.reduce((a, p) => a + p.I.length, 0));
    let v = 0,
      k = 0;
    for (const p of L) {
      P.set(p.P, v * 3);
      N.set(p.N, v * 3);
      U.set(p.U, v * 2);
      for (const i of p.I) I[k++] = i + v;
      v += p.P.length / 3;
    }
    return { ...L[0], P, N, U, I };
  });
}
export function lighter(parts, triangles, S) {
  // S: MeshoptSimplifier
  const all = parts.reduce((a, p) => a + p.I.length / 3, 0);
  if (all <= triangles) return parts;
  let left = triangles;
  const order = [...parts].sort((a, b) => a.I.length - b.I.length),
    got = new Map();
  let rest = all;
  for (const p of order) {
    const n = p.P.length / 3,
      want = Math.max(24, Math.floor((left * (p.I.length / 3)) / rest)),
      att = new Float32Array(n * 5);
    for (let i = 0; i < n; i++) {
      att.set(p.N.subarray(3 * i, 3 * i + 3), 5 * i);
      att.set(p.U.subarray(2 * i, 2 * i + 2), 5 * i + 3);
    }
    let I = S.simplifyWithAttributes(p.I, p.P, 3, att, 5, [0.01, 0.01, 0.01, 0.01, 0.01], null, want * 3, 0.05, ['ErrorAbsolute'])[0];
    if (I.length > want * 3.3)
      I = S.simplifyWithAttributes(p.I, p.P, 3, att, 5, [0.01, 0.01, 0.01, 0.01, 0.01], null, want * 3, 0.05, [
        'ErrorAbsolute',
        'Permissive',
      ])[0];
    const map = new Map(),
      P = [],
      N = [],
      U = [],
      J = [];
    for (const i of I) {
      let j = map.get(i);
      if (j === undefined) {
        j = map.size;
        map.set(i, j);
        P.push(...p.P.subarray(3 * i, 3 * i + 3));
        N.push(...p.N.subarray(3 * i, 3 * i + 3));
        U.push(...p.U.subarray(2 * i, 2 * i + 2));
      }
      J.push(j);
    }
    rest -= p.I.length / 3;
    left -= J.length / 3;
    got.set(p, { ...p, P: Float32Array.from(P), N: Float32Array.from(N), U: Float32Array.from(U), I: Uint32Array.from(J) });
  }
  return parts.map((p) => got.get(p)).filter((p) => p.I.length);
}
export function count(glb) {
  return glb.prims.reduce((a, p) => a + p.I.length / 3, 0);
}
export function checkModel(bytes, body, kind) {
  // what is wrong with a finished model, in words; an empty list: it may enter
  const L = MODEL[kind],
    e = [],
    what = kind === 'full' ? 'model.glb' : 'model-lite.glb';
  if (bytes.byteLength > L.mb * 1048576) e.push(`${what}: ${(bytes.byteLength / 1048576).toFixed(1)} MB, ${L.mb} MB is the limit.`);
  let g;
  try {
    g = readGlb(bytes);
  } catch (x) {
    return [`${what}: ${x.message}`];
  }
  if (!g.ready) return [`${what} is not cut at the joints yet. Run: node animality.mjs model <folder>`];
  const t = count(g),
    names = new Set(body.links.map((l) => l.name));
  if (t > L.triangles) e.push(`${what}: ${t.toLocaleString('en-US')} triangles, ${L.triangles.toLocaleString('en-US')} is the limit.`);
  if (g.mats.length > MODEL.materials) e.push(`${what}: ${g.mats.length} materials, ${MODEL.materials} is the limit.`);
  for (const p of g.prims)
    if (!p.names.some((n) => names.has(n))) e.push(`${what}: the part "${p.names[0] ?? ''}" is not a part of the robot.`);
  const side = L.picture * (g.mats.length === 1 ? 2 : 1);
  for (const im of g.images) {
    const s = im && sizeOf(im.bytes);
    if (!s) e.push(`${what}: a picture that is neither JPEG, PNG nor WebP.`);
    else if (Math.max(...s) > side)
      e.push(
        `${what}: a picture of ${s.join(' x ')}, ${side} x ${side} is the limit${g.mats.length > 1 ? ' with several materials' : ''}.`
      );
  }
  let bare = 0;
  const worst = { d: 0, name: '' },
    o = [0, 0, 0, 0];
  for (const p of g.prims) {
    const l = body.links.find((x) => p.names.includes(x.name));
    if (!l) continue;
    for (let i = 0; i < p.P.length; i += 9) {
      const d = off(l, [p.P[i], p.P[i + 1], p.P[i + 2]], o);
      if (d > worst.d) {
        worst.d = d;
        worst.name = l.name;
      }
    }
  }
  if (worst.d > 1e6)
    e.push(
      `${what}: ${worst.name} has nothing that can be hit, no tube, shell or tool, so the model must leave it bare: hang its geometry on the next part, or give it a shell.`
    );
  else if (worst.d > MODEL.reach)
    e.push(
      `${what}: ${worst.name} stands ${(worst.d * 100).toFixed(0)} cm away from the shape that is hit in the fight; ${MODEL.reach * 100} cm is the limit.`
    );
  for (const l of body.links) if (!g.prims.some((p) => p.names.includes(l.name)) && !['coxa'].includes(l.kind)) bare++;
  if (bare > body.links.length * 0.34) e.push(`${what}: ${bare} of ${body.links.length} parts of the robot have no shape.`);
  return e;
}
export function sizeOf(b) {
  if (b[0] === 0x89 && b[1] === 0x50)
    return [(b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19], (b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]];
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [(b[i + 7] << 8) | b[i + 8], (b[i + 5] << 8) | b[i + 6]];
      if (m === 0xff || (m >= 0xd0 && m <= 0xd9)) {
        i += m === 0xff ? 1 : 2;
        continue;
      }
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
    return null;
  }
  if (b[0] === 0x52 && b[8] === 0x57 && b[9] === 0x45) {
    const t = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (t === 'VP8X') return [1 + (b[24] | (b[25] << 8) | (b[26] << 16)), 1 + (b[27] | (b[28] << 8) | (b[29] << 16))];
    if (t === 'VP8 ') return [(b[26] | (b[27] << 8)) & 0x3fff, (b[28] | (b[29] << 8)) & 0x3fff];
    if (t === 'VP8L') {
      const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return [(v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1];
    }
  }
  return null;
}
export { readGlb, writeGlb };
// One file for a whole robot: MECH, the length of the list, the list { name: [from, length] }, the files
export function pack(files) {
  const list = {},
    blobs = [];
  let o = 0;
  for (const [k, b] of Object.entries(files)) {
    list[k] = [o, b.byteLength];
    blobs.push(b);
    o += b.byteLength;
  }
  const h = new TextEncoder().encode(JSON.stringify(list)),
    out = new Uint8Array(8 + h.length + o);
  out.set([77, 69, 67, 72]);
  new DataView(out.buffer).setUint32(4, h.length, true);
  out.set(h, 8);
  let p = 8 + h.length;
  for (const b of blobs) {
    out.set(b, p);
    p += b.byteLength;
  }
  return out;
}
export function unpack(b) {
  if (b.byteLength < 10 || b[0] !== 77 || b[1] !== 69 || b[2] !== 67 || b[3] !== 72) return null;
  const h = new DataView(b.buffer, b.byteOffset).getUint32(4, true);
  if (h > 4096) return null;
  let list;
  try {
    list = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + h)));
  } catch {
    return null;
  }
  const out = {};
  for (const [k, v] of Object.entries(list)) {
    if (!/^(robot\.json|program\.js|model(-lite)?\.glb)$/.test(k) || !Array.isArray(v)) return null;
    const [o, l] = v;
    if (!(Number.isInteger(o) && Number.isInteger(l) && o >= 0 && l >= 0 && 8 + h + o + l <= b.byteLength)) return null;
    out[k] = b.slice(8 + h + o, 8 + h + o + l);
  }
  return out;
}

function underOf(p, coxa) {
  // a leg under the body: the hip rolls aside, thigh and shin swing ahead and back
  const D = 180 / Math.PI,
    [h, k, f] = [p.hip, p.knee, p.foot],
    r = Math.atan2(f[1] - h[1], h[2] - f[2]),
    u = [Math.sin(r), -Math.cos(r)],
    part = (a, b) => {
      const x = b[0] - a[0],
        d = (b[1] - a[1]) * u[0] + (b[2] - a[2]) * u[1];
      return [Math.hypot(x, d), Math.atan2(x, d)];
    },
    [femur, a] = part(h, k),
    [tibia, b] = part(k, f),
    at = [h[0], h[1] - coxa * Math.cos(r), h[2] - coxa * Math.sin(r)],
    r3 = (x) => +x.toFixed(3);
  return {
    leg: { kind: 'under', knee: b - a > 0 ? 'back' : 'ahead', at: at.map(r3), coxa, femur: r3(femur), tibia: r3(tibia) },
    pose: { coxa: +(r * D).toFixed(1), femur: +(a * D).toFixed(1), tibia: +((b - a) * D).toFixed(1) },
    aside: r3(Math.abs((k[1] - h[1]) * Math.cos(r) + (k[2] - h[2]) * Math.sin(r))),
  };
}
export function legOf(p, coxa = 0.03) {
  if (p.kind === 'under') return underOf(p, coxa); // p: { hip, thigh?, knee, foot }, places on the model in metres (left leg) -> the numbers of the leg and the pose it stands in
  const sub = (a, b) => a.map((x, i) => x - b[i]),
    h = p.hip,
    f = p.foot,
    yaw = Math.atan2(f[1] - h[1], f[0] - h[0]),
    d = [Math.cos(yaw), Math.sin(yaw)],
    P = [h, ...(p.thigh ? [p.thigh] : []), p.knee, f],
    start = [h[0] - d[0] * coxa, h[1] - d[1] * coxa, h[2]],
    names = p.thigh ? ['thigh', 'femur', 'tibia'] : ['femur', 'tibia'],
    len = {},
    pose = {};
  let before = 0;
  names.forEach((n, i) => {
    const v = sub(P[i + 1], P[i]),
      r = v[0] * d[0] + v[1] * d[1],
      up = Math.atan2(v[2], r);
    len[n] = +Math.hypot(r, v[2]).toFixed(3);
    let w = up - before;
    while (w > Math.PI) w -= 2 * Math.PI;
    while (w < -Math.PI) w += 2 * Math.PI;
    pose[n] = +((w * 180) / Math.PI).toFixed(1);
    before = up;
  });
  return {
    leg: { at: start.map((x) => +x.toFixed(3)), yaw: +((yaw * 180) / Math.PI).toFixed(1), coxa, ...len },
    pose,
    aside: +Math.max(...P.slice(1, -1).map((q) => Math.abs((q[0] - h[0]) * -d[1] + (q[1] - h[1]) * d[0]))).toFixed(3),
  }; // aside: how far the knee stands beside the straight line, which the design cannot copy
}
