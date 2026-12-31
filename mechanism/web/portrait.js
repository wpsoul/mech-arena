// A small picture of one robot where it stands, taken by the arena itself. points: places it reaches to, pad: how much of it lies around them, az: from where, el: how high.
import * as THREE from 'three';
export async function portrait(stage, { points, pad = 0.05, az, el = 0.42, side, w = 320, h = 240, draw }) {
  const c = stage.cam,
    was = { p: c.position.clone(), q: c.quaternion.clone(), f: c.fov, t: stage.target?.clone(), q0: stage.quality },
    half = Math.tan((11.5 * Math.PI) / 180),
    A = c.aspect,
    tan = half * Math.max(1, w / h / A),
    other = stage.bots[1 - side]?.root,
    seen = other?.visible;
  const held = window.arena.hold;
  window.arena.hold = true;
  if (other) other.visible = false;
  stage.quality = 1.3;
  stage.size();
  const F = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)),
    X = new THREE.Vector3(-Math.sin(az), Math.cos(az), 0),
    Y = F.clone().cross(X),
    T = new THREE.Vector3();
  let d = 0;
  for (const v of [X, Y, F]) {
    const k = points.map((p) => p.dot(v)),
      a = Math.min(...k),
      b = Math.max(...k),
      m = (a + b) / 2;
    T.addScaledVector(v, m);
    if (v === F) d += (b - a) / 3;
    else d = Math.max(d, (((b - a) / 2 + pad) / (v === X ? w / h : 1) / half) * 1.1);
  } // the robot fills the picture
  const aim = () => {
    c.fov = (Math.atan(tan) * 360) / Math.PI;
    c.updateProjectionMatrix();
    c.position.set(T.x + Math.cos(az) * Math.cos(el) * d, T.y + Math.sin(az) * Math.cos(el) * d, T.z + Math.sin(el) * d);
    c.lookAt(T);
    c.updateMatrixWorld();
    stage.target?.copy(T);
  };
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  try {
    stage.cut = stage.cutScene = true;
    for (let i = 0; i < 26; i++) {
      draw?.();
      aim();
      stage.render();
      if (i % 6 === 5) await new Promise((k) => setTimeout(k, 0));
    }
    aim();
    stage.render();
    const g = out.getContext('2d'),
      W = stage.W,
      H = stage.H,
      x = Math.min(W, (H * w) / h),
      y = (x * h) / w;
    g.imageSmoothingQuality = 'high';
    g.drawImage(stage.r.domElement, (W - x) / 2, (H - y) / 2, x, y, 0, 0, w, h);
  } finally {
    window.arena.hold = held;
    if (other) other.visible = seen;
    stage.quality = was.q0;
    stage.size();
    c.position.copy(was.p);
    c.quaternion.copy(was.q);
    c.fov = was.f;
    c.updateProjectionMatrix();
    if (was.t) stage.target.copy(was.t);
    stage.cut = stage.cutScene = true;
    stage.shotId = null;
  }
  return out.toDataURL('image/webp', 0.86);
}
