// Undertow II. Keep the drum pointed at the enemy, ram while it is fast, step back while it spins up again,
// and stay away from an enemy that lies still, so that the ten second count can run.
function ahead(s, dir) { // metres of free floor in front of (dir 1) or behind (dir -1) the machine, cut corners included
  const h = s.me.heading, ux = Math.cos(h) * dir, uy = Math.sin(h) * dir, H = s.arena; let d = 20;
  if (ux > 0.01) d = Math.min(d, (H - s.me.x) / ux); if (ux < -0.01) d = Math.min(d, (-H - s.me.x) / ux);
  if (uy > 0.01) d = Math.min(d, (H - s.me.y) / uy); if (uy < -0.01) d = Math.min(d, (-H - s.me.y) / uy);
  const C = 2 * H - 1.2, a = Math.abs(ux) + Math.abs(uy), b = Math.abs(s.me.x) + Math.abs(s.me.y);
  if (s.me.x * ux + s.me.y * uy > 0) d = Math.min(d, (C - b) / Math.max(0.05, a));
  return d;
}
function tick(s, m) {
  const me = s.me, foe = s.foe, drum = s.rotors.drum;
  if (m.flip === undefined) { m.flip = 1; m.mode = 'spin'; m.since = 0; m.stuck = 0; m.escape = 0; m.quiet = 0; m.fh = foe.heading; m.qx = foe.x; m.qy = foe.y; m.waits = 0; m.spin = 0; m.touch = -9; m.push = 0; m.side = 0; }
  if (me.up > 0.35) m.flip = 1; else if (me.up < -0.35) m.flip = -1;
  const flip = m.flip, fast = drum.speed * (drum.rpm * -flip >= 0 ? 1 : -1); // below zero: still turning the wrong way after a flip
  const set = (mode) => { if (m.mode !== mode) { m.mode = mode; m.since = s.t; log(s.t, mode, 'dist', foe.dist, 'drum', drum.speed, 'up', me.up); } };
  for (const h of s.hits) { m.touch = s.t; if (h.energy > 8000) log(s.t, h.by, h.part, h.energy); }

  if (s.t >= (m.note || 0)) { m.note = s.t + 15; log(s.t, 'battery', s.battery, 'drum motor', s.motors.mW.temp, 'drive', s.motors.mL.temp, s.motors.mR.temp); }

  // aim where the enemy will be when we arrive
  const lead = clamp(foe.dist / 9, 0.06, 0.55), wide = s.quiet > 2.5 && foe.dist > 1.1 ? clamp(foe.dist - 0.6, 0, 1.1) * (m.arc || 1) / Math.max(0.3, foe.dist) : 0, // drum on drum does nothing: go round it and come in from the side
    fx = clamp(foe.x + foe.vx * lead - (foe.y - me.y) * wide, -5.7, 5.7), fy = clamp(foe.y + foe.vy * lead + (foe.x - me.x) * wide, -5.7, 5.7), b = wrap(Math.atan2(fy - me.y, fx - me.x) - me.heading);
  // has the enemy stayed on one spot? The referee looks for 10 cm or 20 degrees in two seconds
  if (Math.abs(foe.x - m.qx) + Math.abs(foe.y - m.qy) > 0.2 || Math.abs(wrap(foe.heading - m.fh)) > 0.4) { m.quiet = s.t; m.fh = foe.heading; m.qx = foe.x; m.qy = foe.y; }
  const still = s.t - m.quiet;

  // what to do
  const away = Math.abs(foe.x) > 6.6 || Math.abs(foe.y) > 6.6; // over the wall: nobody to fight, keep driving
  if (away) set('roam'); else if (m.mode === 'roam') set('spin');
  else if (m.mode === 'wait') { if (still < 0.3 || s.t - m.since > 12) { if (s.t - m.since > 12) m.waits = s.t; set(fast > 0.5 ? 'attack' : 'spin'); } }
  else if (s.t > 7 && still > 1.6 && (m.waits === 0 || s.t - m.waits > 15)) set('wait');
  else if (!drum.ok) set('attack');
  else if (m.mode === 'spin' || m.mode === 'back') {
    const room = m.mode === 'back' ? ahead(s, -1) : 9;
    if (fast > 0.74 || (m.mode === 'spin' && fast > 0.5 && foe.dist < 4.5) || (m.mode === 'back' && fast > 0.45 && (s.t - m.since > 3.2 || room < 0.7)) || (fast > 0.35 && foe.dist < 1.3 && s.t - m.since > 1.2)) set('attack');
    else if (m.mode === 'spin' && foe.dist < 1.6 && fast < 0.35) set('back');
  } else if (fast < 0.33 && s.t - m.since > 0.25) set(foe.dist < 3 ? 'back' : 'spin');

  // yaw: the fast drum is a gyroscope and lifts a wheel in quick turns
  const top = clamp(3 / Math.max(0.35, drum.speed), 3, 7), want = clamp(b * 5, -top, top), err = want - me.spin;
  let turn = clamp(want * 0.05 + err * 0.30, -1, 1), go = 0;
  const aim = Math.cos(clamp(b, -1.5, 1.5)), free = ahead(s, 1);

  if (m.mode === 'attack') {
    go = Math.abs(b) < 0.5 ? aim : Math.abs(b) < 1 ? 0.15 : 0;
    if (foe.dist > free - 0.3 || Math.abs(b) > 0.3) go = Math.min(go, Math.sqrt(Math.max(0, 14 * (free - 0.6))) / 8.8); // nobody in between: do not run into the wall
    if (foe.dist > 2.5 && Math.abs(b) > 0.2) go = Math.min(go, 0.45);
  } else if (m.mode === 'back') {
    const room = ahead(s, -1); go = room > 0.6 ? -Math.min(0.75, Math.sqrt(14 * (room - 0.5)) / 8.8) : 0;
    if (foe.dist > 3.2) go = 0;
  } else if (m.mode === 'wait') {
    const beat = (s.t % 2) < 1 ? 1 : -1; go = foe.dist < 2 ? -0.35 : 0.13 * beat; if (foe.dist < 2 && ahead(s, -1) < 0.6) { go = 0.25; turn = 0.35; }
  } else if (m.mode === 'roam') { // a lazy figure through the middle of the box
    const c = wrap(Math.atan2(-me.y, -me.x) - me.heading), far = Math.sqrt(me.x * me.x + me.y * me.y) > 2.5; go = 0.2; turn = far ? clamp(clamp(c * 4, -2.5, 2.5) * 0.1 - me.spin * 0.05 + c * 0.2, -0.8, 0.8) : 0.12;
  } else go = 0.06;

  // stuck: against a wall, on a piece of scrap, or both machines locked together
  if (Math.abs(me.forward) < 0.12 && Math.abs(go) > 0.3) m.stuck++; else m.stuck = Math.max(0, m.stuck - 2);
  if (m.stuck > (foe.dist < 1.2 ? 70 : 30)) { m.stuck = 0; m.escape = s.t + 0.55; m.dir = go > 0 ? -1 : 1; m.side = -(m.side || 1); }
  if (s.t < m.escape) { go = 0.8 * m.dir; turn = 0.25 * m.side; }
  // pushing each other about without a blow: let go, back off and come again from the other side
  m.hug = s.foe.dist < 1.2 && s.quiet > 1 ? (m.hug || 0) + 1 : Math.max(0, (m.hug || 0) - 2);
  if (m.hug > 50) { m.hug = 0; m.off2 = 42; m.arc = -(m.arc || 1); }
  if (m.off2 > 0) { m.off2--; go = ahead(s, -1) > 0.5 ? -0.85 : 0.5; turn = 0.35 * m.arc; }
  // one on top of the other: straight on if we are moving, otherwise away from where the enemy is
  if (s.foe.dist < 0.45 && !(m.over > s.t)) { m.over = s.t + 0.5; m.out = Math.abs(s.me.forward) > 0.8 ? Math.sign(s.me.forward) : Math.abs(s.foe.bearing) < 1.57 ? -1 : 1; }
  if (m.over > s.t) { go = m.out; turn = 0; }
  // on its side, or propped up on its tail against a wall: rock on the wheels, then wind the drum up and reverse it hard, its reaction pitches the frame
  if (Math.abs(me.up) < 0.62) {
    m.lay = (m.lay || 0) + 1;
    if (m.lay > 25) {
      const k = (s.t * 2.5 | 0) % 2 ? 1 : -1, twist = (m.lay / 100 | 0) % 2 ? -1 : 1, swing = ((m.lay - 60) / 15 | 0) % 2 ? flip : -flip;
      return { motors: { mL: k, mR: k * twist, mW: m.lay > 60 ? -swing : 0 } };
    }
  } else m.lay = 0;

  // the drum motor turns every hard start into heat and cools slowly: take the speed up gently, idle slower when there is time
  const hot = s.motors.mW.temp, pull = foe.dist < 1.8 && hot < 85 ? 0.7 : hot < 85 ? 0.48 : hot < 108 ? 0.38 : 0.28;
  const goal = s.battery < 0.06 ? 0 : s.battery < 0.14 ? 0.6 : m.mode === 'wait' || m.mode === 'roam' ? 0.6 : 0.97;
  // in the air there is nothing to hold the frame against the motor: hold the speed only, or its reaction turns us over
  m.fly = me.z > 0.15 ? (m.fly || 0) + 1 : 0; // a flight is short; longer means lying on something
  const air = m.fly > 0 && m.fly < 50, spin = -flip * Math.min(goal, fast * 1.08 + (air ? 0 : pull));

  go = clamp(go, -1.05 + Math.abs(turn), 1.05 - Math.abs(turn)); // steering first
  return { motors: { mL: clamp(flip * go - turn, -1, 1), mR: clamp(flip * go + turn, -1, 1), mW: spin } };
}
