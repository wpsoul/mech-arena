// Sparks, smoke, flying chips and the marks a fight leaves on the floor. Every one of them is worked out from the time of the
// fight, so any moment can be shown, forwards or backwards.
import * as THREE from 'three';
import { COMMON, QUAD } from './glsl.js';
import { MAT } from './surface.js';
const V4 = THREE.Vector4,
  V3 = THREE.Vector3;
const RAND = `uint pcg(uint v){ uint s=v*747796405u+2891336453u; uint w=((s>>((s>>28u)+4u))^s)*277803737u; return (w>>22u)^w; } uint seedv; float R(){ seedv=pcg(seedv); return float(seedv)*2.3283064365386963e-10; }`;
// Red-hot steel: colour and brightness of a black body.
const HEAT = `vec3 heat(float T){ vec3 l=vec3(611.,549.,464.)*1e-9; vec3 b=pow(vec3(1e-6)/l,vec3(5.))/(exp(vec3(.014388)/(l*T))-1.); return b*4.6e6; }`;

// A spark is a drop of burning steel 0.05 to 0.6 mm wide: air slows the small ones within half a metre, the big ones fly on, bounce and glow for a second.
const SPARK_V = `${COMMON}${RAND}${HEAT} uniform mat4 view_,proj_; uniform vec3 at,dir,side; uniform vec4 burst; /* time since, speed, share that flies wide, titanium */ uniform float seed,shutter,pxH; uniform vec2 res; out vec3 col; out vec2 q; flat out float ln;
vec3 P0,V0; float A,B;
void path(vec3 v,float t,out vec3 d,out vec3 w){ float s=max(length(v),1e-3), e=1.-exp(-A*t), k=log(1.+B*s/A*e)/B; d=v/s*k; w=v*(1.-e)/(1.+B*s/A*e); float g=9.81/A; d.z-=g*(t-e/A); w.z-=g*e; }
vec3 pos(float t,vec3 kick,float tb,out float seen){ seen=1.; vec3 p=P0,v=V0,d,w; float left=t; for(int b=0;b<3;b++){ bool fork=tb>0.&&left>tb; float T=fork?tb:left; path(v,T,d,w); if(p.z+d.z<.004&&p.z>=0.){ float a=0.,c=T; for(int i=0;i<9;i++){ float m=(a+c)*.5; path(v,m,d,w); if(p.z+d.z<.004) c=m; else a=m; } path(v,a,d,w); p+=d; p.z=.004; w.xy*=.62; w.z=abs(w.z)*.34; v=w; if(tb>0.) tb-=a; left-=a; if(length(v)<.25||left<=0.) return p; } else { p+=d; if(!fork) return p; v=w+kick; left-=tb; tb=-1.; } } return p; }
void main(){ uint id=uint(gl_InstanceID); uint fam=id/5u, kid=id%5u; seedv=pcg(fam*7919u+uint(seed*4096.)); bool fork=R()<.22; if(!fork) { seedv=pcg(id*104729u+uint(seed*4096.)+77u); kid=0u; }
  float r=R(), size=mix(.055,.2,r*r*r)+(R()<.012?.22*R():0.), T0=mix(1570.,2110.,R())+burst.w*560.; float dm=size*1e-3; B=.62*.75*1.2/(7600.*dm); A=18.*1.8e-5/(7600.*dm*dm)*1.6; 
  float jet=R()<.3?.35:1., a=(R()+R()-1.)*1.32*burst.z*jet, b=(R()+R()+R()-1.5)*.62*burst.z*jet; vec3 up=normalize(cross(side,dir)); vec3 D=normalize(dir*cos(a)+up*sin(a)+side*tan(b)); float sp=burst.y*(R()<.16?mix(.1,.4,R()):mix(.42,1.,sqrt(R()))); V0=D*sp; P0=at+ (vec3(R(),R(),R())-.5)*.02; float born=R()*.005+(R()<.06?R()*.03:0.), t=burst.x-born, tau=.024+.034*R()+size*size*1.7+(R()<.014?.24*R():0.); 
  gl_Position=vec4(2.,2.,2.,1.); col=vec3(0.); q=vec2(0.); ln=1.; if(t<=0.) return; float tb=fork?tau*mix(.5,.95,R()):-1.; if(fork&&kid>0u&&t<tb) return; vec3 kick=vec3(0.); if(fork){ seedv=pcg(id*31u+fam); kick=(vec3(R(),R(),R())-.5)*sp*.32; tau=tb+.045; }
  float x=t/tau; if(x>1.9) return; float T=T0*(x<.6?1.+.06*x:1.036-.34*(x-.6)); float s1,s0; vec3 a1=pos(t,kick,tb,s1), a0=pos(max(0.,t-shutter),kick,tb,s0); if(max(abs(a1.x),abs(a1.y))>5.93) return;
  vec4 v1=view_*vec4(a1,1.), v0=view_*vec4(a0,1.); if(v1.z>-.08||v0.z>-.08) return; vec4 c1=proj_*v1,c0=proj_*v0; vec2 s=c1.xy/c1.w*res*.5, e=c0.xy/c0.w*res*.5, l=s-e; float n=length(l); l=n>.01?l/n:vec2(1.,0.); float scale=proj_[1][1]*res.y*.5, dz=-v1.z, wpx=dm*1.6*scale/dz, wd=max(wpx,.95*pxH), lenM=length(a1-a0); 
  float I=min(1.,shutter>t?t/shutter:1.)*wpx/(wd)*(dm*1.6*scale/dz)/max(n+wd,1.)*1.; float near=1./(1.+0.*dz); col=heat(T)*I*near*3.4*smoothstep(1.9,1.3,x)*(fork&&kid>0u?.7:1.)*(1.+burst.w*2.); int c=gl_VertexID; vec2 k=vec2(c==1||c==2||c==4?1.:0., c==2||c==4||c==5?1.:-1.); q=vec2(k.x,k.y); ln=n/wd; vec2 o=mix(e-l*wd,s+l*wd,k.x)+vec2(-l.y,l.x)*k.y*wd; float z=mix(c0.z/c0.w,c1.z/c1.w,k.x); gl_Position=vec4(o/(res*.5),z,1.); }`;
