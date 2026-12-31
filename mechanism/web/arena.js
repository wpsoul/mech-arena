// The hall: a worn steel floor, a hazard barrier, polycarbonate walls on steel posts, a lighting truss and a dark crowd behind.
import * as THREE from 'three';
import { Mesher, T, soft, lathe, rod, LOD, fine } from './gfx/mesh.js';
import { MAT } from './gfx/mat.js';
import { Batch } from './gfx/batch.js';
import { COMMON, QUAD } from './gfx/glsl.js';
import league from '../rules/league.json' with { type: 'json' };
const H = league.arena.half,
  C = league.arena.chamfer,
  M4 = THREE.Matrix4,
  PI = Math.PI;
const FLOOR = `${COMMON} in vec2 uv; layout(location=0) out vec4 A; layout(location=1) out vec4 B; uniform vec3 teamA,teamB; uniform float startX;
float fb(vec2 p){ float s=0.,a=.5; for(int i=0;i<6;i++){ s+=a*vnoise(vec3(p,float(i)*7.)); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
void main(){ vec2 p=(uv-.5)*12.4; float S=2.4; vec2 q=p/S+.5, c=floor(q), f=(fract(q)-.5)*S; float h=hash12(c+3.7), h2=hash12(c+9.1); vec3 paint=vec3(.052,.054,.058)*(.82+.4*h); paint=mix(paint,paint*vec3(1.05,1.,.93),h2);
  float worn=fb(p*.8+3.), w2=fb(p*3.1+11.), way=smoothstep(4.6,1.2,length(p*vec2(.8,1.)))*.22; float w=smoothstep(.42,.78,worn*.75+w2*.35+way-.06); vec2 e=S*.5-abs(f); float ed=min(e.x,e.y); w=max(w,smoothstep(.05,.0,ed-.03*w2)*.8*step(.35,w2)); float lift=smoothstep(.62,.7,fb(p*6.+2.)*.8+w*.25); w=max(w*.8,lift);
  float seam=smoothstep(.0065,.0035,ed); float scr=0.; vec2 g=vec2(ed==e.x?f.y:f.x,ed); float along=(fract(g.x/.3+.5)-.5)*.3; float r=length(vec2(along,ed-.05)); float head=smoothstep(.0125,.0105,r); scr=smoothstep(.0145,.012,r)*(1.-head)+head*smoothstep(.0055,.004,r)+.25*head;
  // start squares, one in each team's colour, rubbed off in places
  for(int k=0;k<2;k++){ vec2 d=abs(p-vec2(k==0?-startX:startX,0.))-vec2(.75,.75); float o=max(d.x,d.y); float line=smoothstep(.004,-.004,abs(o)-.045)*smoothstep(.0,.12,abs(abs(p.y)-0.)+.12); float keep=smoothstep(.62,.46,w2*.6+w*.55+hash12(floor(p*220.))*.06); vec3 t=k==0?teamA:teamB; paint=mix(paint,t*.3,line*keep); w=mix(w,w*.4,line*keep); }
  A=vec4(paint,1.); B=vec4(w,smoothstep(.35,.8,fb(p*1.3+31.))*.8+smoothstep(4.6,6.1,max(abs(p.x),abs(p.y)))*.5,max(seam,scr),1.); }`;

// a wall pane: a clean reflection, a little dirt, scratches
const PANE = {
  v: `out vec3 P,N; out vec2 q; uniform mat4 VPj; void main(){ vec4 w=modelMatrix*vec4(position,1.); P=w.xyz; N=mat3(modelMatrix)*normal; q=position.xy; gl_Position=VPj*w; }`,
  f: `${COMMON} precision highp sampler2DArray; in vec3 P,N; in vec2 q; out vec4 o; uniform samplerCube env; uniform sampler2DArray det; uniform sampler2D tDepth; uniform vec2 px; uniform vec3 eye,boxLo,boxHi; uniform mat4 view,iproj; uniform vec4 sparkP[4]; uniform vec3 sparkC[4];
void main(){ vec2 u=gl_FragCoord.xy*px; float d=textureLod(tDepth,u,0.).x; if(d<gl_FragCoord.z) discard; vec3 V=normalize(eye-P), n=normalize(N); if(dot(n,V)<0.) n=-n; vec4 a=texture(det,vec3(q*.7,0.)), b=texture(det,vec3(q*.21+.3,1.)), c=texture(det,vec3(q.yx*1.9,0.)); n=normalize(n+vec3((b.xy-.5)*.012,0.)); float nv=sat(dot(n,V)), F=.04+.96*pow(1.-nv,5.); F=min(F*1.8,.9); vec3 R=reflect(-V,n), m=max((boxHi-P)/R,(boxLo-P)/R); float t=min(min(m.x,m.y),m.z); vec3 D=P+R*max(t,0.)-vec3(0.,0.,1.2); vec3 s=min(textureLod(env,D,.6).rgb,vec3(14.));
  float scr=smoothstep(.45,1.,max(a.z,c.z*.8)), low=smoothstep(1.3,.0,P.z), haze=.012+.05*low*b.x+.05*scr+.03*smoothstep(.5,.8,b.y); vec3 li=vec3(.55,.57,.6)*(.7+.3*low); for(int i=0;i<4;i++) if(sparkP[i].w>0.) li+=sparkC[i]*sparkP[i].w/(1.+dot(sparkP[i].xyz-P,sparkP[i].xyz-P))*.12; o=vec4(s*F+li*haze,sat(F*.55+haze*.8)); }`,
};

