// Makes the pictures of the upload page: portraits in the arena, and a model on its way from a picture to a robot.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { readGlb, place, posed, poseOf } from '../../sim/model.mjs';
import { build } from '../../sim/design.mjs';
const W = 960,
  H = 720,
  get = async (p) => new Uint8Array(await (await fetch(p)).arrayBuffer()),
  put = async (n, c) => fetch(`out/${n}`, { method: 'POST', body: await new Promise((k) => c.toBlob(k, 'image/png')) }),
  V3 = THREE.Vector3,
  wait = (ms) => new Promise((k) => setTimeout(k, ms));
async function group(g, how, F, by, apart = 0, b) {
  const root = new THREE.Group(),
    tex = async (i, srgb) => {
      if (i < 0) return null;
      const im = g.images[i],
        t = new THREE.Texture(await createImageBitmap(new Blob([im.bytes], { type: im.mime })));
      t.flipY = false;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    },
    mats = await Promise.all(
      g.mats.map(
        async (m) =>
          new THREE.MeshPhysicalMaterial({
            side: THREE.DoubleSide,
            ...(how === 'photo'
              ? {
                  color: new THREE.Color(...m.color),
                  map: await tex(m.c, true),
                  normalMap: await tex(m.n),
                  metalnessMap: await tex(m.m),
                  roughnessMap: await tex(m.m),
                  metalness: Math.min(m.metal, 0.55),
                  roughness: 1,
                }
              : { color: 0xa3a6ab, roughness: 0.7, metalness: 0 }),
          })
      )
    );
  for (const p of g.prims) {
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.BufferAttribute(p.P, 3));
    q.setAttribute('normal', new THREE.BufferAttribute(p.N, 3));
    q.setAttribute('uv', new THREE.BufferAttribute(p.U, 2));
    q.setIndex(new THREE.BufferAttribute(p.I, 1));
    const link = by?.get(p.names[0]),
      f = F?.[link],
      o = new THREE.Mesh(q, mats[p.mat]);
    o.castShadow = o.receiveShadow = true;
    if (f) {
      const l = b.links[link],
        out = new V3();
      for (let k = link; k > 0 && b.links[k].parent >= 0; k = b.links[k].parent) {
        const y = Math.atan2(b.links[k].dir?.[1] ?? 0, b.links[k].dir?.[0] ?? 0),
          z = b.links[k].kind;
        out.add(new V3(Math.cos(y), Math.sin(y), 0).multiplyScalar(z === 'coxa' ? 0.6 : z === 'femur' ? 1 : z === 'tibia' ? 0.9 : 1));
      }
      out.multiplyScalar(apart);
      if (l.limb) out.set(0.2, 0, -0.06).multiplyScalar(apart * 9);
      o.matrixAutoUpdate = false;
      o.matrix.set(
        f.R[0],
        f.R[1],
        f.R[2],
        f.t[0] + out.x,
        f.R[3],
        f.R[4],
        f.R[5],
        f.t[1] + out.y,
        f.R[6],
        f.R[7],
        f.R[8],
        f.t[2] + out.z,
        0,
        0,
        0,
        1
      );
      o.userData.out = out;
    }
    root.add(o);
  }
  return root;
}
async function studio(name, root, { bg = 0xe9e7e3, az = -0.72, el = 0.3, d = 4.9, fov = 22, extra } = {}) {
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(W, H, false);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.05;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  const s = new THREE.Scene(),
    pm = new THREE.PMREMGenerator(r);
  s.background = new THREE.Color(bg);
  s.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture;
  s.environmentIntensity = 0.62;
  s.environmentRotation.set(Math.PI / 2, 0, 0);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root, true),
    mid = box.getCenter(new V3());
  s.add(root);
  if (extra) s.add(extra);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.34 }));
  floor.position.z = box.min.z;
  floor.receiveShadow = true;
  s.add(floor);
  const key = new THREE.DirectionalLight(0xfff4e6, 3.1);
  key.position.set(mid.x + 3, mid.y - 3.5, mid.z + 6);
  key.target.position.copy(mid);
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);
  key.shadow.radius = 7;
  key.shadow.normalBias = 0.01;
  Object.assign(key.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 0.1, far: 20 });
  s.add(key, key.target);
  const cam = new THREE.PerspectiveCamera(fov, W / H, 0.1, 60);
  cam.up.set(0, 0, 1);
  cam.position.set(mid.x + Math.cos(az) * Math.cos(el) * d, mid.y + Math.sin(az) * Math.cos(el) * d, mid.z + Math.sin(el) * d);
  cam.lookAt(mid.x, mid.y, mid.z - 0.02);
  await wait(50);
  r.render(s, cam);
  await put(name, r.domElement);
  r.dispose();
  r.forceContextLoss();
}
const S0 = (A) => {
  A.stage.frames.length = 12;
}; // as they stand at the start
async function portraits() {
  const A = window.arena;
  for (let i = 0; i < 600 && !A.stage?.bots.length; i++) await wait(100);
  const orb = A.st.robots[0].file,
    maw = A.st.robots[1].file;
  await A.pair([orb, maw], 0.3);
  S0(A);
  A.hold = true;
  const S = A.stage;
  S.room({});
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
  for (const [side, n, yaw, pitch] of [
    [0, 'orb', -0.86, 0.34],
    [1, 'maw', -0.86, 0.24],
  ]) {
    const b = S.hall.bots[side];
    S.hall.spin = false;
    for (const q of S.hall.bots) Object.assign(q, { yaw, pitch, vy: 0, vp: 0, to: null });
    const at = new V3(side ? 1.5 : -1.5, 1.4, 1.95);
    for (let k = 0; k < 40; k++) {
      S.show(1e9, 1 / 60);
      S.cut = k === 0;
      S.cam.fov = side ? 19 : 18;
      S.cam.position.set(at.x, at.y - 6.1, at.z + 0.05);
      S.cam.lookAt(at.x, at.y, at.z - 0.02);
      S.cam.updateProjectionMatrix();
      S.cam.updateMatrixWorld();
      S.render();
      await wait(4);
    }
    const e = S.r.domElement,
      h = Math.min(e.height, (e.width * H) / W),
      w = (h * W) / H;
    S.render();
    c.getContext('2d').drawImage(e, (e.width - w) / 2, (e.height - h) / 2, w, h, 0, 0, W, H);
    await put(`${n}.png`, c);
    void b;
  }
}
(async () => {
  try {
    const file = JSON.parse(new TextDecoder().decode(await get('in/robot.json'))),
      b = build(file),
      by = new Map(b.links.map((l, i) => [l.name, i])),
      raw = place(readGlb(await get('in/raw.glb')), file.skin),
      F = posed(b, poseOf(file));
    await studio('step1.png', await group(raw, 'photo'));
    await studio('step2.png', await group(raw, 'clay'), { bg: 0xc4c8cd });
    const cutUp = readGlb(await get('in/model.glb')),
      parts = await group(cutUp, 'photo', F, by, 0.17, b);
    await studio('step3.png', parts, { bg: 0xe9e7e3, d: 6.9 });
    const o = JSON.parse(new TextDecoder().decode(await get('in/o.json'))),
      other = place(readGlb(await get('in/o.glb')), o.skin),
      clay = await group(other, 'clay');
    clay.traverse((m) => {
      if (m.isMesh) {
        m.material.color.set(0x8f949b);
      }
    });
    await studio('own.png', clay, { bg: 0x23272c, az: -0.8, el: 0.34, d: 5.1 });
    await portraits();
    await fetch('out/done', { method: 'POST', body: 'ok' });
  } catch (e) {
    console.error(e);
    await fetch('out/done', { method: 'POST', body: String(e.stack) });
  }
})();
