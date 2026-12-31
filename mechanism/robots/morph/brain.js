// Harvestman. phi: how far a leg points down from the body, degrees. claws: 1 snap shut, -1 open, 0 leave them.
const LEGS = ['FL', 'FR', 'RL', 'RR'], LEN = 0.6, RAD = 0.1, TOP = 544.5 / 7, VMAX = 7.8, K = Math.PI / 180, REACH = 0.345;
const P = { lead: 0.08, wx: 0.07, wy: 0.22, vmax: 4, high: 0.39, grip: 0.357, chase: 3.5, cap: 0.4, sit: 0.7, near: 6, nx: 0.32, lift: 110, o0: -0.08, o1: 0.02, o2: -0.16 };
const R = { a: 24, b: 0, c: 300, s: 600, at: 0.05, prop: -142, w: -1, u: -0.3, r: 122, h: 0.92, f: 30, n: 0, g: 30 };
const asin = (h) => Math.asin(clamp((h - RAD) / LEN, 0, 1)) / K; // leg angle for a height of the middle of the body
function tick(s, m) {
  const up = s.me.up >= 0 ? 1 : -1, d = s.foe.dist, b = s.foe.bearing, h = s.me.heading, cs = Math.cos(h), sn = Math.sin(h), cl = [s.hinges.clawL.angle, s.hinges.clawR.angle];
  m.mode = m.mode || 'flat'; m.since = m.since || 0; let age = s.t - m.since; const go2 = (k) => { if (m.mode !== k) { log(k, 'px', px.toFixed(2), 'py', py.toFixed(2), 'vx', vx.toFixed(1), 'vy', fvy.toFixed(1), 'skew', (skew * 57).toFixed(0), 'z', s.me.z, 'claws', cl.join('/'), 'gas', s.gas); m.mode = k; m.since = s.t; age = 0; } };
  const ang = LEGS.map((l) => s.hinges['hip' + l].angle + 34), old = m.ang || ang, rate = ang.map((a, i) => (a - old[i]) * 50); m.ang = ang;
  // the enemy in my own frame: the place on it that I want between my claws, and how it moves against me
  const off = [P.o0, P.o1, P.o2][(m.off || 0) % 3], fh = s.foe.heading - h, px = d * Math.cos(b) + off * Math.cos(fh), py = d * Math.sin(b) + off * Math.sin(fh), skew = Math.atan(Math.tan(fh));
  const fvx = s.foe.vx * cs + s.foe.vy * sn, fvy = -s.foe.vx * sn + s.foe.vy * cs, vx = fvx - s.me.forward, qx = px + vx * P.lead, qy = py + fvy * P.lead;
  const tip = Math.max(...cl.map((c) => 0.02 + REACH * Math.cos((48 - c) * K))), low = tip + 0.02, follow = (g) => clamp((fvx + g * px) / VMAX, -1, 1);
  let phi = asin(P.high), go = 0, turn = clamp(b * 1.6 - s.me.spin * 0.12, -0.6, 0.6), claw = -1, slew = 250;
  const open = cl[0] < 14 && cl[1] < 14;
  if (m.mode === 'flat') { phi = asin(low); slew = 110; if (d < 5 && s.t > 1.5) go2('arch'); else if (s.rotors.grater.speed > 0.6) go = Math.abs(b) < 0.5 ? 0.5 : 0; }
  if (m.mode === 'dash') { // it got stuck beside my legs: lie down, sprint away and let it come again
    phi = asin(low); slew = 300; turn = 0; go = m.away; if (age > 0.75 || d > 1.7) go2('arch');
  }
  if (m.mode === 'arch') {
    m.stuck = d < 0.95 && Math.abs(py) > 0.26 ? (m.stuck || 0) + 1 : 0;
    if (m.stuck > 18) { m.stuck = 0; const room = (k) => s.arena - Math.max(Math.abs(s.me.x + k * cs * 1.8), Math.abs(s.me.y + k * sn * 1.8)); m.away = room(1) - 0.8 * Math.sign(px) > room(-1) ? 1 : -1; go2('dash'); }
    if (d < 0.8) turn = clamp((Math.abs(px) > 0.25 ? py * Math.sign(px) * 1.2 : 0) + skew * 0.4 - s.me.spin * 0.06, -0.35, 0.35);
    // it is too tall or too wide to come in under me: back off, then charge it lying low, frame first
    m.block = d > 0.9 && d < 1.9 && Math.hypot(vx, fvy) < 0.8 ? (m.block || 0) + 1 : Math.max(0, (m.block || 0) - 1);
    if (m.block > 60 || (s.quiet > 3 && d < 1.9 && age > 1.2)) { m.block = 0; m.sign = Math.abs(b) < 1.57 ? 1 : -1; go2('back'); }
    // run with it: let it come in under me slowly, however fast it charges
    const near = Math.abs(px) < 1.2, v = near ? fvx + P.chase * px : clamp(fvx + P.chase * px, -P.cap * VMAX, P.cap * VMAX), bx = s.me.x + Math.sign(v) * cs * 1.05, by = s.me.y + Math.sign(v) * sn * 1.05, wall = Math.max(Math.abs(bx), Math.abs(by)) > s.arena - 0.05;
    go = Math.abs(b) < 0.7 || Math.abs(b) > 2.44 || d < 0.8 ? clamp(v / VMAX, -1, 0.75) : 0; if (wall) go *= 0.15;
    if (Math.abs(b) > 1.57 && d > 0.8) turn = clamp(wrap(b + Math.PI) * 1.6 - s.me.spin * 0.12, -0.6, 0.6); // either end is my front
    m.near = Math.abs(px) < P.nx && Math.abs(py) < 0.27 ? (m.near || 0) + 1 : 0; // it sits under me, only not in the middle: close all the same, the claws pull it in
    if (open && m.near > P.near) { m.near = 0; claw = 1; go2('snap'); }
    if (open && Math.abs(vx) < P.vmax && Math.abs(qx) < P.wx && Math.abs(qy) < P.wy) { claw = 1; go2('snap'); }
  }
  if (m.mode === 'back') { phi = asin(low); slew = 300; go = -m.sign; turn = 0; if (age > 0.9 || d > 3.6) go2('ram'); }
  if (m.mode === 'ram') { const e = m.sign > 0 ? b : wrap(b + Math.PI); phi = asin(low + (d < 1.9 ? 0.1 : 0)); slew = 500; turn = clamp(e * 1.6 - s.me.spin * 0.12, -0.5, 0.5); go = Math.abs(e) < 0.5 ? m.sign : 0; if (age > 1.6) go2('arch'); }
  if (m.mode === 'snap') { claw = 1; turn = 0; go = follow(3); phi = asin(P.grip); const none = cl[0] > 65.5 && cl[1] > 65.5; if (age > 0.12 && (d > 0.5 || none)) { m.off = (m.off || 0) + 1; go2('arch'); } else if (age > P.sit) go2('lift'); }
  if (m.mode === 'lift') { phi = 74; claw = 1; turn = clamp((age - 0.7) * 0.6, 0, 0.5); go = age > 0.8 ? 0.1 : 0; slew = age < 0.5 ? P.lift : 160; if (d > 0.5 || (cl[0] > 65.5 && cl[1] > 65.5)) { m.off = (m.off || 0) + 1; go2('arch'); } if (age > 7) go2('drop'); }
  if (m.mode === 'drop') { phi = 74; claw = -1; turn = 0; go = -0.2; if (age > 0.5) go2('arch'); }
  // on its back: crouch, fold the rear legs over and push with the front ones until the frame stands on its tail; then bring the
  // front legs over one after the other, so that the second still props it, and let the rear legs lower it on its wheels
  m.back = s.me.up < 0.15 ? (m.back || 0) + 1 : 0; const c = m.back % 100, over = m.back > 20, held = (over || m.over) && (m.rise || 0) < 30; m.over = held && s.me.up > (m.over ? -0.4 : R.at) ? (m.over || 0) + 1 : 0;
  m.rise = m.over && (m.rise || s.me.up > R.h) ? (m.rise || 0) + 1 : 0;
  const o = m.over, aim = LEGS.map((l, i) => m.rise ? (i < 2 ? R.f : R.g) : o ? (i < 2 ? (o > R.b * i ? R.n : R.prop) : o > R.c ? 45 : R.r) : !over ? phi * up : c < 12 ? -20 : i < 2 ? (c < R.a ? -100 : R.prop) : R.r);
  if (over || o) { slew = o ? R.s : 700; claw = -1; go = turn = 0; }
  // hips: the wanted angle runs ahead at `slew` degrees a second, the motors follow it with all the torque they need
  const motors = { mDrum: up }, rams = {}; m.want = m.want || ang.slice(); m.sum = m.sum || [0, 0, 0, 0];
  LEGS.forEach((l, i) => {
    let w = clamp(m.want[i], ang[i] - 25, ang[i] + 25); const left = aim[i] - w, step = Math.min(slew, 20 + 7 * Math.abs(left)) * 0.02, go1 = clamp(left, -step, step), v = go1 * 50; w += go1; m.want[i] = w; const e = w - ang[i];
    m.sum[i] = clamp(m.sum[i] + e * 0.003, -0.4, 0.4); motors['h' + l] = clamp(e * 0.032 + m.sum[i] + v / 788 - (rate[i] - v) * 0.0008, -1, 1) + 0.0001;
  });
  // wheels: drive, and roll along while the frame changes its shape
  LEGS.forEach((l, i) => {
    const f = i < 2 ? 1 : -1, left = i % 2 === 0 ? 1 : -1, foot = -f * LEN * Math.sin(ang[i] * K) * rate[i] * K, roll = up * foot / RAD - f * rate[i] * K;
    motors['m' + l] = clamp(go * up - left * turn + roll / TOP, -1, 1) + 0.0001;
  });
  // near the top it drives its feet away from under it, so that it falls the right way
  if (held && !m.rise && s.me.up > R.u) LEGS.forEach((l) => { motors['m' + l] = R.w; });
  ['ramL', 'ramR'].forEach((r, i) => { rams[r] = claw; });
  return { motors, rams };
}
