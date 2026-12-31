// Rake, a brittle star. It rows: the two oars pull while the fore arms and the aft arm swing, then these three haul and push while the oars swing. Either side up.
const R = 0.33, L1 = 0.5, RT = 0.09;
const ARMS = [
  { n: 'l.fore', a: 0.628, m: 1, lo: -0.5, hi: 1.9, ph: 0.5, home: [0.86, 0.62] },
  { n: 'r.fore', a: -0.628, m: -1, lo: -0.5, hi: 1.9, ph: 0.5, home: [0.86, -0.62] },
  { n: 'l.oar', a: 1.885, m: 1, lo: 0.75, hi: 2.99, ph: 0, home: [-0.16, 1.06] },
  { n: 'r.oar', a: -1.885, m: -1, lo: 0.75, hi: 2.99, ph: 0, home: [-0.16, -1.06] },
  { n: 'aft', a: Math.PI, m: 0, lo: -1.15, hi: 1.15, ph: 0.5, home: [-1.08, 0] },
];
const F = 2.1, DUTY = 0.6, LIFT = 0.13, SINK = 0.02;
// angles of an arm that bring its hook to p = [x, y, z over the floor], seen from the robot; wave bends the arm sideways
function solve(A, p, h, up, wave, HK = -0.35, curl = -wave * 0.7) {
  const TX = 0.39 + 0.25 * Math.cos(HK), TZ = 0.25 * Math.sin(HK), L2 = Math.hypot(TX, TZ), DEL = Math.atan2(TZ, TX);
  const y = p[1] * up, hx = R * Math.cos(A.a), hy = R * Math.sin(A.a), vx = p[0] - hx, vy = y - hy, z = p[2] - h;
  let psi = Math.atan2(vy, vx), q = A.m > 0 ? psi : A.m < 0 ? -psi : wrap(psi - Math.PI);
  if (A.m && q < -2) q += 2 * Math.PI; q = clamp(q - 0.55 * wave, A.lo, A.hi);
  const r = Math.max(0.05, Math.hypot(vx, vy) - RT), d = clamp(Math.hypot(r, z), 0.25, L1 + L2 - 0.01);
  const lift = Math.atan2(z, r) + Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
  const bend = Math.acos(clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1)) - Math.PI - DEL;
  const k = up * (A.m ? 1 : -1);
  return [q, lift * k, wave, bend * k, curl, HK * k];
}
const ORDER = ['computer', 'valves', 'battery', 'pump', 'accumulator'];
function tick(s, m) {
  const me = s.me, e = s.enemy, t = s.time, o = { limbs: {} }, up = me.up < 0 ? -1 : 1, d = e.distance, dt = 0.02, h = me.height;
  m.ph ??= 0; m.v ??= [0, 0]; m.w ??= 0; m.hit ??= {}; m.hc ??= 0.26;
  const gears = ORDER.filter((g) => e.gear[g] > 0 && e.inside[g]).map((g) => ({ g, p: e.inside[g] }));
  const bones = []; // places on the legs and arms of the other one that can be hooked
  for (const l of e.legs) if (l.ok) for (const f of [0.2, 0.5]) bones.push([0, 1, 2].map((i) => l.knee[i] * (1 - f) + l.foot[i] * f), [0, 1, 2].map((i) => l.hip[i] * (1 - f) + l.knee[i] * f));
  for (const L of Object.values(e.limbs)) for (const q of L.places ?? [L.tip]) if (q) bones.push(q);
  const ridden = e.at[2] > h + 0.22 && d < 0.75, near = d < 1.9;
  // the place on the other one that is easiest for the beak
  let best = null; for (const q of bones) { const r = Math.hypot(q[0], q[1]), a = Math.atan2(q[1], q[0]), v = r + Math.abs(a) * 0.45 + Math.abs(q[2] - h) * 1.2; if (!best || v < best.v) best = { q, r, a, v }; }
  if (!best || d > 2.2) best = { q: e.at, r: d, a: e.angle };
  const bit = me.limbs['l.beak']?.in || me.limbs['r.beak']?.in;
  let want = [clamp((best.r - 0.45) * 3, -0.8, 2.1), clamp(best.q[1] * 1.2, -0.6, 0.6)], turn = clamp(best.a * 4, -2.2, 2.2), height = near ? clamp(best.q[2], 0.18, 0.27) : 0.26;
  if (Math.abs(best.a) > 1) want[0] = 0;
  if (bit) { want = [-0.9, 0]; turn = 1.8 * Math.sin(t * 7); } // hold on, haul and saw
  if (ridden) { want = [0.8 * Math.sin(t * 5), 0]; turn = 1.5 * Math.sin(t * 3); height = 0.2; }
  const k = 0.07; m.v[0] += (want[0] - m.v[0]) * k; m.v[1] += (want[1] - m.v[1]) * k; m.w += (turn - m.w) * k; m.hc += (height - m.hc) * 0.1;
  m.ph = (m.ph + F * dt) % 1;
  const T = DUTY / F; let busy = 0;
  for (const A of ARMS) {
    const hip = [R * Math.cos(A.a), up * R * Math.sin(A.a)], H = m.hit[A.n] ??= { t0: -9 }, u = (m.ph + A.ph) % 1;
    // what this arm can reach with a blow
    const reach = (q) => Math.hypot(q[0] - hip[0], q[1] - hip[1], q[2] - h), side = (q) => Math.abs(wrap(Math.atan2(q[1] - hip[1], q[0] - hip[0]) - up * A.a)), can = (q) => { const r = reach(q); return r < 1.12 && (ridden || r > 0.3) && side(q) < (ridden ? 9 : 1.15); };
    const free = A.ph === 0.5 && A.n !== 'aft' ? near : ridden;
    if (free && t - H.t0 > 0.62 && busy < (ridden ? 3 : 2)) { // choose a new target
      const G = gears.filter((g) => can(g.p)).sort((a, b) => reach(a.p) - reach(b.p))[0], B = bones.filter(can).sort((a, b) => reach(a) - reach(b))[0];
      const other = A.n === 'l.fore' ? m.hit['r.fore'] : A.n === 'r.fore' ? m.hit['l.fore'] : null;
      if ((G || B) && !(other && t - other.t0 < 0.3)) { H.t0 = t; H.g = G?.g; H.b = G ? null : B; }
    }
    const a = t - H.t0;
    if (free && a < 0.62) {
      busy++;
      const q = H.g && e.inside[H.g] ? e.inside[H.g] : bones.slice().sort((x, y) => reach(x) - reach(y))[0];
      if (q) {
        const n = Math.hypot(q[0] - hip[0], q[1] - hip[1]) || 1, c = [(q[0] - hip[0]) / n, (q[1] - hip[1]) / n]; let p, sp = 20;
        if (H.g) { // the hook comes down like a pickaxe
          if (a < 0.26) p = [q[0] - c[0] * 0.08, q[1] - c[1] * 0.08, Math.max(q[2] + 0.6, h + 0.6)];
          else if (a < 0.48) p = [q[0] + c[0] * 0.02, q[1] + c[1] * 0.02, q[2] - 0.2];
          else p = [q[0] - c[0] * 0.3, q[1] - c[1] * 0.3, q[2] - 0.05];
          o.limbs[A.n] = { joints: solve(A, p, h, up, 0, -1.4), speed: sp, strength: 1 };
        } else { // round the leg from outside, then haul it to the beak
          const w = A.m * up;
          if (a < 0.24) p = [q[0] + 0.12, q[1] + 0.2 * w, q[2] + 0.12]; else p = [Math.min(q[0], 0.62), 0.05 * w, q[2]];
          o.limbs[A.n] = { joints: solve(A, p, h, up, a < 0.24 ? 0.5 : -0.5, -0.5, a < 0.24 ? 0.3 : -1.2), speed: sp, strength: 1 };
        } continue;
      }
    }
    const hx = near && A.ph === 0 ? A.home[0] + 0.3 : A.home[0], home = [hx, A.home[1]];
    const vx = m.v[0] - m.w * home[1], vy = m.v[1] + m.w * home[0]; let f, z, wave = 0;
    if (u < DUTY) { f = 0.5 - u / DUTY; z = -SINK; } else { const c = (u - DUTY) / (1 - DUTY); f = -0.5 + (c * c * (3 - 2 * c)); z = LIFT * Math.sin(Math.PI * c) - SINK * (1 - Math.sin(Math.PI * c)); wave = 0.35 * Math.sin(Math.PI * c); }
    o.limbs[A.n] = { joints: solve(A, [home[0] + vx * T * f, home[1] + vy * T * f, z], m.hc, up, wave), speed: 16, strength: 1 };
  }
  // the beak opens for whatever comes before it and snaps shut
  const food = [...bones, ...gears.map((g) => g.p)].some((q) => q[0] > 0.36 && q[0] < 0.62 && Math.abs(q[1]) < 0.13 && Math.abs(q[2] - h) < 0.2);
  if (food && t > (m.snap ?? 0) + 0.7) m.snap = t; const open = t - (m.snap ?? -9) < 0.4 || (bit && t - m.snap < 1.6) ? -0.3 : 0.75;
  o.limbs['l.beak'] = { joints: [open], speed: 12 }; o.limbs['r.beak'] = { joints: [open], speed: 12 };
  return o;
}
