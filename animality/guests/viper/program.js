// Hoop Viper: winds round the other one, curls up into a hoop, rolls in, springs open, drives the fangs in and backs off.
const C = { k1: 1, k2: 1, k3: 0, pivot: 0.2, face: 1.8, e: 0.62, lean: 0.9, tot: 5.4, head: 1.1, sting: 1.4, curl: 0.55, pre: 0, open: 1.75, amp: 0.45, w: 9, k: 0.75, coil: 0.2, hit: 0.55, bite: 0.5, far: 1.55, rollMin: 2.7, rollMax: 6.6, over: 0.12, dz: -0.08, px: 0.8, pz: 0.45, sp: 34, jab: 0.9, out: 1, lead: 0.05, many: 9, s0: 0.52, s1: 0.45, s2: 0.3, s3: 0.1, s4: -0.9, s5: -0.5, leg: 0.4 };
const REAR = [0, 0.4, -0.4, 0.4, -0.4, 0];
const NF = 5, NR = 6, PI2 = 2 * Math.PI;
// curvature of every joint, positive bends up / to the left, seen from the tail to the head
function body(p, y, sp, sy) { const n = [], t = [], ns = [], ts = [];
  for (let i = 0; i <= NF; i++) { n.push(y.f[i] ?? 0, p.f[i] ?? 0); ns.push(sy, sp); }
  for (let i = 0; i < NR; i++) { t.push(-(y.r[i] ?? 0), -(p.r[i] ?? 0)); ts.push(sy, sp); } t.push(-(p.r[NR] ?? 0)); ts.push(sp);
  return { neck: { joints: n, speed: ns, strength: 1 }, tail: { joints: t, speed: ts, strength: 1 } }; }
// the hoop: an ellipse whose long axis leans ahead, laid on the body as it lies in the world now. As the body turns, the shape travels round it.
function ring(ph, e, tot, side) { const b = tot / (NF + NR), f = [], r = [], yf = [], yr = [], k = (a) => b * (1 - e * Math.cos(2 * (a - C.lean))), lat = (a) => clamp(side * (C.k1 * Math.abs(Math.sin(a)) + C.k2 * Math.sin(a) + C.k3 * Math.cos(a)), -0.2, 0.2); // leans the top back over the floor under it
  let a = ph, s = 0; for (let i = 0; i < NF; i++) { const q = k(a + b / 2); yf.push(lat(a + b / 2)); f.push(q); a += q; s += q; }
  a = ph; for (let i = 0; i < NR; i++) { const q = k(a - b / 2); yr.push(lat(a - b / 2)); r.push(q); a -= q; s += q; }
  const g = tot / s; return [{ f: f.map((q) => q * g), r: r.map((q) => q * g) }, { f: yf, r: yr }]; }
function wind(t, dir, turn, lift, amp) { const y = { f: [], r: [] }; for (let i = 0; i <= NF; i++) { const j = NF - i; y.f[i] = amp * (j < 2 ? 0.55 : 1) * Math.sin(C.w * t * dir - C.k * j) + turn; }
  for (let i = 0; i < NR; i++) y.r[i] = amp * Math.sin(C.w * t * dir - C.k * (NF + 1 + i)) + turn;
  return [{ f: [0, 0, lift * 0.6, lift * 0.6, -lift * 0.5, -lift * 0.5], r: [0, 0, 0, 0, 0, 0.12, 0.5] }, y]; }