export class Arena {
  constructor(renderer, surf) {
    this.surf = surf;
    this.solid = new THREE.Group();
    this.glass = new THREE.Scene();
    this.walls = [];
    this.lampMeshes = [];
    const mk = (g, o = {}) => {
      const m = new THREE.Mesh(g, surf.make({ seed: 1.7, ...o }));
      return m;
    };
    this.mk = mk;
    this.near = new Batch(surf, { rows: 32 });
    this.far = new Batch(surf, { rows: 32, defines: { FAR: 1 } });
    this.solid.add(this.near.root, this.far.root); // the hall stands still: two calls draw all of it
    this.fix = (b, m, { at, paint = 0x888888, primer = 0x8a8f94, glow } = {}) => {
      const lin = (c) => {
          if (c.isVector3) return c;
          const k = new THREE.Color(c);
          return new THREE.Vector3(k.r, k.g, k.b);
        },
        q = b.add(m.arrays(), { paint: lin(paint), primer: lin(primer), seed: 1.7, glow });
      if (at) q.matrix.copy(at);
      q.prev.copy(q.matrix);
      q.blur.copy(q.matrix);
      return q;
    };
    this.floor(renderer);
    fine(surf.lite ? 0.4 : 1, () => {
      this.box();
      this.hall();
      this.rig();
    });
    this.solid.updateMatrixWorld(true);
    for (const k of ['prevM', 'blurM']) this.floorMesh.material.uniforms[k].value.copy(this.floorMesh.matrixWorld);
    this.near.upload(false);
    this.far.upload(false);
  }
  floor(r) {
    const lite = this.surf.lite,
      S = lite ? 2048 : 4096,
      rt = new THREE.WebGLRenderTarget(S, S, {
        count: 2,
        depthBuffer: false,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
        type: THREE.UnsignedByteType,
      });
    for (const t of rt.textures) {
      t.anisotropy = lite ? 4 : 16;
      t.generateMipmaps = true;
    }
    const lin = (c) => {
      const k = new THREE.Color(c);
      return new THREE.Vector3(k.r, k.g, k.b);
    };
    if (!lite) rt.textures[0].type = THREE.HalfFloatType;
    const m = new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: QUAD,
        fragmentShader: lite ? FLOOR.replace('A=vec4(paint,1.)', 'A=vec4(sqrt(paint),1.)') : FLOOR,
        depthTest: false,
        depthWrite: false,
        uniforms: { teamA: { value: lin(0xd23a24) }, teamB: { value: lin(0x2475cf) }, startX: { value: league.start.x } },
      }),
      q = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)), m),
      s = new THREE.Scene();
    q.frustumCulled = false;
    s.add(q);
    this.paint = s;
    this.lay = () => {
      r.setRenderTarget(rt);
      r.render(s, new THREE.Camera());
      r.setRenderTarget(null);
      q.geometry.dispose();
      m.dispose();
    }; // drawn once, when its program is ready
    const g = new Mesher(),
      n = 24,
      id = [];
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const x = (i / n - 0.5) * 2 * H,
          y = (j / n - 0.5) * 2 * H;
        id.push(g.v([x, y, 0], [0, 0, 1], [x, y, 0], 1, 0, 0));
      }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i;
        g.quad(id[a], id[a + 1], id[a + n + 2], id[a + n + 1]);
      }
    this.marks = { value: null };
    const f = this.mk(g.done(), {
      defines: { FLOOR: 1 },
      extra: { floorA: { value: rt.textures[0] }, floorB: { value: rt.textures[1] }, floorM: this.marks },
    });
    this.solid.add(f);
    this.floorMesh = f;
  }
  box() {
    const corner = [
        [H, H - C],
        [H - C, H],
        [-H + C, H],
        [-H, H - C],
        [-H, -H + C],
        [-H + C, -H],
        [H - C, -H],
        [H, -H + C],
      ],
      TOP = 6.4,
      { surf } = this;
    this.paneU = {
      ...Object.fromEntries(['env', 'det', 'eye', 'boxLo', 'boxHi', 'VPj', 'sparkP', 'sparkC'].map((k) => [k, surf.g[k]])),
      tDepth: { value: null },
      px: { value: new THREE.Vector2() },
    };
    const pane = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: PANE.v,
      fragmentShader: PANE.f,
      uniforms: this.paneU,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    corner.forEach((a, w) => {
      const b = corner[(w + 1) % 8],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        l = Math.hypot(dx, dy),
        g = new THREE.Group();
      g.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0);
      g.rotation.z = Math.atan2(dy, dx); // x along the wall, +y into the arena
      const low = new Mesher(),
        up = new Mesher(),
        n = Math.max(1, Math.round(l / 1.62)),
        step = l / n;
      {
        // the barrier stays in view when the wall in front of the camera is hidden
        const rib = [],
          N = Math.round(l / 0.05);
        for (let i = 0; i <= N; i++) {
          const x = (i / N - 0.5) * l,
            y = [0, 0.018, 0.018, 0][i % 4];
          rib.push([x, y - 0.03]);
        }
        for (let i = 0; i < N; i++) {
          const [x0, y0] = rib[i],
            [x1, y1] = rib[i + 1],
            q = Math.hypot(x1 - x0, y1 - y0),
            no = [-(y1 - y0) / q, (x1 - x0) / q, 0],
            v = (x, y, z) => low.v([x, y, z], no, [x, 0, z], z < 0.05 ? z : 0.2, 0, MAT.panel);
          low.quad(v(x1, y1, 0), v(x0, y0, 0), v(x0, y0, 0.3), v(x1, y1, 0.3));
        }
        low.add(soft(l, 0.075, 0.16, 0.006), MAT.hazard, T(0, -0.02, 0.38));
        low.add(soft(l, 0.12, 0.03, 0.006), MAT.panel, T(0, -0.05, 0.475));
        low.add(soft(l, 0.05, 0.05, 0.004), MAT.panel, T(0, -0.012, 0.022));
        for (let i = 0; i < n * 4; i++) {
          const x = ((i + 0.5) / (n * 4)) * l - l / 2;
          for (const z of [0.335, 0.425])
            low.add(rod(0.013, 0.012, 12, 0.003), MAT.bolt, new M4().makeRotationX(-PI / 2).setPosition(x, 0.02, z));
        }
        low.add(soft(l + 0.1, 0.02, 0.9, 0.004), MAT.panel, T(0, -0.14, -0.05));
      }
      for (let i = 0; i <= n; i++) {
        const x = -l / 2 + i * step;
        up.add(soft(0.08, 0.1, TOP - 0.48, 0.004), MAT.panel, T(x, -0.1, 0.48 + (TOP - 0.48) / 2));
        up.add(soft(0.11, 0.012, TOP - 0.5, 0.002), MAT.black, T(x, -0.042, 0.5 + (TOP - 0.5) / 2));
        for (let k = 0; k < 14; k++)
          up.add(rod(0.011, 0.01, 10, 0.002), MAT.zinc, new M4().makeRotationX(-PI / 2).setPosition(x, -0.033, 0.7 + k * 0.42));
        up.add(soft(0.16, 0.2, 0.012, 0.002), MAT.panel, T(x, -0.1, 0.497));
      }
      for (const z of [2.42, 4.4, TOP]) {
        up.add(soft(l, 0.07, 0.07, 0.004), MAT.panel, T(0, -0.1, z));
        up.add(soft(l, 0.012, 0.1, 0.002), MAT.black, T(0, -0.04, z));
      }
      g.updateMatrixWorld(true);
      this.fix(this.near, low, { at: g.matrixWorld });
      const U = this.fix(this.near, up, { at: g.matrixWorld }),
        P = new THREE.Group();
      P.position.copy(g.position);
      P.rotation.copy(g.rotation);
      for (let i = 0; i < n; i++) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(step - 0.06, TOP - 0.52), pane);
        m.rotation.x = PI / 2;
        m.position.set(-l / 2 + (i + 0.5) * step, -0.055, 0.5 + (TOP - 0.5) / 2);
        m.frustumCulled = false;
        P.add(m);
      }
      this.glass.add(P);
      this.walls.push({ up: U, glass: P, n: new THREE.Vector2(-dy / l, dx / l), at: new THREE.Vector2(...a) });
    });
  }
  hall() {
    const dark = new Mesher();
    dark.add(new THREE.BoxGeometry(70, 70, 0.1), MAT.concrete, T(0, 0, -0.95));
    for (const [x, y, w, d] of [
      [0, 19.5, 60, 0.3],
      [0, -19.5, 60, 0.3],
      [24, 0, 0.3, 60],
      [-24, 0, 0.3, 60],
    ])
      dark.add(new THREE.BoxGeometry(w, d, 14), MAT.concrete, T(x, y, 5));
    dark.add(new THREE.BoxGeometry(60, 60, 0.3), MAT.concrete, T(0, 0, 11.5));
    const body = [];
    for (const s of [0, 1, 2, 3]) {
      const R = new M4().makeRotationZ((s * PI) / 2),
        D = s % 2 ? 9.4 : 8.6;
      for (let k = 0; k < 7; k++) {
        dark.add(new THREE.BoxGeometry(19, 0.95, 0.5), MAT.concrete, R.clone().multiply(T(0, D + k * 0.95, -0.55 + k * 0.42)));
        for (let i = -13; i <= 13; i++) {
          const r = Math.sin(i * 12.9 + k * 78.2 + s * 37.7) * 43758.5,
            f = r - Math.floor(r);
          if (f < 0.13) continue;
          body.push([R, i * 0.68 + (f - 0.5) * 0.3, D + k * 0.95 + (((f * 7) % 1) - 0.5) * 0.3, -0.3 + k * 0.42, f]);
        }
      }
      dark.add(new THREE.BoxGeometry(19, 0.06, 0.06), MAT.panel, R.clone().multiply(T(0, D - 0.7, 0.55)));
    }
    this.fix(this.far, dark); // people: a soft body and a head each, always far out of focus
    const g = new THREE.CapsuleGeometry(0.21, 0.42, LOD.k < 1 ? 2 : 4, LOD.k < 1 ? 6 : 10);
    g.rotateX(PI / 2);
    g.scale(1, 0.72, 1);
    const h = new THREE.SphereGeometry(0.115, LOD.k < 1 ? 6 : 12, LOD.k < 1 ? 5 : 9),
      hue = [0x0d0e12, 0x15171c, 0x2a1210, 0x101a2a, 0x1c1c1c, 0x2c2925, 0x08090a, 0x34363a, 0x131d19],
      skin = [0x3a2a22, 0x241812, 0x4a362c],
      sets = hue.map(() => new Mesher()),
      heads = skin.map(() => new Mesher());
    for (const [R, x, y, z, f] of body) {
      sets[Math.floor(f * 97) % hue.length].add(g, MAT.crowd, R.clone().multiply(T(x, y, z + 0.62 + f * 0.1)));
      heads[Math.floor(f * 53) % 3].add(h, MAT.crowd, R.clone().multiply(T(x, y - 0.05, z + 1.13 + f * 0.12)));
    }
    [...sets.map((m, i) => [m, hue[i]]), ...heads.map((m, i) => [m, skin[i]])].forEach(([m, c]) => {
      if (m.empty) return;
      this.fix(this.far, m, { paint: c, primer: new THREE.Vector3() });
    });
    const led = (c, k, list) => {
      const m = new Mesher();
      for (const [x, y, z, w, d, t] of list) m.add(new THREE.BoxGeometry(w, d, t), MAT.screen, T(x, y, z));
      this.fix(this.far, m, { glow: new THREE.Vector3(...new THREE.Color(c).toArray()).multiplyScalar(k) });
    };
    led(0xd23a24, 0.9, [
      [-23.8, 0, 6.6, 0.1, 15, 2.2],
      [0, 19.3, 8.6, 9, 0.1, 0.25],
    ]);
    led(0x2475cf, 1.1, [
      [23.8, 0, 6.6, 0.1, 15, 2.2],
      [0, -19.3, 8.6, 9, 0.1, 0.25],
    ]);
    led(0xcfe0ff, 1.6, [
      [-11, 19.3, 6.4, 0.5, 0.1, 0.3],
      [9, 19.3, 5.4, 0.4, 0.1, 0.3],
      [12, -19.3, 6, 0.5, 0.1, 0.3],
    ]);
  }
  rig() {
    // four banks of floodlights on a truss: the light that falls on the machines
    const Z = 7.5,
      t = new Mesher(),
      lampG = [],
      beam = (a, b) => {
        const A = new THREE.Vector3(...a),
          B = new THREE.Vector3(...b),
          d = B.clone().sub(A),
          L = d.length();
        d.normalize();
        const S = new THREE.Vector3(-d.y, d.x, 0),
          bar = (p, q, r) => {
            const D = q.clone().sub(p),
              l = D.length();
            t.add(
              rod(r, l, 10, 0.001),
              MAT.aluminium,
              new M4().compose(
                p.clone().lerp(q, 0.5),
                new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), D.normalize()),
                new THREE.Vector3(1, 1, 1)
              )
            );
          },
          c = (s, z, k) =>
            A.clone()
              .addScaledVector(d, k)
              .addScaledVector(S, s)
              .add(new THREE.Vector3(0, 0, z));
        for (const s of [-0.15, 0.15]) for (const z of [-0.15, 0.15]) bar(c(s, z, 0), c(s, z, L), 0.025);
        const n = Math.round(L / 0.42);
        for (let i = 0; i < n; i++) {
          const u = (i / n) * L,
            v = ((i + 1) / n) * L,
            f = i % 2 ? 1 : -1;
          bar(c(-0.15, -0.15 * f, u), c(-0.15, 0.15 * f, v), 0.01);
          bar(c(0.15, -0.15 * f, u), c(0.15, 0.15 * f, v), 0.01);
          bar(c(-0.15 * f, -0.15, u), c(0.15 * f, -0.15, v), 0.01);
        }
      };
    for (const y of [-3.5, 3.5]) beam([-7.2, y, Z], [7.2, y, Z]);
    for (const x of [-6.4, 6.4]) beam([x, -3.5, Z], [x, 3.5, Z]);
    this.lamps = [
      [-2.7, -3.5, 1.0, [1, 0.955, 0.885]],
      [2.7, -3.5, 0.62, [0.9, 0.955, 1]],
      [2.7, 3.5, 1.0, [0.955, 0.98, 1]],
      [-2.7, 3.5, 0.62, [1, 0.97, 0.92]],
    ].map(([x, y, k, c]) => ({
      at: new THREE.Vector3(x, y, Z - 0.4),
      size: 0.95,
      k,
      tint: new THREE.Vector3(...c),
      color: new THREE.Vector3(...c).multiplyScalar(k * 7.5),
    }));
    for (const l of this.lamps) {
      const m = new Mesher(),
        aim = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), l.at.clone().negate().setZ(-l.at.z).normalize());
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 2; j++) {
          const F = new M4().compose(
            new THREE.Vector3(l.at.x + (i - 1.5) * 0.62, l.at.y + (j - 0.5) * 0.44 * Math.sign(-l.at.y), l.at.z - Math.abs(j - 0.5) * 0.1),
            aim,
            new THREE.Vector3(1, 1, 1)
          );
          t.add(soft(0.5, 0.36, 0.09, 0.01), MAT.black, F.clone().multiply(T(0, 0, -0.06)));
          for (let k = 0; k < 6; k++)
            t.add(new THREE.BoxGeometry(0.44, 0.008, 0.06), MAT.black, F.clone().multiply(T(0, (k - 2.5) * 0.055, -0.13)));
          for (let a = 0; a < 6; a++)
            for (let b = 0; b < 4; b++)
              m.add(new THREE.CircleGeometry(0.031, 14), MAT.lamp, F.clone().multiply(T((a - 2.5) * 0.077, (b - 1.5) * 0.08, 0.002)));
          t.add(soft(0.03, 0.03, 0.3, 0.004), MAT.black, T(F.elements[12], F.elements[13], F.elements[14] + 0.2));
        }
      this.lampMeshes.push(this.fix(this.far, m, { paint: l.tint.clone().multiplyScalar(l.k * 170) }));
    }
    this.fix(this.near, t);
  }
  light(on) {
    for (const m of this.lampMeshes) m.visible = on;
    this.far.upload(false);
  }
  open(cam) {
    let turned = false;
    for (const w of this.walls) {
      const s = (cam.position.x - w.at.x) * w.n.x + (cam.position.y - w.at.y) * w.n.y > 0.1;
      if (w.up.visible !== s) turned = true;
      w.up.visible = s;
      w.glass.visible = s;
    }
    if (turned) this.near.upload(false);
  }
  all(on) {
    for (const w of this.walls) {
      w.up.visible = on;
      w.glass.visible = on;
    }
    this.near.upload(false);
  }
}
