// Makes a robot ready for the arena: cuts the raw model at the joints of the design, and makes one version for computers and a light one for phones. Runs in a worker.
import { MeshoptSimplifier as S } from 'three/addons/libs/meshopt_simplifier.module.js';
import { readGlb, writeGlb, place, cut, lighter, checkModel, sizeOf, poseOf, skeleton, MODEL } from '../sim/model.mjs';
import { build } from '../sim/design.mjs';
import { sheet, pixels } from './own.js';
export async function prepare(file, bytes, say = () => {}, kinds = ['full', 'lite']) {
  await S.ready;
  const body = build(file),
    glb = readGlb(bytes),
    raw = glb.prims.reduce((a, p) => a + p.I.length / 3, 0),
    notes = [];
  if (glb.ready) throw new Error('This model has been prepared already.');
  say(0.1);
  place(glb, file.skin ?? {});
  const { parts, stray } = cut(glb, body, poseOf(file));
  say(0.45);
  const used = [...new Set(parts.map((p) => p.mat))];
  if (used.length > MODEL.materials)
    throw new Error(`The model has ${used.length} materials, ${MODEL.materials} is the limit: join them into one picture first.`);
  const out = {};
  for (const kind of kinds) {
    const lite = kind === 'lite',
      light = lighter(parts, MODEL[kind].triangles, S),
      mats = [],
      images = [],
      wide = used.flatMap((k) =>
        ['c', 'm', 'n'].map((c) => (glb.mats[k][c] < 0 ? 0 : (sizeOf(glb.images[glb.mats[k][c]].bytes)?.[0] ?? 1024)))
      ),
      size = Math.min(sheet(used.length, wide, lite), Math.max(256, ...wide));
    for (const k of used) {
      const m = glb.mats[k],
        get = (i) => (i < 0 ? null : pixels(glb.images[i], size)),
        [C, M, N, O] = await Promise.all([get(m.c), get(m.m), get(m.n), m.o === m.m ? null : get(m.o)]),
        put = async (d, q) => {
          const c = new OffscreenCanvas(size, size),
            g = c.getContext('2d'),
            I = g.createImageData(size, size);
          I.data.set(d);
          for (let i = 3; i < I.data.length; i += 4) I.data[i] = 255;
          g.putImageData(I, 0, 0);
          let b = await c.convertToBlob({ type: 'image/webp', quality: q });
          if (b.type !== 'image/webp') b = await c.convertToBlob({ type: 'image/jpeg', quality: q });
          images.push({ mime: b.type, bytes: new Uint8Array(await b.arrayBuffer()) });
          return images.length - 1;
        };
      let mr = -1;
      if (M || O) {
        const d = new Uint8ClampedArray(size * size * 4),
          occ = m.o === m.m ? M : O;
        for (let i = 0; i < d.length; i += 4) {
          d[i] = occ ? occ[i] : 255;
          d[i + 1] = M ? M[i + 1] : 255;
          d[i + 2] = M ? M[i + 2] : 255;
        }
        mr = await put(d, 0.88);
      }
      mats.push({ ...m, c: C ? await put(C, 0.88) : -1, n: N ? await put(N, 0.93) : -1, m: mr, o: mr >= 0 && (O || m.o >= 0) ? mr : -1 });
    }
    out[kind] = writeGlb({ parts: light.map((p) => ({ ...p, mat: used.indexOf(p.mat) })), mats, images, cut: skeleton(file) });
    notes.push(
      `${lite ? 'phone' : 'computer'}: ${Math.round(light.reduce((a, p) => a + p.I.length / 3, 0)).toLocaleString('en-US')} triangles, pictures ${size} x ${size}, ${(out[kind].length / 1048576).toFixed(1)} MB`
    );
    say(lite ? 1 : 0.8);
  }
  const errors = kinds.flatMap((k) => checkModel(out[k], body, k));
  if (stray > 0.03)
    errors.unshift(
      `${Math.round(stray * 100)} % of the model lies more than ${MODEL.reach * 100} cm away from every part of the design: move the shapes of the design to the model, or turn, scale and move the model (skin).`
    );
  return { ...out, errors, notes, raw, stray };
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope)
  onmessage = async ({ data: d }) => {
    try {
      const r = await prepare(d.file, d.bytes, (k) => postMessage({ k }));
      postMessage({ done: r }, [r.full.buffer, r.lite.buffer]);
    } catch (e) {
      postMessage({ error: e.message });
    }
  };
