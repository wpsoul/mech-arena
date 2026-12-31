// Who is best. While everyone has met everyone this is the order by victories; when the league is too large for that, beating a strong robot counts more than beating a weak one.
// The strength of a robot is the one that explains all results best (Bradley-Terry), with one victory and one defeat against an average robot added, so that two lucky fights do not make a leader.
export function rank(fights, ids) {
  const T = new Map(ids.map((id) => [id, { id, won: 0, lost: 0, knockouts: 0, met: new Map(), s: 1 }]));
  for (const f of fights) {
    const [w, l] = f.winner === 'A' ? [f.a, f.b] : [f.b, f.a],
      W = T.get(w),
      L = T.get(l);
    if (!W || !L) continue;
    W.won++;
    L.lost++;
    if (f.how === 'knockout') W.knockouts++;
    W.met.set(l, (W.met.get(l) ?? 0) + 1);
    L.met.set(w, (L.met.get(w) ?? 0) + 1);
  }
  const all = [...T.values()];
  for (let k = 0; k < 300; k++) {
    let move = 0;
    for (const r of all) {
      let d = 2 / (r.s + 1);
      for (const [o, n] of r.met) d += n / (r.s + T.get(o).s);
      const s = (r.won + 1) / d;
      move = Math.max(move, Math.abs(Math.log(s / r.s)));
      r.next = s;
    }
    for (const r of all) r.s = r.next;
    if (move < 1e-10) break;
  }
  return all
    .map(({ next, met, ...r }) => ({ ...r, foes: met.size, fights: r.won + r.lost }))
    .sort((x, y) => (Math.abs(Math.log(x.s / y.s)) > 1e-6 ? y.s - x.s : y.knockouts - x.knockouts || y.won - x.won));
}
