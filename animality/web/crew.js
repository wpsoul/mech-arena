// The camera crew: eight tripods along the walls, each with a long lens. A tripod never moves. It turns and zooms smoothly and follows the fight with a very short lead
// (a person does not know that a robot is about to fly). The picture cuts to another tripod only in a quiet moment: the director looks ahead and takes the tripod that will see the coming blows well.
import * as THREE from 'three';
const STANDS = Array.from({ length: 8 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 4,
    r = i % 2 ? 5.95 : 5.75,
    z = [1.05, 1.7, 1.25, 1.95, 1.0, 1.75, 1.3, 1.9][i];
  return { p: new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, z), az: a + Math.PI };
});
const AIR = 0.7,
  STEP = 0.1,
  TICK = 0.25,
  LEAD = 1.2,
  HOLD = 3,
  CUT = 7,
  CROSS = 9,
  ROUGH = 12,
  wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)),
  near = (d) => Math.max(0, 3.0 - d) * 1.8 + Math.max(0, 2.2 - d) * 4;

export class Crew {
  constructor() {
    this.clear();
  }
  clear() {
    this.path = [];
    this.plans = {};
    this.hits = [];
    this.breaks = [];
  }
  to(j, k) {
    for (const T of this.breaks) {
      const b = Math.round(T / STEP);
      if (k < b && j >= b) j = b - 1;
      else if (k >= b && j < b) j = b;
    }
    return j;
  } // the referee sets the robots back at time T: nobody looks across that moment
  put(a, b) {
    const o = this.path[this.path.length - 1];
    this.path.push([a ?? o?.[0] ?? new THREE.Vector3(), b ?? o?.[1] ?? new THREE.Vector3()]);
  } // where the two robots are, every tenth of a second
  at(k) {
    return this.path[Math.max(0, Math.min(this.path.length - 1, k))];
  }
  see(S, p) {
    const x = p.x - S.p.x,
      y = p.y - S.p.y,
      d = Math.max(0.4, Math.hypot(x, y));
    return { a: wrap(Math.atan2(y, x) - S.az), d, z: p.z - S.p.z };
  }
  know(t, energy) {
    if (energy > 150) this.hits.push([t, energy]);
  } // a blow that will come: the fight is computed ahead of the picture, so the crew hears of it in time
  cost(i, side, k, wide) {
    // how badly this tripod sees one moment
    const S = STANDS[i],
      P = this.at(k),
      N = this.at(this.to(k + 3, k)),
      a = this.see(S, P[side ?? 0]),
      b = this.see(S, P[side === null ? 1 : 1 - side]),
      a2 = this.see(S, N[side ?? 0]),
      b2 = this.see(S, N[side === null ? 1 : 1 - side]),
      gap = Math.abs(wrap(a.a - b.a)),
      hides = (x) => (gap < 0.17 && x > 0.6 ? 1 - gap / 0.17 : 0),
      turn = Math.abs(side === null ? wrap(a2.a - a.a) + wrap(b2.a - b.a) : 2 * wrap(a2.a - a.a)) / 0.6;
    let v;
    if (side === null) {
      const span = (gap + 0.6 / a.d + 0.6 / b.d) / wide,
        L = Math.max(0.6, Math.hypot(P[0].x - P[1].x, P[0].y - P[1].y));
      v =
        0.3 * span +
        (wide < 1 ? 16 : 4) * Math.max(0, span - 0.92) +
        near(Math.min(a.d, b.d)) +
        (a.d + b.d) * 0.08 +
        Math.min(1, Math.abs(a.d - b.d) / L) * 0.9 +
        hides(Math.abs(a.d - b.d)) * 0.5;
    } // best from the side: then the place where they meet is in plain sight
    else v = near(a.d) + a.d * 0.09 + hides(a.d - b.d);
    return v + Math.max(0, turn - 0.35) * 0.9; // and it should not have to whip round
  }
  calm(q) {
    // what a cut costs at this tick: little in a quiet moment, more between two light touches, and none is allowed near a blow, while a robot flies, or before it is known what comes next
    const t = q * TICK;
    if (this.broke(q)) return 0;
    if ((this.path.length - 1) * STEP < t + LEAD) return Infinity;
    let c = CUT;
    for (const [x, e] of this.hits) {
      if (e > 600 ? t > x - 0.9 && t < x + (e > 1500 ? 1.4 : 0.9) : t > x - 0.35 && t < x + 0.45) return Infinity;
      if (t > x - LEAD && t < x + 1) c = CUT + ROUGH;
    }
    for (let k = Math.round(t / STEP) - 4; k <= Math.round(t / STEP) + 6; k++) {
      const [a, b] = this.at(this.to(k, Math.round(t / STEP)));
      if (Math.max(a.z, b.z) > 0.85) return Infinity;
    }
    return c;
  }
  broke(q) {
    return this.breaks.some((T) => Math.round(T / TICK) === q);
  }
  stand(mode, t, wide) {
    // which tripod, chosen by looking up to twenty seconds ahead
    const key = `${mode}${wide < 1 ? 't' : 'w'}`,
      plan = (this.plans[key] ??= { P: [], C: [] }),
      { P, C } = plan,
      side = mode === 'A' ? 0 : mode === 'B' ? 1 : null,
      q = Math.max(0, Math.floor(t / TICK)),
      half = (S, k) => {
        const [a, b] = this.at(k);
        return Math.sign((b.x - a.x) * (S.p.y - a.y) - (b.y - a.y) * (S.p.x - a.x));
      };
    while (P.length <= q) {
      const n = P.length,
        end = Math.min(n + 80, Math.max(n + 1, Math.floor(((this.path.length - 4) * STEP) / TICK))),
        at = (m) => Math.round((m * TICK) / STEP);
      for (let m = n; m < end; m++) C[m] ??= STANDS.map((_, i) => this.cost(i, side, at(m), wide));
      let V = STANDS.map(() => 0);
      const cur = P[n - 1],
        best = (m, i, W, cut) => {
          let to = i,
            c = W[i];
          for (let j = 0; j < 8; j++)
            if (j !== i) {
              const x = W[j] + cut + (side === null && half(STANDS[i], at(m)) !== half(STANDS[j], at(m)) ? CROSS : 0);
              if (x < c) {
                c = x;
                to = j;
              }
            }
          return [c, to];
        };
      for (let m = end - 1; m > n; m--) {
        const cut = this.calm(m),
          W = V.map((v, i) => v + C[m][i]);
        V = cut < Infinity ? W.map((_, i) => best(m, i, W, cut)[0]) : W;
      }
      const W = V.map((v, i) => v + C[n][i]);
      if (!cur) {
        if (side === null)
          STANDS.forEach((S, i) => {
            const [a, b] = this.at(at(n));
            if (wrap(this.see(S, a).a - this.see(S, b).a) < 0) W[i] += 12;
          });
        /* the red one stands on the left, as in the bar above */ P.push({ s: W.indexOf(Math.min(...W)), since: 0 });
        continue;
      }
      const fresh = this.broke(n),
        cut = fresh || n * TICK - cur.since > HOLD ? this.calm(n) : Infinity,
        to = cut < Infinity ? best(n, cur.s, W, cut)[1] : cur.s;
      P.push(to === cur.s && !fresh ? cur : { s: to, since: n * TICK });
    }
    return P[q];
  }
  shot(mode, t, aspect) {
    // where to stand, where to point and how far to zoom at time t
    if (!this.path.length) return null;
    const tall =
        aspect < 0.9
          ? Math.tan((38 * Math.PI) / 180)
          : Math.max(Math.tan((24 * Math.PI) / 180), Math.min(Math.tan((36 * Math.PI) / 180), 0.8 / aspect)),
      wide = 2 * Math.atan(tall * aspect),
      { s, since } = this.stand(mode, t, wide),
      S = STANDS[s],
      sides = mode === 'A' ? [0] : mode === 'B' ? [1] : [0, 1],
      m = sides.length > 1 ? 1.05 : 1.15,
      here = Math.floor(t / STEP + 1e-6),
      k0 = Math.round(t / STEP);
    let A = 0,
      E = 0,
      D = 0,
      W = 0,
      Z = 0,
      U = 0;
    const list = [];
    for (let k = k0 - 16; k <= k0 + 16; k++) {
      let lo = 9,
        hi = -9,
        bot = 9,
        top = -9,
        dn = 99,
        df = 0;
      for (const i of sides) {
        const v = this.see(S, this.at(this.to(k, here))[i]);
        lo = Math.min(lo, v.a - m / v.d);
        hi = Math.max(hi, v.a + m / v.d);
        bot = Math.min(bot, (v.z - 0.6) / v.d);
        const up = Math.max(0, Math.min(1.2, v.z + S.p.z - 0.65));
        /* a flying robot gets air above it */ top = Math.max(top, (v.z + 0.5 + AIR * 0.6 * up) / v.d);
        dn = Math.min(dn, v.d);
        df = Math.max(df, v.d);
      }
      const x = k * STEP - t,
        w = Math.exp((-x * x) / (x > 0 ? 0.2 : 0.34)),
        u = Math.exp((-x * x) / (x > 0 ? 0.07 : 0.2)),
        az = (lo + hi) / 2,
        el = Math.atan((bot + top) / 2);
      A += az * w;
      E += el * w;
      D += (dn * 0.65 + df * 0.35) * w;
      W += w;
      list.push([az, el, (hi - lo) / 2, (Math.atan(top) - Math.atan(bot)) / 2, u]);
    }
    A /= W;
    E /= W;
    D /= W;
    for (const [az, el, hx, hy, u] of list) {
      const need = Math.max(Math.tan(Math.min(1.3, hx + Math.abs(az - A))) / aspect, Math.tan(Math.min(1.2, hy + Math.abs(el - E))));
      Z += u * need ** 4;
      U += u;
    }
    return {
      id: `${s} ${since}`,
      pos: S.p,
      aspect,
      tall,
      az: S.az + A,
      el: E,
      dist: D,
      tan: Math.min(tall, Math.max(Math.tan((6.2 * Math.PI) / 180), (Z / U) ** (1 / 4) * 1.02)),
    };
  }
}

export function follow(v, s, dt) {
  // the operator's hands: smooth, and never faster than a person turns a heavy camera; when the robots are quicker, the lens goes wider
  const k = 1 - Math.exp(-dt * 10),
    lag = wrap(s.az - v.az),
    step = lag * k,
    top = 1.25 * dt;
  v.az += Math.max(-top, Math.min(top, step));
  v.el += (s.el - v.el) * k;
  v.d += (s.dist - v.d) * k;
  const wide = Math.abs(lag) > 0.12 ? Math.tan(Math.min(1.2, Math.atan(s.tan * s.aspect) * 0.8 + Math.abs(lag))) / s.aspect : 0;
  v.tan += (Math.min(s.tall, Math.max(s.tan, wide)) - v.tan) * k;
}
