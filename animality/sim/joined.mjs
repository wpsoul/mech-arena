// Does everything hang together? A real machine has no part that floats: each shape of a part touches the next one, and each joint sits on the part that carries it.
import { level, skin, away, nearest, DIRS } from './shape.mjs';
const O = [0, 0, 0, 0],
  N = [0, 0, 0, 0, 0, 0],
  sub = (p, q) => Math.sqrt((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2),
  on = (s, u) => s.a.map((v, i) => v + (s.b[i] - v) * u);
const out = (s, p) => {
  if (s.k === 'cap') {
    const q = nearest([...s.a, ...s.b, 0, 0], [...p, ...p, 0, 0], N);
    return q[2] - (s.r0 + (s.r1 - s.r0) * q[0]);
  }
  return level(s, ...p) < 1 ? -0.001 : Math.min(...DIRS.map((d) => sub(skin(s, d), p)), Math.max(0, away(s, ...p, O)[0]));
}; // from the surface of a shape to a point, less than 0 inside
export function gap(A, B) {
  // between two shapes of one part
  if (A.k === 'cap' && B.k === 'cap') {
    const q = nearest([...A.a, ...A.b, 0, 0], [...B.a, ...B.b, 0, 0], N);
    return q[2] - (A.r0 + (A.r1 - A.r0) * q[0]) - (B.r0 + (B.r1 - B.r0) * q[1]);
  }
  if (A.k !== 'cap' && B.k === 'cap') return gap(B, A);
  let best = 9;
  if (A.k === 'cap') {
    for (let i = 0; i <= 10; i++) best = Math.min(best, out(B, on(A, i / 10)) - (A.r0 + ((A.r1 - A.r0) * i) / 10));
    return best;
  }
  for (const [P, Q] of [
    [A, B],
    [B, A],
  ]) {
    best = Math.min(best, out(Q, P.at));
    for (const d of DIRS) best = Math.min(best, out(Q, skin(P, d)));
  }
  return best;
}
export function loose(body) {
  // every place where something hangs in the air: { link, what, gap }
  const all = [];
  for (const l of body.links) {
    const T =
        l.tube && l.len && !l.shapes.some((s) => s.k === 'cap' && !s.tool)
          ? [{ k: 'cap', a: [0, 0, 0], b: l.dir.map((v) => v * l.len), r0: 0.02, r1: 0.02 }]
          : [],
      S = [...T, ...l.shapes],
      kids = body.links.filter((k) => k.parent === l.uid),
      seen = new Set(),
      root = l.uid ? [0, 0, 0] : null,
      dist = S.map((s) => (root ? out(s, root) : 9));
    if (!root && S.length) dist[0] = 0;
    while (seen.size < S.length) {
      let i = -1;
      S.forEach((_, k) => {
        if (!seen.has(k) && (i < 0 || dist[k] < dist[i])) i = k;
      });
      all.push({ link: l.name, what: S[i].tool ?? (S[i].k === 'cap' ? 'tube' : (S[i].name ?? 'shell')), gap: dist[i] });
      seen.add(i);
      S.forEach((s, k) => {
        if (!seen.has(k)) dist[k] = Math.min(dist[k], gap(S[i], s));
      });
    }
    for (const k of kids)
      all.push({ link: k.name, what: 'joint', gap: S.length ? Math.min(...S.map((s) => out(s, k.at))) : sub(k.at, [0, 0, 0]) });
  }
  return all;
}
