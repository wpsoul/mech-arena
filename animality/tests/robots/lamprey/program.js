// Lamprey: a wave runs from its head to its tail and the scales turn it into speed. Near a leg the front part strikes with the spike, the jaws close, and it rolls the bite about.
const SF = [0.17, 0.38, 0.59, 0.8, 1.01], SR = [-0.17, -0.38, -0.59, -0.8, -1.01, -1.22, -1.43], YR = [1, 0, 1, 0, 1, 1, 1], W = 15, K = 3;
const flat = (p) => Math.hypot(p[0], p[1]);
function tick(s, m) {
  const me = s.me, e = s.enemy, F = me.limbs.front, neck = [0.17, 0, 0.1], o = { limbs: {} }; m.w = (m.w ?? 0) + 0.02 * W; m.t0 ??= 0; m.phase ??= 'go';
  // what to bite: the nearest shin, or an arm or a tail within reach, else the body
  const from = m.phase === 'go' ? neck : F.tip ?? neck; let to = [e.at[0], e.at[1], e.height], best = 9; const see = (p, extra) => { if (p[2] > 0.75) return; const v = Math.hypot(p[0] - from[0], p[1] - from[1]) + Math.abs(Math.atan2(p[1], p[0])) * 0.3 + extra; if (v < best) { best = v; to = p; } };
  for (const l of e.legs) if (l.ok) for (const u of [0.35, 0.55, 0.75]) see([0, 1, 2].map((i) => l.knee[i] * (1 - u) + l.foot[i] * u), 0); see([e.at[0], e.at[1], e.height], 0.5); for (const L of Object.values(e.limbs)) for (const p of L.places ?? []) see(p, 0.1);
  const d = Math.hypot(to[0] - neck[0], to[1]), a = Math.atan2(to[1], to[0] - neck[0]), T = s.time - m.t0, h = F.tip ?? [1, 0, 0.1], at = Math.hypot(to[0] - h[0], to[1] - h[1], to[2] - h[2]), held = me.limbs['l.jaw'].in || me.limbs['r.jaw'].in, on = (p) => { if (m.phase !== p) { m.phase = p; m.t0 = s.time; } };
  if (m.phase === 'go') { if (d < 1.7 && Math.abs(a) < 1) on('hit'); } else if (m.phase === 'hit') { if (at < 0.27) on('bite'); else if (T > 1.2 || d > 2) on('go'); } else if (m.phase === 'bite') { if (T > (held ? 1.6 : 0.45)) on('hit'); }
  const push = m.phase !== 'bite', A = push ? 0.65 : 0.3, bend = clamp(a, -0.9, 0.9), wave = (q) => A * Math.sin(m.w + K * q), steer = clamp(a * 0.4, -0.35, 0.35);
  o.limbs.rear = { joints: SR.map((q, i) => (YR[i] ? clamp(-wave(q) - (i < 3 ? steer : 0), -0.8, 0.8) : 0)), speed: 20, strength: 1 };
  if (m.phase === 'go') o.limbs.front = { joints: [clamp(wave(SF[0]) + bend * 0.5, -0.8, 0.8), 0.1, clamp(wave(SF[2]) + bend * 0.5, -0.8, 0.8), 0, -0.1], speed: 20, strength: 1 };
  else if (m.phase === 'hit') { const x = to[0] - neck[0], g = Math.max(0.2, 1 - 0.1 / Math.max(d, 0.2)); o.limbs.front = { reach: [neck[0] + x * g, to[1] * g, Math.max(0.12, to[2])], point: [x, to[1], 0], speed: 16, strength: 1 }; }
  else { const k = 0.35 * Math.sin(T * 14); o.limbs.front = { joints: F.joints.map((v, i) => (i === 0 || i === 2 ? clamp(v + k, -0.8, 0.8) : i === 1 ? 0.5 + k : v)), speed: 8, strength: 1 }; } // holds on, tears from side to side
  const shut = m.phase === 'bite'; for (const n of ['l.jaw', 'r.jaw']) o.limbs[n] = { joints: [shut ? -0.42 : 0.55], speed: shut ? 40 : 10, strength: 1 };
  return o;
}
