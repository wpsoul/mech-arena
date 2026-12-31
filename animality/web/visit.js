// Before the fight: the robot that somebody chose, seen close. The camera goes to it and walks slowly round it; a drag turns it, the wheel or two fingers bring it closer, a tap goes back to both. The same file serves every battle.
import * as THREE from 'three';
const TURN = 0.24,
  TAN = 0.33,
  GO = 0.95,
  REST = 1.6,
  HIGH = 0.95,
  TOP = 4.3,
  N = 60,
  V3 = THREE.Vector3,
  still = matchMedia('(prefers-reduced-motion: reduce)').matches,
  clamp = (x, a, b) => Math.max(a, Math.min(b, x)); // TURN: radians a second; TAN: half the height of the picture one metre away
const edge = (P) => {
  if (P.length < 90) return P;
  const on = new Set();
  for (let i = 0; i < 80; i++) {
    const z = 1 - (2 * i + 1) / 80,
      r = Math.sqrt(1 - z * z),
      a = i * 2.39996,
      d = new V3(Math.cos(a) * r, Math.sin(a) * r, z);
    let m = -1e9,
      w = null;
    for (const p of P) {
      const v = p.dot(d);
      if (v > m) {
        m = v;
        w = p;
      }
    }
    on.add(w);
  }
  return [...on];
}; // only the outermost of many points
export class Visit {
  // points: places the robot reaches to; pad: what lies around them; az: from where; other: { c, r, top } the robot across; wall(c, az): how far the wall is
  constructor(o) {
    this.az = o.az;
    this.el = o.el ?? 0.34;
    this.zoom = 1;
    this.k = 0;
    this.spin = still ? 0 : 1;
    this.held = false;
    this.rest = 0;
    this.from = null;
    this.set(o);
  }
  set({ side, points, pad = 0.05, other, wall }) {
    const box = new THREE.Box3().setFromPoints(points);
    this.side = side;
    this.c = box.getCenter(new V3());
    this.p = edge(points.map((p) => p.clone().sub(this.c)));
    this.pad = pad;
    this.other = other;
    this.wall = wall;
    this.plan = null;
  } // another robot on the same place: the camera stays where it is
  seen(az, el, aspect, at) {
    // from there: how far the camera stands (at: or how far it has to), how wide the picture must be, and whether the other robot is out of the way
    const F = new V3(Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)),
      X = new V3(-Math.sin(az), Math.cos(az), 0),
      Y = F.clone().cross(X),
      q = this.p.map((p) => [p.dot(F), Math.max((Math.abs(p.dot(X)) + this.pad) / aspect, Math.abs(p.dot(Y)) + this.pad)]),
      near = Math.max(...q.map((k) => k[0])),
      most = Math.min((this.wall(this.c, az) - 0.15) / Math.max(0.2, F.clone().setZ(0).length()), (TOP - this.c.z) / Math.max(0.05, F.z)),
      d = Math.max(near + 0.35, Math.min(at ?? Math.max(...q.map(([f, w]) => f + w / TAN)), most));
    let free = true;
    const o = this.other;
    if (o) {
      const x = o.c.x - this.c.x,
        y = o.c.y - this.c.y,
        a = x * Math.cos(az) + y * Math.sin(az),
        b2 = x * x + y * y - a * a,
        r = o.r + 0.25;
      free = !(a > 0 && b2 < r * r && d * Math.cos(el) > a - Math.sqrt(r * r - b2) - 0.2 && this.c.z + d * F.z < o.top + 0.3);
    }
    return { F, d, near, free, tan: clamp(Math.max(...q.map(([f, w]) => w / Math.max(0.3, d - f))), TAN * 0.5, 1.1) };
  }
  way(aspect) {
    // the whole walk round it, worked out beforehand: where a wall or the other robot is in the way the camera is higher up in good time
    const turn = (i) => (i / N) * 2 * Math.PI,
      list = (f) => Array.from({ length: N }, (_, i) => f(i)),
      round = (A, w, f) => list((i) => f(Array.from({ length: 2 * w + 1 }, (_, k) => A[(i + k - w + N) % N]))),
      soft = (A) =>
        round(A, 4, (x) => {
          let v = 0,
            W = 0;
          x.forEach((y, k) => {
            const g = Math.exp(-((k - 4) ** 2) / 6);
            v += g * y;
            W += g;
          });
          return v / W;
        });
    const up = list((i) => {
        let el = this.el;
        for (; el < HIGH; el += 0.04) {
          const k = this.seen(turn(i), el, aspect);
          if (k.free && k.tan < TAN * 1.05) break;
        }
        return Math.max(this.el, Math.min(el, HIGH));
      }),
      E = soft(round(up, 2, (x) => Math.max(...x)));
    return {
      key: `${aspect} ${this.el}`,
      E,
      D: soft(
        round(
          list((i) => this.seen(turn(i), E[i], aspect).d),
          3,
          (x) => Math.min(...x)
        )
      ),
    };
  }
  step(dt, cam, target) {
    if (!this.held) {
      this.rest = Math.max(0, this.rest - dt);
      const v = this.rest > 0 ? 0 : 1;
      this.pace = (this.pace ?? 1) + (v - (this.pace ?? 1)) * (1 - Math.exp(-dt * 2.5));
      this.az += TURN * this.spin * this.pace * dt;
    }
    if (this.plan?.key !== `${cam.aspect} ${this.el}`) this.plan = this.way(cam.aspect);
    const x = ((((this.az / (2 * Math.PI)) % 1) + 1) % 1) * N,
      i = Math.floor(x),
      f = x - i,
      mix = (A) => {
        const a = A[(i + N - 1) % N],
          b = A[i % N],
          c = A[(i + 1) % N],
          d = A[(i + 2) % N];
        return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
      },
      k = this.seen(this.az, mix(this.plan.E), cam.aspect, mix(this.plan.D));
    const P = k.F.clone()
        .multiplyScalar(Math.max(k.near + 0.22, k.d * this.zoom))
        .add(this.c),
      T = this.c.clone();
    P.z = Math.max(0.1, P.z);
    let fov = (Math.atan(k.tan) * 360) / Math.PI;
    if (this.k < 1) {
      this.from ??= { p: cam.position.clone(), t: target.clone(), f: cam.fov };
      this.k = Math.min(1, this.k + dt / GO);
      const s = this.k * this.k * (3 - 2 * this.k),
        w = this.from;
      P.lerpVectors(w.p, P, s);
      P.z += Math.sin(Math.PI * s) * 0.35;
      T.lerpVectors(w.t, T, s);
      fov = w.f + (fov - w.f) * s;
    }
    if (Math.abs(cam.fov - fov) > 1e-4) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.position.copy(P);
    target.copy(T);
    cam.lookAt(T);
    cam.updateMatrixWorld();
  }
  drag(dx, dy) {
    this.az -= dx * 0.0085;
    this.el = clamp(this.el + dy * 0.0065, 0.03, 1.35);
    this.rest = REST;
    this.pace = 0;
  }
  near(f) {
    this.zoom = clamp(this.zoom * f, 0.4, 1.3);
    this.rest = REST;
  }
}
export function hands(el, visit, leave) {
  // visit(): the visit that is on, or null
  const on = new Map();
  let far = 0,
    way = 0;
  const gap = () => {
    const [a, b] = [...on.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  el.addEventListener('pointerdown', (e) => {
    const v = visit();
    if (!v || (e.pointerType === 'mouse' && e.button)) return;
    on.set(e.pointerId, { x: e.clientX, y: e.clientY });
    el.setPointerCapture(e.pointerId);
    if (on.size === 1) way = 0;
    if (on.size === 2) far = gap();
    v.held = true;
  });
  el.addEventListener('pointermove', (e) => {
    const v = visit(),
      p = on.get(e.pointerId);
    if (!v || !p) return;
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    way += Math.abs(dx) + Math.abs(dy);
    if (on.size === 1 && way > 5) v.drag(dx, dy);
    if (on.size === 2) {
      const g = gap();
      if (far > 0 && g > 0) v.near(far / g);
      far = g;
      way = 99;
    }
  });
  const up = (e) => {
    if (!on.delete(e.pointerId)) return;
    const v = visit();
    if (!v) return on.clear();
    if (on.size) return;
    v.held = false;
    if (e.type === 'pointerup' && way <= 5) leave();
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener(
    'wheel',
    (e) => {
      const v = visit();
      if (!v) return;
      e.preventDefault();
      v.near(Math.exp(clamp(e.deltaY, -60, 60) * 0.003));
    },
    { passive: false }
  );
}
