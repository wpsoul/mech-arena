// The stage: reads recorded frames and shows any moment of the fight with the machines, the hall, the cameras and the effects.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Machine } from './machine.js';
import { Arena } from './arena.js';
import { Surfaces } from './gfx/surface.js';
import { Pipeline } from './gfx/pipeline.js';
import { Effects, Marks } from './gfx/fx.js';
import { Crew, follow } from './crew.js';
export const TEAM = ['#e5422b', '#2f86e0'];
const V = (a) => new THREE.Vector3(...a),
  M4 = THREE.Matrix4,
  Q = THREE.Quaternion,
  ONE = new THREE.Vector3(1, 1, 1),
  SHUTTER = 1 / 110,
  FOV = 30,
  REACH = 2.7,
  ease = (x) => {
    x = Math.min(1, Math.max(0, x));
    return x * x * (3 - 2 * x);
  };
const spin = (c, a, w) =>
  new M4()
    .makeTranslation(c)
    .multiply(new M4().makeRotationAxis(a, w))
    .multiply(new M4().makeTranslation(-c.x, -c.y, -c.z));

// does the graphics card take the five layers of the full picture (40 bytes a pixel)? Safari on some devices stops at 32 and would draw nothing
function roomy(g) {
  if (g.getParameter(g.MAX_DRAW_BUFFERS) < 5) return false;
  g.getExtension('EXT_color_buffer_float');
  g.getExtension('EXT_color_buffer_half_float');
  const f = g.createFramebuffer(),
    t = [];
  g.bindFramebuffer(g.FRAMEBUFFER, f);
  for (let i = 0; i < 5; i++) {
    t[i] = g.createTexture();
    g.bindTexture(g.TEXTURE_2D, t[i]);
    g.texStorage2D(g.TEXTURE_2D, 1, g.RGBA16F, 4, 4);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0 + i, g.TEXTURE_2D, t[i], 0);
  }
  g.drawBuffers(t.map((_, i) => g.COLOR_ATTACHMENT0 + i));
  const ok = g.checkFramebufferStatus(g.FRAMEBUFFER) === g.FRAMEBUFFER_COMPLETE;
  g.bindFramebuffer(g.FRAMEBUFFER, null);
  g.bindTexture(g.TEXTURE_2D, null);
  g.deleteFramebuffer(f);
  for (const x of t) g.deleteTexture(x);
  return ok;
}
export class Stage {
  constructor(el, { lite = false } = {}) {
    // lite: the picture for phones, drawn from lighter models with fewer samples
    this.el = el;
    const r = (this.r = new THREE.WebGLRenderer({
      antialias: false,
      depth: false,
      stencil: false,
      alpha: false,
      powerPreference: 'high-performance',
    }));
    if (!lite && !roomy(r.getContext())) lite = true;
    this.lite = lite;
    r.setPixelRatio(1);
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    r.info.autoReset = false;
    this.s = new THREE.Scene();
    this.s.matrixWorldAutoUpdate = true;
    this.surf = new Surfaces(lite);
    this.pipe = new Pipeline(r, this.surf);
    this.arena = new Arena(r, this.surf);
    this.s.add(this.arena.solid);
    this.fx = new Effects(this.surf, this.s);
    this.floor = new Marks(r, lite);
    this.arena.marks.value = this.floor.rt.texture;
    this.cam = new THREE.PerspectiveCamera(FOV, 1, 0.06, 80);
    this.cam.up.set(0, 0, 1);
    this.cam.position.set(-1.5, -9.5, 4.2);
    this.eye = this.cam.clone();
    this.ctl = new OrbitControls(this.cam, r.domElement);
    Object.assign(this.ctl, {
      enableDamping: true,
      dampingFactor: 0.09,
      minDistance: 0.7,
      maxDistance: 17,
      maxPolarAngle: Math.PI * 0.495,
      zoomSpeed: 0.7,
    });
    this.ctl.target.set(0, 0, 0.2);
    this.mode = 'auto';
    this.ctl.addEventListener('start', () => {
      if (this.mode === 'auto' || this.mode === 'top') {
        this.mode = 'free';
        this.onmode?.('free');
      }
    });
    this.s.updateMatrixWorld(true);
    this.exposure = 0.88;
    this.quality = 1;
    this.still = 0;
    this.rate = 1;
    this.crew = new Crew();
    this.bots = [null, null];
    this.wave = 0;
    this.detail = lite ? { main: 0.4, fast: 0.25 } : { main: 1, fast: 0.4 };
    try {
      this.smith = new Worker('smith.js', { type: 'module' });
      this.smith.onmessage = ({ data: d }) => {
        this.calm = 0;
        const b = this.bots[d.side],
          s = b?.wave === d.id && b.slots[d.i];
        if (!s || s.asked !== d.k) return;
        s.asked = null;
        if (d.g) s.made.set(d.k, d.g);
      };
      this.smith.onerror = () => {
        this.smith = null;
      };
    } catch {
      this.smith = null;
    } // without it bent metal is worked out here
    this.clear();
    (this.sizes = new ResizeObserver(() => this.size())).observe(el);
    this.size();
    this.lost = false;
    r.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      this.onlost?.();
    });
    r.domElement.addEventListener('webglcontextrestored', () => this.onback?.());
  }
  async warm(tick) {
    // the graphics card's programs are made ready side by side and without holding up the page, then the hall is lit
    const r = this.r,
      A = this.arena,
      tri = this.pipe.tri.geometry,
      near = A.near,
      spun = (this.spun = this.surf.batch({ SPIN: 1 }, near.own)),
      list = [
        A.paint,
        A.floorMesh,
        near.mesh,
        near.shade,
        A.far.mesh,
        A.glass,
        new THREE.Mesh(near.geo, spun),
        this.fx.sparks[0],
        this.fx.puffs[0],
        this.fx.chips[0].m,
        this.floor.s,
        ...Object.values(this.pipe.p).map((m) => new THREE.Mesh(tri, m)),
      ];
    let n = 0;
    await Promise.all(list.map((o) => r.compileAsync(o, this.cam, this.s).then(() => tick?.((0.85 * ++n) / list.length))));
    const rest = () => new Promise((k) => setTimeout(k, 16));
    if (this.lost) throw new Error('the graphics card stopped');
    A.lay();
    await rest();
    A.all(true);
    this.pipe.bake(this.s, (on) => A.light(on), new THREE.Vector3(0, 0, 1.2), A.lamps);
    tick?.(1);
    await rest();
    if (this.lost) throw new Error('the graphics card stopped');
    this.el.appendChild(r.domElement);
    this.size();
  }
  idle() {
    // true when nothing in the picture has changed for a while
    const c = this.cam,
      p = (this.seat ??= { at: new THREE.Vector3(), q: new Q(), fov: 0 });
    if (p.at.distanceToSquared(c.position) > 1e-8 || Math.abs(p.fov - c.fov) > 1e-3 || 1 - Math.abs(p.q.dot(c.quaternion)) > 1e-9) {
      p.at.copy(c.position);
      p.q.copy(c.quaternion);
      p.fov = c.fov;
      this.calm = 0;
    }
    return ++this.calm > 45;
  }
  close() {
    this.sizes.disconnect();
    this.ctl.dispose();
    this.onlost = this.onback = this.onmode = null;
    this.smith?.terminate();
    this.r.domElement.remove();
    this.r.dispose();
  }
  size() {
    this.calm = 0;
    const F = this.shape /* the size of a film while one is drawn (video.js) */,
      W = this.el.clientWidth || 1,
      V = this.el.clientHeight || 1,
      w = F?.[0] ?? W,
      h = F?.[1] ?? V,
      k = F ? Math.min(W / w, V / h) : 1,
      pr = F
        ? 1
        : Math.min(devicePixelRatio || 1, 2) *
          Math.min(1, Math.sqrt((this.lite ? 1.1e6 : 3.4e6) / (w * h * Math.min(devicePixelRatio || 1, 2) ** 2)));
    this.W = Math.round(w * pr);
    this.H = Math.round(h * pr);
    this.r.setSize(this.W, this.H, false);
    this.r.domElement.style.width = `${w * k}px`;
    this.r.domElement.style.height = `${h * k}px`;
    this.cam.aspect = w / h;
    this.cam.fov = w / h < 1 ? 48 : FOV;
    this.cam.updateProjectionMatrix();
    this.pipe.scale = Math.min(1, Math.max(0.4, Math.sqrt(((this.lite ? 0.62e6 : 1.75e6) * (this.quality ?? 1)) / (this.W * this.H))));
    this.pipe.size(this.W, this.H);
    this.dirty = true;
  }
  get shutter() {
    return SHUTTER * Math.min(1, Math.max(0.12, this.rate));
  } // slow motion is filmed with a faster shutter
  idx(t) {
    // the place of a time in the recording: frames lie closer together around a blow
    const F = this.frames,
      n = F.length;
    if (!n || t <= F[0].t) return 0;
    if (t >= F[n - 1].t) return n - 1;
    let lo = 0,
      hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (F[m].t <= t) lo = m;
      else hi = m;
    }
    return lo + (t - F[lo].t) / (F[hi].t - F[lo].t);
  }
  clear() {
    this.calm = 0;
    this.crew?.clear();
    this.breaks = [];
    this.shotId = null;
    this.slow = [];
    this.grid = -1;
    this.frames = [];
    this.events = [];
    this.where = [[], []];
    this.cutsOf = [[], []];
    this.shapes = [];
    this.fx.clear();
    this.floor.clear();
    this.now = -1;
    this.cutScene = true;
    for (const b of this.bots ?? [])
      if (b) {
        this.wipe(b);
      }
  }
  wipe(b) {
    const n = b.model.parts.length;
    b.slots.forEach((s, i) => {
      if (!s) return;
      if (i >= n) {
        b.batch.remove(s.mesh);
        return;
      }
    });
    b.slots.length = n;
    b.settle(-1);
    for (const s of b.slots) {
      s.shapes = [];
      s.made.clear();
      s.asked = null;
      s.cuts = [];
      s.shown = 0;
      s.mesh.nCut = 0;
      s.mesh.age = 0;
    }
    for (const i of [0, 1]) if (this.bots[i] === b) this.brief(i);
  }
  setBot(side, model) {
    this.calm = 0;
    const o = this.bots[side];
    if (o) {
      this.s.remove(o.root);
      o.dispose();
    }
    const b = (this.bots[side] = new Machine(model, TEAM[side], this.surf, side + 1, side ? this.bots[0]?.main : null, this.detail));
    this.s.add(b.root);
    this.brief(side);
    this.fx.paint(side, b.main);
    b.pc = model.parts.findIndex((p) => p.type === 'computer');
    this.park(side);
    if (!side && this.bots[1]) this.setBot(1, this.bots[1].model);
  }
  brief(side) {
    const { byId, ...m } = this.bots[side].model;
    this.smith?.postMessage({
      side,
      id: (this.bots[side].wave = ++this.wave),
      model: { ...m, parts: m.parts.map(({ gridded, flatNet, fineNet, flatNetLow, fineNetLow, ...p }) => p) },
      detail: this.detail,
    });
  } // the thread for bent metal learns whom it works for
  park(side) {
    const b = this.bots[side],
      q = new Q().setFromAxisAngle(new THREE.Vector3(0, 0, 1), side ? Math.PI : 0),
      m = new M4().compose(new THREE.Vector3(side ? 1.05 : -1.05, 0, -b.model.stats.min[2] / 1000), q, ONE);
    b.stand = m;
    this.place(side, null);
    this.focus ??= [new THREE.Vector3(), new THREE.Vector3()];
    this.focus[side].setFromMatrixPosition(m);
  }
  begin(bodies) {
    this.clear();
    for (const b of bodies) for (const i of b.parts) this.where[b.side][i] = [[0, b.id]];
  }
  feed(d) {
    for (const f of d.frames) {
      f.m = new Map(f.b.map((x) => [x[0], x]));
      this.frames.push(f);
      this.tracks(this.frames.length - 1);
    }
    for (const s of d.splits) for (const i of s.parts) (this.where[s.side][i] ??= []).push([s.frame, s.body]);
    for (const e of d.shapes ?? []) this.bots[e.side].shape(e);
    for (const e of d.events) {
      this.events.push(e);
      if (e.at && (e.type === 'hit' || e.type === 'bump' || e.type === 'slam')) {
        this.spray(e);
        if (e.type === 'hit' && e.foe) {
          this.crew.know(e.t, e.energy);
          if (e.energy > 7000 && !this.slow.some((x) => Math.abs(x - e.t) < 5)) this.slow.push(e.t);
        }
      }
      if (e.type === 'restart') {
        this.breaks.push(e);
        this.crew.breaks.push(e.t);
      }
      if (e.type === 'dead' && e.at) this.fx.plume(e.t, V(e.at), 5);
    }
    for (const m of d.marks) this.cut(m);
    const n = this.frames.length;
    if (n)
      while (this.crew.path.length * 0.1 <= this.frames[n - 1].t) {
        const i = Math.round(this.idx(this.crew.path.length * 0.1));
        this.crew.put(this.spot(0, i), this.spot(1, i));
      }
  }
  tempo(t) {
    // the biggest blows are shown slowly, and the speed changes gently
    let k = 0;
    for (const T of this.slow) {
      const x = t - T;
      if (x > -0.24 && x < 0.2) k = Math.max(k, x < -0.04 ? ease((x + 0.24) / 0.2) : x < 0.05 ? 1 : 1 - ease((x - 0.05) / 0.15));
    }
    return 1 - 0.82 * k; // only the blow itself: what is thrown rises and lands at its true speed, or a hundred kilos would seem to float
  }
  spray(e) {
    const s = e.foe === 'A' ? 0 : e.foe === 'B' ? 1 : null,
      mdl = s === null ? null : this.bots[s]?.model,
      id = String(e.on ?? '').split('#')[0],
      p = mdl?.byId[id],
      look = p?.mat?.look,
      soft = p ? p.type === 'wheel' || ['black', 'white', 'clear', 'carbon'].includes(look) : false,
      alu = look === 'aluminium' || p?.type === 'motor' || p?.type === 'esc';
    if (e.type === 'hit') {
      const E = Math.max(e.energy ?? 0, 0);
      this.fx.hit(e, {
        E: E * (soft ? 0.25 : 1),
        steel: !soft && !alu,
        ti: look === 'titanium',
        speed: 6 + Math.min(32, (e.tip ?? 20) * 0.38),
        slide: e.slide,
        side: s ?? (e.side === 'A' ? 0 : 1),
      });
      if (E > 1500 && e.at[2] < 0.12) this.floor.add(e.t, e.at[0], e.at[1], 0, 0.3, 0.3, 2, 0.4);
    } else if ((e.energy ?? 0) > 250) this.fx.hit(e, { E: e.energy * 0.05, steel: true, ti: false, speed: 5, side: null });
  }
  tracks(i) {
    // tyre marks: where a wheel turns faster or slower than it rolls
    const f = this.frames[i];
    if (Math.abs(f.t * 50 - Math.round(f.t * 50)) > 0.01) return;
    const i0 = this.grid,
      g = this.frames[i0];
    this.grid = i;
    if (!g || this.breaks.some((b) => b.frame > i0 && b.frame <= i)) return;
    const hz = 1 / (f.t - g.t);
    for (const side of [0, 1]) {
      const b = this.bots[side],
        md = b.model;
      md.wheels.forEach((w, j) => {
        const n = md.byId[w.part].index,
          P = (fr, k) => {
            const wl = this.where[side][n];
            if (!wl) return null;
            let id = wl[0][1];
            for (const [a, x] of wl) if (a <= k) id = x;
            const a = fr.m.get(id);
            if (!a) return null;
            const q = new Q(a[4], a[5], a[6], a[7]);
            return [
              V(md.byId[w.part].at)
                .multiplyScalar(0.001)
                .applyQuaternion(q)
                .add(new THREE.Vector3(a[1], a[2], a[3])),
              V(w.axis).applyQuaternion(q),
            ];
          },
          a = P(g, i0),
          c = P(f, i);
        if (!a || !c || c[0].z > w.radius + 0.012 || Math.abs(c[1].z) > 0.4) return;
        const v = c[0].clone().sub(a[0]),
          fw = new THREE.Vector3().crossVectors(c[1], new THREE.Vector3(0, 0, 1)).normalize(),
          roll = (f.r[side].wheels[j] - g.r[side].wheels[j]) * w.radius,
          along = v.dot(fw),
          across = v.dot(c[1]),
          slip = Math.hypot(roll - along, across) * hz;
        if (slip < 0.5) return;
        const L = Math.hypot(v.x, v.y);
        this.floor.add(
          f.t,
          (a[0].x + c[0].x) / 2,
          (a[0].y + c[0].y) / 2,
          L > 0.004 ? Math.atan2(v.y, v.x) : Math.atan2(fw.y, fw.x),
          L + 0.035,
          0.05 * Math.max(0.35, L > 0.004 ? Math.abs(fw.x * v.x + fw.y * v.y) / L : 1) + 0.012,
          0,
          Math.min(0.8, 0.16 + slip * 0.075)
        );
      });
    }
  }
  cut(m) {
    const h = Math.sin(m.t * 911.7 + m.at?.[0] * 57) * 4375.5,
      r = h - Math.floor(h); // a tooth that taps the floor once a turn leaves a row of uneven nicks
    if (m.floor) {
      if (m.floor === 'floor')
        this.floor.add(
          m.t,
          m.at[0],
          m.at[1],
          Math.atan2(m.dir[1], m.dir[0]),
          Math.max(0.03, (m.L / 1000) * (0.7 + 0.5 * r)),
          Math.max(0.01, (m.w / 1000) * (0.6 + 0.5 * r)),
          1,
          0.25 + 0.4 * r
        );
      return;
    }
    if (m.depth < 0.1) return;
    const b = this.bots[m.side],
      s = b.slots[m.part] ?? b.slots[b.model.byId[m.part]?.index],
      p = s?.p;
    if (!p || p.type) return;
    const n = V(m.n).normalize(),
      at = V(m.p);
    if (Math.abs(n.z) > 0.6) {
      n.set(0, 0, -Math.sign(n.z));
      at.z = (n.z * p.depth) / 2000;
    }
    const x = m.d ? V(m.d) : new THREE.Vector3(1, 0.3, 0);
    x.addScaledVector(n, -x.dot(n));
    if (x.length() < 0.1) x.set(-n.y, n.x, Math.abs(n.z) > 0.9 ? 0 : 1);
    if (Math.abs(n.z) > 0.9 && x.length() < 0.1) x.set(1, 0, 0);
    x.normalize();
    s.cuts.push({
      t: m.t,
      at,
      x,
      L: Math.max(0.012, (m.L / 2000) * 1.15),
      w: Math.max(0.0035, Math.min(0.05, m.w / 2000)),
      k: m.L * m.w * (0.4 + m.depth),
    });
  }
  cuts(t) {
    for (const b of this.bots)
      for (const s of b?.slots ?? []) {
        if (!s?.cuts.length) continue;
        let n = 0;
        while (n < s.cuts.length && s.cuts[n].t <= t) n++;
        if (n === s.shown) continue;
        s.shown = n;
        const list =
          n > 24
            ? s.cuts
                .slice(0, n)
                .sort((a, c) => c.k - a.k)
                .slice(0, 24)
            : s.cuts.slice(0, n);
        b.batch.cuts(s.mesh, list);
        s.mesh.age = Math.min(1, n / 22);
      }
  }
  // --- where everything is. `at` is a time in frames, may lie between two of them
  posed(side, x) {
    const b = this.bots[side],
      md = b.model,
      n = this.frames.length,
      i = Math.floor(x),
      stop = this.breaks.some((e) => e.frame === i + 1),
      k = stop ? 0 : x - i,
      f0 = this.frames[i],
      f1 = this.frames[stop ? i : Math.min(i + 1, n - 1)],
      poses = new Map(),
      out = { body: [], ids: [], turn: [], rams: [] };
    const pose = (id) => {
      let m = poses.get(id);
      if (m !== undefined) return m;
      const a = f0?.m.get(id),
        c = f1?.m.get(id) ?? a;
      if (!a) {
        poses.set(id, null);
        return null;
      }
      const q = new Q(a[4], a[5], a[6], a[7]).slerp(new Q(c[4], c[5], c[6], c[7]), k);
      m = new M4().compose(new THREE.Vector3(a[1] + (c[1] - a[1]) * k, a[2] + (c[2] - a[2]) * k, a[3] + (c[3] - a[3]) * k), q, ONE);
      poses.set(id, m);
      return m;
    };
    b.slots.forEach((s, j) => {
      if (!s) return;
      if (!f0) {
        out.body[j] = b.stand;
        out.ids[j] = 0;
        return;
      }
      const w = this.where[side][j];
      let id = w && w[0][0] <= i ? w[0][1] : -1;
      for (const [a, y] of w ?? []) if (a <= i) id = y;
      let m = id < 0 ? null : pose(id);
      if (!m && id >= 0) {
        m = f1 ? null : null;
      }
      out.body[j] = m;
      out.ids[j] = id;
    });
    const r0 = f0?.r[side],
      r1 = f1?.r[side],
      mix = (u, v) => u + (v - u) * k;
    out.spin = md.rotors.map((_, j) =>
      r0
        ? {
            a: mix(r0.rotors[j][0], Math.abs(r1.rotors[j][0] - r0.rotors[j][0]) > 100 ? r0.rotors[j][0] : r1.rotors[j][0]),
            w: mix(r0.rotors[j][1], r1.rotors[j][1]),
          }
        : { a: 0, w: 0 }
    );
    out.wheel = md.wheels.map((_, j) =>
      r0 ? { a: mix(r0.wheels[j], r1.wheels[j]), w: f1.t > f0.t ? (r1.wheels[j] - r0.wheels[j]) / (f1.t - f0.t) : 0 } : { a: 0, w: 0 }
    );
    return out;
  }
  matrix(b, s, P, whole) {
    // the full matrix of a piece; `whole`: including its own turning
    const B = P.body[s.i];
    if (!B) return null;
    const m = B.clone(),
      j = b.rotOf[s.p.index],
      w = b.wheelOf[s.p.index];
    if (whole && j >= 0) {
      const [c, a] = this.shaft(b, j);
      m.multiply(spin(c, a, P.spin[j].a));
    } else if (whole && w >= 0) {
      const [c, a] = b.axis(s, V(s.p.at).multiplyScalar(0.001), V(b.model.wheels[w].axis));
      m.multiply(spin(c, a, P.wheel[w].a));
    }
    return m.multiply(s.local);
  }
  shaft(b, j) {
    const r = b.model.rotors[j],
      s = b.slots[b.model.byId[r.parts[0]].index];
    return b.axis(s, V(r.at).multiplyScalar(0.001), V(r.axis));
  }
  place(side, x, x0 = x, given = null, before = given) {
    // x: a place in the recording, or null for a machine standing in the pits; x0: when the shutter opened
    const b = this.bots[side];
    if (!b) return;
    const live = x !== null,
      S = this.shutter,
      P = given ?? this.posed(side, live ? x : 0),
      P0 = before ?? (live && x0 < x ? this.posed(side, x0) : P);
    const hold = globalThis.arena?.hold === true;
    b.settle(
      live ? Math.floor(x) : -1,
      live ? this.idx(this.now + 0.4) : -1,
      live && !hold && this.smith
        ? (s, k, e) =>
            this.smith.postMessage({ side, id: b.wave, i: s.i, k, base: s.p.index, st: { own: e.own, cells: e.cells, off: e.off } })
        : null
    );
    const ex = this.explode?.side === side ? this.explode : null;
    b.root.visible = !this.explode || !!ex;
    for (const s of b.slots) {
      if (!s) continue;
      const msh = s.mesh,
        j = b.rotOf[s.p.index],
        w = b.wheelOf[s.p.index],
        sp = j >= 0 ? P.spin[j] : w >= 0 ? P.wheel[w] : null,
        arc = sp ? Math.abs(sp.w) * S : 0,
        fast = arc > 0.14;
      if (s.rod) {
        this.ram(b, s, P, P0, ex);
        continue;
      }
      const M = this.matrix(b, s, P, !fast);
      if (!M || (s.born !== undefined && live && Math.floor(x) < s.born)) {
        msh.visible = false;
        continue;
      }
      msh.visible = true;
      if (ex) {
        const v = ex.dir[s.i] ?? ex.dir[s.p.index];
        M.premultiply(new M4().makeTranslation(v.x * ex.k, v.y * ex.k, v.z * ex.k));
      }
      if (fast) {
        const [c, a] = j >= 0 ? this.shaft(b, j) : b.axis(s, V(s.p.at).multiplyScalar(0.001), V(b.model.wheels[w].axis)),
          inv = s.local.clone().invert(),
          K = this.lite ? 6 : 12,
          sweep = Math.min(arc, 2 * Math.PI) * Math.sign(sp.w);
        msh.spin.set(K, sp.a - sweep, sweep, sweep / K);
        msh.spinC.copy(c.clone().applyMatrix4(inv));
        msh.spinA.copy(a.clone().transformDirection(inv));
        msh.copies = K;
      } else {
        msh.spin.set(0, 0, 0, 0);
        msh.copies = 1;
      }
      msh.matrix.copy(M);
      const B0 = ex || !live ? M : (this.matrix(b, s, P0, !fast) ?? M);
      msh.blur.copy(B0);
    }
    for (const l of b.links) {
      const ok = !ex && P.body[l.a] && P.ids[l.a] === P.ids[l.b];
      l.mesh.visible = !!ok;
      if (ok) {
        l.mesh.matrix.copy(P.body[l.a]);
        l.mesh.blur.copy(P0.body[l.a] ?? P.body[l.a]);
      }
    }
    b.now = P;
    if (live) {
      const m = P.body[b.pc];
      if (m) this.focus[side].copy(V(b.model.stats.com).multiplyScalar(0.001).applyMatrix4(m));
    }
  }
  ram(b, s, P, P0, ex) {
    const r = b.model.rams[b.ramOf[s.i]],
      ia = b.model.byId[r.a].index,
      ib = b.model.byId[r.b].index,
      lo = r.lo / 1000,
      hi = r.hi / 1000,
      set = (p, key) => {
        if (!p.body[ia] || !p.body[ib]) return false;
        const A = V(r.A).multiplyScalar(0.001).applyMatrix4(p.body[ia]),
          B = V(r.B).multiplyScalar(0.001).applyMatrix4(p.body[ib]),
          d = B.sub(A);
        let l = d.length();
        if (l > hi * 1.1) l = lo;
        d.normalize();
        if (ex) {
          const v = ex.dir[s.i];
          A.x += v.x * ex.k;
          A.y += v.y * ex.k;
          A.z += v.z * ex.k;
        }
        const m = new M4().compose(A, new Q().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d), ONE),
          n = m
            .clone()
            .multiply(new M4().makeTranslation(0, 0, lo - 0.05))
            .multiply(new M4().makeScale(1, 1, Math.max(0.03, l - lo + 0.05)));
        key(m, n);
        return true;
      };
    s.mesh.visible = s.rod.visible = set(P, (m, n) => {
      s.mesh.matrix.copy(m);
      s.rod.matrix.copy(n);
    });
    set(P0, (m, n) => {
      s.mesh.blur.copy(m);
      s.rod.blur.copy(n);
    });
  }
  spot(side, i) {
    // where a robot is in recorded frame i
    const b = this.bots[side],
      w = this.where[side][b.pc];
    if (!w) return null;
    let id = w[0][1];
    for (const [n, x] of w) if (n <= i) id = x;
    const f = this.frames[i],
      a = f?.m.get(id);
    if (!a) return null;
    f.at ??= [];
    return (f.at[side] ??= V(b.model.stats.com)
      .multiplyScalar(0.001)
      .applyQuaternion(new Q(a[4], a[5], a[6], a[7]))
      .add(new THREE.Vector3(a[1], a[2], a[3])));
  }
  // --- after the fight
  ring(o) {
    if (!o) {
      if (this.fly) {
        this.fly = null;
        this.cutScene = true;
        this.shotId = null;
        this.ctl.enabled = true;
      }
      return;
    }
    if (o.T === undefined) {
      if (this.fly) this.fly.k = o.k;
      return;
    }
    this.ctl.enabled = false; // the camera flies round the place where both are at the time T, half of the way before it
    const c = this.middle(o.T),
      k = Math.round(o.T * 10),
      [a, b] = this.crew.at(this.crew.to(k, k)),
      along = Math.atan2(b.y - a.y, b.x - a.x),
      tight = (az, turn) => {
        let m = 9;
        for (let i = -4; i <= 4; i++) m = Math.min(m, this.wall(c, az + (turn * i) / 8));
        return Math.min(REACH, m);
      };
    let az = 0,
      top = -9,
      turn = o.turn;
    for (;;) {
      top = -9;
      for (let i = 0; i < 24; i++) {
        const x = along + (i * Math.PI) / 12,
          v = tight(x, turn) - 0.5 * Math.abs(Math.cos(x - along));
        if (v > top) {
          top = v;
          az = x;
        }
      }
      if (tight(az, turn) > 1.9 || Math.abs(turn) < 0.9) break;
      turn *= 0.86;
    } // the arc with the most room; near a wall a shorter one
    this.fly = { ...o, turn, az, id: `ring ${o.T}` };
    this.cutScene = true;
    this.shotId = null;
  }
  wall(c, az) {
    const x = Math.cos(az),
      y = Math.sin(az),
      H = 4.95,
      C = 7.0,
      to = (n, h) => {
        const v = n[0] * x + n[1] * y;
        return v > 1e-4 ? (h - n[0] * c.x - n[1] * c.y) / v : 99;
      };
    return Math.max(
      0.6,
      Math.min(to([1, 0], H), to([-1, 0], H), to([0, 1], H), to([0, -1], H), to([1, 1], C), to([1, -1], C), to([-1, 1], C), to([-1, -1], C))
    );
  } // how far it is to the wall
  middle(t) {
    const m = new THREE.Vector3(),
      k = t * 10;
    let W = 0;
    for (let j = Math.round(k) - 11; j <= k + 11; j++) {
      const w = Math.exp(-((j - k) ** 2) / 24),
        [a, b] = this.crew.at(this.crew.to(j, Math.floor(k + 1e-6)));
      m.addScaledVector(a, w / 2).addScaledVector(b, w / 2);
      W += w;
    }
    m.multiplyScalar(1 / W);
    m.z = Math.max(0.15, m.z);
    return m;
  }
  visit(v) {
    if (v) {
      this.guest = v;
      this.ctl.enabled = false;
    } else if (this.guest) {
      this.guest = null;
      this.ctl.enabled = true;
      this.cutScene = true;
      this.shotId = null;
    }
    this.calm = 0;
  } // one robot before the fight, or both again
  room(o) {
    // o: [{ main, own }, ...] which bodies still belong to each machine
    if (!o) {
      if (this.hall) {
        this.hall = null;
        this.cutScene = true;
        this.shotId = null;
        this.ctl.enabled = true;
      }
      return;
    }
    this.ctl.enabled = false;
    const x = this.frames.length - 1;
    this.hall = {
      spin: true,
      mark: null,
      bots: this.bots.map((b, i) => {
        const P = this.posed(i, x),
          own = new Set(this.wreck[i].own),
          j = P.ids.indexOf(this.wreck[i].main),
          inv = (P.body[j < 0 ? b.pc : j] ?? new M4()).clone().invert(),
          box = new THREE.Box3(),
          p = new THREE.Vector3(),
          body = P.body.map((m, n) => (m && own.has(P.ids[n]) ? m.clone().premultiply(inv) : null));
        b.model.parts.forEach((q, n) => {
          if (body[n])
            for (let k = 0; k < 8; k++)
              box.expandByPoint(
                p
                  .set(k & 1 ? q.max[0] : q.min[0], k & 2 ? q.max[1] : q.min[1], k & 4 ? q.max[2] : q.min[2])
                  .multiplyScalar(0.001)
                  .applyMatrix4(body[n])
              );
        });
        if (box.isEmpty()) box.set(new THREE.Vector3(-0.4, -0.4, 0), new THREE.Vector3(0.4, 0.4, 0.3));
        for (const w of [...P.spin, ...P.wheel]) w.w = 0;
        const c = box.getCenter(new THREE.Vector3()),
          r = Math.max(0.3, box.getSize(p).length() / 2);
        return { P, body, c, r, yaw: i ? -2.2 : -0.95, pitch: 0.42, vy: 0, vp: 0, to: null };
      }),
    };
    this.cutScene = true;
    this.shotId = null;
  }
  face(w) {
    if (!this.hall) return;
    this.hall.mark = w;
    for (const b of this.hall.bots) b.to = null;
    if (!w) return;
    const b = this.hall.bots[w.side],
      p = V(w.at),
      n = w.n ? V(w.n) : p.clone().sub(b.c);
    if (n.lengthSq() < 0.01) n.set(0, 0, 1);
    n.normalize();
    this.hall.mark = { ...w, p };
    b.to = [-Math.PI / 2 - Math.atan2(n.y, n.x), Math.asin(Math.max(-1, Math.min(1, n.z)))];
    b.vy = b.vp = 0;
  } // turn that robot so that the wound looks at the viewer
  near(side) {
    const h = this.hall;
    if (!h) return;
    for (const b of h.bots) b.to = null;
    h.mark = h.mark ? null : { side, whole: true, p: h.bots[side].c.clone() };
  } // closer to one robot, and back
  drag(side, dx, dy) {
    const b = this.hall?.bots[side];
    if (!b) return;
    b.to = null;
    const k = this.hall.mark;
    if (k && !k.whole) this.hall.mark = { side: k.side, whole: true, p: this.hall.bots[k.side].c.clone() };
    b.yaw += dx;
    b.pitch = Math.max(-1.6, Math.min(1.6, b.pitch + dy));
    b.vy = dx;
    b.vp = dy;
    this.hall.spin = false;
  }
  stood(dt) {
    // both robots on their turning places
    const h = this.hall,
      D = new M4(),
      R = new M4(),
      c = this.cam,
      T = this.ctl.target,
      tall = c.aspect < 1.1,
      size = Math.max(...h.bots.map((b) => b.r)),
      x = size * (tall ? 1.04 : 1.5),
      n = this.frames.length - 1;
    this.now = this.frames[n].t;
    this.dt = 1 / 60;
    this.fade = 1;
    this.calm = this.still = 0;
    h.bots.forEach((b, i) => {
      if (b.to) {
        const k = 1 - Math.exp(-dt * 6);
        let d = b.to[0] - b.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        b.yaw += d * k;
        b.pitch += (b.to[1] - b.pitch) * k;
      } else if (!b.held) {
        b.yaw += b.vy;
        b.pitch = Math.max(-1.6, Math.min(1.6, b.pitch + b.vp));
        const f = Math.exp(-dt * 5);
        b.vy *= f;
        b.vp *= f;
        if (h.spin) b.yaw += dt * 0.32;
      }
      const at = new THREE.Vector3(i ? x : -x, 1.4, 1.75);
      D.makeTranslation(at)
        .multiply(R.makeRotationX(b.pitch))
        .multiply(R.makeRotationZ(b.yaw))
        .multiply(R.makeTranslation(-b.c.x, -b.c.y, -b.c.z));
      const old = b.D ? b.last : null;
      b.D = (b.D ?? new M4()).copy(D);
      b.last = { ...b.P, body: b.body.map((m) => m && m.clone().premultiply(D)) };
      this.place(i, n, n, b.last, old ?? b.last);
      this.focus[i].copy(at);
    });
    this.cuts(this.now);
    if (this.shotId !== 'hall') {
      this.shotId = 'hall';
      this.cutScene = true;
    }
    const d = size * 5.2,
      f = (Math.atan(Math.max((x + size * 1.02) / d / c.aspect, (size * 0.95) / d)) * 360) / Math.PI,
      home = new THREE.Vector3(0, 1.4 - d, 1.8),
      goal = new THREE.Vector3(0, 1.4, 1.73),
      W = h.mark && h.mark.p.clone().applyMatrix4(h.bots[h.mark.side].D);
    if (W) h.seen = h.seen && h.k > 0.02 ? h.seen.lerp(W, 1 - Math.exp(-dt * 7)) : W;
    h.k = (h.k ?? 0) + ((W ? (h.mark.whole ? 0.6 : 0.9) : 0) - (h.k ?? 0)) * (1 - Math.exp(-dt * 5));
    let g = f;
    if (h.k > 0.002 && h.seen) {
      home.lerp(new THREE.Vector3(h.seen.x, h.seen.y - size * (h.mark && !h.mark.whole ? 1.5 : 2.3), h.seen.z + 0.08), h.k);
      goal.lerp(h.seen, h.k);
      g = f + (Math.max(30, Math.min(f, 38)) - f) * h.k;
    }
    if (Math.abs(c.fov - g) > 1e-4) {
      c.fov = g;
      c.updateProjectionMatrix();
    }
    c.position.copy(home);
    T.copy(goal);
    c.lookAt(goal);
    c.updateMatrixWorld();
    return this.frames[n];
  }
  marked() {
    const w = this.hall?.mark;
    if (!w || w.whole) return null;
    const p = w.p.clone().applyMatrix4(this.hall.bots[w.side].D).project(this.cam);
    return [(p.x + 1) / 2, (1 - p.y) / 2];
  } // where the chosen wound is in the picture
  reach(side) {
    const m = this.bots[side].model,
      c = m.stats.com;
    return (this.bots[side].reach ??=
      0.05 +
      Math.max(
        ...m.parts.map((p) =>
          Math.hypot(
            Math.max(Math.abs(p.min[0] - c[0]), Math.abs(p.max[0] - c[0])),
            Math.max(Math.abs(p.min[1] - c[1]), Math.abs(p.max[1] - c[1]))
          )
        )
      ) /
        1000);
  } // how far a machine goes from its middle
  orbit(dt) {
    // the flight round the blow
    const c = this.cam,
      o = this.fly,
      k = this.now * 10,
      i = Math.floor(k),
      f = k - i,
      m = this.middle(this.now),
      [a, b] = this.crew.at(i),
      [a2, b2] = this.crew.at(this.crew.to(i + 1, i)),
      A = a.clone().lerp(a2, f),
      B = b.clone().lerp(b2, f),
      az = o.az + o.turn * (o.k - 0.5),
      d = Math.min(REACH + 0.2, this.wall(m, az));
    if (this.shotId !== o.id) {
      this.shotId = o.id;
      this.cutScene = true;
    }
    m.z = Math.max(0.18, ((A.z + B.z) / 2) * 0.9);
    c.position.set(
      m.x + Math.cos(az) * d,
      m.y + Math.sin(az) * d,
      0.42 + 0.6 * o.k + Math.max(0, REACH + 0.2 - d) * 0.35 + Math.max(0, m.z - 0.4) * 0.4
    );
    this.ctl.target.copy(m);
    c.lookAt(m);
    c.updateMatrixWorld();
    const inv = c.matrixWorldInverse.copy(c.matrixWorld).invert();
    let hx = 0,
      hy = 0;
    for (const [p, side] of [
      [A, 0],
      [B, 1],
    ]) {
      const v = p.clone().applyMatrix4(inv),
        z = Math.max(0.7, -v.z);
      hx = Math.max(hx, (Math.abs(v.x) + this.reach(side)) / z);
      hy = Math.max(hy, (Math.abs(v.y) + 0.42) / z);
    }
    const need = Math.min(1.1, Math.max(hx / c.aspect, hy)),
      was = this.cutScene || !this.lens ? need : this.lens;
    this.lens = was + (need - was) * (1 - Math.exp(-dt * 5));
    const g = (Math.atan(this.lens) * 360) / Math.PI;
    if (Math.abs(c.fov - g) > 1e-4) {
      c.fov = g;
      c.updateProjectionMatrix();
    }
  }
  show(t, dt = 1 / 60) {
    // the fight at time t
    if (this.hall) return this.stood(dt);
    const n = this.frames.length;
    if (!n) return;
    const x = this.idx(t);
    let x0 = this.idx(t - this.shutter);
    this.fade = 1;
    for (const b of this.breaks) {
      if (b.frame <= x) x0 = Math.max(x0, b.frame);
      if (b.t > this.now !== b.t > t) this.cutScene = true;
      this.fade = Math.min(this.fade, ease((Math.abs(t - b.t) - 0.05) / 0.3));
    }
    /* the referee's restart is a cut through black */ if (Math.abs(t - this.now) > 0.35) {
      this.cutScene = true;
      this.shotId = null;
    }
    if (t !== this.now) this.still = this.calm = 0;
    this.dt = Math.abs(t - this.now);
    this.now = t;
    this.place(0, x, x0);
    this.place(1, x, x0);
    this.cuts(t);
    return this.frames[Math.floor(x)];
  }
  shake(t) {
    // blows are felt through the floor by whoever holds the camera
    let k = 0;
    for (let j = this.events.length - 1; j >= 0; j--) {
      const e = this.events[j];
      if (e.t > t) continue;
      if (t - e.t > 0.6) break;
      const E = e.type === 'hit' ? e.energy : (e.energy ?? 0) * 0.4;
      if (E > 1500 && e.at)
        k +=
          Math.min(1, E / 16000) *
          Math.exp(-(t - e.t) * 8) *
          Math.min(1.4, 3 / Math.max(1.4, Math.hypot(e.at[0] - this.cam.position.x, e.at[1] - this.cam.position.y)));
    }
    return Math.min(1.3, k);
  }
  fit(pts, n) {
    // how far back along n the camera must stand to see all these points with room for a robot around them
    const r = new THREE.Vector3(-n.y, n.x, 0).normalize(),
      u = n.clone().cross(r),
      ty = Math.tan((this.cam.fov * Math.PI) / 360) * 0.94,
      tx = ty * this.cam.aspect;
    let R = 0;
    for (const p of pts) {
      const q = p.clone().sub(this.ctl.target),
        z = q.dot(n);
      R = Math.max(R, z + (Math.abs(q.dot(r)) + 0.8) / tx, z + (Math.abs(q.dot(u)) + 0.4) / ty);
    }
    return R;
  }
  aim(dt) {
    if (this.hall) return;
    if (this.fly) return this.orbit(dt);
    if (this.guest) return this.guest.step(dt, this.cam, this.ctl.target);
    const c = this.cam,
      T = this.ctl.target,
      live = this.frames.length > 0 && !this.explode,
      one = this.mode === 'A' ? 0 : this.mode === 'B' ? 1 : null;
    const zoom = (f) => {
        if (Math.abs(c.fov - f) > 1e-4) {
          c.fov = f;
          c.updateProjectionMatrix();
        }
      },
      base = c.aspect < 1 ? 48 : FOV;
    if (this.mode === 'free') {
      if (live && this.crew.path.length) {
        const k = this.now * 10,
          m = new THREE.Vector3();
        let W = 0;
        for (let j = Math.round(k) - 15; j <= k + 15; j++) {
          const w = Math.exp(-((j - k) ** 2) / 60),
            [a, b] = this.crew.at(this.crew.to(j, Math.floor(k + 1e-6)));
          m.addScaledVector(a, w / 2).addScaledVector(b, w / 2);
          W += w;
        }
        m.multiplyScalar(1 / W);
        m.z = Math.max(0.12, m.z);
        if (this.held) {
          const d = m.clone().sub(this.held);
          T.add(d);
          c.position.add(d);
        }
        this.held = m;
      }
      this.ctl.update();
      return;
    } // the person drives; the view goes along with the fight
    this.held = null;
    if (live && this.mode !== 'top') {
      const s = this.crew.shot(this.mode, this.now, c.aspect);
      if (!s) return;
      const id = this.mode + s.id,
        v = this.view;
      if (this.shotId !== id || !v) {
        this.shotId = id;
        this.cutScene = true;
        this.view = { az: s.az, el: s.el, tan: s.tan, d: s.dist };
      } else follow(v, s, dt);
      const w = this.view;
      c.position.copy(s.pos);
      T.set(Math.cos(w.az) * Math.cos(w.el), Math.sin(w.az) * Math.cos(w.el), Math.sin(w.el))
        .multiplyScalar(w.d / Math.max(0.3, Math.cos(w.el)))
        .add(c.position);
      zoom((Math.atan(w.tan) * 360) / Math.PI);
      this.ctl.update();
      return;
    }
    if (live) {
      if (this.shotId !== 'top') {
        this.shotId = 'top';
        this.cutScene = true;
      }
      T.set(0, 0, 0);
      c.position.set(0, -0.6, 11.5);
      zoom(base);
      this.ctl.update();
      return;
    }
    // the pits: a quiet move to the chosen robot
    const jump = this.shotId !== 'pits';
    this.shotId = 'pits';
    zoom(base);
    const [a, b] = this.focus,
      goal = one === null ? a.clone().add(b).multiplyScalar(0.5) : (one ? b : a).clone(),
      n = new THREE.Vector3(one === null ? -0.2 : one ? 0.5 : -0.5, -1, one === null ? 0.3 : 0.42).normalize();
    goal.z = this.explode ? 0.12 + 0.2 * this.explode.k : Math.max(0.12, goal.z);
    const k = jump ? 1 : 1 - Math.exp(-dt * 5);
    T.lerp(goal, k);
    const far = one === null ? Math.max(2.5, this.fit([a, b], n)) : c.aspect < 1 ? 3.6 : 2.7;
    c.position.lerp(goal.clone().addScaledVector(n, far), k);
    if (jump) this.cutScene = true;
    this.ctl.update();
  }
  inspect(side, k) {
    // pulls one robot apart
    this.cutScene = true;
    this.calm = 0;
    if (side === null) {
      this.explode = null;
      for (const b of this.bots) if (b) b.root.visible = true;
      return;
    }
    const m = this.bots[side].model,
      c = m.stats.com;
    this.explode = {
      side,
      k,
      dir: m.parts.map((p) => {
        const mid = [0, 1, 2].map((q) => (p.min[q] + p.max[q]) / 2 - c[q]);
        return new THREE.Vector3(mid[0] * 0.0011, mid[1] * 0.0014, Math.max(-60, mid[2]) * 0.0032 + 0.14);
      }),
    };
    this.bots[1 - side].root.visible = false;
  }
  render() {
    const e = this.eye,
      c = this.cam,
      t = this.now,
      live = this.frames.length > 0 && !this.explode;
    e.copy(c, false);
    e.fov = c.fov;
    const D = c.position.distanceTo(this.ctl.target);
    if (live && this.mode !== 'top' && !this.hall && !this.fly) {
      const b = (live ? this.shake(t) : 0) * 0.0022 * Math.min(1, c.fov / 30);
      if (b > 1e-6) e.quaternion.multiply(new Q().setFromEuler(new THREE.Euler(Math.sin(t * 83) * b, Math.sin(t * 67 + 1) * b * 0.7, 0)));
    }
    e.updateProjectionMatrix();
    e.updateMatrixWorld(true);
    this.arena.open(e);
    this.floor.show(live ? t : 0);
    this.r.info.reset();
    const near = this.focus && this.focus[0].distanceTo(this.focus[1]) < 1.7,
      boxes = this.bots.map((b, i) =>
        b?.root.visible ? { center: this.focus[i], radius: this.explode ? 1.9 : 0.84, mask: near ? 6 : 2 << i } : null
      );
    for (const b of this.bots) b?.batch.upload(this.cutScene);
    const P = this.pipe,
      moved = !this.vp || !this.vp.equals(e.matrixWorld);
    this.vp = e.matrixWorld.clone();
    this.still = moved ? 0 : (this.still ?? 0) + 1;
    const res = new THREE.Vector2(P.w, P.h);
    this.fx.show(this.hall ? 1e5 : live ? t : -1, e, null, P.G.depthTexture, res, this.shutter);
    this.arena.paneU.tDepth.value = P.G.depthTexture;
    this.arena.paneU.px.value.set(1 / P.iw, 1 / P.ih);
    P.render(this.s, [this.fx.scene], e, {
      lamps: this.arena.lamps,
      boxes,
      casters: this.bots.flatMap((b, i) => (b?.root.visible && b.batch.shade ? [{ mesh: b.batch.shade, mask: 2 << i }] : [])),
      spins: this.bots.some((b) => b?.root.visible && b.batch.pieces.some((p) => p.visible && p.copies > 1 && p.fast)),
      focus: Math.max(0.5, D),
      blur: this.explode ? 3 : Math.min(6, 8 / Math.max(1.3, D)),
      shutter: this.shutter,
      dt: Math.max(1 / 240, live ? this.dt || 1 / 60 : 1 / 60),
      still: this.still > 2,
      cut: this.cutScene,
      expo: this.exposure * (live ? (this.fade ?? 1) : 1),
      glass: this.arena.glass,
    });
    for (const b of this.bots) b?.batch.after();
    this.cutScene = false;
  }
}
