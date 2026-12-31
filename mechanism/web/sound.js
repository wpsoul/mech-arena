// The sound of a fight: recordings of steel, oil and sparks (sounds.js says where each one lies in sound/steel.mp3). Only the robots are heard, no hall and no people.
// The same file serves every battle of the site; hear.js beside it knows what happens in this one: which recording, how loud, how deep and where.
import { AT, V } from './sounds.js';
const KEEP = 'mech-arena.sound';
let on = true;
try {
  on = localStorage.getItem(KEEP) !== '0';
} catch {
  /* a private window: it is on again next time */
}

let got = null;
export const make = () => {
  if (!got) {
    got = fetch(new URL(`sound/steel.mp3?v=${V}`, document.baseURI)).then((r) => {
      if (!r.ok) throw new Error(`steel: ${r.status}`);
      return r.arrayBuffer();
    });
    got.catch(() => {
      got = null;
    });
  }
  return got;
};
const decode = async (ctx, bytes) => {
  // every browser puts its own few milliseconds of silence before an MP3: a click at the start of the file tells how many
  const b = await new Promise((ok, no) => ctx.decodeAudioData(bytes.slice(0), ok, no)),
    x = b.getChannelData(0),
    n = Math.min(x.length, b.sampleRate);
  let i = 0;
  while (i < n && Math.abs(x[i]) < 0.35) i++;
  return { b, from: i < n ? i / b.sampleRate : 0 };
};
// the room: a steel box of 10 by 10 by 5 metres with plastic windows
function room(c, lite) {
  const SR = c.sampleRate,
    { exp, sqrt, floor, abs, min, random } = Math,
    T = lite ? 0.7 : 1.5,
    N = floor(T * SR),
    out = c.createBuffer(2, N, SR),
    L = out.getChannelData(0),
    R = out.getChannelData(1),
    S = [5, 5, 2.5],
    s = [0.7, -0.9, -1.7],
    e = [-1.2, 1.6, -0.9];
  for (let i = -3; i <= 3; i++)
    for (let j = -3; j <= 3; j++)
      for (let k = -3; k <= 3; k++) {
        const o = abs(i) + abs(j) + abs(k);
        if (!o || o > 5) continue;
        const p = [i, j, k].map((n, q) => 2 * n * S[q] + (n % 2 ? -1 : 1) * s[q] - e[q]),
          d = sqrt(p[0] ** 2 + p[1] ** 2 + p[2] ** 2),
          a = ((1.6 * 0.72 ** o) / d) * (random() < 0.5 ? -1 : 1),
          t = d / 343,
          pan = 0.5 + (0.42 * p[0]) / d;
        for (const [X, g, dt] of [
          [L, sqrt(1 - pan), 0.0003 * pan],
          [R, sqrt(pan), 0.0003 * (1 - pan)],
        ]) {
          const n = floor((t + dt) * SR);
          for (let q = 0; q < 14 && n + q < N; q++) X[n + q] += a * g * exp(-q / (1.5 + o)) * 0.6;
        }
      }
  for (const X of [L, R]) {
    let lp = 0;
    for (let i = 0; i < N; i++) {
      const t = i / SR,
        w = random() * 2 - 1,
        k = exp((-2 * Math.PI * (900 + 7500 * exp(-t * 4.5))) / SR);
      lp = lp * k + w * (1 - k);
      if (t > 0.012) X[i] += lp * 0.16 * exp((-t * 6.9) / 1.25) * min(1, (t - 0.012) * 30);
    }
    for (let i = 1, f = floor(0.05 * SR); i <= f; i++) X[N - i] *= i / f;
  }
  return out;
}

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export class Sound {
  static make = make;
  constructor({ lite = false, ctx = null } = {}) {
    this.lite = lite;
    this.voices = [];
    this.tempo = 1;
    this.last = {};
    this.ear = { p: [0, -5, 1.6], r: [1, 0, 0] };
    this.offline = !!ctx;
    this.level = 0.85;
    if (ctx) this.ctx = ctx;
  }
  prepare() {
    if (on) make().catch(() => {});
  } // while the visitor chooses the robots
  get on() {
    return on;
  }
  set on(v) {
    on = !!v;
    try {
      localStorage.setItem(KEEP, on ? '1' : '0');
    } catch {
      /* see above */
    }
    if (on) this.wake();
    else this.quiet();
  }
  button(b) {
    const show = () => b.setAttribute('aria-pressed', on);
    show();
    b.onclick = () => {
      this.on = !on;
      show();
    };
    const first = () => {
      if (on) this.wake();
    };
    for (const e of ['pointerup', 'keydown', 'touchend']) addEventListener(e, first, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend();
      else if (on) this.ctx.resume();
    });
  }
  wake() {
    // browsers let a page be heard only after somebody has touched it
    if (this.offline) return;
    if (!this.ctx) {
      const C = window.AudioContext ?? window.webkitAudioContext;
      if (!C) return;
      try {
        this.ctx = new C({ latencyHint: 'interactive' });
      } catch {
        return;
      }
    }
    if (!this.ready && !this.filling) {
      this.filling = true;
      this.fill()
        .catch((e) => console.warn(e))
        .finally(() => {
          this.filling = false;
        });
    } // a file that did not come is asked for again at the next touch
    if (this.ctx.state !== 'running' && !document.hidden) this.ctx.resume().catch(() => {});
    if (this.out) this.out.gain.setTargetAtTime(this.level, this.ctx.currentTime, 0.08);
  }
  quiet() {
    if (!this.ctx) return;
    if (this.out) this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
    clearTimeout(this.off);
    this.off = setTimeout(() => {
      if (!on) this.ctx.suspend();
    }, 250);
  }
  async fill() {
    const c = this.ctx;
    this.tape = await decode(c, await make());
    const G = (v) => {
      const g = c.createGain();
      g.gain.value = v;
      return g;
    };
    this.out = G(this.level);
    this.mix = G(1.35);
    this.wet = G(0.3);
    this.low = G(1);
    this.lowWet = G(1);
    /* what goes on under the blows: feet and pumps. A blow pushes it aside for a moment, so that it is heard as one */ this.veil =
      c.createBiquadFilter();
    this.veil.type = 'lowpass';
    this.veil.frequency.value = 20000;
    this.veil.Q.value = 0.4;
    const v = c.createConvolver();
    v.buffer = room(c, this.lite);
    const K = c.createDynamicsCompressor();
    K.threshold.value = -9;
    K.knee.value = 8;
    K.ratio.value = 5;
    K.attack.value = 0.002;
    K.release.value = 0.09;
    const cap = c.createWaveShaper(),
      curve = new Float32Array(1025);
    for (let i = 0; i <= 1024; i++) {
      const x = i / 512 - 1;
      curve[i] = Math.abs(x) < 0.6 ? x : Math.sign(x) * (0.6 + 0.38 * Math.tanh((Math.abs(x) - 0.6) / 0.38));
    }
    cap.curve = curve;
    this.low.connect(this.mix);
    this.lowWet.connect(this.wet);
    this.mix.connect(this.veil);
    this.wet.connect(v);
    v.connect(this.veil);
    this.veil.connect(K);
    K.connect(cap);
    cap.connect(this.out);
    this.out.connect(c.destination);
    this.ready = true;
    if (!on && !this.offline) this.quiet();
    return this;
  }
  cut(name) {
    return this.tape && AT[name] ? { t: this.tape, l: AT[name] } : null;
  }
  source(t, [a, d], loop) {
    const s = this.ctx.createBufferSource();
    s.buffer = t.b;
    if (loop) {
      s.loop = true;
      s.loopStart = t.from + a;
      s.loopEnd = t.from + a + d;
    }
    return s;
  }
  now() {
    return this.ctx.currentTime;
  }
  place(at) {
    // where a sound comes from: [loudness, left or right]
    if (!at) return [1, 0];
    const { p, r } = this.ear,
      d = [at[0] - p[0], at[1] - p[1], at[2] - p[2]],
      l = Math.hypot(...d) || 1;
    return [1 / Math.sqrt(1 + (l / 4.5) ** 2), clamp((d[0] * r[0] + d[1] * r[1] + d[2] * r[2]) / l, -1, 1) * 0.75];
  }
  play(
    name,
    {
      gain = 1,
      rate = 1,
      at = null,
      when = this.now(),
      room = 0.5,
      gap = 0.02,
      start = 0,
      long = 0,
      under = false,
      group = name,
      top = false,
    } = {}
  ) {
    // group: sounds of one kind; within the gap only a much louder one is heard after another
    const q = this.ready && (on || this.offline) ? this.cut(name) : null;
    if (!q) return;
    const [near, pan] = this.place(at),
      dt = Math.max(0, when - (this.heatAt ?? -9)),
      heat = (this.heat ?? 0) * Math.exp(-dt / 0.8),
      g = (gain * near) / (under || top ? 1 : 1 + 0.45 * heat);
    /* in a row of blows each next one is a little softer: a fight breathes, and a great blow stands out */ const was = this.last[group];
    if (g < 0.004 || (was && when - was.t < gap / (this.tempo || 1) && when >= was.t - 0.001 && g < was.g * 1.6)) return;
    this.last[group] = { t: when, g };
    if (!under) {
      this.heat = heat + g;
      this.heatAt = Math.max(when, this.heatAt ?? 0);
    }
    const c = this.ctx,
      l = q.l,
      past = ((this.past ??= {})[name] ??= []);
    let i;
    do i = Math.floor(Math.random() * l.length);
    while (past.includes(i));
    past.push(i);
    if (past.length > Math.min(3, l.length - 1)) past.shift();
    if (!under && g > 0.3) this.duck(g, when);
    this.voices = this.voices.filter((v) => v.end > when);
    if (this.voices.length >= (this.lite ? 14 : 30)) {
      const w = this.voices.reduce((m, v) => (v.g < m.g ? v : m));
      if (w.g > g) return;
      w.a.gain.setTargetAtTime(0, when, 0.01);
      w.end = 0;
      try {
        w.s.stop(when + 0.06);
      } catch {
        /* it has ended */
      }
      this.voices.splice(this.voices.indexOf(w), 1);
    }
    const s = this.source(q.t, l[i]),
      a = c.createGain(),
      P = c.createStereoPanner?.(),
      base = rate * (0.94 + Math.random() * 0.12),
      T = Math.max(0.02, l[i][1] - start);
    s.playbackRate.value = base * this.bend();
    a.gain.value = g;
    s.connect(a);
    if (P) {
      P.pan.value = pan;
      a.connect(P);
      P.connect(under ? this.low : this.mix);
    } else a.connect(under ? this.low : this.mix);
    if (room > 0) {
      const w = c.createGain();
      w.gain.value = room * (0.6 + 0.4 / near);
      a.connect(w);
      w.connect(under ? this.lowWet : this.wet);
    }
    s.start(when, q.t.from + l[i][0] + start, T);
    if (long) a.gain.setTargetAtTime(0, when + long, 0.05);
    this.voices.push({ s, a, g, base, end: when + (long ? Math.min(long + 0.3, T / s.playbackRate.value) : T / s.playbackRate.value) });
    return true;
  }
  duck(g, when) {
    const k = clamp(1 - 0.75 * g, 0.3, 1);
    for (const n of [this.low.gain, this.lowWet.gain]) {
      n.cancelScheduledValues(when);
      n.setTargetAtTime(k, when, 0.012);
      n.setTargetAtTime(1, when + 0.14 + 0.2 * g, 0.22);
    }
  }
  bend() {
    return Math.max(0.3, this.tempo ** 0.5);
  } // slow motion makes everything deeper, but not by the whole measure: nobody would hear it any more
  step({ when = this.now(), tempo = 1, ear } = {}) {
    // once for every picture
    if (!this.ready) return;
    if (ear) this.ear = ear;
    if (Math.abs(tempo - this.tempo) > 0.01) {
      const was = this.bend();
      this.tempo = tempo;
      const k = this.bend();
      for (const v of this.voices)
        if (v.end > when) {
          v.s.playbackRate.setTargetAtTime(v.base * k, when, 0.04);
          v.end = when + ((v.end - when) * was) / k;
        }
      this.veil.frequency.setTargetAtTime(tempo > 0.9 ? 20000 : 1400 + 9000 * tempo, when, 0.05);
    }
  }
  // --- things that go on sounding: pumps, valves, motors, rotors: a recording that runs round, faster or slower, louder or softer
  going(id, loop, { gain = 0, rate = 1, dull = 20000, at = null, when = this.now(), room = 0.25, lag = 0.05 } = {}) {
    if (!this.ready) return;
    const c = this.ctx,
      k = this.bend();
    let v = (this.long ??= {})[id];
    if (!v) {
      if (gain < 0.002) return;
      const q = this.cut(loop);
      if (!q) return;
      const n = q.l[Math.floor(Math.random() * q.l.length)],
        G = (x) => {
          const g = c.createGain();
          g.gain.value = x;
          return g;
        };
      v = this.long[id] = { s: this.source(q.t, n, true), f: c.createBiquadFilter(), a: G(0), p: c.createStereoPanner?.(), w: G(room) };
      v.f.type = 'lowpass';
      v.f.Q.value = 0.3;
      v.s.connect(v.f);
      v.f.connect(v.a);
      if (v.p) {
        v.a.connect(v.p);
        v.p.connect(this.low);
      } else v.a.connect(this.low);
      v.a.connect(v.w);
      v.w.connect(this.lowWet);
      v.s.playbackRate.value = rate * k;
      v.f.frequency.value = dull;
      v.s.start(when, v.s.loopStart + Math.random() * n[1]);
    }
    const [near, pan] = this.place(at),
      S = (p, x, T = lag) => p.setTargetAtTime(x, when, T);
    S(v.a.gain, gain * near);
    S(v.s.playbackRate, clamp(rate * k, 0.12, 4));
    S(v.f.frequency, clamp(dull, 80, 20000));
    if (v.p) S(v.p.pan, pan);
    v.live = gain > 0.001;
  }
  still(when) {
    if (this.long)
      for (const v of Object.values(this.long))
        if (v.live) {
          v.a.gain.setTargetAtTime(0, when ?? this.now(), 0.08);
          v.live = false;
        }
  }
}
