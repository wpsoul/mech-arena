// Pusher: get a wedge flap (either end) on the enemy, shove him into a wall, never stop long enough to be counted out.
function tick(s, m) {
  const up = s.me.up < 0 ? -1 : 1, d = s.foe.dist;
  const lead = Math.min(0.35, d / 9);
  const tx = s.foe.x + s.foe.vx * lead - s.me.x, ty = s.foe.y + s.foe.vy * lead - s.me.y;
  let e = wrap(Math.atan2(ty, tx) - s.me.heading), end = 1;
  // use whichever end is nearer, with some hysteresis
  if (m.end === undefined) m.end = 1;
  if (Math.abs(e) > (m.end > 0 ? 1.95 : 1.2)) m.end = -1; else m.end = 1;
  end = m.end; if (end < 0) e = wrap(e + Math.PI);
  let turn = clamp(e * 2.2 - s.me.spin * 0.22, -1, 1);
  let go = end * (Math.abs(e) < 0.45 ? 1 : Math.abs(e) < 1.1 ? 0.5 : 0);
  // go round his front: come in from the side when still far off
  const off = wrap(Math.atan2(s.me.y - s.foe.y, s.me.x - s.foe.x) - s.foe.heading);
  if (Math.abs(off) < 0.8 && d > 1.4 && d < 3.5 && s.t > 3) {
    const a = s.foe.heading + (off > 0 ? 1.7 : -1.7), lim = s.arena - 0.5;
    const px = clamp(s.foe.x + Math.cos(a) * 1.1, -lim, lim), py = clamp(s.foe.y + Math.sin(a) * 1.1, -lim, lim);
    let g = wrap(Math.atan2(py - s.me.y, px - s.me.x) - s.me.heading); end = 1;
    if (Math.abs(g) > 1.57) { end = -1; g = wrap(g + Math.PI); }
    turn = clamp(g * 2.2 - s.me.spin * 0.22, -1, 1); go = end * Math.max(0.3, Math.cos(g));
  }
  // every few seconds of being stopped: back off and ram again (standing still counts as being out)
  if (!m.ref || Math.hypot(s.me.x - m.ref.x, s.me.y - m.ref.y) > 0.25) { m.ref = { x: s.me.x, y: s.me.y }; m.since = s.t; }
  if (s.t - m.since > 3.5 && !(m.back > 0)) { m.back = 28; m.backDir = go > 0 ? -1 : 1; m.since = s.t; m.tries = (m.tries || 0) + 1; }
  if (m.back > 0) { m.back--; go = m.backDir; turn = m.tries % 2 ? 0.35 : -0.35; }
  // tilted or resting on something: try every combination of wheels
  if (Math.abs(s.me.up) < 0.7) {
    m.side = (m.side || 0) + 1;
    if (m.side > 25) { const p = [[1, 1], [-1, -1], [1, -1], [-1, 1]][Math.floor(m.side / 40) % 4]; return { motors: { mFL: p[0], mRL: p[0], mFR: p[1], mRR: p[1] } }; }
  } else m.side = 0;
  const L = clamp(go * up - turn, -1, 1), R = clamp(go * up + turn, -1, 1);
  return { motors: { mFL: L, mRL: L, mFR: R, mRR: R } };
}
