// What is heard in this battle: strikes, bites, torn plates, feet on the steel floor, oil in the valves. All of it comes from the recorded fight, so a replay sounds the same.
import { Vector3 as V3 } from 'three';
const HZ = 100,
  clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export class Hear {
  constructor(sound) {
    this.sound = sound;
    this.t = -1;
    this.i = 0;
    this.feet = [new Map(), new Map()];
    this.flow = [0, 0];
    this.tip = new V3();
    this.x = new V3();
  }
  tone(stage, side) {
    const kg = stage.bots[side].body.mass ?? 200;
    return clamp((200 / kg) ** 0.33 * (side ? 0.93 : 1.05), 0.7, 1.5);
  } // a heavy robot sounds deeper
  step(stage, t, { tempo = 1, live = true, dt = 1 / 60, when } = {}) {
    const S = this.sound;
    if (!S.ready || !stage.frames.length) {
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
        for (const f of this.feet) f.clear();
      }
      S.still(when);
      this.t = t;
      return;
    }
    if (this.of !== E) {
      this.of = E;
      this.i = 0;
    }
    while (this.i < E.length && E[this.i].t <= t) {
      const e = E[this.i++];
      if (e.t > this.t - 0.05) this.tell(stage, e, when);
    }
    const d = t - this.t;
    this.t = t;
    if (d > 1e-5) {
      this.walk(stage, d, when);
      this.since = (this.since ?? 1) + d;
      if (this.since > 0.045) {
        this.oil(stage, t, this.since, when);
        this.since = 0;
      }
    }
  }
  tell(stage, e, when) {
    const S = this.sound,
      at = e.at,
      on = (side) => this.tone(stage, side),
      p = (name, gain, o = {}) => S.play(name, { gain, at, when, ...o }),
      hit = (name, gain, o = {}) => p(name, gain, { group: 'hit', gap: 0.2, ...o }); // of blows that fall together the hardest is heard
    if (e.type === 'blow') {
      const F = e.push * e.speed,
        r = on(e.who);
      if (F < 45) p('tick', 0.05 + F * 0.0022, { rate: r, gap: 0.14, under: true, room: 0.2 });
      else if (F < 120) hit(e.hard ? 'clank' : 'step', 0.12 + (F - 45) * 0.0034, { rate: r * 1.04, room: 0.3 });
      else if (F < 300) {
        const g = 0.42 + (F - 120) * 0.0022;
        if (hit('clang', g, { rate: r })) {
          p('step', g * 0.6, { rate: 0.8 });
          if (e.hard) p('scrape', g * 0.3, { gap: 0.3 });
        }
      } else {
        const big = F > 420 && !(when - this.big < 0.4),
          g = clamp(0.74 + (F - 300) * 0.0005, 0, 1);
        if (hit(big ? 'crash' : 'clang', g, { rate: r, room: big ? 0.8 : 0.5 })) {
          if (big) {
            this.big = when;
            p('clang', g * 0.5, { rate: r * 0.9, group: 'body' });
          }
          p('slam', g * 0.5, { rate: 0.9, gap: 0.2 });
          p('fizz', 0.35, { gap: 0.5, when: when + 0.03 });
        }
      }
    } else if (e.type === 'floor') {
      const F = e.push * e.speed;
      if (F < 260) p('step', 0.05 + F * 0.0013, { rate: 0.95, gap: 0.25, group: 'floor', under: true, room: 0.3 });
      else {
        p('slam', clamp(0.34 + (F - 260) * 0.0009, 0, 0.9), { rate: on(e.who ?? 0), gap: 0.2, room: 0.8 });
        if (e.hard) p('clank', 0.3, { gap: 0.2 });
      }
    } else if (e.type === 'bite') {
      const v = e.speed,
        r = on(1 - e.who);
      if (v < 0.35) return;
      if (v < 1) p('tick', 0.05 + 0.1 * v, { rate: r, gap: 0.14, under: true, room: 0.2 });
      else if (hit(e.tool === 'jaw' ? 'bite' : v > 3.5 ? 'clang' : 'clank', clamp(0.14 + v * 0.13, 0, 0.95), { rate: r })) {
        if (e.tool === 'blade') p('scrape', 0.12 + 0.05 * v, { gap: 0.3 });
        if (v > 3) p('fizz', 0.3, { gap: 0.4 });
      }
    } else if (e.type === 'tear') {
      const l = Math.hypot(e.a[0] - e.b[0], e.a[1] - e.b[1], e.a[2] - e.b[2]);
      S.play('scrape', { gain: clamp(0.12 + l * 2.4, 0, 0.6), at: this.where(stage, 1 - e.who), when, gap: 0.35, rate: on(1 - e.who) });
    } else if (e.type === 'open') {
      p('tear', 0.9, { top: true, rate: on(e.who) * 0.95, room: 0.8 });
      p('crash', 0.6, { rate: on(e.who) });
      p('fizz', 0.6);
    } else if (e.type === 'limb') {
      p('crash', 1, { top: true, rate: on(e.who) * 0.92, room: 0.9 });
      p('tear', 0.8, { top: true, rate: 1.1 });
      p('hiss', 0.55, { when: when + 0.05 });
      p('fizz', 0.6);
    } else if (e.type === 'gear') {
      const oil = /pump|accumulator|valve/.test(e.name);
      p(oil ? 'hiss' : 'zap', oil ? 0.8 : 0.9, { top: true, room: 0.7 });
      p('crash', 0.5);
      if (!oil) p('fizz', 0.8);
    } else if (e.type === 'jump') {
      const q = this.where(stage, e.who);
      S.play('valve', { gain: 0.6, at: q, when, rate: 0.8 });
      S.play('hiss', { gain: 0.22, at: q, when, rate: 1.3, long: 0.25 });
    } else if (e.type === 'slip') p('scrape', 0.3, { gap: 0.15 });
  }
  where(stage, side) {
    const m = stage.bots[side].mats?.values().next().value;
    return m ? [m.elements[12], m.elements[13], m.elements[14]] : [side ? 2 : -2, 0, 0.5];
  }
  walk(stage, d, when) {
    // a foot comes down: its tip was falling and stands still
    stage.bots.forEach((b, side) => {
      const M = this.feet[side];
      let n = 0;
      if (this.legs?.[side]?.b !== b.body) {
        const kids = new Set(b.body.links.map((l) => l.parent));
        (this.legs ??= [])[side] = { b: b.body, l: b.body.links.filter((l, i) => !kids.has(i) && l.dir && l.tube) };
      }
      for (const l of this.legs[side].l) {
        const m = b.mats?.get(l.uid);
        if (!m) continue;
        const p = this.tip
            .set(...l.dir)
            .multiplyScalar(l.tube.L ?? 0)
            .applyMatrix4(m),
          f = M.get(l.uid);
        if (!f) {
          M.set(l.uid, { z: p.z, v: 0 });
          continue;
        }
        const v = (p.z - f.z) / d;
        if (f.v < -0.4 && v > f.v * 0.35 && p.z < 0.16 && n < 2) {
          n++;
          const hard = f.v * f.v;
          this.sound.play(hard < 2.2 ? 'tap' : 'step', {
            gain: clamp(0.03 + hard * 0.035, 0, 0.2),
            under: true,
            group: `feet${side}`,
            at: p.toArray(),
            when,
            rate: this.tone(stage, side) * 1.05,
            gap: 0.32,
            room: 0.2,
          });
        }
        f.v = v;
        f.z = p.z;
      }
    });
  }
  oil(stage, t, d, when) {
    // how fast all joints turn: so much oil goes through the valves, and so hard the pump has to work
    const n = stage.frames.length,
      k = clamp(Math.floor(t * HZ), 0, n - 1),
      k2 = Math.min(n - 1, k + 3),
      L = stage.list(k),
      a = stage.frames[k],
      b = stage.frames[k2],
      sum = [0, 0],
      num = [0, 0];
    if (stage.list(k2) !== L || k2 === k) return;
    let o = 0;
    for (const x of L.list) {
      o += 7;
      for (let i = 1; i < x.links.length; i++, o++) {
        sum[x.team] += (Math.abs(b[o] - a[o]) * HZ) / (k2 - k);
        num[x.team]++;
      }
    }
    const st = stage.state(t);
    for (const s of [0, 1]) {
      const f = clamp(sum[s] / Math.max(4, num[s]) / 2.4, 0, 1.6),
        F = (this.flow[s] += (f - this.flow[s]) * (1 - Math.exp(-d * 22))),
        on = st?.[s].on !== false,
        at = this.where(stage, s),
        r = this.tone(stage, s);
      this.sound.going(`oil${s}`, 'pump', {
        at,
        when,
        gain: on ? 0.05 + 0.16 * Math.min(1.3, F) : 0,
        rate: on ? r * (0.8 + 0.3 * F) : 0.3,
        dull: 700 + 3600 * F,
        lag: on ? 0.05 : 0.5,
      });
      const leak = clamp(st?.[s].leak ?? 0, 0, 1);
      this.sound.going(`leak${s}`, 'leak', { at, when, gain: leak * 0.16 * (st?.[s].pressure ?? 0) });
    }
  }
}
