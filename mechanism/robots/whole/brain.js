// Iron Flea. Wait for the enemy, kick with all four legs, come down on it with the club, stay standing over it, stomp, pounce again. There is no upside down: the legs swing to the side where the floor is, and it leaps backwards as well as forwards.
const LEGS = ['FL', 'FR', 'BL', 'BR'], FALL = 0.52, KT = 0.04, VC = 3.5, BACK = 2.5, OFF = -0.2, SPIN = 1, STANCE = 48, PAW = -10, HIND = -10, AIRW = 1, SF = 34, SR = 34, SAWT = 1.6, HOP = 0.04, FLEE = 1.15, HOPF = 0.5, REAR = 0.12, FAR = 1.05, ACC = 13, NEAR = 0.55, WIDE = 0.45, SAFE = 0.9;
function tick(s, m) {
  const RAD = Math.PI / 180, me = s.me, foe = s.foe, d = foe.dist, mo = {}, ra = {};
  if (!m.mode) { m.mode = 'hunt'; m.t = 0; m.u = 1; m.cl = 0; m.d0 = d; m.leaps = 0; m.gas = 1; m.full = 3000 / 1.0; }
  if (Math.abs(me.up) > 0.25) m.u = me.up > 0 ? 1 : -1;
  const u = m.u, disc = s.rotors.club, set = (x) => { log(s.t, x, 'd', d, 'z', me.z, 'v', me.forward, 'cl', m.cl.toFixed(1), 'b', b.toFixed(2), 'disc', disc.speed, 'gas', s.gas); m.mode = x; m.t = s.t; };
  const ax = (foe.x - me.x) / Math.max(d, 0.1), ay = (foe.y - me.y) / Math.max(d, 0.1); m.cl = (me.vx - foe.vx) * ax + (me.vy - foe.vy) * ay;
  const vf = -(foe.vx * ax + foe.vy * ay); m.af = m.af || 0; // how fast it comes
  const T = clamp(d / Math.max(2, m.cl), 0, FALL), b0 = wrap(Math.atan2(foe.y + foe.vy * T - me.y, foe.x + foe.vx * T - me.x) - me.heading);
  if (!m.k) m.k = 1; if (m.mode === 'hunt' && Math.abs(b0) > (m.k > 0 ? 1.75 : 1.95) !== m.k < 0) m.k = -m.k; const K = m.k, b = K > 0 ? b0 : wrap(b0 + Math.PI), fwd = me.forward * K; // it leaps forwards and backwards alike
  const face = Math.abs(wrap(foe.heading - Math.atan2(me.y - foe.y, me.x - foe.x))); // 0: its weapon looks at me
  const pos = LEGS.map((k) => s.hinges['h' + k].angle * (k[0] === 'F' ? u : -u)), mean = (pos[0] + pos[1] + pos[2] + pos[3]) / 4; // degrees, + = foot down
  let ang = [STANCE, STANCE, STANCE, STANCE], gain = 4, kick = 0, go = 0, turn = clamp(b * 3 - me.spin * 0.25, -1, 1), dt = s.t - m.t;
  const hx = Math.cos(me.heading), hy = Math.sin(me.heading), H = s.arena, room = (k) => { const ux = hx * k, uy = hy * k; let q = 20; if (Math.abs(ux) > 0.01) q = Math.min(q, (H * Math.sign(ux) - me.x) / ux); if (Math.abs(uy) > 0.01) q = Math.min(q, (H * Math.sign(uy) - me.y) / uy); return q; };
  const qx = foe.x - REAR * Math.cos(foe.heading) - me.x, qy = foe.y - REAR * Math.sin(foe.heading) - me.y, along = qx * hx + qy * hy - 0.27, side = -qx * hy + qy * hx, over = d < FAR && Math.abs(side) < WIDE, rush = (foe.vx - me.vx) * hx + (foe.vy - me.vy) * hy; // where the enemy is under the club
  // where both will be when it comes down: the club on the far half of the enemy, where its teeth find an edge
  const sp = Math.hypot(foe.vx, foe.vy); m.af = m.af * 0.8 + clamp((sp - (m.sp ?? sp)) / 0.02, -20, 20) * 0.2; m.sp = sp; const A = m.af > 3 ? Math.max(m.af, ACC) : m.af, tt = clamp((8 - sp) / Math.max(0.1, A), 0, FALL), more = A > 1 && sp > 0.4 ? A * tt * (FALL - tt / 2) / sp : 0;
  const gainV = K > 0 ? 1.75 - me.forward * 0.5 : -0.2 * me.forward; // what the kick itself adds to my speed
  const mx = foe.x + foe.vx * (FALL + more) - me.x - (me.vx + hx * gainV) * FALL - hx * (0.27 + OFF), my = foe.y + foe.vy * (FALL + more) - me.y - (me.vy + hy * gainV) * FALL - hy * (0.27 + OFF), miss = Math.hypot(mx, my);
  const next = face > SAFE && s.gas > 0.1 ? 'hunt' : 'off'; // its weapon looks away: pounce again at once
  if (m.mode === 'hunt') {
    const back = room(-K) > 1.6 ? -Math.min(BACK, (room(-K) - 1.4) * 2.5) : 0, want = Math.max(back, VC - vf * (d < 5 ? 1 : 0.4)); // the speed at which it lands softly on top
    go = Math.abs(b) < 0.5 ? clamp(want / 8.5 + (want - fwd) * 0.35, -1, 1) : 0.1; if (s.t < 0.4) go = 0; if (disc.ok && disc.speed < 0.35 && d > 2.5) go = Math.min(go, 0.1); go *= K;
    if (miss < 0.2 && d > 0.6 || miss < NEAR && miss > m.miss + 0.005 && d > 0.6 && m.cl > 0.5 || m.cl > 2 && vf > 1.5 && face < 0.9 && (d - 0.75) / m.cl < 0.14) { m.leaps++; log('leap', m.leaps, 'k', K, 'miss', miss.toFixed(2), 'vf', vf.toFixed(1), 'af', m.af.toFixed(1)); set('kick'); dt = 0; }
    else if (d < 0.95 && dt > 0.4) { set(over && dt < 9 ? 'saw' : 'off'); dt = 0; }
  }
  if (m.mode === 'kick') { kick = 1; turn = 0; go = K; if (dt >= KT - 0.001) { set('air'); dt = 0; } }
  if (m.mode === 'air') { m.top = Math.max(m.top || 0, me.z); ang = [PAW, PAW, HIND, HIND]; turn = 0; go = K; if (dt > FALL - 0.02) { log('top', m.top, 'off by', along.toFixed(2), side.toFixed(2)); m.top = 0; m.hops = 0; set(over ? 'saw' : 'ram'); dt = 0; } }
  if (m.mode === 'ram') { ang = [STANCE, STANCE, STANCE, STANCE]; go = K; turn *= 0.6; if (dt > 0.9 || (d > 1.3 && dt > 0.3)) { set(next); dt = 0; } }
  const stay = () => { go = clamp((foe.vx * hx + foe.vy * hy) / 8.5 + along * 1.6 + rush * 0.1, -1, 1); turn = clamp(side * 0.8 * (along > -0.1 ? 1 : -1) - me.spin * 0.1, -0.35, 0.35); };
  if (m.mode === 'saw') { // stand over it, all the weight on the club
    ang = [SF, SF, SR, SR]; stay(); m.over = (m.over || 0) + 0.02; m.stood = true; if (!over && dt > 0.1) { set(next); dt = 0; } else if (dt > SAWT) { m.hops = (m.hops || 0) + 1; m.allhops = (m.allhops || 0) + 1; log('hop', m.allhops, 'over', m.over.toFixed(1)); set(m.hops > 5 ? 'off' : 'hop'); dt = 0; }
  }
  if (m.mode === 'hop') { stay(); if (dt < HOP) kick = 1; else { ang = [20, 20, 20, 20]; if (dt > HOPF) { set(over ? 'saw' : next); dt = 0; } } }
  if (m.mode === 'off') { // away over it, and round
    ang = dt < 0.4 ? [55, 55, 55, 55] : ang; const back = Math.abs(foe.bearing) < 1.3 ? -1 : 1; go = back; turn = 0; if (d < FLEE && s.gas > 0.3 && vf > 0.5 && dt > 0.06 && dt < 1.5 && Math.abs(me.up) > 0.8) { m.leaps++; m.k = back; log('leap', m.leaps, 'out'); set('kick'); dt = 0; } if (room(back) < 1.1) turn = (m.leaps % 2 ? 0.5 : -0.5); if ((d > 2.6 && dt > 0.3) || dt > 1.8 || (dt > 0.5 && room(back) < 0.75)) set('hunt');
  }
  if (Math.abs(me.up) < 0.4 && me.z > 0.3) { // on its nose, tail or side: push whichever legs reach the floor
    m.edge = (m.edge || 0) + 1; if (m.edge > 25) { const k = Math.floor(m.edge / 20) % 4; ang = [[70, 70, 0, 0], [0, 0, 70, 70], [70, 0, 70, 0], [0, 70, 0, 70]][k]; kick = 0; turn = 0; go = k % 2 ? 1 : -1; }
  } else m.edge = 0;
  m.miss = miss;
  m.still = Math.hypot(me.vx, me.vy) < 0.2 && Math.abs(me.spin) < 0.4 && s.t > 3 ? (m.still || 0) + 1 : 0; if (m.still > 75) m.shake = s.t + 1.2; // stuck for 1.5 s: full power one way, then the other, and work the legs
  if (s.t < (m.shake || 0)) { const w = Math.floor(s.t / 1.2) % 2 ? 1 : -1, l = Math.floor(s.t / 0.6) % 2 ? 5 : 70; go = w; turn = 0.5 * w; kick = 0; ang = [l, l, l, l]; }
  LEGS.forEach((k, i) => { const sg = k[0] === 'F' ? u : -u; mo['mh' + k] = kick ? sg : clamp((ang[i] - pos[i]) * RAD * gain, -1, 1) * sg; ra['cyl' + k] = kick; });
  const l = clamp(go - turn, -1, 1), r = clamp(go + turn, -1, 1); for (const k of ['F', 'B']) { mo['md' + k + 'L'] = u > 0 ? l : -r; mo['md' + k + 'R'] = u > 0 ? r : -l; }
  const fly = m.mode === 'air' || (m.mode === 'kick') || (m.mode === 'hop'); mo.mW = u * SPIN; if (fly) mo.mW = clamp(disc.rpm / m.full * AIRW, -1, 1); return { motors: mo, rams: ra };
}
