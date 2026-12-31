// After the fight: the winning moment in slow motion with the camera flying round it, the best moments to leaf through, and both beaten robots side by side to turn round.
// It works on any stage that has: frames, show, aim, ring(spec), room(spec). The battle says what the moments are and what was damaged.
const ease = (x) => {
    x = Math.min(1, Math.max(0, x));
    return x * x * (3 - 2 * x);
  },
  esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const WIN = { before: 1.25, after: 0.95, slow: 0.045, flat: 0.055, wide: 0.55, fast: 0.85, turn: 200 },
  CLIP = { before: 1.05, after: 0.95, slow: 0.22, flat: 0.09, wide: 0.5, fast: 1, turn: 46 };
const rate = (s, t) => {
  const x = Math.max(0, Math.abs(t - s.T) - s.flat);
  return s.slow + (s.fast - s.slow) * ease(x / s.wide);
};
export class Finale {
  constructor({ stage, bar, title, box, onstep, onend, slow = true }) {
    // slow: false shows everything at the speed of the fight
    Object.assign(this, { stage, bar, title, box, onstep, onend, slow, on: false, i: 0, t: 0, playing: false });
    const [a, , b] = bar.children;
    a.onclick = () => this.go(this.i - 1);
    b.onclick = () => this.go(this.i + 1);
    bar.querySelector('ol').onclick = (e) => {
      const x = e.target.closest('button');
      if (x) this.go(+x.dataset.i);
    };
    box.onclick = (e) => {
      const x = e.target.closest('button');
      if (!x) return;
      if (x.dataset.w) this.look(x);
      else this.battle.onpress?.(x);
    };
  }
  start(battle) {
    // { end, winner, title, sub, win: {t, label}, moments: [{t, label, side}], damage: html of both columns, wounds: [[{uid, at, n}], ...] }
    this.battle = battle;
    const cut = (m, k) => {
      const from = Math.max(0, m.t - k.before * (this.slow ? 1 : 1.7)),
        to = Math.min(battle.end, m.t + k.after),
        s = { ...k, ...m, T: m.t, from, to };
      this.last(s);
      return s;
    };
    this.steps = [
      { kind: 'win', ...cut(battle.win, WIN) },
      ...battle.moments.map((m) => ({ kind: 'clip', ...cut(m, CLIP) })),
      { kind: 'damage', label: 'Damage' },
    ];
    this.bar.querySelector('ol').innerHTML = this.steps
      .map(
        (s, i) =>
          `<li><button data-i="${i}" class="${s.side === undefined ? '' : 'ab'[s.side]}"><i><b></b></i><span>${esc(s.label)}</span></button></li>`
      )
      .join('');
    this.fills = [...this.bar.querySelectorAll('li i b')];
    this.title.innerHTML = `<b>${esc(battle.title)}</b><span>${esc(battle.sub)}</span>`;
    this.box.innerHTML = battle.damage;
    this.on = true;
    document.body.classList.add('after');
    this.go(0);
  }
  speed(s, t) {
    return this.slow ? rate(s, t) : 1;
  }
  last(s) {
    let w = 0;
    for (let t = s.from; t < s.to; t += this.speed(s, t) / 120) w += 1 / 120;
    s.wall = Math.max(0.5, w);
  } // how long the moment lasts for the viewer
  pace(slow) {
    if (slow === this.slow) return;
    this.slow = slow;
    if (!this.on) return;
    const s = this.steps[this.i],
      k = this.wall / (s.wall || 1);
    for (const x of this.steps) if (x.kind !== 'damage') this.last(x);
    if (s.kind !== 'damage') this.wall = k * s.wall;
  } // slow motion was turned on or off
  stop() {
    if (!this.on) return;
    this.on = false;
    document.body.classList.remove('after', 'damage', 'win');
    const s = this.stage();
    s.ring(null);
    s.room(null);
    this.onend?.();
  }
  go(i) {
    if (!this.on || i < 0 || i >= this.steps.length) return;
    this.i = i;
    const s = this.steps[i],
      S = this.stage(),
      dmg = s.kind === 'damage';
    this.wall = 0;
    this.playing = !dmg;
    document.body.classList.toggle('damage', dmg);
    document.body.classList.toggle('win', s.kind === 'win');
    this.bar.children[0].disabled = !i;
    this.bar.children[2].disabled = i === this.steps.length - 1;
    this.bar.querySelectorAll('li button').forEach((b, k) => {
      b.classList.toggle('now', k === i);
      if (k === i) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
    this.fills.forEach((f, k) => {
      f.style.transform = `scaleX(${k < i || (dmg && k === i) ? 1 : 0})`;
    });
    this.bar.style.setProperty('--now', `"${s.label.replace(/["\\]/g, '')}"`);
    this.t = dmg ? this.battle.end : s.from;
    if (dmg) {
      S.ring(null);
      S.room(this.battle.room ?? {});
    } else {
      S.room(null);
      S.ring({ T: s.T, turn: (((this.slow ? s.turn : Math.min(s.turn, 26 * s.wall)) * Math.PI) / 180) * (i % 2 ? -1 : 1), k: 0 });
    }
    this.onstep?.(s);
  }
  toggle() {
    this.playing = !this.playing;
    this.onstep?.(this.steps[this.i]);
  }
  step(dt) {
    // one picture: returns the speed of time in it
    const s = this.steps[this.i];
    if (s.kind === 'damage') return 1;
    if (!this.playing) return 0;
    const v = this.speed(s, this.t);
    this.wall += dt;
    this.t = Math.min(s.to, this.t + dt * v);
    const k = Math.min(1, this.wall / s.wall);
    this.stage().ring({ k: s.kind === 'win' ? ease(k) * 0.8 + k * 0.2 : k });
    this.fills[this.i].style.transform = `scaleX(${k})`;
    if (this.t >= s.to - 1e-6) this.go(this.i + 1);
    return v;
  }
  look(b) {
    const [side, i] = b.dataset.w.split(' ').map(Number);
    for (const x of this.box.querySelectorAll('[aria-pressed="true"]')) if (x !== b) x.setAttribute('aria-pressed', false);
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', on);
    this.stage().face(on ? { side, ...this.battle.wounds[side][i] } : null);
  }
}
