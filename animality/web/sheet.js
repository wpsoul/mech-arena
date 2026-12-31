// Drawings for the agent that builds a robot: the model from four sides on a grid in metres, with the shapes of the design over it, and the robot with bent legs.
import * as THREE from 'three';
import { readGlb, place, posed, poseOf } from '../sim/model.mjs';
import { build } from '../sim/design.mjs';
import { skin } from '../sim/shape.mjs';
const V3 = THREE.Vector3,
  HUES = [0xff7a1a, 0x2f9bff, 0x35c26b, 0xffc91f, 0xe8509a, 0x9fd3ff, 0xc3e34f, 0xff5a4f];
function model(g, F, byName) {
  const root = new THREE.Group(),
    loader = (im, srgb) =>
      createImageBitmap(new Blob([im.bytes], { type: im.mime }), { resizeWidth: 1024, resizeHeight: 1024 }).then((b) => {
        const t = new THREE.Texture(b);
        t.flipY = false;
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = srgb ? THREE.SRGBColorSpace : '';
        t.needsUpdate = true;
        return t;
      });
  return Promise.all(
    g.mats.map(
      async (m) =>
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(...m.color),
          roughness: Math.max(0.35, m.rough),
          metalness: 0.25,
          map: m.c < 0 ? null : await loader(g.images[m.c], true),
          side: THREE.DoubleSide,
        })
    )
  ).then((M) => {
    for (const p of g.prims) {
      const q = new THREE.BufferGeometry();
      q.setAttribute('position', new THREE.BufferAttribute(p.P, 3));
      q.setAttribute('normal', new THREE.BufferAttribute(p.N, 3));
      q.setAttribute('uv', new THREE.BufferAttribute(p.U, 2));
      q.setIndex(new THREE.BufferAttribute(p.I, 1));
      const o = new THREE.Mesh(q, M[p.mat]),
        f = F?.[byName.get(p.names[0])];
      if (f) {
        o.matrixAutoUpdate = false;
        o.matrix.set(f.R[0], f.R[1], f.R[2], f.t[0], f.R[3], f.R[4], f.R[5], f.t[1], f.R[6], f.R[7], f.R[8], f.t[2], 0, 0, 0, 1);
      }
      root.add(o);
    }
    return root;
  });
}
function shapes(b, F) {
  const root = new THREE.Group();
  b.links.forEach((l, i) => {
    const mat = new THREE.LineBasicMaterial({
        color: HUES[l.parent < 0 ? 0 : (i % (HUES.length - 1)) + 1],
        depthTest: false,
        transparent: true,
        opacity: 0.9,
      }),
      f = F[i],
      put = (P) => {
        const g = new THREE.BufferGeometry().setFromPoints(
          P.map(
            (p) =>
              new V3(
                f.t[0] + f.R[0] * p[0] + f.R[1] * p[1] + f.R[2] * p[2],
                f.t[1] + f.R[3] * p[0] + f.R[4] * p[1] + f.R[5] * p[2],
                f.t[2] + f.R[6] * p[0] + f.R[7] * p[1] + f.R[8] * p[2]
              )
          )
        );
        const o = new THREE.Line(g, mat);
        o.renderOrder = 9;
        root.add(o);
      },
      ring = (g) => put(Array.from({ length: 41 }, (_, k) => g((k / 40) * 2 * Math.PI)));
    for (const s of l.shapes)
      if (s.k === 'shell') {
        ring((a) => skin(s, [Math.cos(a), Math.sin(a), 0]));
        ring((a) => skin(s, [Math.cos(a), 0, Math.sin(a)]));
        ring((a) => skin(s, [0, Math.cos(a), Math.sin(a)]));
      } else {
        const d = new V3(...s.b).sub(new V3(...s.a)).normalize(),
          u = new V3(0, 0, 1).cross(d).lengthSq() > 0.01 ? new V3(0, 0, 1).cross(d).normalize() : new V3(1, 0, 0),
          v = d.clone().cross(u);
        for (const [p, r] of [
          [s.a, s.r0],
          [s.b, s.r1],
        ])
          ring((a) => [0, 1, 2].map((k) => p[k] + r * (Math.cos(a) * u.getComponent(k) + Math.sin(a) * v.getComponent(k))));
        for (const w of [u, v])
          for (const q of [1, -1])
            put([[0, 1, 2].map((k) => s.a[k] + q * s.r0 * w.getComponent(k)), [0, 1, 2].map((k) => s.b[k] + q * s.r1 * w.getComponent(k))]);
      }
  });
  return root;
}
const VIEWS = [
  ['front (x towards you)', [1, 0, 0], [0, 0, 1], 'y', 'z'],
  ['from its right side (forward is right)', [0, -1, 0], [0, 0, 1], 'x', 'z'],
  ['top (forward is right)', [0, 0, 1], [0, 1, 0], 'x', 'y'],
  ['from its left side (forward is left)', [0, 1, 0], [0, 0, 1], 'x', 'z'],
];
export function feet(prims) {
  let low = 1e9;
  const lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  for (const p of prims)
    for (let i = 0; i < p.P.length; i++) {
      lo[i % 3] = Math.min(lo[i % 3], p.P[i]);
      hi[i % 3] = Math.max(hi[i % 3], p.P[i]);
    }
  low = lo[2];
  const tall = hi[2] - low,
    C = [];
  for (const p of prims)
    for (let i = 0; i < p.P.length; i += 3)
      if (p.P[i + 2] < low + tall * 0.05) {
        const c = C.find((q) => Math.hypot(q.x / q.n - p.P[i], q.y / q.n - p.P[i + 1]) < tall * 0.12);
        if (c) {
          c.x += p.P[i];
          c.y += p.P[i + 1];
          c.n++;
        } else C.push({ x: p.P[i], y: p.P[i + 1], n: 1 });
      }
  return { lo, hi, floor: C.map((c) => [+(c.x / c.n).toFixed(3), +(c.y / c.n).toFixed(3), +low.toFixed(3)]) };
}
async function draw(root, over, box, title) {
  // a sheet with four views and a grid
  const W = 900,
    r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(W, W, false);
  r.setClearColor(0x23272c);
  r.outputColorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Scene();
  s.add(root, new THREE.HemisphereLight(0xffffff, 0x59616b, 2.4));
  if (over) s.add(over);
  const c = Object.assign(document.createElement('canvas'), { width: 2 * W, height: 2 * W }),
    g = c.getContext('2d'),
    mid = new V3().addVectors(new V3(...box.lo), new V3(...box.hi)).multiplyScalar(0.5),
    half = Math.max(...box.hi.map((x, i) => x - box.lo[i])) * 0.56,
    step = half > 6 ? 1 : half > 1.6 ? 0.5 : 0.1;
  VIEWS.forEach(([name, from, up, ax, ay], n) => {
    const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.01, 40 * half),
      key = new THREE.DirectionalLight(0xffffff, 2.2);
    cam.up.set(...up);
    cam.position.copy(mid).addScaledVector(new V3(...from), 20 * half);
    cam.lookAt(mid);
    key.position.copy(cam.position).add(new V3(0.3, 0.5, 0.8).multiplyScalar(14 * half));
    key.target.position.copy(mid);
    s.add(key, key.target);
    r.render(s, cam);
    s.remove(key, key.target);
    const ox = (n % 2) * W,
      oy = (n >> 1) * W;
    g.drawImage(r.domElement, ox, oy);
    cam.updateMatrixWorld();
    const X = new V3(1, 0, 0).transformDirection(cam.matrixWorld),
      Y = new V3(...up),
      at = (axis) => 'xyz'.indexOf(axis),
      cx = mid.getComponent(at(ax)),
      cy = mid.getComponent(at(ay)),
      sx = Math.sign(X.getComponent(at(ax)));
    g.font = '15px sans-serif';
    g.lineWidth = 1;
    for (let k = Math.ceil((cx - half) / step); k * step <= cx + half; k++) {
      const v = k * step,
        x = ox + W / 2 + (((sx * (v - cx)) / half) * W) / 2;
      g.strokeStyle = k % 5 ? 'rgba(255,255,255,.10)' : 'rgba(255,255,255,.32)';
      g.beginPath();
      g.moveTo(x, oy);
      g.lineTo(x, oy + W);
      g.stroke();
      if (!(k % (step === 0.1 ? 2 : 1))) {
        g.fillStyle = '#fff';
        g.fillText(v.toFixed(1), x + 3, oy + W - 8);
      }
    }
    for (let k = Math.ceil((cy - half) / step); k * step <= cy + half; k++) {
      const v = k * step,
        y = oy + W / 2 - (((v - cy) / half) * W) / 2;
      g.strokeStyle = k % 5 ? 'rgba(255,255,255,.10)' : 'rgba(255,255,255,.32)';
      g.beginPath();
      g.moveTo(ox, y);
      g.lineTo(ox + W, y);
      g.stroke();
      if (!(k % (step === 0.1 ? 2 : 1))) {
        g.fillStyle = '#fff';
        g.fillText(v.toFixed(1), ox + 5, y - 3);
      }
    }
    g.fillStyle = '#fff';
    g.font = 'bold 20px sans-serif';
    g.fillText(`${n ? '' : `${title}: `}${name}, ${ax} across, ${ay} up`, ox + 46, oy + 28);
    g.strokeStyle = '#000';
    g.strokeRect(ox, oy, W, W);
  });
  const views = [];
  for (const [n, a] of [0.7, 2.6, -1.9].entries()) {
    const cam = new THREE.PerspectiveCamera(28, 1, 0.05, 100);
    cam.up.set(0, 0, 1);
    cam.position.set(mid.x + Math.cos(a) * half * 4.4, mid.y - Math.sin(a) * half * 4.4, mid.z + half * 1.5);
    cam.lookAt(mid);
    if (over) over.visible = false;
    const key = new THREE.DirectionalLight(0xffffff, 3);
    key.position.set(cam.position.x + 2, cam.position.y - 1, cam.position.z + 4);
    s.add(key);
    r.render(s, cam);
    s.remove(key);
    const q = Object.assign(document.createElement('canvas'), { width: W, height: W });
    q.getContext('2d').drawImage(r.domElement, 0, 0);
    views[n] = q;
  }
  r.dispose();
  r.forceContextLoss();
  return { grid: c, views };
}
const png = (c, q = 0.9) => new Promise((k) => c.toBlob((b) => b.arrayBuffer().then((a) => k(new Uint8Array(a))), 'image/jpeg', q));
function loose(prims) {
  // the separate pieces of the model, the biggest first, each with its box
  const out = [];
  for (const p of prims) {
    const n = p.P.length / 3,
      up = Uint32Array.from({ length: n }, (_, i) => i),
      at = new Map(),
      top = (i) => {
        while (up[i] !== i) i = up[i] = up[up[i]];
        return i;
      };
    for (let i = 0; i < n; i++) {
      const k = `${Math.round(p.P[3 * i] * 2e4)},${Math.round(p.P[3 * i + 1] * 2e4)},${Math.round(p.P[3 * i + 2] * 2e4)}`,
        j = at.get(k);
      if (j === undefined) at.set(k, i);
      else up[top(i)] = top(j);
    }
    for (let t = 0; t < p.I.length; t += 3) {
      const a = top(p.I[t]);
      up[top(p.I[t + 1])] = a;
      up[top(p.I[t + 2])] = a;
    }
    const G = new Map();
    for (let t = 0; t < p.I.length; t++) {
      const r = top(p.I[t]);
      let g = G.get(r);
      if (!g) G.set(r, (g = { name: p.names[0] ?? '', n: 0, lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9] }));
      g.n++;
      for (let k = 0; k < 3; k++) {
        const v = p.P[3 * p.I[t] + k];
        if (v < g.lo[k]) g.lo[k] = v;
        if (v > g.hi[k]) g.hi[k] = v;
      }
    }
    out.push(...G.values());
  }
  return out
    .sort((a, b) => b.n - a.n)
    .slice(0, 60)
    .map((g) => ({
      name: g.name,
      triangles: Math.round(g.n / 3),
      from: g.lo.map((x) => +x.toFixed(3)),
      to: g.hi.map((x) => +x.toFixed(3)),
    }));
}
export async function measure(raw, skinOf) {
  const g = place(readGlb(raw), skinOf ?? {}),
    f = feet(g.prims),
    d = await draw(await model(g), null, f, 'model');
  return {
    info: {
      triangles: g.prims.reduce((a, p) => a + p.I.length / 3, 0),
      pieces: g.prims.length,
      materials: g.mats.length,
      from: f.lo.map((x) => +x.toFixed(3)),
      to: f.hi.map((x) => +x.toFixed(3)),
      touchesFloorAt: f.floor,
      loose: loose(g.prims),
    },
    files: { 'measure.jpg': await png(d.grid) },
  };
}
export async function look(file, bytes, lite) {
  // the finished model on its links: as it stood, and with its joints bent
  const b = build(file),
    g = readGlb(bytes),
    by = new Map(b.links.map((l, i) => [l.name, i])),
    files = {};
  const bent = { ...poseOf(file) };
  for (const l of b.links) {
    if (l.parent < 0) continue;
    const now = bent[l.name] ?? 0,
      up = l.hi - now,
      down = now - l.lo;
    bent[l.name] =
      up > down ? now + Math.min(up * 0.8, 0.9) : now - Math.min(down * 0.8, 0.9); /* always well away from the way it was modelled */
  }
  for (const [n, pose] of [
    ['look', poseOf(file)],
    ['bent', bent],
  ]) {
    const F = posed(b, pose),
      root = await model(g, F, by);
    root.updateMatrixWorld(true);
    const x = new THREE.Box3().setFromObject(root, true),
      d = await draw(root, shapes(b, F), { lo: x.min.toArray(), hi: x.max.toArray() }, n === 'look' ? 'as modelled' : 'joints bent');
    files[`${n}.jpg`] = await png(d.grid);
    const c = Object.assign(document.createElement('canvas'), { width: 2700, height: 900 }),
      q = c.getContext('2d');
    d.views.forEach((v, i) => q.drawImage(v, i * 900, 0));
    files[`${n}-round.jpg`] = await png(c);
  }
  if (lite) {
    const F = posed(b, poseOf(file)),
      root = await model(readGlb(lite), F, by);
    root.updateMatrixWorld(true);
    const x = new THREE.Box3().setFromObject(root, true),
      d = await draw(root, shapes(b, F), { lo: x.min.toArray(), hi: x.max.toArray() }, ''),
      c = Object.assign(document.createElement('canvas'), { width: 2700, height: 900 }),
      q = c.getContext('2d');
    d.views.forEach((v, i) => q.drawImage(v, i * 900, 0));
    files['look-phone.jpg'] = await png(c);
  }
  return { files };
}