function tick(s, m) {
  const me = s.me, e = s.enemy, t = s.time, ph = Math.atan2(Math.sin(me.tilt[0]), me.up), lean = Math.asin(clamp(Math.sin(me.tilt[1]) * Math.cos(me.tilt[0]), -1, 1)), N = me.limbs.neck, T = me.limbs.tail, o = { limbs: {} };
  m.st ??= 'wind'; m.at ??= 0; m.side ??= Math.random() < 0.5 ? 1 : -1; m.next ??= 0; m.turned ??= 0; m.ph ??= ph; m.turned += wrap(ph - m.ph); m.ph = ph;
  const go = (st) => { m.st = st; m.at = t; }, u = t - m.at, jaw = (a, v = 8) => { o.limbs.jaw = { joints: [a], speed: v }; }, put = (P, sp, sy) => Object.assign(o.limbs, body(P[0], P[1], sp, sy));
  // the line of the whole body, steadier than the winding middle
  const a = N?.places?.[4], b = T?.places?.[8], line = a && b ? Math.atan2(a[1] - b[1], a[0] - b[0]) : 0, world = me.heading + (me.up < 0 ? Math.PI : 0);
  // what to stab: the computer first, then the machine that is easiest to reach
  let goal = null; for (const [n, p] of Object.entries(e.inside ?? {})) { if (!p || !(e.gear[n] > 0)) continue; const r = Math.hypot(p[0], p[1]), v = r + (n === 'computer' ? -0.35 : 0) - 0.2 * (1 - e.gear[n]); if (!goal || v < goal.v) goal = { n, p, r, v, a: Math.atan2(p[1], p[0]) }; }
  goal ??= { n: 'body', p: [e.at[0], e.at[1], e.height], r: e.distance, a: e.angle };
  const d = goal.r, off = wrap(goal.a - line), flat = me.up > 0.75;
  if (m.st === 'wind' || m.st === 'back') { // round the other one, the head up and turned to it
    if (me.up < 0.45) { m.lie ??= t; if (t - m.lie > 0.25) go('turn'); } else m.lie = null;
    const want = m.st === 'back' ? off : d > 2.2 ? off - m.side * (t > m.next && d < C.rollMax ? 0 : 0.75) : off, turn = clamp(want * 0.4, -C.pivot, C.pivot), W = wind(t, m.st === 'back' ? -1 : 1, m.st === 'back' ? -turn * 0.4 : turn, 0.5, C.amp * Math.min(1, u / 0.5) * (Math.abs(want) > 0.9 ? 0.7 : 1));
    put(W, 6, 14); jaw(d < 2.6 ? -0.7 : -0.12);
    if (m.st === 'back' ? u > C.out || d > 2.6 : false) { m.side = -m.side; go('wind'); }
    if (m.st === 'wind' && flat) { if (d < C.far && Math.abs(goal.a) < C.face) go('coil'); else if (t > m.next && d > C.rollMin && d < C.rollMax && Math.abs(off) < 0.2) { m.turned = ph; m.straight = t < 0.5; m.from = [...me.pos]; go('curl'); } }
  } else if (m.st === 'curl') { // both ends rise and close over the back
    const w = m.straight ? 0 : 0.2, c = clamp((u - w) / C.curl, 0, 1), R = ring(ph, C.e * c * c * C.pre, C.tot * c, lean * c); R[0].f[NF] = C.head * c; R[0].r[NR] = C.sting * c; put(R, 12, 9); jaw(-0.02);
    if (c > 0 && c < 0.4 && Math.abs(goal.a) > 0.45) { m.next = t + 0.5; go('wind'); } else if (u > C.curl + w) go('roll');
  } else if (m.st === 'roll') {
    const R = ring(ph, C.e, C.tot, lean); R[0].f[NF] = C.head; R[0].r[NR] = C.sting; put(R, 10, 8); jaw(-0.02);
    const gone = wrap(ph); if (u > 0.3 && (d < C.open || u > 3.2) && gone < 0.35 && gone > -0.75 || u > 4.2 || Math.abs(lean) > 0.9 && u > 0.3) { m.next = t + 7 + 4 * Math.random(); go('open'); log(`rolled ${(-m.turned / PI2).toFixed(2)} turns, ${Math.hypot(me.pos[0] - m.from[0], me.pos[1] - m.from[1]).toFixed(1)} m, ${u.toFixed(1)} s`); }
  } else if (m.st === 'open') { // springs open, the head comes over the top
    put([{ f: [0.35, 0.15, -0.1, -0.25, -0.3, -0.35], r: [0, 0, 0, 0, 0, 0, 0.4] }, { f: [clamp(goal.a, -0.5, 0.5) * 0.5, clamp(goal.a, -0.5, 0.5) * 0.5], r: [] }], 14, 8); jaw(-0.95, 14);
    if (u > 0.3 && d < C.far + 0.25 && flat) go('hit'); else if (u > 0.7) go(me.up < 0.45 ? 'turn' : 'wind');
  } else if (m.st === 'coil') { // the S of a snake before the strike
    const q = clamp(goal.a / 4, -0.7, 0.7); put([{ f: [C.s0, C.s1, C.s2, C.s3, C.s4, C.s5], r: [0, 0, 0, 0, 0, 0, 0.5] }, { f: [q, q, q, q, 0, 0], r: REAR }], 9, 9); jaw(-0.95, 12);
    if (!flat && me.up < 0.3) { m.lie ??= t; if (t - m.lie > 0.35) go('turn'); } else m.lie = null;
    if (u > C.coil && d < C.far + 0.2) { m.aim = goal.n; go('hit'); } else if (u > 0.9 || Math.abs(goal.a) > C.face + 0.5) go('wind');
  } else if (m.st === 'hit') { // the strike goes through the machine it aims at
    const p = e.inside?.[m.aim] ?? goal.p, x = [p[0] + (e.speed[0] - me.speed[0]) * C.lead, p[1] + (e.speed[1] - me.speed[1]) * C.lead, p[2]], l = Math.hypot(x[0], x[1]) || 1, w = [x[0] / l, x[1] / l];
    o.limbs.neck = { reach: [x[0] + w[0] * C.over - w[1] * 0.07, x[1] + w[1] * C.over + w[0] * 0.07, Math.max(0.05, x[2] + C.dz)], point: [w[0] * C.px, w[1] * C.px, -C.pz], speed: C.sp };
    o.limbs.tail = body({ f: [], r: [0, 0, 0, 0, 0, 0, 0.5] }, { f: [], r: REAR }, 9, 9).tail; jaw(u < C.hit * 0.6 ? -0.95 : 0.08, 20);
    if (u > C.hit && !N?.in || u > C.hit + C.bite) { m.n = (m.n ?? 0) + 1; if (m.n >= C.many) { m.n = 0; go('back'); } else go(Math.abs(goal.a) > C.face + 0.4 ? 'wind' : 'coil'); }
  } else if (m.st === 'turn') { // on its back or side: a bend that travels round the body rolls it over
    const w = 5.5 * u * (m.spin ??= 1), c = 0.3, P = { f: [], r: [] }, Y = { f: [], r: [] }; for (let i = 0; i < NF; i++) { P.f[i] = c * Math.cos(w); Y.f[i] = c * Math.sin(w); } for (let i = 0; i < NR; i++) { P.r[i] = c * Math.cos(w); Y.r[i] = c * Math.sin(w); } put([P, Y], 9, 9); jaw(-0.1);
    if (me.up > 0.85) go('wind'); else if (u > 3) { m.spin = -m.spin; go('turn'); }
  }
  // the sting: whatever comes near the tail
  if (T?.ok && (m.st === 'wind' || m.st === 'back' || m.st === 'coil') && T.places) { const q = T.places[5]; let near = null; for (const n of Object.keys(e.inside ?? {})) { const p = e.inside[n]; if (!p || !(e.gear[n] > 0)) continue; const r = Math.hypot(p[0] - q[0], p[1] - q[1]); if (r < 1.05 && (r < d * 0.8 || Math.abs(goal.a) > 2) && (!near || r < near.r)) near = { r, p }; }
    if (near) { m.jab ??= t; const v = (t - m.jab) % C.jab; if (v > 0.35) o.limbs.tail = { reach: [near.p[0] + (near.p[0] - q[0]) * 0.15, near.p[1] + (near.p[1] - q[1]) * 0.15, near.p[2]], speed: 30 }; else { const B = body({ f: [], r: [0, 0, 0, 0.7, 0.8, 0.4, -0.6] }, { f: [], r: [] }, 10, 10); o.limbs.tail = B.tail; } } else m.jab = null; }
  if (m.st !== m.was) { m.was = m.st; if (m.st === 'curl') o.say = 'hoop'; if (m.st === 'hit') o.say = 'ssss'; }
  return o;
}
