// Clearcut: six lever legs, a blade in front, a knuckle boom with a saw.
const G = {"HYP":0.23212879051524585,"RH":12.5,"RK":4.26,"HH":0.45,"L1":0.25,"L2":0.2,"legs":{"FL":[0.262,0.302,1,-0.007],"FR":[0.262,-0.302,1,-0.007],"ML":[-0.04,0.402,1,0],"MR":[-0.04,-0.402,1,0],"RL":[-0.322,0.302,-1,-0.063],"RR":[-0.322,-0.302,-1,-0.063]},"S":[-0.13,0.655],"LA":0.62,"LB":0.6,"B1":1.2566400000000002,"B2":-0.24434999999999998,"R":0.195,"DROP":0.072};
const GAIT = {"T": 0.552, "D": 0.587, "late": 0.00654, "kp": 5.96, "kd": 0.161, "ks": 1.1, "ds": 0.0241, "kk": 0.1, "dk": 0.0335, "ah": 0.000926, "ak": 0.000905, "up": 0.12, "hold": 0.871}; // found by trying a few hundred ways to walk
const PIv = Math.PI, DEG = 180 / PIv, LEG = Object.keys(G.legs), WH = 439.8 / G.RH, WK = 544.5 / G.RK, WB = 377 / 10, WS = 439.8 / 20, WT = 439.8 / 16, LL = Math.sqrt(G.L1 * G.L1 + G.L2 * G.L2 + 2 * G.L1 * G.L2 * Math.cos(G.HYP)), KA = Math.atan2(G.L2 * Math.sin(G.HYP), G.L1 + G.L2 * Math.cos(G.HYP));
const lim = (v) => { v = clamp(v, -1, 1); return Math.abs(v) < 0.004 ? 0.004 : v; }; // 0 lets a hinge go limp, a trace of speed holds it
// One hinge motor as a servo: to angle a at rate w. kp, kd: share of the full torque for a radian, for a radian a second; ff: share needed to carry the weight
function servo(s, m, id, W, a, w, kp, kd, ff) { const now = s.hinges[id].angle / DEG, rate = m.was[id] === undefined ? 0 : (now - m.was[id]) * 50; m.was[id] = now; return lim(w / W + kp * (a - now) + kd * (w - rate) + (ff || 0)); }