const SPARK_F = `precision highp float; in vec3 col; in vec2 q; flat in float ln; out vec4 o; uniform sampler2D tDepth; uniform vec2 res; void main(){ if(textureLod(tDepth,gl_FragCoord.xy/res,0.).x<gl_FragCoord.z-.00002) discard; float w=exp(-q.y*q.y*2.6); float e=min(1.,min(q.x,1.-q.x)*(ln+2.)); vec3 c=col*w*e; o=vec4(7.*(1.-exp(-c/7.)),0.); }`;

const PUFF_V = `${COMMON}${RAND} uniform mat4 view_,proj_; uniform vec3 at,dir; uniform vec4 burst; uniform float seed; out vec2 q; out float al,vz; flat out float sd; void main(){ seedv=pcg(uint(gl_InstanceID)*977u+uint(seed*4096.)); float t=burst.x-R()*.05, life=burst.y*(.6+.7*R()), x=t/life; gl_Position=vec4(2.,2.,2.,1.); al=0.; q=vec2(0.); vz=0.; sd=R()*40.; if(t<=0.||x>1.) return; vec3 v=normalize(dir+(vec3(R(),R(),R())-.5)*1.7)*burst.z*(.3+R()); float e=(1.-exp(-t*5.))/5.; vec3 p=at+v*e+vec3(0.,0.,.16*t+.05*t*t); p.z=max(p.z,.03); float r=(.05+.42*sqrt(x)*(.5+R()*.8))*burst.w; vec4 c=view_*vec4(p,1.); int i=gl_VertexID; vec2 k=vec2(i==1||i==2||i==4?1.:-1., i==2||i==4||i==5?1.:-1.); float a=R()*6.28+t*(R()-.5)*.8; q=k; c.xy+=mat2(cos(a),sin(a),-sin(a),cos(a))*k*r; al=pow(1.-x,1.7)*smoothstep(0.,.06,x); vz=c.z; gl_Position=proj_*c; }`;
const PUFF_F = `${COMMON} in vec2 q; in float al,vz; flat in float sd; out vec4 o; uniform sampler2D tDepth; uniform vec2 res; uniform mat4 iproj; uniform vec3 tint; uniform float dens; void main(){ float d=textureLod(tDepth,gl_FragCoord.xy/res,0.).x; vec4 p=iproj*vec4(0.,0.,d*2.-1.,1.); float z=p.z/p.w, soft=sat((vz-z)*5.), near=sat(-vz*1.4-.3); float r=length(q); float n=vnoise(vec3(q*2.1,sd))*.55+vnoise(vec3(q*4.7,sd+9.))*.3+vnoise(vec3(q*9.7,sd+3.))*.15; float a=smoothstep(1.,.15,r+(n-.5)*.9)*n*al*soft*near*dens; o=vec4(tint*(.75+.5*n)*a,a); }`;

