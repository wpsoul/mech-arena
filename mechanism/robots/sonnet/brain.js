function tick(s, m) {
  const up = s.me.up < 0 ? -1 : 1;
  const w = s.rotors.disc, armed = w.ok && w.speed > 0.55;
  // aim a little ahead of a moving enemy
  const lead = Math.min(0.3, s.foe.dist / 8);
  const ax = s.foe.x + s.foe.vx * lead - s.me.x, ay = s.foe.y + s.foe.vy * lead - s.me.y;
  const b = wrap(Math.atan2(ay, ax) - s.me.heading);
  let turn = clamp(b * 1.5 - s.me.spin * 0.16, -0.8, 0.8), go = 0;
  const d = s.foe.dist;
  if (armed || !w.ok) {
    if (Math.abs(b) < 0.7) go = d > 2 ? 0.8 : 0.55;
    if (!w.ok && d < 2) go = 1;
  } else if (d < 2.6) {
    go = -0.8 * Math.max(0, Math.cos(b));
    // cornered: stand and face the enemy
    const bx = s.me.x - Math.cos(s.me.heading) * 1.0, by = s.me.y - Math.sin(s.me.heading) * 1.0;
    if (Math.abs(bx) > s.arena - 0.35 || Math.abs(by) > s.arena - 0.35) go = w.speed > 0.3 ? 0.4 : 0;
  } else if (d > 4 && Math.abs(b) < 0.5) go = 0.25;
  // the disc is bogged down against something: pull out and let it spin up again
  if (w.ok && w.speed < 0.45 && d < 1.3 && s.t > 4) m.pull = 40;
  if (m.pull > 0) { m.pull--; go = Math.abs(b) < 1.7 ? -0.9 : 0.9; }
  // never stand still long enough to be counted out
  if (!m.ref || Math.hypot(s.me.x - m.ref.x, s.me.y - m.ref.y) > 0.3) { m.ref = { x: s.me.x, y: s.me.y }; m.since = s.t; }
  if (s.t - m.since > 3) {
    const k = Math.floor((s.t - m.since - 3) / 1.2) % 2 ? -1 : 1;
    go = k; turn = 0.35;
  }
  m.stuck = Math.abs(s.me.forward) < 0.1 && Math.abs(go) > 0.35 ? (m.stuck || 0) + 1 : 0;
  if (m.stuck > 40) { m.esc = 30; m.stuck = 0; m.dir = go > 0 ? -1 : 1; }
  if (m.esc > 0) { m.esc--; go = 0.8 * m.dir; turn = 0.5; }
  // pushing each other about without a blow: let go, back off and come again from the other side
  m.hug = s.foe.dist < 1.2 && s.quiet > 1 ? (m.hug || 0) + 1 : Math.max(0, (m.hug || 0) - 2);
  if (m.hug > 50) { m.hug = 0; m.off2 = 42; m.arc = -(m.arc || 1); }
  if (m.off2 > 0) { m.off2--; go = -0.85; turn = 0.35 * m.arc; }
  // one on top of the other: straight on if we are moving, otherwise away from where the enemy is
  if (s.foe.dist < 0.45 && !(m.over > s.t)) { m.over = s.t + 0.5; m.out = Math.abs(s.me.forward) > 0.8 ? Math.sign(s.me.forward) : Math.abs(s.foe.bearing) < 1.57 ? -1 : 1; }
  if (m.over > s.t) { go = m.out; turn = 0; }
  const L = clamp(go * up - turn, -1, 1), R = clamp(go * up + turn, -1, 1);
  // gentle spin-up: the weapon motor never cools, so limit its torque by how hot it is
  const temp = s.motors.mW.temp, margin = temp < 70 ? 0.35 : temp < 100 ? 0.22 : temp < 118 ? 0.13 : temp < 132 ? 0.07 : 0;
  const spin = w.ok ? clamp(w.speed * 1.12 + margin, 0, 1) : 0;
  // on a side or an end: rock the weapon and the wheels until something bites the floor
  if (Math.abs(s.me.up) < 0.6) {
    m.side = (m.side || 0) + 1;
    if (m.side > 50) { const k = Math.floor(m.side / 35) % 2 ? 1 : -1; return { motors: { mFL: k, mRL: k, mFR: k, mRR: k, mW: s.motors.mW.temp > 90 ? 0 : Math.floor(m.side / 120) % 2 ? -1 : 1 } }; }
  } else m.side = 0;
  return { motors: { mFL: L, mRL: L, mFR: R, mRR: R, mW: spin } };
}
