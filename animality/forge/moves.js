// The show of movements for the take "Moves". Change it freely: it is an ordinary program.js (see SKILL.md), 15 seconds long.
const SHOW = [
  [1.0, 'Stands', () => ({ move: [0, 0, 0] })],
  [2.2, 'Walks', () => ({ move: [1, 0, 0] })],
  [2.6, 'Runs', () => ({ move: [9, 0, 1.6] })],
  [1.8, 'Goes sideways', () => ({ move: [0, 1.4, 0] })],
  [1.6, 'Turns', () => ({ move: [0, 0, 2.6] })],
  [0.6, 'Crouches', (s) => ({ move: [0, 0, 0], height: s.me.height * 0.7 })],
  [
    1.8,
    'Leaps',
    (s, k, m) => (m.leapt ? { move: [0, 0, 0] } : ((m.leapt = true), { move: [0, 0, 0], jump: { to: [1.4, 0, 0.5], time: 0.5 } })),
  ],
  [
    3.4,
    'Strikes',
    (s, k) => {
      // the front feet strike in turn, every other limb goes through its whole range
      const legs = {},
        on = s.me.legs.filter((l) => /^[lr]1$/.test(l.name) && l.ok),
        l = on[Math.floor(k * 2.5) % 2],
        hit = (k * 2.5) % 1;
      if (l && s.me.mode === 'walk')
        legs[l.name] = { at: [l.hip[0] + (hit < 0.5 ? 0.15 : 0.55), l.hip[1] * 0.8, hit < 0.5 ? 0.6 : 0.3], speed: 12 };
      const limbs = {};
      for (const [n, b] of Object.entries(s.me.limbs))
        limbs[n] = { joints: b.joints.map((_, i) => 0.9 * Math.sin(k * 5 + i * 0.7)), speed: 12 };
      return { move: [0, 0, 0], legs, limbs };
    },
  ],
];
function tick(s, m) {
  let t = s.time;
  for (const [long, name, go] of SHOW) {
    if (t < long) return { ...go(s, t, m), say: name };
    t -= long;
  }
  return { move: [0, 0, 0] };
}