// Legs. go: metres a second forward, turn: radians a second to the left, h: hip height
function walk(s, m, go, turn, out) {
  const T = m.T || 0.44, dt = 0.02, busy = Math.abs(go) + Math.abs(turn) * 0.35 > 0.12;
  m.vx = clamp(go, (m.vx || 0) - 0.12, (m.vx || 0) + 0.12); m.wz = clamp(turn, (m.wz || 0) - 0.3, (m.wz || 0) + 0.3);
  const rest = !busy && m.ph % 0.5 < 0.05; if (!rest) m.ph = (m.ph + dt / T) % 1;
  const D = m.D || 0.54, late = m.late ?? 0.02; // share of the stride on the floor; how far ahead of time a leg is told
  for (const id of LEG) {
    const [hx, hy, kd, r0] = G.legs[id], first = id === 'FL' || id === 'MR' || id === 'RL', p = (m.ph + (first ? 0 : 0.5) + (rest ? 0 : late / T)) % 1, S = clamp((m.vx - m.wz * hy) * T * D / 2, -0.19, 0.19), h = s.hinges;
    if (p < D || rest) { // a strut: straight, the knee against its stop
      const x = r0 + (rest ? 0 : S * (1 - 2 * p / D)), t1 = kd * KA - Math.asin(clamp(x / LL, -0.9, 0.9)), w1 = rest ? 0 : 2 * S / (T * D * LL);
      out['mh' + id] = servo(s, m, 'h' + id, WH, t1, w1, m.kp ?? 3, m.kd ?? 0.2, m.lift ? 0 : 0); m.was['k' + id] = h['k' + id].angle / DEG; out['mk' + id] = -kd * (m.hold ?? 0.6);
    } else {
      const q = (u) => { const c = 0.5 - 0.5 * Math.cos(PIv * u), x = r0 + S * (2 * c - 1), l = (m.up ?? 0.075) * Math.min(1, 0.4 + Math.abs(S) * 6) * Math.sin(PIv * u) + 0.001, g = legTo(x, l - Math.sqrt(LL * LL - x * x), kd); return [-g[0], g[0] - g[1]]; };
      const u = (p - D) / (1 - D), e = 0.04, k = 1 / (e * (1 - D) * T), a = q(Math.max(0, u - e)), b = q(u), c = q(Math.min(1, u + e)), w = [(c[0] - a[0]) * k / 2, (c[1] - a[1]) * k / 2], j = [clamp((c[0] + a[0] - 2 * b[0]) * k * k, -250, 250), clamp((c[1] + a[1] - 2 * b[1]) * k * k, -500, 500)];
      out['mh' + id] = servo(s, m, 'h' + id, WH, b[0], w[0], m.ks ?? 1, m.ds ?? 0.035, j[0] * (m.ah ?? 0.0018)); out['mk' + id] = servo(s, m, 'k' + id, WK, b[1], w[1], m.kk ?? 0.5, m.dk ?? 0.02, j[1] * (m.ak ?? 0.00125));
    }
  }
}
function legTo(x, z, kd) { // angles of thigh and shin from straight down, forward is +
  const D = clamp(Math.sqrt(x * x + z * z), 0.12, G.L1 + G.L2 - 0.0002), aim = Math.atan2(x, -z), k = Math.acos(clamp((G.L1 * G.L1 + D * D - G.L2 * G.L2) / (2 * G.L1 * D), -1, 1)), a1 = aim + kd * k;
  return [a1, Math.atan2(D * Math.sin(aim) - G.L1 * Math.sin(a1), D * Math.cos(aim) - G.L1 * Math.cos(a1))];
}
// Crane. r: reach from the turret, z: height of the saw over the floor. The wrist keeps the saw level.
function crane(s, m, r, z, out) {
  const dz = z + G.DROP - G.S[1], d = clamp(Math.sqrt(r * r + dz * dz), 0.25, G.LA + G.LB - 0.01), al = Math.atan2(dz, r), b1 = al + Math.acos(clamp((G.LA * G.LA + d * d - G.LB * G.LB) / (2 * G.LA * d), -1, 1));
  const b2 = Math.atan2(d * Math.sin(al) - G.LA * Math.sin(b1), d * Math.cos(al) - G.LA * Math.cos(b1)), h = s.hinges, q1 = h.boom.angle / DEG, q2 = h.stick.angle / DEG, q3 = h.wrist.angle / DEG;
  const t1 = G.B1 - b1, t2 = (G.B2 - G.B1) - (b2 - b1), B = G.B1 - q1, C = B + G.B2 - G.B1 - q2; // the angles now
  const g2 = -9.81 * (MH * G.LB + MSC) * Math.cos(C), g1 = g2 - 9.81 * ((MH + MS) * G.LA + MBC) * Math.cos(B); // what the weight asks for; + turns the arm down
  m.hr = G.LA * Math.cos(B) + G.LB * Math.cos(C); m.hz = G.S[1] + G.LA * Math.sin(B) + G.LB * Math.sin(C) - G.DROP; // where the saw is
  const w1 = clamp((t1 - (m.t1 ?? t1)) * 50, -6, 6), w2 = clamp((t2 - (m.t2 ?? t2)) * 50, -6, 6); m.t1 = t1; m.t2 = t2;
  out.mBoom = lim(servo(s, m, 'boom', WB, t1, w1, 8, m.st === 'lunge' ? 0.4 : 0.8, g1 / T1)); out.mStick = lim(servo(s, m, 'stick', WS, t2, w2, m.st === 'lunge' ? 9 : 5, m.st === 'lunge' ? 0.25 : 0.45, g2 / T2)); out.mWrist = lim(servo(s, m, 'wrist', WW, -(q1 + q2), 0, 6, 0.4, 0)); m.tilt = q1 + q2 + q3;
}
const MH = 19.7, MS = 7.7, MSC = 0.9, MBC = 3.6, T1 = 1000, T2 = 800, WW = 544.5 / 20; // kg at the wrist, of the stick; moments of stick and boom about their pins
const AXIS = 0.305, REACH = 1.36, LOW = 0.105, NEAR = 0.66, HIGH = 0.36, AIM = 0.55, GAPF = 0.95; // the turret stands this far behind the point that the sensors give; how far from it a machine can be struck; height of the saw when it strikes

