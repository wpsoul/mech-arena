// The stage: shows any moment of a recorded fight. It knows where the bodies are and how their joints are turned; everything else follows from the designs.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Creature } from './creature.js';
import { load } from './skin.js';
import { dress, drop } from './own.js';
import { Arena } from './arena.js';
import { Surfaces } from './gfx/surface.js';
import { Pipeline } from './gfx/pipeline.js';
import { Effects, Marks } from './gfx/fx.js';
import { Crew, follow } from './crew.js';
const V3 = THREE.Vector3,
  M4 = THREE.Matrix4,
  Q = THREE.Quaternion,
  V = (a) => new V3(...a),
  SHUTTER = 1 / 110,
  FOV = 30,
  HZ = 100,
  STATE = 6,
  ONE = new V3(1, 1, 1),
  ease = (x) => {
    x = Math.min(1, Math.max(0, x));
    return x * x * (3 - 2 * x);
  };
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
    this.surf = new Surfaces(lite);
    this.pipe = new Pipeline(r, this.surf);
    this.arena = new Arena(r, this.surf);
    this.s.add(this.arena.solid);
    this.fx = new Effects(this.surf, this.s);
    this.floor = new Marks(r, lite);
    this.arena.marks.value = this.floor.rt.texture;
    this.cam = new THREE.PerspectiveCamera(FOV, 1, 0.06, 80);
    this.cam.up.set(0, 0, 1);
    this.cam.position.set(0, -5.7, 1.6);
    this.eye = this.cam.clone();
    this.target = new V3(0, 0, 0.5);
    this.exposure = 0.92;
    this.quality = 1;
    this.rate = 1;
    this.crew = new Crew();
    this.bots = [];
    this.focus = [new V3(-3, 0, 0.5), new V3(3, 0, 0.5)];
    this.mode = 'auto';
    this.turns = new THREE.PerspectiveCamera(FOV, 1, 0.06, 80);
    this.turns.up.set(0, 0, 1);
    this.ctl = new OrbitControls(this.turns, r.domElement);
    Object.assign(this.ctl, {
      enableDamping: true,
      dampingFactor: 0.09,
      enablePan: false,
      minDistance: 1.6,
      maxDistance: 9,
      minPolarAngle: 0.12,
      maxPolarAngle: Math.PI * 0.49,
      zoomSpeed: 0.7,
    });
    this.ctl.addEventListener('start', () => {
      if (this.mode !== 'free') {
        this.take();
        this.mode = 'free';
        this.onmode?.('free');
      }
    });
    this.clear();
    (this.sizes = new ResizeObserver(() => this.size())).observe(el);
    this.size();
    r.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      this.onlost?.();
    });
    r.domElement.addEventListener('webglcontextrestored', () => this.onback?.());
  }
  async warm(tick) {
    const r = this.r,
      A = this.arena,
      tri = this.pipe.tri.geometry,
      near = A.near,
      list = [
        A.paint,
        A.floorMesh,
        near.mesh,
        near.shade,
        A.far.mesh,
        A.glass,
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
    for (const b of this.bots) b.root.visible = false;
    this.pipe.bake(this.s, (on) => A.light(on), new V3(0, 0, 1.2), A.lamps);
    for (const b of this.bots) b.root.visible = true;
    tick?.(1);
    await rest();
    if (this.lost) throw new Error('the graphics card stopped');
    this.el.appendChild(r.domElement);
    this.size();
  }
  close() {
    this.sizes.disconnect();
    this.ctl.dispose();
    this.onlost = this.onback = this.onmode = null;
    this.r.domElement.remove();
    this.r.dispose();
  }
  size() {
    const F = this.shape /* the size of a film while one is drawn (video.js) */,
      X = this.el.clientWidth || 1,
      Y = this.el.clientHeight || 1,
      W = F?.[0] ?? X,
      h = F?.[1] ?? Y,
      k = F ? Math.min(X / W, Y / h) : 1,
      d = Math.min(devicePixelRatio || 1, 2),
      pr = F ? 1 : d * Math.min(1, Math.sqrt((this.lite ? 1.1e6 : 3.4e6) / (W * h * d * d)));
    this.W = Math.round(W * pr);
    this.H = Math.round(h * pr);
    this.r.setSize(this.W, this.H, false);
    Object.assign(this.r.domElement.style, { width: `${W * k}px`, height: `${h * k}px` });
    this.cam.aspect = W / h;
    this.cam.updateProjectionMatrix();
    this.pipe.scale = Math.min(1, Math.max(0.4, Math.sqrt(((this.lite ? 0.62e6 : 1.75e6) * this.quality) / (this.W * this.H))));
    this.pipe.size(this.W, this.H);
  }
  clear() {
    for (const b of this.bots) b.wipe();
    this.frames = [];
    this.states = [];
    this.lists = [];
    this.events = [];
    this.slow = [];
    this.crew.clear();
    this.fx.clear();
    this.floor.clear();
    this.now = -1;
    this.cut = true;
    this.shotId = null;
    this.drips = 0;
  }
  async fighters(files, tick) {
    const skins = await Promise.all(files.map((f) => (f.own ? dress(f.own, this.lite, tick) : load(f.model, this.lite, tick))));
    for (const b of this.bots) {
      this.s.remove(b.root);
      b.dispose();
      if (b.file.own && !files.some((f) => f.own === b.file.own)) drop(b.file.own);
    }
    this.bots = [];
    this.clear();
    this.bots = files.map((f, i) => {
      const b = new Creature(f, this.surf, i, skins[i]);
      this.s.add(b.root);
      this.fx.paint(i, new THREE.Color(b.main.x, b.main.y, b.main.z));
      return b;
    });
  }
  // --- where everything is
  list(k) {
    let i = this.lists.length - 1;
    while (i > 0 && this.lists[i].from > k) i--;
    return this.lists[i];
  }
  pose(x, out) {
    // every link of both creatures at a place in the recording that may lie between two frames; out: a map for each side
    const n = this.frames.length,
      k = Math.max(0, Math.min(n - 1, Math.floor(x))),
      L = this.list(k),
      a = this.frames[k],
      next = Math.min(n - 1, k + 1),
      c = this.list(next) === L ? this.frames[next] : a,
      f = Math.min(1, Math.max(0, x - k)),
      p = new V3(),
      q = new Q(),
      q2 = new Q(),
      H = new Q(),
      at = new V3(),
      ax = new V3();
    for (const m of out) m.clear();
    let o = 0;
    for (const b of L.list) {
      const m = out[b.team],
        P = [];
      const root = (s) => s[o];
      p.set(a[o] + (c[o] - a[o]) * f, a[o + 1] + (c[o + 1] - a[o + 1]) * f, a[o + 2] + (c[o + 2] - a[o + 2]) * f);
      q.set(a[o + 3], a[o + 4], a[o + 5], a[o + 6]);
      q2.set(c[o + 3], c[o + 4], c[o + 5], c[o + 6]);
      if (q.dot(q2) < 0) q2.set(-q2.x, -q2.y, -q2.z, -q2.w);
      q.slerp(q2, f).normalize();
      o += 7;
      const r = new M4().compose(p, q, ONE);
      P.push(r);
      m.set(b.links[0].uid, r);
      if (!b.limb) m.root = r;
      for (let i = 1; i < b.links.length; i++) {
        const l = b.links[i],
          w = a[o] + (c[o] - a[o]) * f;
        o++;
        H.setFromAxisAngle(ax.set(...l.axis), w);
        const M = new M4().compose(at.set(...l.at), H, ONE).premultiply(P[l.parent]);
        P.push(M);
        m.set(l.uid, M);
      }
      const set = new Set(b.links.map((l) => l.uid));
      for (const l of b.links) (m.with ??= new Map()).set(l.uid, set);
    }
    return out;
  }
  feed(d) {
    // more of the fight
    for (const e of d.events) {
      this.events.push(e);
      if (e.type === 'bodies') {
        this.lists.push(e);
        for (const b of this.bots) b.bodies(e.t, e.list);
      }
    }
    this.frames.push(...d.frames);
    this.states.push(...d.states);
    const n = this.frames.length,
      m = (this.tmp ??= [new Map(), new Map()]);
    for (const e of d.events) this.tell(e, m);
    while (this.crew.path.length * 0.1 * HZ < n) {
      this.pose(this.crew.path.length * 0.1 * HZ, m);
      this.crew.put(...m.map((x) => new V3().setFromMatrixPosition(x.root)));
    }
  }
  tell(e, m) {
    // what an event looks like
    const at = e.at && V(e.at);
    if (e.type === 'bite') {
      const big = e.speed > 4;
      this.fx.hit(
        { t: e.t, at: e.at, dir: [0, 0, 1] },
        { E: 60 + Math.min(900, e.speed * e.speed * 3), steel: true, ti: false, speed: 4 + e.speed * 0.4, side: 1 - e.who }
      );
      this.mark(e, m, e.tool === 'spike' ? 0.02 : 0.05, e.tool === 'spike' ? 0.014 : 0.006);
      if (big) this.crew.know(e.t, 700);
    }
    if (e.type === 'tear') {
      this.bots[1 - e.who].tear(e.t, e.uid, V(e.a), V(e.b), e.n && V(e.n), e.scar);
      return;
    }
    if (e.type === 'open') {
      const b = this.bots[e.who],
        k = Math.min(this.frames.length - 1, e.t * HZ);
      if (k < 0) return;
      this.pose(k, m);
      const M = m[e.who].get(e.uid);
      if (!M) return;
      const n = V(e.n).normalize();
      b.open(e.t, e.uid, at.clone().applyMatrix4(M.clone().invert()), n, e.r);
      const w = n.clone().transformDirection(M);
      this.fx.hit({ t: e.t, at: e.at, dir: [w.x, w.y, w.z] }, { E: 1900, steel: true, ti: false, speed: 9, side: e.who });
      this.crew.know(e.t, 1500);
      if (!this.slow.some((t) => Math.abs(t - e.t) < 4)) this.slow.push(e.t);
      return;
    }
    if (e.type === 'blow') {
      this.fx.hit(
        { t: e.t, at: e.at, dir: e.n },
        {
          E: Math.min(900, 20 + e.push * 0.5 * (e.hard ? 1.6 : 0.6)),
          steel: !!e.hard || e.push > 200,
          ti: false,
          speed: 3 + e.speed * 0.7,
          side: e.push > 120 ? e.who : null,
        }
      );
      if (e.speed > 3.5) this.crew.know(e.t, 400);
    }
    if (e.type === 'floor' && e.push > 40)
      this.floor.add(e.t, e.at[0], e.at[1], (e.push * 0.37) % 3.1, 0.05, 0.02, 1, Math.min(0.6, 0.15 + e.push / 900));
    if (e.type === 'floor' && e.hard && e.speed > 3)
      this.fx.hit({ t: e.t, at: e.at, dir: [0, 0, 1] }, { E: 40 + e.speed * 10, steel: true, ti: false, speed: 4, side: null });
    if (e.type === 'limb') {
      this.fx.hit({ t: e.t, at: e.at, dir: [0, 0, 1] }, { E: 2600, steel: true, ti: false, speed: 13, side: e.who });
      this.crew.know(e.t, 2000);
      if (!this.slow.some((t) => Math.abs(t - e.t) < 4)) this.slow.push(e.t);
    }
    if (e.type === 'gear') {
      this.fx.plume(e.t, at, 4);
      this.crew.know(e.t, 1600);
      if (!this.slow.some((t) => Math.abs(t - e.t) < 4)) this.slow.push(e.t);
    }
    if (e.type === 'jump') this.crew.know(e.t + 0.8, 500);
  }
  mark(e, m, L, w) {
    // a scar on the part that was hit, in the axes of that part
    const k = Math.min(this.frames.length - 1, e.t * HZ),
      side = 1 - e.who;
    if (k < 0) return;
    this.pose(k, m);
    const M = m[side].get(e.uid);
    if (!M) return;
    const p = V(e.at).applyMatrix4(M.clone().invert()),
      x = new V3(Math.sin(e.t * 91), Math.cos(e.t * 57), Math.sin(e.t * 33)).normalize();
    const d = this.bots[side].dir.get(e.uid);
    if (d && e.tool === 'blade') {
      const v = V(d);
      x.addScaledVector(v, -x.dot(v)).normalize();
    }
    this.bots[side].scar(e.t, e.uid, p, e.n && V(e.n), x, L, w);
  }
  tempo(t) {
    let k = 0;
    for (const T of this.slow) {
      const x = t - T;
      if (x > -0.24 && x < 0.34) k = Math.max(k, x < -0.04 ? ease((x + 0.24) / 0.2) : x < 0.14 ? 1 : 1 - ease((x - 0.14) / 0.2));
    }
    return 1 - 0.76 * k;
  }
  get shutter() {
    return SHUTTER * Math.min(1, Math.max(0.12, this.rate));
  }
  state(t) {
    const s = this.states[Math.max(0, Math.min(this.states.length - 1, Math.floor(t * 50)))];
    return (
      s &&
      [0, 1].map((i) => ({
        on: s[i * STATE] > 0,
        pressure: s[i * STATE + 1],
        gear: s[i * STATE + 2],
        legs: s[i * STATE + 3],
        down: s[i * STATE + 4],
        leak: s[i * STATE + 5],
      }))
    );
  }
  // --- after the fight
  ring(o) {
    if (!o) {
      if (this.fly) {
        this.fly = null;
        this.cut = true;
        this.shotId = null;
      }
      return;
    }
    if (o.T === undefined) {
      if (this.fly) this.fly.k = o.k;
      return;
    } // the camera flies round the place where both are at the time T, half of the way before it
    const c = this.middle(o.T),
      k = o.T * 10,
      [a, b] = this.crew.at(Math.round(k)),
      along = Math.atan2(b.y - a.y, b.x - a.x),
      tight = (az, turn) => {
        let m = 9;
        for (let i = -4; i <= 4; i++) m = Math.min(m, this.wall(c, az + (turn * i) / 8));
        return Math.min(3.4, m);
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
      if (tight(az, turn) > 2.5 || Math.abs(turn) < 0.9) break;
      turn *= 0.86;
    } // the arc with the most room; near a wall a shorter one
    this.fly = { ...o, turn, az, id: `ring ${o.T}` };
    this.cut = true;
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
  visit(v) {
    if (v) {
      this.guest = v;
      this.ctl.enabled = false;
    } else if (this.guest) {
      this.guest = null;
      this.ctl.enabled = true;
      this.cut = true;
      this.shotId = null;
    }
  } // one robot before the fight, or both again
  room(o) {
    if (!o) {
      if (this.hall) {
        this.hall = null;
        this.cut = true;
        this.shotId = null;
        this.ctl.enabled = true;
      }
      return;
    }
    this.ctl.enabled = false;
    const n = this.frames.length,
      m = [new Map(), new Map()];
    this.pose(n - 1, m);
    this.hall = {
      spin: true,
      mark: null,
      bots: m.map((x, i) => {
        const inv = x.root.clone().invert(),
          host = x.with.get(this.bots[i].body.links[0].uid),
          L = new Map(),
          box = new THREE.Box3(),
          p = new V3();
        for (const [uid, M] of x)
          if (host.has(uid)) {
            const K = M.clone().premultiply(inv);
            L.set(uid, K);
            box.expandByPoint(p.setFromMatrixPosition(K));
            const l = this.bots[i].body.links.find((q) => q.uid === uid);
            if (l && l.len !== 0 && l.dir)
              box.expandByPoint(
                p
                  .set(...l.dir)
                  .multiplyScalar(l.tube?.L ?? 0)
                  .applyMatrix4(K)
              );
          }
        L.with = x.with;
        const c = box.getCenter(new V3()),
          r = Math.max(0.5, box.getSize(p).length() / 2);
        return { L, c, r, yaw: i ? -2.2 : -0.95, pitch: 0.42, vy: 0, vp: 0, to: null };
      }),
    };
    this.cut = true;
    this.shotId = null;
  }
  face(w) {
    if (!this.hall) return;
    this.hall.mark = w;
    for (const b of this.hall.bots) b.to = null;
    if (!w) return;
    const b = this.hall.bots[w.side],
      K = b.L.get(w.uid);
    if (!K) {
      this.hall.mark = null;
      return;
    }
    const h = this.bots[w.side].onto(Infinity, w.uid, V(w.at), w.n && V(w.n)),
      p = (h?.at ?? V(w.at)).applyMatrix4(K),
      n = h ? (w.n ? h.n.add(V(w.n)).normalize() : h.n).transformDirection(K) : p.clone().sub(b.c).normalize();
    if (n.lengthSq() < 0.1) n.set(0, 0, 1);
    w = this.hall.mark = { ...w, p };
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
      S = this.state(1e9),
      t = this.frames.length / HZ,
      D = new M4(),
      R = new M4(),
      tall = this.cam.aspect < 1.1,
      x = tall ? 1.02 : 1.5;
    this.now = t;
    this.dt = 1 / 60;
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
      const at = new V3(i ? x : -x, 1.4, 1.95);
      D.makeTranslation(at)
        .multiply(R.makeRotationX(b.pitch))
        .multiply(R.makeRotationZ(b.yaw))
        .multiply(R.makeTranslation(-b.c.x, -b.c.y, -b.c.z));
      const B = this.bots[i],
        m = B.mats,
        o = B.olds;
      for (const q of [m, o]) {
        q.clear();
        for (const [u, K] of b.L) q.set(u, K.clone().premultiply(D));
        q.with = b.L.with;
      }
      B.known = (p, q) => m.with.get(p)?.has(q) && m.has(p) && m.has(q);
      B.place(t, m, 'matrix');
      B.place(t, o, 'blur');
      for (const p of B.list) if (!p.piece.visible) p.piece.seen = false;
      B.wear(t);
      B.lights(!S || S[i].on ? 1 : 0.015);
      this.focus[i].copy(at);
      b.D = (b.D ?? new M4()).copy(D);
    });
    if (this.shotId !== 'hall') {
      this.shotId = 'hall';
      this.cut = true;
    }
    const c = this.cam,
      r = Math.max(...h.bots.map((b) => b.r)),
      d = 6.3,
      w = (x + Math.min(r, tall ? 0.98 : 1.25)) / d,
      f = (Math.atan(Math.max(w / c.aspect, (Math.min(r, 1.15) * 0.92) / d)) * 360) / Math.PI;
    if ((h.k ?? 0) <= 0.002 && Math.abs(c.fov - f) > 1e-4) {
      c.fov = f;
      c.updateProjectionMatrix();
    }
    const home = new V3(0, 1.4 - d, 2.0),
      goal = new V3(0, 1.4, 1.93),
      W = h.mark && h.mark.p.clone().applyMatrix4(h.bots[h.mark.side].D);
    if (W) h.seen = h.seen && h.k > 0.02 ? h.seen.lerp(W, 1 - Math.exp(-dt * 7)) : W;
    h.k = (h.k ?? 0) + ((W ? (h.mark.whole ? 0.62 : 0.94) : 0) - (h.k ?? 0)) * (1 - Math.exp(-dt * 5));
    if (h.k > 0.002 && h.seen) {
      home.lerp(new V3(h.seen.x, h.seen.y - (h.mark && !h.mark.whole ? 1.2 : 2.1), h.seen.z + 0.1), h.k);
      goal.lerp(h.seen, h.k);
      const g = f + (Math.max(32, Math.min(f, 38)) - f) * h.k;
      if (Math.abs(c.fov - g) > 1e-4) {
        c.fov = g;
        c.updateProjectionMatrix();
      }
    }
    c.position.copy(home);
    this.target.copy(goal);
    c.lookAt(goal);
    c.updateMatrixWorld();
    return S;
  }
  said(side, t) {
    let w = '';
    for (let i = this.events.length - 1; i >= 0; i--) {
      const e = this.events[i];
      if (e.t > t) continue;
      if (t - e.t > 2.5) break;
      if (e.type === 'say' && e.who === side) {
        w = e.text;
        break;
      }
    }
    return w;
  } // the word of a robot's program, for two and a half seconds
  spot() {
    const w = this.hall?.mark;
    if (!w || w.whole) return null;
    const p = w.p.clone().applyMatrix4(this.hall.bots[w.side].D).project(this.cam);
    return [(p.x + 1) / 2, (1 - p.y) / 2];
  } // where the chosen wound is in the picture
  show(t, dt = 1 / 60) {
    if (!this.frames.length) return null;
    if (this.hall) return this.stood(dt);
    if (Math.abs(t - this.now) > 0.35) {
      this.cut = true;
      this.shotId = null;
    }
    this.dt = Math.abs(t - this.now);
    this.now = t;
    const x = t * HZ,
      x0 = Math.max(0, x - this.shutter * HZ),
      S = this.state(t),
      now = this.bots.map((b) => b.mats),
      old = this.bots.map((b) => b.olds);
    this.pose(x, now);
    this.pose(x0, old);
    this.bots.forEach((b, i) => {
      b.known = (p, q) => now[i].with.get(p)?.has(q);
      b.place(t, now[i], 'matrix');
      b.place(t, old[i], 'blur');
      for (const p of b.list) if (!p.piece.visible) p.piece.seen = false;
      b.wear(t);
      b.lights(!S || S[i].on ? 1 : 0.015);
      this.focus[i].setFromMatrixPosition(now[i].root);
    });
    return S;
  }
  shake(t) {
    let k = 0;
    for (let j = this.events.length - 1; j >= 0; j--) {
      const e = this.events[j];
      if (e.t > t) continue;
      if (t - e.t > 0.6) break;
      const E = e.type === 'limb' ? 1 : e.type === 'floor' || e.type === 'blow' ? Math.min(1, e.push / 1500) * 0.5 : 0;
      if (E > 0.05) k += E * Math.exp(-(t - e.t) * 8);
    }
    return Math.min(1.3, k);
  }
  middle(t, one) {
    const m = new V3(),
      k = t * 10;
    let W = 0;
    for (let j = Math.round(k) - 15; j <= k + 15; j++) {
      const w = Math.exp(-((j - k) ** 2) / (one === undefined ? 60 : 16)),
        P = this.crew.at(j),
        a = P[one ?? 0],
        b = P[one ?? 1];
      m.addScaledVector(a, w / 2).addScaledVector(b, w / 2);
      W += w;
    }
    m.multiplyScalar(1 / W);
    m.z = 0.5;
    return m;
  }
  take() {
    const c = this.cam,
      T = this.ctl.target,
      m = this.middle(this.now),
      f = new V3();
    c.getWorldDirection(f);
    const d = Math.min(
      8,
      Math.max(
        2.6,
        (Math.hypot(c.position.x - m.x, c.position.y - m.y) * Math.tan((c.fov * Math.PI) / 360)) /
          Math.tan(((c.aspect < 0.9 ? 50 : 38) * Math.PI) / 360)
      )
    );
    T.copy(m);
    this.held = m.clone();
    this.turns.position.copy(T).addScaledVector(f, -d);
    this.turns.position.z = Math.max(0.25, this.turns.position.z);
    this.ctl.update();
  } // the person takes the camera where it is
  aim(dt) {
    const c = this.cam,
      tall = c.aspect < 0.9;
    if (!this.crew.path.length || this.hall) return;
    const zoom = (f) => {
      if (Math.abs(c.fov - f) > 1e-4) {
        c.fov = f;
        c.updateProjectionMatrix();
      }
    };
    if (this.guest) return this.guest.step(dt, c, this.target);
    if (this.fly) {
      const o = this.fly,
        m = this.middle(this.now),
        k = this.now * 10,
        i = Math.floor(k),
        f = k - i,
        [a, b] = this.crew.at(i),
        [a2, b2] = this.crew.at(i + 1),
        A = a.clone().lerp(a2, f),
        B = b.clone().lerp(b2, f),
        az = o.az + o.turn * (o.k - 0.5),
        d = Math.min(3.7, this.wall(m, az));
      if (this.shotId !== o.id) {
        this.shotId = o.id;
        this.cut = true;
      }
      m.z = Math.max(0.45, ((A.z + B.z) / 2) * 0.9);
      c.position.set(
        m.x + Math.cos(az) * d,
        m.y + Math.sin(az) * d,
        0.55 + 0.75 * o.k + Math.max(0, 3.7 - d) * 0.35 + Math.max(0, m.z - 0.7) * 0.4
      );
      this.target.copy(m);
      c.lookAt(m);
      c.updateMatrixWorld();
      const inv = c.matrixWorldInverse.copy(c.matrixWorld).invert();
      let hx = 0,
        hy = 0;
      for (const p of [A, B]) {
        const v = p.clone().applyMatrix4(inv),
          z = Math.max(0.8, -v.z);
        hx = Math.max(hx, (Math.abs(v.x) + 1.05) / z);
        hy = Math.max(hy, (Math.abs(v.y) + 0.85) / z);
      }
      const need = Math.min(1.1, Math.max(hx / c.aspect, hy)),
        was = this.cut || !this.lens ? need : this.lens;
      this.lens = was + (need - was) * (1 - Math.exp(-dt * 5));
      zoom((Math.atan(this.lens) * 360) / Math.PI);
      return;
    }
    if (this.mode === 'free') {
      const m = this.middle(this.now),
        d = m.clone().sub(this.held ?? m),
        T = this.ctl.target;
      T.add(d);
      this.turns.position.add(d);
      this.held = m;
      this.ctl.update();
      if (this.shotId !== 'free') {
        this.shotId = 'free';
        this.cut = true;
      }
      c.position.copy(this.turns.position);
      this.target.copy(T);
      zoom(tall ? 50 : 38);
      c.lookAt(T);
      return;
    }
    this.held = null;
    if (this.mode === 'measure') {
      const p = this.middle(this.now, 0).setZ(0.35),
        a = this.turnAt * 6.2832,
        d = tall ? 3.6 : (this.away ?? 2.7);
      this.cut = true;
      zoom(tall ? 50 : 38);
      c.position.set(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 1.15);
      this.target.copy(p);
      c.lookAt(p);
      return;
    } // the same way round the robot for everybody
    if (this.mode === 'set') {
      const o = this.fixed;
      if (this.shotId !== 'set') {
        this.shotId = 'set';
        this.cut = true;
      }
      zoom(o.fov);
      c.position.copy(o.pos);
      this.target.copy(o.aim);
      c.lookAt(o.aim);
      if (o.roll) c.rotateZ((-o.roll * Math.PI) / 180);
      return;
    } // a camera from outside
    if (this.mode === 'top') {
      if (this.shotId !== 'top') {
        this.shotId = 'top';
        this.cut = true;
      }
      zoom(tall ? 74 : 48);
      c.position.set(0, -0.6, 11.2);
      this.target.set(0, 0, 0);
      c.lookAt(this.target);
      return;
    }
    const s = this.crew.shot(this.mode, this.now, c.aspect);
    if (!s) return;
    const id = this.mode + s.id;
    if (this.shotId !== id || !this.view) {
      this.shotId = id;
      this.cut = true;
      this.view = { az: s.az, el: s.el, tan: s.tan, d: s.dist };
    } else follow(this.view, s, dt);
    const w = this.view;
    c.position.copy(s.pos);
    this.target
      .set(Math.cos(w.az) * Math.cos(w.el), Math.sin(w.az) * Math.cos(w.el), Math.sin(w.el))
      .multiplyScalar(w.d / Math.max(0.3, Math.cos(w.el)))
      .add(c.position);
    zoom((Math.atan(w.tan) * 360) / Math.PI);
    c.lookAt(this.target);
  }
  render() {
    const e = this.eye,
      c = this.cam,
      t = Math.max(0, this.now);
    e.copy(c, false);
    e.fov = c.fov;
    const b = this.mode === 'top' || this.hall || this.fly ? 0 : this.shake(t) * 0.0022 * Math.min(1, c.fov / 30);
    if (b > 1e-6) e.quaternion.multiply(new Q().setFromEuler(new THREE.Euler(Math.sin(t * 83) * b, Math.sin(t * 67 + 1) * b * 0.7, 0)));
    e.updateProjectionMatrix();
    e.updateMatrixWorld(true);
    this.arena.open(e);
    this.floor.show(t);
    this.r.info.reset();
    const [A, B] = this.focus,
      near = A.distanceTo(B) < 2.6,
      boxes = this.focus.map((p, i) => ({ center: p, radius: 1.35, mask: near ? 6 : 2 << i })),
      batches = this.bots.flatMap((q, i) => (q.root.visible ? q.batches.map((x) => [x, 2 << i]) : []));
    for (const [x] of batches) x.upload(this.cut);
    const P = this.pipe,
      res = new THREE.Vector2(P.w, P.h),
      D = c.position.distanceTo(this.target);
    this.fx.show(this.hall ? 1e5 : t, e, null, P.G.depthTexture, res, this.shutter);
    this.arena.paneU.tDepth.value = P.G.depthTexture;
    this.arena.paneU.px.value.set(1 / P.iw, 1 / P.ih);
    P.render(this.s, [this.fx.scene], e, {
      lamps: this.arena.lamps,
      boxes,
      casters: batches.flatMap(([x, mask]) => (x.shade ? [{ mesh: x.shade, mask }] : [])),
      spins: false,
      focus: Math.max(0.5, D),
      blur: Math.min(6, 8 / Math.max(1.3, D)),
      shutter: this.shutter,
      dt: Math.max(1 / 240, this.dt || 1 / 60),
      still: false,
      cut: this.cut,
      expo: this.exposure,
      glass: this.arena.glass,
    });
    for (const [x] of batches) x.after();
    this.cut = false;
  }
}
