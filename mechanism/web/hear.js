// What is heard in this battle: steel on steel by the energy of the blow, weapons that howl as they spin up, wheel motors, cylinders. All of it comes from the recorded fight, so a replay sounds the same.
import { Vector3 as V3, Quaternion as Q } from 'three';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)),
  side = (s) => (s === 'B' ? 1 : 0);
export class Hear {
  constructor(sound) {
    this.sound = sound;
    this.t = -1;
    this.i = 0;
    this.x = new V3();
    this.roll = [0, 0];
    this.push = [0, 0];
  }
  tone(stage, s) {
    const kg = stage.bots[s]?.model?.stats?.mass ?? 110;
    return clamp((110 / kg) ** 0.33 * (s ? 0.94 : 1.05), 0.75, 1.4);
  } // a heavy robot sounds deeper
  spot(stage, s) {
    const n = stage.frames.length,
      p = n ? stage.spot(s, Math.min(n - 1, Math.floor(stage.idx(this.t)))) : null;
    return p ? (p.isVector3 ? p.toArray() : Array.isArray(p) ? p : [p.x ?? 0, p.y ?? 0, p.z ?? 0.2]) : [s ? 2 : -2, 0, 0.2];
  }
  step(stage, t, { tempo = 1, live = true, dt = 1 / 60, when } = {}) {
    const S = this.sound;
    if (!S.ready || !stage.frames.length) {
      if (S.ready) {
        S.step();
        S.still();
      }
      this.t = t;
      return;
    }
    when ??= S.now();
    const c = stage.cam;
    this.x.setFromMatrixColumn(c.matrixWorld, 0);
    const go = live && t > this.t && t - this.t < 0.4;
    S.step({ when, tempo: go ? tempo : S.tempo, ear: { p: c.position.toArray(), r: this.x.toArray() } });
    const E = stage.events;
    if (!go) {
      if (t !== this.t || !live) {
        this.i = E.length;
        while (this.i > 0 && E[this.i - 1].t > t) this.i--;
      }
      S.still(when);
      this.t = t;
      return;
    }
    if (this.of !== E) {
      this.of = E;
      this.i = 0;
      this.feet = [{}, {}];
    }
    while (this.i < E.length && E[this.i].t <= t) {
      const e = E[this.i++];
      if (e.t > this.t - 0.05) this.tell(stage, e, when);
    }
    const d = t - this.t;
    this.t = t;
    this.since = (this.since ?? 1) + d;
    if (this.since > 0.045) {
      this.run(stage, t, this.since, when);
      this.since = 0;
    }
  }
  tell(stage, e, when) {
    const S = this.sound,
      me = side(e.side),
      he = e.foe ? side(e.foe) : me,
      at = e.at ?? this.spot(stage, me),
      p = (name, gain, o = {}) => S.play(name, { gain, at, when, ...o }),
      E = e.energy ?? 0,
      r = this.tone(stage, he);
    const hit = (name, gain, o = {}) => p(name, gain, { group: 'hit', gap: 0.2, rate: r, ...o }); // of blows that fall together the hardest is heard
    if (e.type === 'hit') {
      const g = clamp((E / 9000) ** 0.42, 0.06, 1);
      if (e.on === 'floor') {
        p('slam', g * 0.6, { gap: 0.3 });
        return void p('scrape', 0.2, { gap: 0.4 });
      }
      if (E < 12) return;
      if (E < 160) {
        if (e.slide) p('scrape', 0.05 + 0.13 * Math.sqrt(E / 160), { rate: r, gap: 0.9, under: true, room: 0.2 });
        else p('clank', 0.06 + 0.22 * Math.sqrt(E / 160), { rate: r, gap: 0.4, under: true, room: 0.2, group: 'touch' });
      } else if (E < 2600) {
        if (hit('clang', g)) p(e.slide ? 'grind' : 'step', g * 0.5, { gap: 0.4 });
      } else {
        const big = !(when - this.big < 0.4);
        if (hit(big ? 'crash' : 'clang', g, { room: 0.8 })) {
          if (big) {
            this.big = when;
            p('clang', g * 0.5, { rate: r * 0.9, group: 'body' });
          }
          p('slam', g * 0.4, { rate: 0.9, gap: 0.3 });
          p('grind', e.slide ? 0.45 : 0.25, { gap: 0.6 });
          p('fizz', 0.35, { gap: 0.5, when: when + 0.03 });
        }
      }
    } else if (e.type === 'bump' || e.type === 'slam') {
      const g = clamp((E / 2200) ** 0.5, 0.03, 1);
      if (e.type === 'slam') {
        if (E > 260) p('slam', g * 0.8, { gap: 0.25, room: 0.7 });
        else p('step', clamp(g * 0.7, 0.04, 0.3), { gap: 0.2, group: 'floor', under: true, room: 0.3 });
      } else if (E > 420) {
        hit('clang', g * 0.9);
        if (E > 1500) p('crash', g * 0.5, { rate: r * 0.9, gap: 0.6 });
      } else if (g > 0.12) hit('clank', g * 0.8, { room: 0.3 });
    } else if (e.type === 'broke') {
      p('tear', 0.75, { top: true, gap: 0.4 });
      p('crash', 0.6, { rate: this.tone(stage, me), gap: 0.4 });
    } else if (e.type === 'hole') {
      p('tear', 0.8, { rate: 0.95, top: true, gap: 0.4 });
      p('clang', 0.4, { gap: 0.3 });
    } else if (e.type === 'dead') {
      p(/tank|gas/i.test(e.what ?? '') ? 'hiss' : 'zap', 0.8, { room: 0.7, top: true });
      p('fizz', 0.8);
    } else if (e.type === 'tooth' || e.type === 'shaft') {
      p('clang', 0.7, { rate: 1.15 });
      p('fizz', 0.4);
    } else if (e.type === 'flipped') {
      p('slam', 0.7);
    }
  }
  joints(stage, s, m, a, f, k, h, at, r, ease, when) {
    // motors in the joints whine by their speed, and a leg is heard when its foot comes down
    const body = (id) => {
        const w = stage.where[s]?.[m.byId[id]?.index];
        if (!w) return null;
        let n = w[0][1];
        for (const [i, y] of w) if (i <= k) n = y;
        return n;
      },
      q0 = new Q(),
      q1 = new Q(),
      v = new V3(),
      turnOf = (x, y) =>
        q0
          .set(x[4], x[5], x[6], x[7])
          .invert()
          .multiply(q1.set(y[4], y[5], y[6], y[7]))
          .clone();
    let sum = 0,
      n = 0;
    for (const j of m.hinges) {
      if (!j.drive) continue;
      const ia = body(j.a),
        ib = body(j.b);
      if (ia == null || ib == null || ia === ib) continue;
      const x0 = a.m.get(ia),
        y0 = a.m.get(ib),
        x1 = f.m.get(ia),
        y1 = f.m.get(ib);
      if (!x0 || !y0 || !x1 || !y1) continue;
      const w = turnOf(x0, y0).angleTo(turnOf(x1, y1)) / Math.max(0.004, h);
      if (w < 40) {
        sum += Math.min(8, w);
        n++;
      }
      if (m.hinges.some((o) => o !== j && o.a === j.b) || m.wheels.some((o) => body(m.parts[o.part]?.id ?? o.part) === ib)) continue;
      const F = ((this.feet ??= [{}, {}])[s][ib] ??= (() => {
        let low = null;
        m.parts.forEach((p, i) => {
          if (p.min && body(p.id) === ib && (!low || p.min[2] < low[2]))
            low = [(p.min[0] + p.max[0]) / 2000, (p.min[1] + p.max[1]) / 2000, p.min[2] / 1000];
        });
        return { at: low, v: 0 };
      })());
      if (!F.at) continue;
      const tip = (P) =>
          v
            .fromArray(F.at)
            .applyQuaternion(q0.set(P[4], P[5], P[6], P[7]))
            .add(new V3(P[1], P[2], P[3]))
            .clone(),
        p0 = tip(y0),
        p1 = tip(y1),
        sp = p0.distanceTo(p1) / Math.max(0.004, h);
      if (p1.z < 0.05 && sp < 0.35 && F.v > 0.7 && !(F.t > this.t - 0.16)) {
        F.t = this.t;
        this.sound.play(F.v > 1.6 ? 'step' : 'tap', {
          gain: clamp(0.04 + 0.05 * F.v, 0, 0.24),
          rate: r * 1.05,
          at: p1.toArray(),
          when,
          gap: 0.25,
          room: 0.2,
          under: true,
          group: `feet${s}`,
        });
      }
      F.v += (sp - F.v) * 0.6;
    }
    const go = n ? sum / n : 0,
      u = (this.arm ??= [0, 0]);
    u[s] += (go - u[s]) * ease;
    const x = u[s];
    if (m.hinges.some((j) => j.drive))
      this.sound.going(`j${s}`, 'servo', {
        at,
        when,
        gain: x < 0.1 ? 0 : 0.04 + 0.045 * Math.min(4, x),
        rate: r * (0.7 + 0.14 * Math.min(6, x)),
        dull: 1300 + 1100 * x,
      });
  }
  run(stage, t, d, when) {
    // weapons, wheels and cylinders
    const n = stage.frames.length,
      k = clamp(Math.floor(stage.idx(t)), 0, n - 1),
      a = stage.frames[Math.max(0, k - 2)],
      f = stage.frames[k],
      h = f.t - a.t;
    if (stage.breaks?.some((b) => b.frame > k - 2 && b.frame <= k)) return;
    for (const s of [0, 1]) {
      const m = stage.bots[s]?.model,
        x = f.r[s],
        y = a.r[s];
      if (!m || !x) continue;
      const at = this.spot(stage, s),
        r = this.tone(stage, s),
        ease = 1 - Math.exp(-d * 14);
      m.rotors.forEach((q, i) => {
        const w = Math.abs(x.rotors[i]?.[1] ?? 0),
          v = w * q.rmax,
          u = clamp(v / 75, 0, 1.4),
          up = Math.max(0, w - Math.abs(y.rotors[i]?.[1] ?? 0)) / Math.max(0.01, h) / Math.max(40, q.top);
        this.sound.going(`w${s}${i}`, 'blade', {
          at,
          when,
          gain: v < 0.6 ? 0 : 0.04 + 0.22 * u ** 1.4 + 0.12 * clamp(up, 0, 1),
          rate: clamp((0.35 + 0.75 * u) * (0.12 / Math.max(0.05, q.rmax)) ** 0.25, 0.25, 1.6),
          dull: 700 + 120 * v,
          lag: 0.06,
        });
      }); // the faster its rim, the higher and louder it howls
      let turn = 0;
      if (h > 0.004) {
        x.wheels.forEach((w, i) => {
          let z = w - (y.wheels[i] ?? w);
          z -= Math.round(z / (2 * Math.PI)) * 2 * Math.PI;
          turn += (Math.abs(z) / h) * (m.wheels[i]?.radius ?? 0.1);
        });
        turn /= Math.max(1, x.wheels.length);
        let c = 0;
        x.rams.forEach((l, i) => {
          c += Math.abs(l - (y.rams[i] ?? l)) / h;
        });
        if (c > 0 && c < 1) c *= 1000;
        if (c > 900 && !(this.shot?.[s] > t - 0.4)) {
          (this.shot ??= [])[s] = t;
          this.sound.play('hiss', { gain: 0.55, at, when, rate: 1.1 });
          this.sound.play('clank', { gain: 0.4, at, when, rate: r * 0.9 });
        }
        this.push[s] += (clamp(c / 160, 0, 1.3) - this.push[s]) * ease;
      }
      const v = (this.roll[s] += (turn - this.roll[s]) * ease),
        c = this.push[s];
      this.sound.going(`m${s}`, 'wheels', {
        at,
        when,
        gain: v < 0.05 ? 0 : 0.05 + 0.045 * Math.min(5, v),
        rate: r * (0.5 + 0.17 * Math.min(6, v)),
        dull: 900 + 700 * v,
      });
      if (m.hinges.length) this.joints(stage, s, m, a, f, k, h, at, r, ease, when);
      if (m.rams.length)
        this.sound.going(`r${s}`, 'pump', { at, when, gain: 0.26 * Math.min(1.2, c), rate: r * (0.8 + 0.3 * c), dull: 900 + 3600 * c });
    }
  }
}
