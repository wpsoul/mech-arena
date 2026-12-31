// Opabinia: rows over the floor with ten lobes in a wave, keeps its nose to the other one, coils its trunk and stabs.
const N = [1, 2, 3, 4, 5];
function row(s, m, o, fwd, turn) {
  // each lobe: down and back is the stroke, up and ahead the recovery
  const top = s.me.up < 0 ? -1 : 1;               // on its back it rows with the other side of the lobes
  const f = 1.5 + 0.9 * Math.min(1, Math.abs(fwd) + Math.abs(turn));
  m.ph = (m.ph ?? 0) + 0.02 * f * 2 * Math.PI;
  for (const i of N) for (const side of ['l', 'r']) {
    const drive = clamp(fwd + (side === 'l' ? -turn : turn) * top, -1, 1);
    const p = m.ph + i * 2 * Math.PI * 0.4 + (side === 'r' ? Math.PI : 0);
    const down = Math.sin(p) > 0, idle = Math.abs(drive) < 0.08;
    o.limbs[side + '.lobe' + i] = { joints: [-0.6 * drive * Math.cos(p), (idle ? -0.38 : down ? -0.55 : -0.02) * top], speed: [13, 16], strength: 1 };
  }
}
// what to stab: the machine inside that is nearest to the reach of the trunk, soft ones first
const WORTH = { computer: 0.5, accumulator: 0.35, valves: 0.2, pump: 0.15, battery: 0.1 };
function pick(s) {
  let best = null; const e = s.enemy;
  for (const k of Object.keys(e.inside ?? {})) {
    if ((e.gear?.[k] ?? 1) <= 0) continue;
    const p = e.inside[k], r = Math.hypot(p[0] - 0.7, p[1]), v = r + Math.abs(Math.atan2(p[1], p[0])) * 0.6 - (WORTH[k] ?? 0);
    if (!best || v < best.v) best = { k, p, r, v };
  }
  return best ?? { k: 'body', p: e.at, r: e.distance - 0.7 };
}
function tick(s, m) {
  const e = s.enemy, t = s.time, me = s.me, o = { limbs: {} };
  const g = pick(s), a = Math.atan2(g.p[1], g.p[0]);
  m.st ??= 'coil'; m.t0 ??= 0; const u = t - m.t0, go = (st) => { m.st = st; m.t0 = t; };
  const lead = 0.12, aim = [0, 1, 2].map((i) => g.p[i] + (e.speed?.[i] ?? 0) * lead * (i < 2 ? 1 : 0));
  const top = me.up < 0 ? -1 : 1, over = g.p[2] > me.height + 0.3 && g.r < 1.2; // it stands over me: stab up, whatever the side
  let fwd = clamp((g.r - 0.85) * 2.2, -1, 1); if (Math.abs(a) > 0.9) fwd *= 0.2;
  let turn = clamp(a * 1.8, -1, 1);
  const T = me.limbs.trunk, stuck = T?.in;
  if (m.st === 'coil') {
    o.limbs.trunk = { joints: [clamp(a, -1.2, 1.2) * top, 1.75 * top, -2.1 * top, -0.5 * top, -0.5], speed: 14 };
    if (u > 0.32 && g.r < 1.12 && (over || Math.abs(a) < 0.7) && me.pressure > 0.3) { m.aim = aim; go('stab'); }
  } else if (m.st === 'stab') {
    o.limbs.trunk = { reach: aim, point: [-0.6, 0, 0.8], speed: 17, strength: 1, keep: 1, finger: -0.4 }; fwd = 1;
    if (u > 0.3 || (stuck && u > 0.12)) go(stuck ? 'tear' : 'coil');
  } else { // the claw shuts, the body rows back and the trunk shakes
    o.limbs.trunk = { joints: [0.5 * Math.sin(u * 16), 0.9 * top, -1.2 * top, -0.3 * top, 0.2], speed: 14, strength: 1 }; fwd = -1;
    if (u > 0.55 || !stuck) go('coil');
  }
  o.limbs.fan = { joints: [0.9 * Math.sin(t * 5)], speed: 8 };
  row(s, m, o, fwd, turn);
  if (Math.round(t * 50) % 100 === 0) log(t.toFixed(1), m.st, g.k, 'r', +g.r.toFixed(2), 'a', +a.toFixed(2), 'v', +me.speed[0].toFixed(2), 'p', +me.pressure.toFixed(2), 'up', +me.up.toFixed(2));
  return o;
}
