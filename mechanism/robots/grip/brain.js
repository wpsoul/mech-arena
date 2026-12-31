// Butcherbird: wait with open claws, snap, lift, carry it about while the beak pecks, throw it over the shoulder.
const X = 0.75, COM = 0.03, TOP = 5.5; // where the claws close, ahead of the neck joint; my own centre of mass, from the same point; top speed
function tick(s, m) {
  if (!m.mode) { m.mode = 'hunt'; m.since = 0; m.neck = 0; m.slip = 0; m.over = 0; m.at = X; m.stuck = 0; }
  const me = s.me, foe = s.foe, neck = s.hinges.neck.angle, nw = (neck - m.neck) * 50; m.neck = neck; // degrees, degrees per second
  const footL = s.hinges.footL?.angle ?? -96, footR = s.hinges.footR?.angle ?? -96, foot = Math.max(footL, footR);
  const c = Math.cos(me.heading), q = Math.sin(me.heading), look = 0.08, vx = foe.vx - me.vx, vy = foe.vy - me.vy, dx = foe.x - me.x + vx * look, dy = foe.y - me.y + vy * look;
  const fx = dx * c + dy * q + COM, fy = -dx * q + dy * c - me.spin * look * fx, b = foe.bearing, vf = foe.vx * c + foe.vy * q, rel = vx * c + vy * q;
  const set = (k) => { log(k, 'x', fx.toFixed(2), 'y', fy.toFixed(2), 'rel', rel.toFixed(1), 'neck', neck, 'feet', footL, footR, 'up', foe.up, 'gas', s.gas); m.mode = k; m.since = s.t; m.slip = 0; };
  const H = s.arena, room = (c, q) => Math.min(c > 0.05 ? (H - me.x) / c : c < -0.05 ? (H + me.x) / -c : 20, q > 0.05 ? (H - me.y) / q : q < -0.05 ? (H + me.y) / -q : 20);
  const behind = room(-c, -q) - 0.75, ahead = room(c, q) - 1.25; // free floor behind and before me
  let go = 0, turn = clamp(b * 2.2 - me.spin * 0.25, -0.9, 0.9), up = 0, claw = -1, beak = -1;
  const speed = (v) => { v = clamp(v, -Math.sqrt(Math.max(0, behind - 0.15) * 8), Math.sqrt(Math.max(0, ahead) * 8 + 0.1)); return clamp(v / TOP + (v - me.forward) * 0.3, -1, 1); };
  const lift = (to, fast) => (neck + nw * 0.06 < to && nw < fast ? 1 : 0);

  // on my back: fold the neck, then kick the floor with it
  m.over = me.up < 0.3 ? m.over + 1 : 0;
  if (m.over > 25) {
    if (m.mode !== 'back') set('back');
    const n = Math.floor((s.t - m.since) / 1.8), k = (s.t - m.since) % 1.8, side = n % 2 ? 1 : -1, hard = 200 + 80 * n; // fold up, wait, kick; harder every time
    return { motors: { mL: k > 0.9 ? side : 0, mR: k > 0.9 ? -side : 0 }, rams: { cUp: k > 0.9 ? (nw < hard && neck < 80 ? 1 : 0) : -1, gripL: -1, gripR: -1, openL: 1, openR: 1, cBeak: -1 } };
  }
  if (m.mode === 'back') set('hunt');

  const age = s.t - m.since;
  // is it still in the claws? It swings up with the neck, and it hangs as steep as the neck stands
  const a = neck * Math.PI / 180, ex = m.at * Math.cos(a) + 0.42 * Math.sin(a), lost = Math.max(Math.abs(fx - ex), Math.abs(fy)) > (m.wide ? 0.8 : 0.42) || (neck > 40 && Math.abs(foe.up) > 0.93 && footL + footR < -165);
  m.slip = lost ? m.slip + 1 : 0;
  if (m.mode === 'hunt') {
    const gap = fx - X;
    if (Math.abs(b) > 0.7) { // it is beside or behind me: break away, then turn to face it
      if (foe.dist < 1.35 && s.t > (m.run ?? 0) + 0.9) { m.run = s.t + 0.8; m.dir = (Math.abs(b) < 1.8 ? behind > 0.8 : ahead < 0.8) ? -1 : 1; }
      const away = s.t < (m.run ?? 0); go = away ? speed(m.dir * 4.5) : 0; turn = away ? Math.sign(b) * 0.2 : Math.sign(b) * 0.9;
    }
    else if (gap > 2.6) go = speed(Math.abs(b) < 0.5 ? 2 : 0);
    else if (gap > 0.4) go = speed(vf < -2.5 ? -2.2 : 1.8); // it charges: give way a little; it waits: walk up to it
    else go = Math.abs(fy) > 0.2 ? speed(-1.2) : speed(0.6);
    // jammed: nothing moves although I drive
    m.stuck = Math.abs(go) + Math.abs(turn) > 0.4 && Math.hypot(me.vx, me.vy) < 0.12 && Math.abs(me.spin) < 0.25 ? m.stuck + 1 : 0;
    if (m.stuck > 40) { m.hop = s.t - (m.jam ?? -9) < 1.5; m.jam = s.t + 0.7; m.way = behind > ahead ? -1 : 1; m.stuck = 0; }
    if (s.t < (m.jam ?? 0)) { go = m.way; turn *= 0.4; if (m.hop) up = m.jam - s.t > 0.45 ? 1 : 0; } // the second time the neck swings up and I hop off whatever I sit on
    const pressed = fx < 0.68 ? Math.abs(rel) < 3.5 : Math.abs(rel) < 0.8; // deep inside, or its nose is against my breast plate
    if (fx > 0.42 && fx < 1.02 && pressed && Math.abs(fy) < 0.17 && neck < 6 && foot > -25 && s.gas > 0.08) { m.wide = 0; set('snap'); } // the last air is for getting up
    // something wide leans on the claws and its middle never comes in: take the edge that is there and tip it over
    m.face = Math.abs(b) < 0.45 && foe.dist < 1.95 && Math.abs(rel) < 0.7 && neck < 6 && foot > -25 ? (m.face ?? 0) + 1 : Math.max(0, (m.face ?? 0) - 2);
    if (m.mode === 'hunt' && m.face > 25 && s.gas > 0.12) { m.face = 0; m.wide = 1; set('snap'); }
  } else if (m.mode === 'snap') {
    go = speed(vf); turn *= 0.3; claw = age < 0.03 || age > 0.13 ? 1 : 0;
    if (age > 0.24) { const got = m.wide ? footL + footR > -188 : Math.abs(fx - X) < 0.33 && Math.abs(fy) < 0.3 && footL + footR > -188; set(got ? 'lift' : 'open'); m.at = m.wide ? fx : clamp(fx, 0.45, 1.05); }
  } else if (m.mode === 'lift') {
    claw = 1; up = lift(56, 75); turn = 0; if (m.slip > 8) set('open'); else if (neck > 50 || age > 2) set('hold');
  } else if (m.mode === 'hold') { // carry it round the arena, peck three times a second
    claw = 1; up = lift(56, 75); const thorn = !s.lost.includes('thorn'); beak = thorn && s.gas > 0.16 && age > 0.3 && (age - 0.3) % 0.8 < 0.06 ? 1 : -1;
    const way = Math.floor(age / 1.5) % 2 ? 1 : -1; if (age > 0.8) { go = speed(way); turn = 0.4 * way; } else turn = 0;
    if (m.slip > 8) set('open'); else if (age > (thorn ? 8 : 3)) set('wind'); // without the thorn it only throws
  } else if (m.mode === 'wind') { claw = 1; turn = 0; if (m.slip > 8) set('open'); else if (neck < 32 || age > 1) set('throw'); }
  else if (m.mode === 'throw') { up = neck < 66 ? 1 : -1; turn = 0; claw = neck < 60 ? 1 : -1; if (age > 0.6) set('open'); }
  else if (m.mode === 'open') { turn = 0; if (neck > 60) go = speed(1); if (age > 0.25) set('hunt'); }
  return { motors: { mL: clamp(go - turn, -1, 1), mR: clamp(go + turn, -1, 1) }, rams: { cUp: up, gripL: claw, gripR: claw, openL: -claw, openR: -claw, cBeak: beak } };
}
