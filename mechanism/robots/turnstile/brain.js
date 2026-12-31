// Turnstile: keep the bar between me and the enemy, let it reach speed, then drive through.
function tick(s, m) {
  const flip = s.me.up < 0 ? -1 : 1, b = s.foe.bearing, d = s.foe.dist, r = s.rotors.bar, v = r.speed;
  m.n = (m.n || 0) + 1;
  // how fast the bar still gains speed: a bent shaft tops out early, then there is nothing to wait for
  if (m.v0 === undefined) { m.v0 = v; m.gain = 1; m.ready = false; }
  if (m.n % 15 === 0) { m.gain = v - m.v0; m.v0 = v; }
  if (!r.ok || v > 0.66 || (v > 0.3 && Math.abs(m.gain) < 0.012 && s.t > 3)) m.ready = true;
  else if (v < 0.36) m.ready = false;

  // aim a little ahead of a moving enemy
  const g = s.me.heading + b, side = -(s.foe.vx - s.me.vx) * Math.sin(g) + (s.foe.vy - s.me.vy) * Math.cos(g);
  const aim = b + clamp(side / Math.max(d, 0.8) * 0.12, -0.3, 0.3);
  let turn = clamp(aim * 1.8 - s.me.spin * 0.14, -0.8, 0.8), go = 0, spin = 1;

  // is there room behind me?
  const bx = s.me.x - Math.cos(s.me.heading) * 0.8, by = s.me.y - Math.sin(s.me.heading) * 0.8;
  const wall = Math.max(Math.abs(bx), Math.abs(by)) > s.arena - 0.35;
  if (m.ready) go = Math.abs(b) < 0.6 ? 1 : (Math.abs(b) < 1.1 ? 0.35 : 0);
  else if (d < 5) go = wall ? 0.3 : -0.8;

  // the bar sweeps 0.31 m round a point 0.27 m ahead of me: keep that circle off the walls
  const hx = Math.cos(s.me.heading), hy = Math.sin(s.me.heading), cx = s.me.x + 0.27 * hx, cy = s.me.y + 0.27 * hy;
  const sx = Math.sign(cx) || 1, sy = Math.sign(cy) || 1;
  let gap = s.arena - Math.abs(cx), nx = sx, ny = 0;
  if (s.arena - Math.abs(cy) < gap) { gap = s.arena - Math.abs(cy); nx = 0; ny = sy; }
  const cut = (2 * s.arena - 1.2 - Math.abs(cx) - Math.abs(cy)) * Math.SQRT1_2;
  if (cut < gap) { gap = cut; nx = sx * Math.SQRT1_2; ny = sy * Math.SQRT1_2; }
  if (gap < 0.36 + Math.max(0, s.me.vx * nx + s.me.vy * ny) * 0.12) { m.off = 14; m.away = hx * nx + hy * ny > -0.1 ? -0.8 : 0.9; }
  if (m.off > 0) { m.off--; go = m.away; }

  // neither driving nor turning although I want to: rock out, the other way each time
  const still = Math.abs(s.me.forward) < 0.08 && Math.abs(s.me.spin) < 0.35;
  m.stuck = still && (Math.abs(go) > 0.25 || Math.abs(turn) > 0.25) ? (m.stuck || 0) + 1 : Math.max(0, (m.stuck || 0) - 3);
  if (m.stuck > 25) { m.back = 25; m.dir = m.dir ? -m.dir : (go > 0 ? -1 : 1); m.stuck = 0; log('stuck', s.t.toFixed(1), 'dir', m.dir, 'gap', gap.toFixed(2)); }
  if (m.back > 0) { m.back--; go = 0.9 * m.dir; turn *= 0.4; }

  // pushing each other about without a blow: let go, back off and come again from the other side
  m.hug = s.foe.dist < 1.2 && s.quiet > 1 ? (m.hug || 0) + 1 : Math.max(0, (m.hug || 0) - 2);
  if (m.hug > 50) { m.hug = 0; m.off2 = 42; m.arc = -(m.arc || 1); }
  if (m.off2 > 0) { m.off2--; go = wall ? 0.5 : -0.85; turn = 0.35 * m.arc; }
  // one on top of the other: straight on if we are moving, otherwise away from where the enemy is
  if (s.foe.dist < 0.45 && !(m.over > s.t)) { m.over = s.t + 0.5; m.out = Math.abs(s.me.forward) > 0.8 ? Math.sign(s.me.forward) : Math.abs(s.foe.bearing) < 1.57 ? -1 : 1; }
  if (m.over > s.t) { go = m.out; turn = 0; }
  // standing on the tail, the nose or the side: rock with the wheels and jerk the bar until it falls over
  m.edge = Math.abs(s.me.up) < 0.5 ? (m.edge || 0) + 1 : 0;
  if (m.edge > 20) {
    const k = Math.floor(m.edge / 30) % 4;
    go = k % 2 ? -1 : 1; turn = 0; spin = k < 2 ? 1 : -1;
    if (m.edge % 25 === 0) log('on edge', s.t.toFixed(1), 'up', s.me.up.toFixed(2), 'z', s.me.z.toFixed(2), 'x', s.me.x.toFixed(2), 'y', s.me.y.toFixed(2));
    return { motors: { mL: go, mR: go, mW: spin } };
  }
  if (m.n % 75 === 0) log(s.t.toFixed(1), 'bar', v.toFixed(2), 'd', d.toFixed(2), 'b', b.toFixed(2), 'go', go.toFixed(1), m.ready ? 'ready' : 'wait', 'mW', spin, 'up', s.me.up.toFixed(1), 'bat', s.battery.toFixed(2), 'T', Math.round(s.motors.mW.temp));
  return { motors: { mL: flip * go - turn, mR: flip * go + turn, mW: spin } };
}
