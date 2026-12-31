// The whole fight as a film: a button draws it once more, picture by picture, with its sound, and gives an MP4 (H.264 and AAC where the browser has them). Nothing leaves the computer.
// The page steps its own fight for it (tick), so the film shows what a viewer sees: the chosen camera, the slow blows, the winning moment. The same file serves every battle of the site; mp4.js (mp4-muxer, MIT) is fetched only when somebody asks for a film.
const RATE = 48000,
  WIDE = () =>
    document.fonts
      .load('800 40px "Archivo Wide"')
      .catch(() => {}) /* a canvas in Safari knows no width of a font, so the wide one has a name of its own (style.css) */,
  LC = new Uint8Array([
    0x11, 0x90,
  ]) /* AAC-LC, 48 kHz, stereo, in the two bytes an MP4 wants: Safari hands over a longer record that players cannot read */,
  ease = (x) => {
    x = Math.min(1, Math.max(0, x));
    return x * x * (3 - 2 * x);
  };
const breath = () =>
  new Promise((k) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => {
      c.port1.close();
      k();
    };
    c.port2.postMessage(0);
  }); // unlike a timer it is not slowed down in a tab behind others
const first = async (Kind, list) => {
  for (const c of list)
    try {
      if ((await Kind.isConfigSupported(c)).supported) return c;
    } catch {
      /* an unknown codec */
    }
  return null;
};
const soon = (p, ms) => Promise.race([p, new Promise((k) => setTimeout(() => k(null), ms))]);
const DEEP = 5,
  proven = async (list) => {
    // the first picture format that works the way the film is written: a few pictures in hand, all given back, in their order (Safari's better H.264 holds pictures back to reorder them, and would wait for ever)
    const c = document.createElement('canvas');
    c.width = list[0].width;
    c.height = list[0].height;
    const g = c.getContext('2d'),
      N = 14;
    for (const v of list) {
      const got = [];
      let e,
        bad = false;
      try {
        if (!(await VideoEncoder.isConfigSupported(v)).supported) continue;
        e = new VideoEncoder({
          output: (k) => got.push(k.timestamp),
          error: () => {
            bad = true;
          },
        });
        e.configure(v);
        for (let i = 0; i < N && !bad; i++) {
          g.fillStyle = `hsl(${i * 25} 60% 40%)`;
          g.fillRect(0, 0, c.width, c.height);
          const f = new VideoFrame(c, { timestamp: i * 33333 });
          e.encode(f, { keyFrame: !i });
          f.close();
          const t0 = performance.now();
          while (e.encodeQueueSize > DEEP && !bad) {
            if (performance.now() - t0 > 1500) bad = true;
            await new Promise((k) => setTimeout(k, 4));
          }
        }
        if (!bad)
          await soon(
            e.flush().catch(() => {}),
            2500
          );
      } catch {
        bad = true;
      }
      try {
        e?.close();
      } catch {
        /* closed by its error */
      }
      if (!bad && got.length === N && got.every((t, i) => !i || t > got[i - 1])) return v;
    }
    return null;
  };
