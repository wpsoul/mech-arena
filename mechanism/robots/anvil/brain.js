// Spin up, keep the disc towards the enemy, drive in when it is fast. Upside down: same, with the wheels swapped.
function tick(s, m) {
  const flip = s.me.up < 0 ? -1 : 1, b = s.foe.bearing;
  let turn = clamp(b * 1.6 - s.me.spin * 0.12, -0.7, 0.7), go = 0;
  if (Math.abs(b) < 0.5) go = s.rotors.disc.speed > 0.5 || !s.rotors.disc.ok ? 0.9 : 0.1;
  if (s.rotors.disc.ok && s.rotors.disc.speed < 0.4 && s.foe.dist < 1.6) go = -0.6;
  m.stuck = Math.abs(s.me.forward) < 0.08 && Math.abs(go) > 0.3 ? (m.stuck || 0) + 1 : 0;
  if (m.stuck > 40) m.back = 30; if (m.back > 0) { m.back--; go = -0.8; turn = 0.3; }
  // pushing each other about without a blow: let go, back off and come again from the other side
  m.hug = s.foe.dist < 1.2 && s.quiet > 1 ? (m.hug || 0) + 1 : Math.max(0, (m.hug || 0) - 2);
  if (m.hug > 50) { m.hug = 0; m.off2 = 42; m.arc = -(m.arc || 1); }
  if (m.off2 > 0) { m.off2--; go = -0.85; turn = 0.35 * m.arc; }
  // one on top of the other: straight on if we are moving, otherwise away from where the enemy is
  if (s.foe.dist < 0.45 && !(m.over > s.t)) { m.over = s.t + 0.5; m.out = Math.abs(s.me.forward) > 0.8 ? Math.sign(s.me.forward) : Math.abs(s.foe.bearing) < 1.57 ? -1 : 1; }
  if (m.over > s.t) { go = m.out; turn = 0; }
  return { motors: { mL: flip * (go - turn * flip), mR: flip * (go + turn * flip), mW: -1 } };
}
