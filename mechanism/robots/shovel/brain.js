function tick(s, m) {
  const b = s.foe.bearing, over = s.me.up < 0.2;
  let turn = clamp(b * 1.8 - s.me.spin * 0.12, -0.8, 0.8), go = Math.abs(b) < 0.6 ? 1 : 0, fire = -1;
  if (s.foe.dist < 1.0 && Math.abs(b) < 0.35) m.fire = 14;
  if (over) m.fire = (s.t * 1 | 0) % 2 ? 14 : 0;
  if (m.fire > 0) { m.fire--; fire = 1; }
  m.stuck = Math.abs(s.me.forward) < 0.08 && go ? (m.stuck || 0) + 1 : 0;
  if (m.stuck > 50) m.back = 30; if (m.back > 0) { m.back--; go = -0.8; turn = 0.4; }
  return { motors: { mL: go - turn, mR: go + turn }, rams: { cyl: fire } };
}