export class Video {
  static get able() {
    return ['VideoEncoder', 'AudioEncoder', 'VideoFrame', 'AudioData'].every((k) => k in window);
  } // Safari from 26 on; an older one has no button
  constructor(app) {
    // { button, lite, Sound, Hear, stage(), over(), end(), ready(): 0..1, slow(), key(), look(), words(): { names, title, sub }, begin(): a function that puts everything back, tick(dt, film), winning(), done() }
    Object.assign(this, app);
    this.on = false;
    const b = this.button;
    this.face = b.querySelector('span');
    if (!Video.able) {
      b.remove();
      this.missing = true;
      return;
    }
    b.onclick = () => (this.on ? this.stop() : this.take());
  }
  stop() {
    this.stopped = true;
  }
  how() {
    return `${this.key()} ${this.look()}`;
  } // which film it is: the fight, the camera, slow blows or not
  show(state, k = 0) {
    const b = this.button;
    b.dataset.state = state;
    b.style.setProperty('--k', k.toFixed(3));
    const t = state === 'work' ? `${Math.floor(k * 100)}%` : state === 'save' ? 'Save' : state === 'bad' ? 'No video' : 'Video';
    if (this.face.textContent !== t) this.face.textContent = t;
    const l = state === 'work' ? 'Cancel the video' : state === 'save' ? 'Save video' : 'Download video';
    if (b.title !== l) {
      b.title = l;
      b.setAttribute('aria-label', l);
    }
  }
  fresh() {
    if (this.on) return;
    clearTimeout(this.wait);
    this.show(this.file && this.how() === this.made && this.lite ? 'save' : 'idle');
  } // another fight: the film in hand is not this one's
  async give() {
    // a phone keeps it among its videos, a computer among its downloads
    const f = this.file;
    if (this.lite && navigator.canShare?.({ files: [f] }))
      try {
        await navigator.share({ files: [f] });
        return;
      } catch (e) {
        if (e.name === 'AbortError') return;
      }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  async take() {
    const key = this.key(),
      how = this.how();
    if (this.file && this.made === how) return this.give();
    this.file = null;
    this.on = true;
    this.stopped = false;
    let back, lock;
    this.show('work');
    document.body.classList.add('taping');
    try {
      lock = await navigator.wakeLock?.request('screen').catch(() => null);
      const late = this.over() ? 0 : 0.15;
      while (!this.over()) {
        this.show('work', late * this.ready());
        await new Promise((k) => setTimeout(k, 120));
        if (this.stopped || this.key() !== key) return;
      } // the fight is still being worked out
      const file = await this.draw((b) => {
        back = b;
      }, late);
      if (file) {
        this.file = file;
        this.made = how;
        if (!this.lite) await this.give();
      }
    } catch (e) {
      console.warn(e);
      this.bad = true;
    } finally {
      this.on = false;
      if (this.enc && this.enc.state !== 'closed') this.enc.close();
      this.enc = null;
      document.body.classList.remove('taping');
      const S = this.stage();
      if (S.shape) {
        S.shape = null;
        S.quality = this.quality ?? 1;
        S.size();
      }
      back?.();
      lock?.release?.().catch?.(() => {});
      if (this.bad) {
        this.bad = false;
        this.show('bad');
        this.wait = setTimeout(() => this.fresh(), 2600);
      } else this.fresh();
    }
  }
  async draw(began, late) {
    const [{ Muxer, ArrayBufferTarget }] = await Promise.all([import('./mp4.js'), WIDE()]),
      lite = this.lite,
      [W, H, fps, rate] = lite ? [1280, 720, 30, 5e6] : [1920, 1080, 60, 10e6],
      S = this.stage(),
      size = { width: W, height: H, framerate: fps, bitrate: rate };
    const vc = (this.vc ??= await proven([
      { codec: 'avc1.64002a', ...size, avc: { format: 'avc' } },
      { codec: 'avc1.42002a', ...size, bitrate: rate * 1.3, avc: { format: 'avc' } },
      { codec: 'vp09.00.41.08', ...size },
    ]));
    const said = { sampleRate: RATE, numberOfChannels: 2 },
      ac = await first(AudioEncoder, [
        { codec: 'mp4a.40.2', ...said, bitrate: 192000 },
        { codec: 'opus', ...said, bitrate: 160000 },
      ]),
      avc = vc?.codec.startsWith('avc');
    if (!vc || !ac) throw new Error('This browser cannot write a film.');
    const mux = new Muxer({
      target: new ArrayBufferTarget(),
      video: { codec: avc ? 'avc' : 'vp9', width: W, height: H, frameRate: fps },
      audio: { codec: ac.codec === 'opus' ? 'opus' : 'aac', ...said },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });
    let broken = null;
    const enc = new VideoEncoder({
      output: (c, m) => mux.addVideoChunk(c, m),
      error: (e) => {
        broken = e;
      },
    });
    enc.configure(vc);
    this.enc = enc;
    const room = async () => {
      const t0 = performance.now();
      while (enc.encodeQueueSize > DEEP && !broken && !this.stopped) {
        if (performance.now() - t0 > 15000) throw new Error('The film writer stopped.');
        await Promise.race([
          new Promise((k) => enc.addEventListener?.('dequeue', k, { once: true })),
          new Promise((k) => setTimeout(k, 40)),
        ]);
      }
      if (broken) throw broken;
    };
    began(this.begin());
    this.quality = S.quality;
    S.quality = 1;
    S.shape = [W, H];
    S.size();
    const dt = 1 / fps,
      long = this.long(S) + 14; // seconds of the film, a little more than it can be
    const ctx = new OfflineAudioContext(2, Math.ceil((long + 1) * RATE), RATE),
      snd = new this.Sound({ ctx, lite });
    await snd.fill(true);
    const hear = new this.Hear(snd),
      LAG = 0.1;
    hear.t = -0.001;
    const gl = S.r.domElement,
      page = document.createElement('canvas');
    page.width = W;
    page.height = H;
    const g = page.getContext('2d'),
      words = this.words();
    let n = 0,
      beat = performance.now(),
      won = 0;
    for (; n < long * fps; n++) {
      this.tick(dt, { hear, when: LAG + n * dt });
      if (this.stopped || S.lost || this.stage() !== S) {
        enc.close();
        if (!this.stopped) throw new Error('The graphics card stopped.');
        return null;
      }
      if (this.done()) break;
      const t = n * dt,
        win = this.winning();
      won = win ? won + dt : 0;
      let from = gl;
      const a = t < 3 ? ease(t / 0.35) * ease((3 - t) / 0.45) : 0,
        w = win ? ease(won / 0.35) : 0;
      if (a > 0.004 || w > 0.004) {
        g.globalAlpha = 1;
        g.drawImage(gl, 0, 0, W, H);
        if (a > 0.004) this.names(g, words, a, W, H);
        if (w > 0.004) this.title(g, this.words(), w, W, H);
        from = page;
      }
      const f = new VideoFrame(from, { timestamp: Math.round((n * 1e6) / fps), duration: Math.round(1e6 / fps) });
      enc.encode(f, { keyFrame: n % (fps * 2) === 0 });
      f.close();
      await room();
      if (performance.now() - beat > 22) {
        this.show('work', late + (0.95 - late) * Math.min(1, t / (long - 7.5)));
        await breath();
        beat = performance.now();
      }
    }
    if (
      !(await soon(
        enc.flush().then(() => 1),
        20000
      )) ||
      broken
    )
      throw broken ?? new Error('The film writer stopped.');
    enc.close();
    hear.step(S, 0, { live: false, when: LAG + n * dt });
    const T = n * dt;
    this.show('work', 0.96);
    await breath();
    const b = await ctx.startRendering();
    if (this.stopped) return null;
    await this.voice(mux, ac, b, Math.round(LAG * RATE), Math.round(T * RATE));
    this.show('work', 1);
    mux.finalize();
    const slug = words.names
      .join(' vs ')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '');
    return new File([mux.target.buffer], `${slug || 'fight'}.mp4`, { type: 'video/mp4' });
  }
  long(S) {
    let t = 0,
      n = 0;
    while (t < this.end()) {
      t += (this.slow() ? S.tempo(t) : 1) / 60;
      n++;
    }
    return n / 60;
  } // how long the fight lasts with its slow moments
  async voice(mux, ac, b, from, N) {
    // the sound, cut to the length of the film, soft at both ends
    const L = b.getChannelData(0).slice(from, from + N),
      R = b.getChannelData(1).slice(from, from + N),
      up = 0.03 * RATE,
      down = 0.25 * RATE;
    for (const X of [L, R]) {
      for (let i = 0; i < up; i++) X[i] *= i / up;
      for (let i = 0; i < down && i < X.length; i++) X[X.length - 1 - i] *= i / down;
    }
    const step = 4096;
    let bad = null;
    const enc = new AudioEncoder({
      output: (c, m) => {
        if (m?.decoderConfig && ac.codec !== 'opus')
          m = { decoderConfig: { codec: ac.codec, sampleRate: RATE, numberOfChannels: 2, description: LC } };
        mux.addAudioChunk(c, m);
      },
      error: (e) => {
        bad = e;
      },
    });
    enc.configure(ac);
    for (let i = 0; i < L.length; i += step) {
      const k = Math.min(step, L.length - i),
        d = new Float32Array(k * 2);
      d.set(L.subarray(i, i + k));
      d.set(R.subarray(i, i + k), k);
      const a = new AudioData({
        format: 'f32-planar',
        sampleRate: RATE,
        numberOfFrames: k,
        numberOfChannels: 2,
        timestamp: Math.round((i * 1e6) / RATE),
        data: d,
      });
      enc.encode(a);
      a.close();
    }
    if (
      !(await soon(
        enc.flush().then(() => 1),
        40000
      )) ||
      bad
    )
      throw bad ?? new Error('The sound writer stopped.');
    enc.close();
  }
  type(g, weight, px, wide) {
    g.font = `${weight} ${Math.round(px)}px ${wide ? '"Archivo Wide", ' : ''}Archivo, system-ui, sans-serif`;
    g.fillStyle = '#eceef0';
    g.shadowColor = 'rgba(0,0,0,.75)';
    g.shadowBlur = px * 0.35;
    g.textBaseline = 'alphabetic';
  }
  names(g, w, k, W, H) {
    const m = W * 0.04,
      y = H * 0.915,
      px = H * 0.058;
    g.save();
    g.globalAlpha = k;
    this.type(g, 800, px, true);
    g.textAlign = 'left';
    g.fillText(w.names[0], m + px * 0.62, y);
    g.textAlign = 'right';
    g.fillText(w.names[1], W - m - px * 0.62, y);
    g.shadowBlur = 0;
    g.fillStyle = '#e5422b';
    g.fillRect(m, y - px * 0.78, px * 0.3, px * 0.86);
    g.fillStyle = '#2f86e0';
    g.fillRect(W - m - px * 0.3, y - px * 0.78, px * 0.3, px * 0.86);
    g.restore();
  }
  title(g, w, k, W, H) {
    const m = W * 0.04;
    let px = H * 0.13;
    g.save();
    g.globalAlpha = k;
    this.type(g, 850, px, true);
    const over = g.measureText(w.title).width / (W - 2 * m);
    if (over > 1) {
      px /= over;
      this.type(g, 850, px, true);
    }
    g.textAlign = 'left';
    const y = H * 0.865 + (1 - k) * 14;
    g.fillText(w.title, m, y);
    this.type(g, 600, H * 0.034, false);
    g.fillText(w.sub, m + px * 0.05, y + H * 0.058);
    g.restore();
  }
}