export class Effects {
  constructor(surf, scene) {
    this.surf = surf;
    this.few = surf.lite ? 0.55 : 1;
    this.scene = new THREE.Scene();
    this.solids = scene;
    this.bursts = [];
    const u = (this.u = {
        view_: { value: new THREE.Matrix4() },
        proj_: { value: new THREE.Matrix4() },
        iproj: { value: new THREE.Matrix4() },
        tDepth: { value: null },
        res: { value: new THREE.Vector2() },
        shutter: { value: 0.01 },
        pxH: { value: 1 },
      }),
      v = (x) => ({ value: x });
    const quad = () => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(18), 3));
      g.instanceCount = 0;
      return g;
    };
    const add = {
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      },
      over = { ...add, blendDst: THREE.OneMinusSrcAlphaFactor },
      mk = (vs, fs, o, more) => {
        const m = new THREE.Mesh(
          quad(),
          new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3,
            vertexShader: vs,
            fragmentShader: fs,
            side: THREE.DoubleSide,
            ...o,
            uniforms: {
              ...u,
              at: v(new V3()),
              dir: v(new V3()),
              side: v(new V3()),
              burst: v(new V4()),
              seed: v(0),
              tint: v(new V3()),
              dens: v(1),
              ...more,
            },
          })
        );
        m.frustumCulled = false;
        m.visible = false;
        this.scene.add(m);
        return m;
      };
    this.puffs = Array.from({ length: 14 }, () => mk(PUFF_V, PUFF_F, over));
    this.sparks = Array.from({ length: 40 }, () => mk(SPARK_V, SPARK_F, add));
    this.puffs.forEach((m) => {
      m.renderOrder = 1;
    });
    this.sparks.forEach((m) => {
      m.renderOrder = 2;
    });
    this.chips = [0, 1].map((s) => this.shards(s));
    this.clear();
  }
  shards(side) {
    // metal chips and flakes of paint; they fall, slide and stay on the floor for the rest of the fight
    const N = 5000,
      g = new THREE.InstancedBufferGeometry(),
      P = [],
      n = [],
      add = (a, b, c) => {
        const u = new V3().subVectors(b, a),
          w = new V3().subVectors(c, a),
          k = u.cross(w).normalize();
        for (const q of [a, b, c]) {
          P.push(q.x, q.y, q.z);
          n.push(k.x, k.y, k.z);
        }
      },
      o = [
        [1, 0.1],
        [0.4, 0.62],
        [-0.5, 0.5],
        [-1, -0.1],
        [-0.25, -0.6],
        [0.6, -0.45],
      ],
      z = (x) => 0.16 * x * x,
      up = o.map(([x, y]) => new V3(x, y, z(x) + 0.07)),
      dn = o.map(([x, y]) => new V3(x, y, z(x)));
    for (let i = 1; i < 5; i++) {
      add(up[0], up[i], up[i + 1]);
      add(dn[0], dn[i + 1], dn[i]);
    }
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      add(dn[i], dn[j], up[j]);
      add(dn[i], up[j], up[i]);
    }
    const c = P.length / 3,
      f = (a, k) => new THREE.BufferAttribute(new Float32Array(a), k);
    g.setAttribute('position', f(P, 3));
    g.setAttribute('normal', f(n, 3));
    g.setAttribute(
      'rest',
      f(
        P.map((x) => x * 0.01),
        3
      )
    );
    g.setAttribute('wear', f(new Array(c * 2).fill(0.02), 2));
    g.setAttribute('mat', f(new Array(c).fill(0), 1));
    for (const k of ['ia', 'ib', 'ic']) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4));
    g.instanceCount = 0;
    const m = new THREE.Mesh(g, this.surf.make({ defines: { CHIPS: 1 }, extra: { now: { value: 0 } } }));
    m.frustumCulled = false;
    this.solids.add(m);
    return { m, g, n: 0, N, times: [] };
  }
  paint(side, c) {
    this.chips[side].m.material.uniforms.paint.value.set(c.r, c.g, c.b);
  }
  clear() {
    this.bursts = [];
    this.smoke = [];
    for (const c of this.chips) {
      c.n = 0;
      c.g.instanceCount = 0;
      c.times = [];
    }
  }
  hit(e, o) {
    // o: how much steel flies, whose paint, the metal
    let s = (Math.round(e.t * 1000) * 77 + 13) | 1;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    if (s < 0) s = -s;
    const d = new V3(...(e.dir ?? [0, 0, 1]));
    if (d.length() < 0.1) d.set(0, 0, 1);
    d.normalize();
    const at = new V3(...e.at);
    at.z = Math.max(0.012, at.z);
    const out = e.out ? new V3(...e.out) : new V3(-d.y, d.x, 0.01),
      side = new V3().crossVectors(d, out);
    if (side.length() < 0.1) side.set(1, 0, 0);
    side.normalize();
    const E = o.E,
      add = (b) => this.bursts.push({ t: e.t, at, ti: o.ti, seed: r() * 200, ...b }); // the fan of sparks lies in the plane the weapon turns in
    if (o.steel && E > 25) {
      if (o.slide)
        add({ d, side, n: (Math.min(420, 8 + E * 0.24) * this.few) | 0, v: o.speed * 0.8, wide: 0.3, E, life: 0.35 }); // a tooth dragged over steel throws a thin stream, like a grinder
      else {
        const n = (Math.min(4200, 24 + E * 0.3) * this.few) | 0,
          life = 0.3 + Math.min(0.6, E / 12000);
        add({ d, side, n, v: o.speed, wide: Math.min(1, 0.5 + E / 9000), E, life });
        if (E > 700 && at.z < 0.6) {
          const m = new V3(-out.x, -out.y, 0);
          if (m.length() < 0.2) m.set(d.x, d.y, 0);
          if (m.length() < 0.05) m.set(1, 0, 0);
          m.normalize().setZ(0.05).normalize();
          add({ d: m, side: new V3(0, 0, 1), n: (n * 0.35) | 0, v: o.speed * 0.6, wide: 1, E: 0, life });
        }
      }
    }
    if (E > 900 && !o.slide)
      this.smoke.push({
        t: e.t,
        at,
        d,
        n: Math.min(16, 4 + E / 900) | 0,
        life: 1 + Math.min(1.1, E / 9000),
        v: 1.6 + Math.min(3, E / 4000),
        size: 0.75 + Math.min(0.9, E / 14000),
        seed: r() * 200,
        dens: Math.min(0.34, 0.1 + E / 42000),
        tint: [0.3, 0.29, 0.28],
      });
    if (o.side !== null && E > 60) {
      const c = this.chips[o.side],
        n = Math.min(90, ((o.slide ? 0.3 : 1) * E) / 95 + (E > 300 && !o.slide ? 5 : 1)) | 0;
      for (let i = 0; i < n && c.n < c.N; i++) {
        const k = c.n++,
          sp = o.speed * (0.03 + 0.16 * r() * r()) + 0.6,
          v = new V3(r() - 0.5, r() - 0.5, r() * 0.9).multiplyScalar(1.3).add(d).normalize().multiplyScalar(sp);
        v.z = Math.max(v.z, 0.3 + r() * 1.4);
        const flake = r() < 0.5,
          big = r() < 0.06;
        c.g.attributes.ia.setXYZW(k, at.x, at.y, at.z, e.t + r() * 0.008);
        c.g.attributes.ib.setXYZW(k, v.x, v.y, v.z, 6 + r() * 50);
        c.g.attributes.ic.setXYZW(
          k,
          r(),
          flake ? 0.0018 + r() * r() * 0.0055 : big ? 0.006 + r() * 0.011 : 0.0011 + r() * 0.0035,
          flake ? MAT.paint : MAT.torn,
          0
        );
      }
      c.g.instanceCount = c.n;
      for (const k of ['ia', 'ib', 'ic']) c.g.attributes[k].needsUpdate = true;
    }
  }
  plume(t, at, dur) {
    for (let k = 0; k < dur * 5; k++)
      this.smoke.push({
        t: t + k * 0.2,
        at: at,
        d: new V3(0, 0, 1),
        n: 3,
        life: 2.4,
        v: 0.5,
        size: 0.8,
        seed: k * 3.1,
        dens: 0.3,
        tint: [0.13, 0.13, 0.135],
      });
  }
  show(t, cam, view, depth, res, shutter) {
    // everything still in the air at this moment
    const u = this.u;
    u.view_.value.copy(cam.matrixWorldInverse);
    u.proj_.value.copy(cam.projectionMatrix);
    u.iproj.value.copy(cam.projectionMatrixInverse);
    u.tDepth.value = depth;
    u.res.value.copy(res);
    u.shutter.value = shutter;
    u.pxH.value = Math.max(0.6, res.y / 1080);
    let live = this.bursts.filter((b) => t >= b.t && t - b.t < b.life);
    if (live.length > this.sparks.length) live = live.sort((x, y) => y.n - x.n).slice(0, this.sparks.length);
    this.sparks.forEach((m, i) => {
      const b = live[i];
      m.visible = !!b;
      if (!b) return;
      const q = m.material.uniforms;
      q.at.value.copy(b.at);
      q.dir.value.copy(b.d);
      q.side.value.copy(b.side);
      q.burst.value.set(t - b.t, b.v, b.wide, b.ti ? 1 : 0);
      q.seed.value = b.seed;
      m.geometry.instanceCount = b.n;
      m.material.uniformsNeedUpdate = true;
    });
    const air = this.smoke.filter((b) => t >= b.t && t - b.t < b.life * 1.35).slice(-this.puffs.length);
    this.puffs.forEach((m, i) => {
      const b = air[i];
      m.visible = !!b;
      if (!b) return;
      const q = m.material.uniforms;
      q.at.value.copy(b.at);
      q.dir.value.copy(b.d);
      q.burst.value.set(t - b.t, b.life, b.v, b.size);
      q.seed.value = b.seed;
      q.tint.value.set(...b.tint);
      q.dens.value = b.dens;
      m.geometry.instanceCount = b.n;
      m.material.uniformsNeedUpdate = true;
    });
    for (const c of this.chips) c.m.material.uniforms.now.value = t;
    const P = this.surf.g.sparkP.value,
      K = this.surf.g.sparkC.value,
      lit = live
        .filter((b) => b.E > 0)
        .map((b) => ({ b, a: t - b.t }))
        .map(({ b, a }) => ({
          b,
          a,
          k: Math.min(11, 0.4 + b.E * 0.0014) * (a < 0.012 ? 1.6 : 1) * Math.exp(-a / (0.024 + Math.min(0.022, b.E / 6e5))),
        }))
        .sort((x, y) => y.k - x.k)
        .slice(0, 4);
    for (let i = 0; i < 4; i++) {
      const l = lit[i];
      if (!l || l.k < 0.02) {
        P[i].w = 0;
        continue;
      }
      const s = 0.55 * (1 - Math.exp(-l.a * 22));
      P[i].set(l.b.at.x + l.b.d.x * s, l.b.at.y + l.b.d.y * s, Math.max(0.07, l.b.at.z + l.b.d.z * s + 0.05), l.k);
      l.b.ti ? K[i].set(1, 0.86, 0.66) : K[i].set(1, 0.52, 0.17);
    }
  }
}