// Lying on a side or on the back. The machine does not feel which side is down, so the crane first goes limp and falls to it; then it stretches against the floor on that side and pushes the frame up on its feet. From the back it first heaves itself on a side.
function rise(s, m, out) {
  const now = s.hinges.slew.angle / DEG, back = s.me.up < BACK; let r, z; m.fell++; walk(s, m, 0, 0, out); m.lie = m.lie || 1;
  if (m.k === undefined || m.fell === 1) { m.k = 0; m.over = back; } const k = m.k++, turn = () => { out.mSlew = servo(s, m, 'slew', WT, m.lie * SL, 0, 5, 0.55); };
  if (m.over) { // on the back: push off to one side
    const u = clamp((k - A1) / A2, 0, 1); turn(); r = 0.5 + (RB - 0.5) * u; z = 1.1 + (ZB - 1.1) * u; if (!back && k > 5) { m.over = false; m.k = LIMP; m.lie = -m.lie; } else if (k > A1 + A2 + 25) { m.k = 0; m.lie = -m.lie; }
  } else {
    if (k < LIMP) { out.mSlew = 0; r = R0; z = Z0; if (k === LIMP - 1) { const a = Math.abs(now); if (a > 0.3 && a < 2.8) m.lie = Math.sign(now); else m.lie = -m.lie; } }
    else { const q = k - LIMP - A1, u = clamp(q / N1, 0, 1), w = clamp((q - N1) / N2, 0, 1); turn(); r = R0 + (R1 - R0) * u + (1.17 - R1) * w; z = Z0 + (Z1 - Z0) * u + (Z3 - Z1) * w; if (q > N1 + N2 + 20 || (back && q > N1)) { m.k = 0; m.over = back; } }
  }
  crane(s, m, r, z, out); out.mSaw = 0.01; m.st = 'far'; m.yt = now;
}
const RISE = [-0.65, 14, 8, 29, 0.85, 1.44, 0.31, 0.97, 1.17, 1.3, 0.02, 17, 50], [BACK, LIMP, A1, A2, RB, ZB, R0, Z0, R1, Z1, Z3, N1, N2] = RISE, SL = 1.57; // which lean is the back; ticks limp, to turn, to push; reach and height of the push from the back; of the push from a side: start, half way, end; ticks

