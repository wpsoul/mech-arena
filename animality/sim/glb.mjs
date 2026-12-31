// Reads and writes .glb files: only what a robot needs. Axes inside: x forward, y left, z up (glTF: z forward, x left, y up).
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 },
  KIND = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array },
  FULL = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
const mul = (a, b) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
const local = (n) => {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1],
    s = n.scale ?? [1, 1, 1],
    t = n.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * s[0],
    2 * (x * y + z * w) * s[0],
    2 * (x * z - y * w) * s[0],
    0,
    2 * (x * y - z * w) * s[1],
    (1 - 2 * (x * x + z * z)) * s[1],
    2 * (y * z + x * w) * s[1],
    0,
    2 * (x * z + y * w) * s[2],
    2 * (y * z - x * w) * s[2],
    (1 - 2 * (x * x + y * y)) * s[2],
    0,
    t[0],
    t[1],
    t[2],
    1,
  ];
};
export function readGlb(bytes) {
  // { prims: [{ names, P, N, U, I, mat }], mats, images }
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || v.getUint32(0, true) !== 0x46546c67) throw new Error('This is not a .glb file.');
  const jl = v.getUint32(12, true);
  let j;
  try {
    j = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jl)));
  } catch {
    throw new Error('The .glb file is damaged.');
  }
  const bin = 28 + jl,
    bad = (j.extensionsRequired ?? []).filter(
      (x) =>
        !['KHR_mesh_quantization', 'KHR_texture_transform', 'KHR_materials_unlit', 'EXT_texture_webp', 'KHR_materials_specular'].includes(x)
    );
  if (bad.length) throw new Error(`The model is packed with ${bad.join(', ')}. Save it as a plain .glb without compression.`);
  const view = (i) => {
    const w = j.bufferViews[i],
      o = bytes.byteOffset + bin + (w.byteOffset ?? 0);
    return { o, l: w.byteLength, s: w.byteStride ?? 0 };
  };
  const get = (i) => {
    const a = j.accessors[i],
      n = SIZE[a.type],
      K = KIND[a.componentType],
      B = K.BYTES_PER_ELEMENT;
    if (a.sparse) throw new Error('Sparse data in the .glb file: save it as a plain .glb.');
    const out = new (
      a.componentType === 5126 || a.normalized ? Float32Array : K === Uint32Array || a.type === 'SCALAR' ? Uint32Array : Float32Array
    )(a.count * n);
    if (a.bufferView === undefined) return out;
    const w = view(a.bufferView),
      o = w.o + (a.byteOffset ?? 0),
      step = w.s || n * B,
      d = new DataView(bytes.buffer),
      f = a.normalized ? 1 / FULL[a.componentType] : 1,
      read = {
        5120: (p) => d.getInt8(p),
        5121: (p) => d.getUint8(p),
        5122: (p) => d.getInt16(p, true),
        5123: (p) => d.getUint16(p, true),
        5125: (p) => d.getUint32(p, true),
        5126: (p) => d.getFloat32(p, true),
      }[a.componentType];
    if (o + step * (a.count - 1) + n * B > bytes.buffer.byteLength) throw new Error('The .glb file is cut off.');
    for (let q = 0, k = 0; q < a.count; q++) for (let c = 0; c < n; c++) out[k++] = read(o + q * step + c * B) * f;
    return out;
  };
  const prims = [],
    walk = (i, M, names) => {
      const n = j.nodes[i],
        W = mul(M, local(n)),
        own = n.name ? [n.name, ...names] : names;
      if (n.mesh !== undefined)
        for (const p of j.meshes[n.mesh].primitives) {
          if ((p.mode ?? 4) !== 4) continue;
          if (p.attributes.POSITION === undefined) continue;
          const A = get(p.attributes.POSITION),
            c = A.length / 3,
            P = new Float32Array(c * 3),
            I = p.indices === undefined ? Uint32Array.from({ length: c }, (_, k) => k) : Uint32Array.from(get(p.indices));
          for (let k = 0; k < c; k++) {
            const x = A[3 * k],
              y = A[3 * k + 1],
              z = A[3 * k + 2],
              X = W[0] * x + W[4] * y + W[8] * z + W[12],
              Y = W[1] * x + W[5] * y + W[9] * z + W[13],
              Z = W[2] * x + W[6] * y + W[10] * z + W[14];
            P[3 * k] = Z;
            P[3 * k + 1] = X;
            P[3 * k + 2] = Y;
          }
          const flip = W[0] * (W[5] * W[10] - W[6] * W[9]) - W[4] * (W[1] * W[10] - W[2] * W[9]) + W[8] * (W[1] * W[6] - W[2] * W[5]) < 0;
          if (flip)
            for (let k = 0; k < I.length; k += 3) {
              const t = I[k];
              I[k] = I[k + 1];
              I[k + 1] = t;
            }
          for (const k of I) if (k >= c) throw new Error('The .glb file points at corners it does not have.');
          prims.push({
            names: own.concat(j.meshes[n.mesh].name ?? []),
            P,
            N: normals(P, I, p.attributes.NORMAL === undefined ? null : turned(get(p.attributes.NORMAL), W)),
            U: p.attributes.TEXCOORD_0 === undefined ? new Float32Array(c * 2) : Float32Array.from(get(p.attributes.TEXCOORD_0)),
            I,
            mat: p.material ?? -1,
          });
        }
      for (const k of n.children ?? []) walk(k, W, own);
    };
  const turned = (N, W) => {
    const a = W[0],
      b = W[4],
      c = W[8],
      d = W[1],
      e = W[5],
      f = W[9],
      g = W[2],
      h = W[6],
      k = W[10],
      C = [
        e * k - f * h,
        f * g - d * k,
        d * h - e * g,
        c * h - b * k,
        a * k - c * g,
        b * g - a * h,
        b * f - c * e,
        c * d - a * f,
        a * e - b * d,
      ],
      s = a * C[0] + b * C[1] + c * C[2] < 0 ? -1 : 1,
      o = new Float32Array(N.length);
    for (let i = 0; i < N.length; i += 3) {
      const x = N[i],
        y = N[i + 1],
        z = N[i + 2],
        X = (C[0] * x + C[1] * y + C[2] * z) * s,
        Y = (C[3] * x + C[4] * y + C[5] * z) * s,
        Z = (C[6] * x + C[7] * y + C[8] * z) * s,
        l = Math.hypot(X, Y, Z) || 1;
      o[i] = Z / l;
      o[i + 1] = X / l;
      o[i + 2] = Y / l;
    }
    return o;
  };
  for (const r of j.scenes?.[j.scene ?? 0]?.nodes ?? j.nodes.map((_, i) => i).filter((i) => !j.nodes.some((n) => n.children?.includes(i))))
    walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], []);
  const tex = (t) => {
      if (!t) return -1;
      const x = j.textures[t.index];
      return x.extensions?.EXT_texture_webp?.source ?? x.source ?? -1;
    },
    images = (j.images ?? []).map((im) => {
      if (im.bufferView === undefined) return null;
      const w = view(im.bufferView);
      return { mime: im.mimeType, bytes: new Uint8Array(bytes.buffer, w.o, w.l) };
    });
  const mats = (j.materials ?? []).map((m) => {
    const q = m.pbrMetallicRoughness ?? {};
    return {
      name: m.name ?? '',
      color: (q.baseColorFactor ?? [1, 1, 1, 1]).slice(0, 3),
      rough: q.roughnessFactor ?? 1,
      metal: q.metallicFactor ?? 1,
      light: Math.max(...(m.emissiveFactor ?? [0])) > 0.05 && !m.emissiveTexture ? m.emissiveFactor : null,
      c: tex(q.baseColorTexture),
      m: tex(q.metallicRoughnessTexture),
      n: tex(m.normalTexture),
      o: tex(m.occlusionTexture),
    };
  });
  if (prims.some((p) => p.mat < 0)) {
    mats.push({ name: 'plain', color: [0.5, 0.5, 0.5], rough: 0.6, metal: 0.5, light: null, c: -1, m: -1, n: -1, o: -1 });
    for (const p of prims) if (p.mat < 0) p.mat = mats.length - 1;
  }
  if (!prims.length) throw new Error('There is no shape in the .glb file.');
  return { prims, mats, images, ready: j.asset?.extras?.spec === 'mech-model/1', cut: j.asset?.extras?.cut ?? '' };
}
export function normals(P, I, N) {
  if (N) return N;
  N = new Float32Array(P.length);
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3],
      ux = P[b] - P[a],
      uy = P[b + 1] - P[a + 1],
      uz = P[b + 2] - P[a + 2],
      vx = P[c] - P[a],
      vy = P[c + 1] - P[a + 1],
      vz = P[c + 2] - P[a + 2],
      x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      N[k] += x;
      N[k + 1] += y;
      N[k + 2] += z;
    }
  }
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
    N[i] /= l;
    N[i + 1] /= l;
    N[i + 2] /= l;
  }
  return N;
}
export function writeGlb({ parts, mats, images, cut, raw }) {
  // parts: [{ name, P, N, U, I, mat }] in our axes; images: [{ mime, bytes }]
  const blob = [],
    views = [],
    acc = [];
  let size = 0;
  const put = (a, target) => {
    const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength),
      pad = (4 - (b.length % 4)) % 4;
    blob.push(b, new Uint8Array(pad));
    views.push({ buffer: 0, byteOffset: size, byteLength: b.length, ...(target ? { target } : {}) });
    size += b.length + pad;
    return views.length - 1;
  };
  const meshes = [],
    nodes = [];
  for (const p of parts) {
    const n = p.P.length / 3,
      P = new Float32Array(n * 3),
      N = new Float32Array(n * 3),
      lo = [1e9, 1e9, 1e9],
      hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n; i++) {
      const q = [p.P[3 * i + 1], p.P[3 * i + 2], p.P[3 * i]],
        w = [p.N[3 * i + 1], p.N[3 * i + 2], p.N[3 * i]];
      for (let k = 0; k < 3; k++) {
        P[3 * i + k] = q[k];
        N[3 * i + k] = w[k];
        lo[k] = Math.min(lo[k], P[3 * i + k]);
        hi[k] = Math.max(hi[k], P[3 * i + k]);
      }
    }
    const I = n > 65535 ? Uint32Array.from(p.I) : Uint16Array.from(p.I),
      a = acc.length;
    acc.push(
      { bufferView: put(P, 34962), componentType: 5126, count: n, type: 'VEC3', min: lo, max: hi },
      { bufferView: put(N, 34962), componentType: 5126, count: n, type: 'VEC3' },
      { bufferView: put(Float32Array.from(p.U), 34962), componentType: 5126, count: n, type: 'VEC2' },
      { bufferView: put(I, 34963), componentType: n > 65535 ? 5125 : 5123, count: I.length, type: 'SCALAR' }
    );
    nodes.push({ name: p.name, mesh: meshes.length });
    meshes.push({
      name: p.name,
      primitives: [{ attributes: { POSITION: a, NORMAL: a + 1, TEXCOORD_0: a + 2 }, indices: a + 3, material: p.mat }],
    });
  }
  const im = images.map((x) => ({ mimeType: x.mime, bufferView: put(x.bytes) })),
    t = (i) => ({ index: i }),
    json = {
      asset: { version: '2.0', generator: 'Mech Arena', ...(raw ? {} : { extras: { spec: 'mech-model/1', ...(cut ? { cut } : {}) } }) },
      scene: 0,
      scenes: [{ nodes: nodes.map((_, i) => i) }],
      nodes,
      meshes,
      accessors: acc,
      bufferViews: views,
      buffers: [{ byteLength: size }],
      materials: mats.map((m) => ({
        name: m.name,
        pbrMetallicRoughness: {
          baseColorFactor: [...m.color, 1],
          roughnessFactor: m.rough,
          metallicFactor: m.metal,
          ...(m.c >= 0 ? { baseColorTexture: t(m.c) } : {}),
          ...(m.m >= 0 ? { metallicRoughnessTexture: t(m.m) } : {}),
        },
        ...(m.n >= 0 ? { normalTexture: t(m.n) } : {}),
        ...(m.o >= 0 ? { occlusionTexture: t(m.o) } : {}),
        ...(m.light ? { emissiveFactor: m.light.map((x) => Math.min(1, x)) } : {}),
      })),
      ...(im.length ? { images: im, textures: im.map((_, i) => ({ source: i })) } : {}),
    };
  const J = new TextEncoder().encode(JSON.stringify(json)),
    jp = (4 - (J.length % 4)) % 4,
    total = 28 + J.length + jp + size,
    out = new Uint8Array(total),
    d = new DataView(out.buffer);
  d.setUint32(0, 0x46546c67, true);
  d.setUint32(4, 2, true);
  d.setUint32(8, total, true);
  d.setUint32(12, J.length + jp, true);
  d.setUint32(16, 0x4e4f534a, true);
  out.set(J, 20);
  out.fill(32, 20 + J.length, 20 + J.length + jp);
  d.setUint32(20 + J.length + jp, size, true);
  d.setUint32(24 + J.length + jp, 0x004e4942, true);
  let o = 28 + J.length + jp;
  for (const b of blob) {
    out.set(b, o);
    o += b.length;
  }
  return out;
}