// --- rubber, scratches and scorch on the floor -------------------------------------------------------------------------------
const MARK_V = `${COMMON} in vec4 a,b; out vec2 q; flat out float ty,sd,pw,asp; void main(){ int i=gl_VertexID; vec2 k=vec2(i==1||i==2||i==4?1.:-1., i==2||i==4||i==5?1.:-1.); q=k; ty=b.z; sd=b.w; pw=b.y; float L=a.w, W=b.x; asp=L/max(W,1e-3); vec2 d=vec2(cos(a.z),sin(a.z)); vec2 p=a.xy+d*k.x*L*.5+vec2(-d.y,d.x)*k.y*W*.5; gl_Position=vec4(p/6.2,0.,1.); }`;
const MARK_F = `${COMMON} in vec2 q; flat in float ty,sd,pw,asp; out vec4 o; void main(){ vec2 u=vec2(q.x*asp,q.y); float e=1.-abs(q.y), x=1.-abs(q.x); o=vec4(0.); if(ty<.5){ float s=vnoise(vec3(u.x*.7,q.y*7.,sd))*.6+vnoise(vec3(u.x*3.,q.y*16.,sd+4.))*.4; o.x=smoothstep(0.,.18,e)*smoothstep(.0,.05,x+.02)*smoothstep(.25,.75,s+.25)*pw; } else if(ty<1.5){ float s=vnoise(vec3(u.x*.3,q.y*9.,sd))+.5*vnoise(vec3(u.x*1.5,q.y*25.,sd)); float w=1.-q.x*q.x; o.y=smoothstep(0.,.5,w-abs(q.y))*smoothstep(.45,.9,s)*pw; o.z=smoothstep(0.,.8,w-abs(q.y)*.8)*.35*pw; } else { float r=length(q), n=vnoise(vec3(q*3.,sd)); o.z=smoothstep(1.,.2,r+n*.6-.2)*pw; } }`;
export class Marks {
  constructor(renderer, lite = false) {
    this.r = renderer;
    const S = lite ? 1536 : 3072,
      N = (this.N = 26000);
    this.rt = new THREE.WebGLRenderTarget(S, S, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.rt.texture.anisotropy = lite ? 4 : 16;
    const g = (this.g = new THREE.InstancedBufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(18), 3));
    this.a = new Float32Array(N * 4);
    this.b = new Float32Array(N * 4);
    this.t = new Float64Array(N);
    const K = 2048;
    this.K = K;
    g.setAttribute('a', new THREE.InstancedBufferAttribute(new Float32Array(K * 4), 4));
    g.setAttribute('b', new THREE.InstancedBufferAttribute(new Float32Array(K * 4), 4));
    this.m = new THREE.Mesh(
      g,
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: MARK_V,
        fragmentShader: MARK_F,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendEquation: THREE.MaxEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      })
    );
    this.m.frustumCulled = false;
    this.s = new THREE.Scene();
    this.s.add(this.m);
    this.c = new THREE.Camera();
    this.clear();
  }
  clear() {
    this.n = 0;
    this.done = 0;
    this.wipe = true;
  }
  add(t, x, y, ang, len, wide, type, power) {
    if (this.n >= this.N) return;
    const k = this.n++;
    let i = k;
    while (i > 0 && this.t[i - 1] > t && i > k - 400) i--;
    if (i < k) {
      this.t.copyWithin(i + 1, i, k);
      this.a.copyWithin((i + 1) * 4, i * 4, k * 4);
      this.b.copyWithin((i + 1) * 4, i * 4, k * 4);
      if (i < this.done) this.wipe = true;
    }
    this.t[i] = t;
    this.a.set([x, y, ang, len], i * 4);
    this.b.set([wide, power, type, (k * 0.618) % 37], i * 4);
  }
  show(t) {
    let to = this.done;
    if (this.wipe || (to > 0 && this.t[to - 1] > t)) {
      to = 0;
      this.done = 0;
    }
    while (to < this.n && this.t[to] <= t) to++;
    if (to === this.done && !this.wipe) return;
    const r = this.r,
      ac = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(this.rt);
    if (this.wipe || !this.done) {
      r.setClearColor(0, 0);
      r.clear();
    }
    this.wipe = false;
    for (let i = this.done; i < to; i += this.K) {
      const n = Math.min(this.K, to - i);
      this.g.attributes.a.array.set(this.a.subarray(i * 4, (i + n) * 4));
      this.g.attributes.b.array.set(this.b.subarray(i * 4, (i + n) * 4));
      this.g.attributes.a.needsUpdate = this.g.attributes.b.needsUpdate = true;
      this.g.instanceCount = n;
      r.render(this.s, this.c);
    }
    this.done = to;
    r.setRenderTarget(null);
    r.autoClear = ac;
  }
}