function tick(s, m) {
  if (m.ph === undefined) { m.ph = 0; m.n = 0; m.was = {}; Object.assign(m, GAIT); } m.n++; const out = {};
  if (typeof TEST !== 'undefined') { const T = TEST(s); walk(s, m, T[0], T[1], out); crane(s, m, T[2] ?? 0.6, T[3] ?? 0.6, out); out.mSlew = servo(s, m, 'slew', WT, T[4] ?? 0, 0, 5, 0.55); out.mSaw = 1; return { motors: out }; }
  const c = Math.cos(s.me.heading), n = Math.sin(s.me.heading), ax = s.me.x - AXIS * c, ay = s.me.y - AXIS * n, lead = 0.12, local = (X, Y) => [(X - ax) * c + (Y - ay) * n, (Y - ay) * c - (X - ax) * n];
  const F = local(s.foe.x + (s.foe.vx - s.me.vx) * lead, s.foe.y + (s.foe.vy - s.me.vy) * lead), D = Math.hypot(F[0], F[1]), bear = Math.atan2(F[1], F[0]), slew = s.hinges.slew.angle / DEG, off = wrap(slew - bear), rate = (slew - (m.sl ?? slew)) * 50; m.sl = slew;
  const spin = s.rotors.saw.speed, ok = s.rotors.saw.ok && s.motors.mSaw.ok; let hit = 0; for (const h of s.hits) if (h.by === 'me') hit += h.energy;
  if (s.me.up < 0.5) m.tip = (m.tip || 0) + 1; else if (s.me.up > 0.8) m.tip = m.fell = 0; if (m.tip > 5) { rise(s, m, out); if (m.n % 25 === 0) log(`fell ${m.fell} up ${s.me.up} lie ${m.lie} slew ${s.hinges.slew.angle} r ${m.hr.toFixed(2)} z ${m.hz.toFixed(2)}`); return { motors: out }; }
  // the crane. Far: the saw waits drawn in. In range: it shoots out low and bites, springs back, shoots again. Too close for that: over the enemy or round it, and into its flank
  if (!m.side) { m.side = 1; m.st = 'far'; m.yt = 0; } m.time = (m.time || 0) + 1; if (hit > 300) { m.blows = (m.blows || 0) + 1; m.last = s.t; }
  const dir = Math.atan2(s.me.y - s.foe.y, s.me.x - s.foe.x), facing = Math.abs(wrap(dir - s.foe.heading)) < 0.75; // does its weapon point at us? then strike past it at the wheels
  const lat = bear + m.side * Math.atan2(facing ? AIM : 0.04, Math.max(D, 0.8)), gap = clamp(0.66 / clamp(D, 0.74, 1.13), 0.4, 1.2), room = (q) => Math.abs(bear + q * gap) < 2.8; let r = NEAR, z = HIGH, want = lat, slam = 0; const go2 = (st) => { m.st = st; m.time = 0; };
  const near = Math.max(0, (m.D0 ?? D) - D) * 50; m.D0 = D; m.near = 0.6 * (m.near || 0) + 0.4 * Math.min(near, 8); // how fast it comes
  if (!ok || D > 4) { m.st = 'far'; want = bear; } else if (D > 2.6 && m.st !== 'lunge') m.st = 'aim';
  else if (m.st === 'far' || m.st === 'back') { if (m.time > 7 && m.hr < NEAR + 0.14) go2('aim'); }
  if (m.st === 'aim') { if (D < 0.98) { go2('round'); m.side = off < 0 ? -1 : 1; if (!room(m.side)) m.side = -m.side; } else if (D - 0.09 * m.near < 1.66 && Math.abs(wrap(slew - lat)) < 0.24 && spin > 0.35 && Math.abs(m.hz - HIGH) < 0.12) go2('lunge'); }
  if (m.st === 'lunge') { const u = Math.min(0.51, 0.1 * m.time); r = NEAR + u; z = Math.max(LOW + 0.03, HIGH - 0.5 * u); want = lat; if (hit > 300 || m.time > 17 || m.hr > 1.13) { if (hit > 300) m.side = -m.side; m.lunges = (m.lunges || 0) + 1; go2('back'); r = NEAR; } }
  if (m.st === 'round') { r = clamp(D, 0.8, 1.13); want = bear + m.side * gap; const out1 = off * m.side; z = out1 < gap * 0.7 ? 0.42 : LOW; if (z > 0.4 && m.hz < 0.32) want = slew; if (out1 > gap * 0.75 && m.hz < LOW + 0.08) go2('swing'); else if (m.time > 60 || D > 1.35) go2('back'); }
  if (m.st === 'swing') { r = clamp(D, 0.8, 1.13); z = LOW; slam = -m.side; if (hit > 300 || m.time > 26 || off * m.side < -0.2) { m.swings = (m.swings || 0) + 1; if (m.swings % 2 === 0 && room(-m.side)) m.side = -m.side; go2(D < 1.15 ? 'round' : 'back'); } }
  if (!ok && D < 2.6) { want = bear; const b = m.n % 34 < 16; r = clamp(D, 0.7, 1.13); z = b ? 0.14 : 0.62; slam = 0; m.st = 'far'; } // the saw is dead: beat with what is left of it
  if (m.flee > 0) { m.st = 'far'; r = 0.95; z = 0.55; slam = 0; want = s.t % 4 < 2 ? 1.5 : -1.5; } // get clear of it. The referee wants to see us move: the crane thrown from side to side turns the frame under it, even on broken legs
  const fast = m.flee > 0 ? 6 : m.st === 'far' && ok ? 1.5 : D > 2.6 ? 2.5 : 5; m.yt = clamp(clamp(want, -2.9, 2.9), m.yt - fast * 0.02, m.yt + fast * 0.02); if (slam) m.yt = slew; out.mSlew = slam ? slam : servo(s, m, 'slew', WT, m.yt, 0, 5, 0.55); crane(s, m, r, z, out); out.mSaw = 1;
  // the legs: face it, keep it against the blade; the referee counts a walker that is touched, so step clear in time
  const rear = Math.abs(bear) > 1.75, face = rear ? wrap(bear + PIv) : bear; let go = clamp(2.5 * (D - GAPF), -1.4, 1.6), turn = clamp(4 * face, -5, 5); if (Math.abs(face) > 0.9) go *= 0.3; // it walks as well backwards: the crane reaches all round
  if (s.me.count >= 4 || m.flee > 0) { m.flee = m.flee > 0 ? m.flee - 1 : 100; go = -1.6; turn = 0; if (s.me.count === 0 && m.flee > 5) m.flee = 5; }
  if (rear) go = -go;
  { const X = s.me.x + Math.sign(go) * 0.9 * c, Y = s.me.y + Math.sign(go) * 0.9 * n; if (Math.max(Math.abs(X), Math.abs(Y)) > 5.3 && (X * c + Y * n) * go > 0) go = -Math.sign(go) * 0.9; } // not into the wall
  walk(s, m, go, turn, out);
  if (m.n % 25 === 0) log(`D ${D.toFixed(2)} bear ${bear.toFixed(2)} off ${off.toFixed(2)} ${m.st}${m.side} r ${(m.hr ?? 0).toFixed(2)}/${r.toFixed(2)} z ${(m.hz ?? 0).toFixed(2)}/${z.toFixed(2)} tilt ${(m.tilt ?? 0).toFixed(2)} blows ${m.blows || 0} lunges ${m.lunges || 0} swings ${m.swings || 0} go ${go.toFixed(1)} turn ${turn.toFixed(1)} cnt ${s.me.count}`);
  return { motors: out };
}
