// What things are made of: one shader for every solid surface. It writes light, normals and motion for the later passes.
import * as THREE from 'three';
import { COMMON, GGX, PACK } from './glsl.js';

import { MAT, LOOK } from './mat.js';
export { MAT, LOOK };

// --- detail maps, made once: scratches, chips, dirt, grain ---------------------------------------------------------------
export function detailMaps(S = 1024) {
  const Q = S / 1024;
  let s = 9;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647,
    out = new Uint8Array(S * S * 4 * 3),
    N = S * S;
  const canvas = (fn) => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d', { willReadFrequently: true });
    fn(g);
    const d = g.getImageData(0, 0, S, S).data,
      f = new Float32Array(N);
    for (let i = 0; i < N; i++) f[i] = d[i * 4] / 255;
    return f;
  };
  const wrap = (g, x, y, R, f) => {
    for (const ox of [-S, 0, S])
      for (const oy of [-S, 0, S]) {
        if (x + ox + R < 0 || x + ox - R > S || y + oy + R < 0 || y + oy - R > S) continue;
        g.save();
        g.translate(x + ox, y + oy);
        f();
        g.restore();
      }
  };
  const lines = (n, len, width, lo, hi, spread) =>
    canvas((g) => {
      g.fillStyle = '#000';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < n; i++) {
        const x = r() * S,
          y = r() * S,
          a = spread ? r() * 6.283 : (r() - 0.5) * 0.05,
          l = len * Q * (0.15 + r() * r()),
          v = ((lo + r() * (hi - lo)) * 255) | 0,
          b = (r() - 0.5) * l * 0.12;
        g.strokeStyle = `rgb(${v},${v},${v})`;
        g.lineWidth = width * Q * (0.35 + r());
        g.lineCap = 'round';
        wrap(g, x, y, l, () => {
          g.rotate(a);
          g.beginPath();
          g.moveTo(-l / 2, 0);
          g.quadraticCurveTo(0, b, l / 2, 0);
          g.stroke();
        });
      }
    });
  const fbm = (f0, oct, gain = 0.5) => {
    const f = new Float32Array(N);
    let amp = 1,
      tot = 0;
    for (let o = 0; o < oct; o++) {
      const F = f0 << o,
        L = new Float32Array(F * F).map(r);
      for (let y = 0; y < S; y++) {
        const v = (y / S) * F,
          j = Math.floor(v),
          b = v - j,
          B = b * b * (3 - 2 * b),
          j0 = (j % F) * F,
          j1 = ((j + 1) % F) * F;
        for (let x = 0; x < S; x++) {
          const u = (x / S) * F,
            i = Math.floor(u),
            a = u - i,
            A = a * a * (3 - 2 * a),
            i0 = i % F,
            i1 = (i + 1) % F;
          f[y * S + x] += amp * ((L[j0 + i0] * (1 - A) + L[j0 + i1] * A) * (1 - B) + (L[j1 + i0] * (1 - A) + L[j1 + i1] * A) * B);
        }
      }
      tot += amp;
      amp *= gain;
    }
    for (let i = 0; i < N; i++) f[i] /= tot;
    return f;
  };
  const norm = (h, k) => {
    const nx = new Float32Array(N),
      ny = new Float32Array(N);
    k *= Q;
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        nx[i] = (h[y * S + ((x + S - 1) % S)] - h[y * S + ((x + 1) % S)]) * k;
        ny[i] = (h[((y + S - 1) % S) * S + x] - h[((y + 1) % S) * S + x]) * k;
      }
    return [nx, ny];
  };
  const put = (layer, ch, f, lo = 0, hi = 1) => {
    const o = layer * N * 4 + ch;
    for (let i = 0; i < N; i++) out[o + i * 4] = Math.max(0, Math.min(255, ((f[i] - lo) / (hi - lo)) * 255));
  };
  // 0: scratches (normal, mask) and brushed grain
  const deep = lines(420, 330, 1.7, 0.25, 1, true),
    fine = lines(2600, 150, 0.9, 0.1, 0.5, true),
    sc = deep.map((v, i) => Math.max(v, fine[i])),
    [sx, sy] = norm(
      sc.map((v) => -v),
      0.9
    );
  put(0, 0, sx, -1, 1);
  put(0, 1, sy, -1, 1);
  put(0, 2, sc);
  const grain = lines(9000, 520, 1.1, 0.1, 1, false);
  put(0, 3, grain);
  // 1: clouds, chips, flecks
  const cloud = fbm(4, 6),
    mid = fbm(14, 5, 0.62),
    ridg = fbm(9, 5, 0.58).map((v) => 1 - Math.abs(v * 2 - 1));
  put(1, 0, cloud, 0.22, 0.78);
  put(1, 1, mid, 0.25, 0.75);
  put(1, 2, ridg, 0.3, 1);
  const dots = canvas((g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 1500; i++) {
      const x = r() * S,
        y = r() * S,
        R = (0.8 + r() * r() * r() * 11) * Q,
        v = (120 + r() * 135) | 0;
      g.fillStyle = `rgb(${v},${v},${v})`;
      wrap(g, x, y, R, () => {
        g.beginPath();
        for (let k = 0; k < 9; k++) {
          const q = R * (0.55 + 0.6 * r());
          g.lineTo(Math.cos(k * 0.7) * q, Math.sin(k * 0.7) * q);
        }
        g.fill();
      });
    }
  });
  put(1, 3, dots);
  // 2: hammered skin and orange peel (normal), pits, fine noise
  const peel = fbm(48, 3, 0.55),
    [px, py] = norm(peel, 1.1),
    hot = fbm(20, 4, 0.55),
    [hx, hy] = norm(hot, 1.6);
  put(
    2,
    0,
    px.map((v, i) => v + hx[i] * 0.5),
    -1,
    1
  );
  put(
    2,
    1,
    py.map((v, i) => v + hy[i] * 0.5),
    -1,
    1
  );
  put(2, 2, fbm(64, 4, 0.8), 0.25, 0.75);
  put(2, 3, hot, 0.25, 0.75);
  const t = new THREE.DataArrayTexture(out, S, S, 3);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = S < 1024 ? 2 : 8;
  t.needsUpdate = true;
  return t;
}

const VERT = `in vec3 rest; in vec2 wear; in float mat;
uniform mat4 VP, VP0, VPj; uniform float camK, jit;
#ifdef BATCH
in float pid; uniform highp sampler2D tData; flat out int vPid; mat4 prevM, blurM, MM; vec3 spinC, spinA; vec4 spin;
mat4 rows(int k,int id){ return transpose(mat4(texelFetch(tData,ivec2(k,id),0),texelFetch(tData,ivec2(k+1,id),0),texelFetch(tData,ivec2(k+2,id),0),vec4(0.,0.,0.,1.))); }
#else
#define MM modelMatrix
uniform mat4 prevM, blurM; uniform vec3 spinC, spinA; uniform vec4 spin;
#endif
#ifdef CHIPS
in vec4 ia, ib, ic; uniform float now;
vec3 fly(float q,float z0,out float rest){ vec3 v=ib.xyz; float t1=(v.z+sqrt(v.z*v.z+19.62*z0))/9.81; rest=1.; vec3 a=vec3(ia.xy,z0); if(q<t1){ rest=0.; return a+v*q-vec3(0.,0.,4.905*q*q); } vec3 b=a+v*t1; b.z=0.; vec3 w=vec3(v.xy*.42,(9.81*t1-v.z)*.32); float t2=w.z/4.905, r=q-t1; if(r<t2){ rest=0.; b+=w*r-vec3(0.,0.,4.905*r*r); } else b.xy+=w.xy*(t2+.12*(1.-exp(-(r-t2)*9.))); return b; }
#endif
out vec3 vP, vN, vR, vNR; out vec2 vW; flat out float vM; out vec4 c0, c1, cb, cc; flat out int vI;
mat3 rot(vec3 a,float t){ float s=sin(t),c=cos(t),o=1.-c; return mat3(o*a.x*a.x+c,o*a.x*a.y+a.z*s,o*a.z*a.x-a.y*s,o*a.x*a.y-a.z*s,o*a.y*a.y+c,o*a.y*a.z+a.x*s,o*a.z*a.x+a.y*s,o*a.y*a.z-a.x*s,o*a.z*a.z+c); }
void main(){
#ifdef BATCH
  { int id=int(pid+.5); vPid=id; float on=texelFetch(tData,ivec2(14,id),0).w;
#ifdef SPIN
  if(on<1.5){ gl_Position=vec4(2.,2.,2.,1.); return; }
#else
  if(on<.5||on>1.5){ gl_Position=vec4(2.,2.,2.,1.); return; }
#endif
  MM=rows(0,id); prevM=rows(3,id); blurM=rows(6,id); spin=texelFetch(tData,ivec2(11,id),0); spinC=texelFetch(tData,ivec2(12,id),0).xyz; spinA=texelFetch(tData,ivec2(13,id),0).xyz; }
#endif
  vec3 p=position, n=normal, pb=position; vI=gl_InstanceID;
#ifdef CHIPS
  { float q=now-ia.w, rest, rb; if(q<0.){ gl_Position=vec4(2.,2.,2.,1.); return; } vec3 ax=normalize(vec3(fract(ic.x*7.1)-.5,fract(ic.x*13.7)-.5,fract(ic.x*3.3)-.5)); vec3 c=fly(q,ia.z,rest), c2=fly(max(0.,q-.008),ia.z,rb); float an=ib.w*min(q,1.4); mat3 R=rest>.5?rot(vec3(0,0,1),ic.x*40.):rot(ax,an); c.xy=clamp(c.xy,-5.9,5.9); p=c+vec3(0,0,.0015)+R*(p*ic.y); pb=p-(c-c2); n=R*n; }
#endif
  if(spin.x>0.){ // a spinning part: many copies spread over the turn it makes while the shutter is open
    float a=spin.y+(spin.x>1.5?spin.z*(float(gl_InstanceID)+jit)/spin.x:0.); mat3 R=rot(spinA,a); pb=spinC+rot(spinA,a-spin.w)*(p-spinC); p=spinC+R*(p-spinC); n=R*n; }
  vec4 w=MM*vec4(p,1.); vP=w.xyz; vN=mat3(MM)*n; vR=rest; vNR=normal; vW=wear; vM=mat;
#ifdef CHIPS
  vM=ic.z; vR+=ic.x;
#endif
 
  gl_Position=VPj*w; c0=VP*w; c1=VP0*(prevM*vec4(p,1.)); cb=VP*(blurM*vec4(pb,1.)); cc=VP0*w;
}`;

const FRAG = `${COMMON}${GGX}${PACK}
precision highp sampler2DArray;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2; layout(location=3) out vec4 o3;
#ifndef LITE
layout(location=4) out vec4 o4;
#endif

in vec3 vP, vN, vR, vNR; in vec2 vW; flat in float vM; in vec4 c0, c1, cb, cc; flat in int vI;
uniform sampler2DArray det; uniform samplerCube env, irr; uniform sampler2D tShadow; uniform float envMips;
uniform vec3 eye; uniform float frame, camK;
#ifdef BATCH
flat in int vPid; uniform highp sampler2D tData, tCuts; vec3 paint, paint2, glow; vec4 nameB; float age, seed; int nCut;
#else
uniform vec3 paint, paint2, glow; uniform vec4 spin; uniform float seed, age;
#endif
uniform mat4 lightM[8]; uniform vec4 shadowS[8]; uniform vec3 lampP[4], lampC[4]; uniform vec4 lampS[4]; // shadow: extent m, depth m, size/distance, unused
uniform vec4 sparkP[4]; uniform vec3 sparkC[4]; uniform vec3 boxLo, boxHi; uniform vec3 lampGlow;
uniform sampler2D tName; uniform vec4 nameBox; uniform vec3 nameInk;
#ifdef FLOOR
uniform sampler2D floorA, floorB, floorM;
#endif
#ifdef SKIN
uniform sampler2DArray skC, skM, skN; uniform float skL;
#endif
vec3 N0; vec2 fc;
#ifdef LITE
#define SB 4
#define SF 5
#else
#define SB 7
#define SF 9
#endif
float shadow1(int j, vec3 P, vec3 N, float rnd){
  vec4 S=shadowS[j]; vec3 q=(lightM[j]*vec4(P+N*S.x*.0016,1.)).xyz; if(any(greaterThan(abs(q-.5),vec3(.496)))) return 1.; vec2 off=vec2(float(j&1)+float(j>>2)*2.,float((j>>1)&1)), sc=vec2(.25,.5); float ext=S.x, dep=S.y, ang=S.z;
  float a0=rnd*6.2832, sum=0., cnt=0., R=min(.12,ang*.5/ext), eps=.0011;
  for(int k=0;k<SB;k++){ float r=sqrt((float(k)+.5)/float(SB))*R, a=a0+float(k)*2.39996; vec2 u=(clamp(q.xy+vec2(cos(a),sin(a))*r,.002,.998)+off)*sc; float d=textureLod(tShadow,u,0.).x; if(d<q.z-eps-r*.35){ sum+=q.z-d; cnt+=1.; } }
  if(cnt<.5) return 1.; float w=clamp(ang*(sum/cnt)*dep*.5/ext,.0012,.12), l=0.;
  for(int k=0;k<SF;k++){ float r=sqrt((float(k)+.5)/float(SF))*w, a=a0+1.3+float(k)*2.39996; vec2 u=(clamp(q.xy+vec2(cos(a),sin(a))*r,.002,.998)+off)*sc; l+=step(q.z-eps-r*.35,textureLod(tShadow,u,0.).x); } return l/float(SF);
}
float shadow(int i, vec3 P, vec3 N, float rnd){ float a=shadow1(i,P,N,rnd); return a>0.?min(a,shadow1(i+4,P,N,rnd)):0.; }
vec3 boxDir(vec3 P, vec3 R){ vec3 a=(boxHi-P)/R, b=(boxLo-P)/R, m=max(a,b); float t=min(min(m.x,m.y),m.z); return P+R*max(t,0.)-vec3(0.,0.,1.2); }
struct M{ vec3 alb; float metal, rough; vec3 N; vec3 emit; float ao; };
float hash1(float x){ return fract(sin(x*127.1)*43758.5453); }
vec4 torn(vec2 p,float w,vec3 k){ /* the edge of a hole torn into sheet metal: straight tears between corners, x = metres outside of it, y and z = one number for each flap */ float s=dot(k,vec3(91.,57.,33.)), a=(atan(p.y,p.x)/6.2831853+.5)*14., i=floor(a), f=a-i, j=mod(i+1.,14.); float A=mod(i,2.)*.24+hash1(i+s)*.62, C=mod(j,2.)*.24+hash1(j+s)*.62, h=1./mix(1./(.45+A),1./(.45+C),f); return vec4(length(p)-w*(.2+.95*h),hash1(i+s+40.),hash1(i+s+80.),0.); }
vec3 perturb(vec3 N, vec3 T, vec3 B, vec2 n){ return normalize(N+T*n.x+B*n.y); }
void main(){
  fc=gl_FragCoord.xy; float rnd=ign(fc,frame);
#ifdef BATCH
  { vec4 a=texelFetch(tData,ivec2(9,vPid),0), b=texelFetch(tData,ivec2(10,vPid),0); paint=a.xyz; seed=a.w; paint2=b.xyz; age=b.w; nCut=int(texelFetch(tData,ivec2(12,vPid),0).w+.5); nameB=texelFetch(tData,ivec2(13,vPid),0).w>.5?nameBox:vec4(0.); glow=texelFetch(tData,ivec2(14,vPid),0).xyz; }
#endif
#ifdef SPIN
#ifdef LITE
  if(((int(fc.x)>>1)%3*2+((int(fc.y)>>1)&1)+int(frame)*5)%6!=vI) discard; // six copies, and always four pixels side by side for one of them: a graphics card shades four at a time
#else
  if(((int(fc.x)&3)*3+int(fc.y)%3+int(frame)*5)%12!=vI) discard;
#endif
#endif
  // every tile of 4 x 3 pixels holds each of the twelve copies once; VEIL makes one even veil of them
  vec3 N=normalize(vN); vec3 V=normalize(eye-vP); if(!gl_FrontFacing) N=-N; N0=N;
  // flat coordinates on the part itself, so that the pattern stays with the metal when it bends
  vec3 an=abs(vNR); vec2 uv; vec3 dT, dB; if(an.z>=an.x&&an.z>=an.y){ uv=vR.xy; } else if(an.x>=an.y){ uv=vR.yz; } else uv=vR.xz; uv+=seed*vec2(.37,.71);
  vec3 Px=dFdx(vP), Py=dFdy(vP); vec2 ux=dFdx(uv), uy=dFdy(uv); vec3 T=Px*uy.y-Py*ux.y, B=-Px*uy.x+Py*ux.x; float inv=1./sqrt(max(max(dot(T,T),dot(B,B)),1e-20)); T*=inv; B*=inv;
  int id=int(vM+.5); M m; m.emit=vec3(0.); m.ao=1.; float e=vW.x, side=vW.y;
  vec4 s1=texture(det,vec3(uv*2.3,0.)), s2=texture(det,vec3(uv.yx*.83+.31,0.)), c1_=texture(det,vec3(uv*1.7,1.)), c2=texture(det,vec3(uv*6.1+.17,1.)), h1=texture(det,vec3(uv*5.,2.));
  vec2 sn=(s1.xy*2.-1.)+(s2.xy*2.-1.)*.7; float sm=max(s1.z,s2.z), cl=c1_.x, md=c2.y;
  vec3 bare=vec3(.53,.52,.5); float edge=exp(-e/.009);
#ifdef FLOOR
  { vec2 q=vP.xy/12.4+.5; vec4 A=texture(floorA,q);
#ifdef LITE
 A.rgb*=A.rgb;
#endif
 vec4 Bm=texture(floorB,q), K=texture(floorM,q); vec2 fu=vP.xy; vec4 d1=texture(det,vec3(fu*.9,0.)), d2=texture(det,vec3(fu.yx*2.7+.4,0.)), k1=texture(det,vec3(fu*.55,1.)), k2=texture(det,vec3(fu*3.1,1.)), p1=texture(det,vec3(fu*3.,2.));
    float worn=sat(Bm.x*1.05+(k2.y-.5)*.7+(k2.z-.6)*.4-.34), scr=max(d1.z*.8,d2.z)*sat(.35+Bm.x+.4*k1.x); worn=max(worn*smoothstep(.12,.7,worn),scr*.8);
    vec3 col=A.rgb*.74*(.82+.36*k1.x)*(.93+.14*k2.y); float rust=sat((k1.y-.62)*3.)*(1.-worn)*.25; col=mix(col,vec3(.16,.085,.045),rust*.5); vec3 st=vec3(.165,.163,.158)*(.7+.5*k2.x);
    m.metal=sat(worn*.85); m.alb=mix(col,st,sat(worn)); m.rough=mix(.5+.2*(k1.x-.5)+.16*(p1.z-.5),.36+.2*(k2.y-.5),worn); float dust=sat(Bm.y*.9+(k1.x-.45)*.5); m.alb=mix(m.alb,vec3(.12,.113,.104),dust*.26); m.rough=mix(m.rough,.8,dust*.45); m.metal*=1.-dust*.4;
    m.alb*=1.-Bm.z*.86; m.rough=mix(m.rough,.75,Bm.z); m.metal*=1.-Bm.z; // seams and screws
    m.alb=mix(m.alb,vec3(.012),K.x*.82); m.rough=mix(m.rough,.52,K.x); m.metal*=1.-K.x*.9; // rubber
    m.alb=mix(m.alb,vec3(.62,.61,.59),K.y); m.metal=max(m.metal,K.y); m.rough=mix(m.rough,.3,K.y); m.alb=mix(m.alb,vec3(.03,.027,.025),K.z*.7);
    vec2 nn=(d1.xy*2.-1.)*.16*(.3+worn)+(d2.xy*2.-1.)*.13+(p1.xy*2.-1.)*.045; m.N=normalize(vec3(nn,1.)); m.ao=1.-.5*Bm.z; }
#elif defined(SKIN)
  { // the surface of a real model: its own colour, roughness and relief; dirt, scratches and the marks of the fight are laid over it
    vec3 q=vec3(vW,vM); vec4 A=texture(skC,q), X=texture(skM,q), Y=texture(skN,q); vec2 tx=dFdx(vW), ty=dFdy(vW); vec3 Tg=Px*ty.y-Py*tx.y, Bg=-Px*ty.x+Py*tx.x; float iv=1./sqrt(max(max(dot(Tg,Tg),dot(Bg,Bg)),1e-20)); Tg*=iv; Bg*=iv; float det2=sign(tx.x*ty.y-tx.y*ty.x); Tg*=det2; Bg*=det2;
    float mask=Y.z, hit=age, bits=c2.z*.5+c2.w*.75+(cl-.5)*.7, metal=X.y; vec3 col=mix(A.rgb,paint*min(lum(A.rgb)/skL,1.7),mask*paint2.x); col*=mix(.80,.50,mask)*(.84+.32*cl); col=max(col,vec3(.013,.0132,.014)*(1.+.8*cl));
    float pk=smoothstep(.02,.25,lum(A.rgb)), s3=texture(det,vec3(uv*4.4+.21,0.)).z, chip=smoothstep(0.,.03,bits*.62+.46*hit-.86)*(1.-metal), scr=max(smoothstep(.55,.9,s3)*smoothstep(.42,.62,cl+hit*.7),smoothstep(.62,.95,s1.z)*smoothstep(.6,.78,cl+hit*.8))*(1.-metal)*.75;
    vec4 rub=texture(det,vec3(uv*vec2(.9,7.5)+.37,0.)), fw=texture(det,vec3(uv*9.3+.11,0.)); float dust=sat((c1_.y-.4)*1.5+(fw.w-.5)*.9+(md-.5)*.5), grime=dust*.24+.55*(1.-X.z)*(.4+.6*md)+.2*smoothstep(.56,.86,rub.w*.7+c2.y*.42)*(.5+.5*fw.w);
    col*=.9+.16*fw.w; col=mix(col,vec3(.04,.036,.032),sat(grime)*.55); float bk=max(chip,scr); vec3 under=mix(vec3(.16,.155,.15),bare*(.72+.4*md),chip);
    m.alb=mix(col,under,bk*mix(.45,1.,pk)); m.metal=mix(metal*.74,.9,bk); m.rough=clamp(mix(X.x*mix(.92,.72,mask)+.10*(cl-.5)+.12*rub.w-.05+.25*sat(grime)*(1.-metal),.34+.2*md,bk*.8),.12,1.); m.ao=mix(1.,X.z,.9);
    vec2 nm=(Y.xy*2.-1.)*vec2(1.,-1.); nm*=step(.012,abs(nm)); m.N=perturb(perturb(N,Tg,Bg,nm*1.1),T,B,(h1.xy*2.-1.)*(.03+.03*metal)+sn*(.04+.2*scr)); m.emit=glow; }
#else
  if(id==${MAT.paint}){
    float hit=.22*age, bits=c2.z*.5+c2.w*.75+(cl-.5)*.7, ek=exp(-e/.0032), k=ek*(.42+.62*cl)+edge*.12+bits*.62+hit-.82+(side>.5?.08:0.), chip=smoothstep(0.,.03,k), prim=smoothstep(-.05,-.015,k)*(1.-chip), s3=texture(det,vec3(uv*4.4+.21,0.)).z, scr=max(smoothstep(.5,.9,s3)*smoothstep(.34,.6,cl+hit*.8)*.8,smoothstep(.62,.95,s1.z)*smoothstep(.55,.75,cl+hit)*.7);
    vec3 pc=mix(paint,vec3(lum(paint)),.08)*(.5+.38*cl)*(.88+.2*md); vec4 rub=texture(det,vec3(uv*vec2(.9,7.5)+.37,0.)), fine=texture(det,vec3(uv*9.3+.11,0.)); float dust=sat((c1_.y-.34)*1.5+(fine.w-.5)*.9+(md-.5)*.5), grime=dust*.34+.4*sat(edge-.12)*md+.34*smoothstep(.56,.86,rub.w*.7+c2.y*.42)*(.5+.5*fine.w)+.22*sat(sm*.8-.1)*c2.y; pc*=.93+.14*fine.w; pc=mix(pc,vec3(.04,.036,.032),grime*.7); pc=mix(pc,vec3(lum(pc))*1.25+.012,smoothstep(.6,.9,rub.y*.55+rub.w*.25+cl*.3)*.3); float bareK=max(chip,scr); 
#ifdef BATCH
    if(nameB.z>0.&&vNR.z*nameB.w>.5){ vec2 q=vR.xy-nameB.xy; q=abs(nameB.w)>1.5?vec2(q.y,-q.x*sign(nameB.w)):vec2(q.x,q.y*sign(nameB.w)); q=vec2(q.x,q.y*4.)/nameB.z; if(max(abs(q.x),abs(q.y))<1.){ float ink=texture(tName,q*.5+.5).r*smoothstep(.95,.55,c2.z*.45+sm*.75+.2*c2.w); pc=mix(pc,nameInk*(.8+.3*cl),ink); } }
#endif
    m.alb=mix(mix(pc,paint2,prim*.75),bare*(.72+.4*md),bareK); m.metal=bareK*.95; m.rough=mix(.17+.12*cl+.12*rub.w+.42*grime,.34+.22*md,bareK);
    m.N=perturb(N,T,B,(h1.xy*2.-1.)*.05*(1.-bareK)+sn*(.05+.22*scr)); m.ao=1.-.25*prim;
  } else if(id==${MAT.scale}){ float w=sat(sm*.8+edge*.9+c2.w*.7-.5+.25*age); m.alb=mix(vec3(.105,.108,.115)*(.7+.6*cl),bare*.9,w); m.metal=mix(.75,1.,w); m.rough=mix(.52+.14*md,.33+.12*cl,w); m.N=perturb(N,T,B,(h1.xy*2.-1.)*.1+sn*.12); }
  else if(id==${MAT.tool}||id==${MAT.torn}){ float t=id==${MAT.torn}?1.:0.; vec4 gr=texture(det,vec3(uv*vec2(1.2,6.),0.)); m.alb=mix(vec3(.6,.59,.57),vec3(.5,.49,.47),t)*(.72+.34*md)*(.82+.25*gr.w); m.metal=1.; m.rough=mix(.36+.16*gr.w+.14*cl,.46+.2*md,t); m.alb=mix(m.alb,vec3(.06,.052,.045),sat((cl-.55)*2.)*.35*(1.-edge)); m.N=perturb(N,T,B,sn*.16+(h1.xy*2.-1.)*mix(.05,.75,t)); }
  else if(id==${MAT.titanium}){ m.alb=vec3(.43,.4,.37)*(.8+.35*cl); m.metal=1.; m.rough=.38+.14*md; m.N=perturb(N,T,B,sn*.12+(h1.xy*2.-1.)*.07); }
  else if(id==${MAT.aluminium}){ vec4 gr=texture(det,vec3(uv*vec2(1.5,7.),0.)); m.alb=vec3(.78,.785,.79)*(.74+.2*gr.w+.12*cl); m.metal=1.; m.rough=.27+.18*gr.w+.08*cl; m.N=perturb(N,T,B,sn*.09); m.alb=mix(m.alb,vec3(.05),sat((c1_.y-.6)*2.)*.4); }
  else if(id==${MAT.carbon}){ vec2 q=uv*260.; vec2 g=floor(q); float w=mod(g.x+g.y,4.)<2.?1.:0.; vec2 f=fract(q)-.5; m.alb=vec3(.02,.021,.023)*(.6+.8*w); m.metal=.0; m.rough=.24+.1*cl; m.N=perturb(N,T,B,vec2(w>.5?f.x*.25:0.,w>.5?0.:f.y*.25)+sn*.04); }
  else if(id==${MAT.rubber}){ float d=sat(cl*.7+md*.5-.35); m.alb=mix(vec3(.018),vec3(.075,.07,.064),d*.75); m.metal=0.; m.rough=.78+.14*md; m.N=perturb(N,T,B,(h1.xy*2.-1.)*.22+sn*.05); }
  else if(id==${MAT.weld}){ m.alb=mix(vec3(.3,.27,.22),vec3(.2,.2,.27),md)*(.6+.6*cl); m.metal=.95; m.rough=.34+.2*md; m.N=perturb(N,T,B,(h1.xy*2.-1.)*.3); }
  else if(id==${MAT.hazard}){ float st=step(.5,fract((vR.x+vR.z)*2.1)); vec3 c=mix(vec3(.02),vec3(.72,.42,.02),st); float k=c2.z*.5+c2.w*.6+(cl-.5)*.7+sm*.35+edge*.3-.55, ch=smoothstep(0.,.06,k); m.alb=mix(c*(.75+.35*cl),bare*.6*(.6+.6*md),ch); m.alb=mix(m.alb,vec3(.03,.028,.026),sat((c1_.y-.45)*2.)*.55); m.metal=ch*.9; m.rough=mix(.5+.15*cl,.42,ch); m.N=perturb(N,T,B,sn*.18+(h1.xy*2.-1.)*.08); }
  else if(id==${MAT.panel}){ float w=sat(sm*.8+c2.w*.5+(cl-.55)); m.alb=mix(vec3(.05,.052,.057)*(.7+.6*cl),bare*.55,w*.8); m.metal=mix(.4,.95,w); m.rough=.46+.18*md; m.N=perturb(N,T,B,sn*.2+(h1.xy*2.-1.)*.1); }
  else if(id==${MAT.lamp}){ m.alb=vec3(.02); m.metal=0.; m.rough=.5; m.N=N; m.emit=lampGlow*paint; }
  else if(id==${MAT.crowd}){ m.alb=paint*(.24+.3*fract(seed*7.31+vR.z*.0)); m.metal=0.; m.rough=.9; m.N=N; m.emit=paint2; }
  else if(id==${MAT.screen}){ m.alb=vec3(.01); m.metal=0.; m.rough=.3; m.N=N; m.emit=glow; }
  else { m.metal=0.; m.rough=.5; m.alb=vec3(.02); vec2 b=(h1.xy*2.-1.)*.05+sn*.05;
    if(id==${MAT.black}) m.alb=vec3(.022,.0225,.024)*(.8+.5*cl)+.05*sm*sm; else if(id==${MAT.white}) { m.alb=vec3(.72,.71,.67)*(.78+.28*cl); m.alb=mix(m.alb,vec3(.07,.065,.06),sat(sm*.6+(md-.6))*.6); } else if(id==${MAT.anodised}){ m.alb=vec3(.045,.047,.052)*(.8+.4*cl); m.metal=.55; m.rough=.36+.12*md; } else if(id==${MAT.copper}){ m.alb=vec3(.72,.37,.2)*(.75+.35*cl); m.metal=1.; m.rough=.32; } else if(id==${MAT.chrome}){ m.alb=vec3(.8)*(.85+.2*cl); m.metal=1.; m.rough=.09+.06*sm; } else if(id==${MAT.bolt}){ m.alb=mix(vec3(.055,.055,.06),bare*.8,sat(sm*.5+c2.w*.6+age*.2-.1)); m.metal=.95; m.rough=.36+.12*md; } else if(id==${MAT.wrap}) { m.alb=paint*(.85+.25*cl); m.rough=.3+.1*md; } else if(id==${MAT.green}){ m.alb=vec3(.03,.09,.055)*(.8+.4*cl); m.metal=.5; m.rough=.38; } else if(id==${MAT.wire}){ m.alb=vec3(.016); m.rough=.55; } else if(id==${MAT.wireHot}){ m.alb=vec3(.62,.14,.02); m.rough=.45; } else if(id==${MAT.zinc}){ m.alb=vec3(.62,.52,.3)*(.8+.3*cl); m.metal=1.; m.rough=.3+.12*md; } else if(id==${MAT.label}){ m.alb=vec3(.6,.6,.58)*(.8+.25*cl); m.rough=.45; } else if(id==${MAT.concrete}){ m.alb=vec3(.045,.045,.047)*(.6+.8*cl); m.rough=.85; }
    m.N=perturb(N,T,B,b); }
#endif
#ifndef FLOOR
  // cuts from the weapons: bright fresh metal with a raised burr
#ifdef BATCH
  { float cr=9., cv=0., cw=0., big=0., wall=0.; vec2 in3=vec2(0.); vec3 ca=vec3(0.), cd=vec3(0.), cx=vec3(0.);
    for(int i=0;i<nCut;i++){ vec4 cP=texelFetch(tCuts,ivec2(i*2,vPid),0), cD=texelFetch(tCuts,ivec2(i*2+1,vPid),0); vec3 d=vR-cP.xyz; float L=abs(cP.w), u=dot(d,cD.xyz)/L; if(abs(u)>1.3||abs(dot(d,vNR))>.022+max(0.,cD.w-.02)*.6) continue; if(cD.w>.03){ /* a piece of the plate is gone: a ragged round hole whose torn edge is as wide as that of a small one */ vec3 t2=cross(vNR,cD.xyz), e1=vec3(1.,0.,0.), e2=vec3(0.,1.,0.); if(!(an.z>=an.x&&an.z>=an.y)){ e2=vec3(0.,0.,1.); if(an.x>=an.y) e1=vec3(0.,1.,0.); } vec2 p=vec2(dot(d,cD.xyz),dot(d,t2)); vec4 e=torn(p,cD.w,cP.xyz); float q=1.+(e.x+(c2.x-.5)*.01)/(.007+.014*e.y); if(q<cr){ vec3 Vt=e1*dot(V,T)+e2*dot(V,B); vec2 go=vec2(dot(Vt,cD.xyz),dot(Vt,t2))/max(dot(V,N),.12); cr=max(q,0.); cv=1.; cw=cD.w; cd=d; ca=normalize(cD.xyz*p.x+t2*p.y+1e-5); cx=cross(vNR,ca); ca=normalize(ca+cx*(e.z-.5)*1.7); wall=smoothstep(-.0012,.0012,torn(p-go*.009,cD.w,cP.xyz).x); in3=p-go*.055; big=1.; } continue; } vec3 ac=normalize(cross(vNR,cD.xyz)); float taper=cP.w<0.?1.:sqrt(max(0.,1.-u*u*.86)), v=dot(d,ac)/max(cD.w*taper*(.7+.6*c2.y),1e-4), r=length(vec2(max(abs(u)-.8,0.)*4.,v)); if(r<cr){ cr=r; cv=v; cw=cD.w; ca=ac; cd=d; cx=cD.xyz; big=0.; } }
    float r=cr+(c2.x-.5)*mix(.4,.16,big); if(r<3.2){ float deep=smoothstep(.006,.008,cw), in_=1.-smoothstep(.75,1.,r), rim=smoothstep(.6,.9,r)*(1.-smoothstep(1.15,1.7,r)), flake=deep*(1.-smoothstep(1.3,2.7,r+(sm-.5)*2.2)), hole=deep*(1.-smoothstep(.5,.78,r));
      vec4 gr=texture(det,vec3(vec2(dot(cd,cx)*1.5,dot(cd,ca)*14.),0.)); float cutK=max(max(in_,rim*(.75+.25*deep)),flake*.7); m.alb=mix(m.alb,vec3(.6,.585,.56)*(.62+.45*gr.w),cutK); m.metal=mix(m.metal,1.,cutK); m.rough=mix(m.rough,.26+.24*gr.w,cutK); vec2 cu=an.z>=an.x&&an.z>=an.y?ca.xy:an.x>=an.y?ca.yz:ca.xz; m.N=normalize(m.N+(T*cu.x+B*cu.y)*(in_*cv*.9-rim*sign(cv)*(.5+.5*deep)-flake*sign(cv)*.35)); m.ao*=1.-in_*.25; m.alb=mix(m.alb,vec3(.006),hole); m.metal*=1.-hole; m.rough=mix(m.rough,.95,hole); m.ao*=1.-.92*hole;
      if(big>.5&&hole>0.){ /* through the hole: the thickness of the plate, and behind it the works in the dark */ vec2 w=in3*mat2(.83,.56,-.56,.83); w.x+=.012*sin(w.y*21.+in3.x*9.); float k=floor(w.x*17.), c=abs(fract(w.x*17.)-.5+(hash1(k)-.5)*.3), wide=.1+.16*hash1(k+7.), rod=1.-smoothstep(wide*.7,wide,c); vec3 works=mix(vec3(.004),mix(vec3(.022,.021,.02),vec3(.05,.02,.009),step(.62,hash1(k+3.))),rod*(1.-.8*c/wide)); m.alb=mix(m.alb,mix(works,vec3(.3,.29,.275)*(.55+.5*gr.w),wall),hole); m.metal=mix(m.metal,wall,hole); m.rough=mix(m.rough,mix(.6,.4,wall),hole); m.ao=mix(m.ao,mix(.3,.6,wall),hole); } } }
#endif
#endif
  if(dot(m.N,V)<.02) m.N=normalize(m.N+V*(.03-dot(m.N,V)));
  float vv=length(fwidth(m.N)); float a2=min(1.,m.rough*m.rough*m.rough*m.rough+min(.18,vv*vv*.35)); m.rough=sqrt(sqrt(a2)); // tiny highlights that would flicker get wider instead
  float nv=max(dot(m.N,V),1e-3), a=max(m.rough*m.rough,.0025); vec3 dif=m.alb*(1.-m.metal), f0=mix(vec3(.04),m.alb,m.metal); vec3 L0=m.emit; float spill=mix(1.,.05,smoothstep(6.3,8.6,max(length(vP.xy)*.93,max(abs(vP.x),abs(vP.y)))));
  for(int i=0;i<4;i++){ vec3 L=lampP[i]-vP; float d2=dot(L,L); L/=sqrt(d2); float nl=dot(m.N,L), g=dot(N0,L); nl=sat((nl+.08)/1.08); if(nl<=0.||g<=-.05) continue; float sh=shadow(i,vP,N0,fract(rnd+float(i)*.618))*smoothstep(-.05,.08,g); L0+=dif/PI*lampC[i]*nl*sh*spill*(60./d2);
  }
  for(int i=0;i<4;i++){ if(sparkP[i].w<=0.) continue; vec3 L=sparkP[i].xyz-vP; float d2=dot(L,L)+.02; L/=sqrt(d2); float nl=dot(m.N,L); nl=sat(nl*.8+.2*step(0.,nl)); if(nl<=0.) continue; vec3 Hh=normalize(L+V); float nh=max(dot(m.N,Hh),0.),aw=max(a,.12); L0+=(dif/PI+F_Schlick(f0,max(dot(V,Hh),0.))*min(D_GGX(nh,aw)*V_Smith(nv,nl,aw),12.))*sparkC[i]*nl*sparkP[i].w/d2; }
  vec3 I=textureLod(irr,m.N,0.).rgb*dif*m.ao; vec3 R=reflect(-V,m.N); R=mix(R,m.N,a*a*.6); vec2 eb=envBRDF(m.rough,nv); vec3 F=f0*eb.x+eb.y; vec3 S=textureLod(env,boxDir(vP,R),sqrt(m.rough)*envMips*1.02-.02).rgb*F*m.ao;
#ifdef FAR
  L0+=I+S+m.alb*.16; I=vec3(0.); S=vec3(0.); F=vec3(0.);
#endif
  vec2 u0=c0.xy/c0.w, u1=c1.xy/c1.w, ub=cb.xy/cb.w, uc=cc.xy/cc.w;
  vec2 smear=((u0-ub)+(u0-uc)*camK)*.5, move=(u0-u1)*.5; float fm=max(F.x,max(F.y,F.z)), spun=0.;
#ifdef SPIN
  spun=1.;
#endif
#ifdef LITE
  o0=vec4(min(L0,vec3(200.)),spun>.5?1.:min(fm,1.)*.49); o1=vec4(octEnc(m.N),move); o2=vec4(I,pack2(vec2(m.rough,sqrt(lum(dif))),rnd)); o3=vec4(S,packMove(smear,.5));
#else
  o0=vec4(min(L0,vec3(200.)),spun); o1=vec4(octEnc(m.N),smear); o2=vec4(I,m.rough); o3=vec4(S,fm); o4=vec4(move,lum(dif),1.);
#endif
}`;

export class Surfaces {
  constructor(lite = false) {
    this.lite = lite;
    this.defines = lite ? { LITE: 1 } : {};
    const v = (x) => ({ value: x }),
      I = () => new THREE.Matrix4();
    this.g = {
      det: v(detailMaps(lite ? 512 : 1024)),
      env: v(null),
      irr: v(null),
      envMips: v(6),
      tShadow: v(null),
      eye: v(new THREE.Vector3()),
      frame: v(0),
      camK: v(1),
      jit: v(0.5),
      age: v(0),
      VP: v(I()),
      VP0: v(I()),
      VPj: v(I()),
      lightM: v(Array.from({ length: 8 }, I)),
      shadowS: v(Array.from({ length: 8 }, () => new THREE.Vector4(1, 1, 0.1, 0))),
      lampP: v([0, 1, 2, 3].map(() => new THREE.Vector3())),
      lampC: v([0, 1, 2, 3].map(() => new THREE.Vector3())),
      lampS: v([0, 1, 2, 3].map(() => new THREE.Vector4())),
      sparkP: v([0, 1, 2, 3].map(() => new THREE.Vector4())),
      sparkC: v([0, 1, 2, 3].map(() => new THREE.Vector3())),
      boxLo: v(new THREE.Vector3(-8, -8, -0.02)),
      boxHi: v(new THREE.Vector3(8, 8, 7.3)),
      lampGlow: v(new THREE.Vector3(1, 1, 1)),
    };
  }
  batch(defines, own) {
    return new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      defines: { BATCH: 1, ...this.defines, ...defines },
      uniforms: { ...this.g, ...own },
    });
  }
  make({ paint = 0x888888, primer = 0x8a8f94, seed = Math.random() * 10, defines = {}, side = THREE.FrontSide, extra = {} } = {}) {
    const v = (x) => ({ value: x }),
      lin = (c) => {
        const k = new THREE.Color(c);
        return new THREE.Vector3(k.r, k.g, k.b);
      };
    return new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      defines: { ...this.defines, ...defines },
      side,
      uniforms: {
        ...this.g,
        prevM: v(new THREE.Matrix4()),
        blurM: v(new THREE.Matrix4()),
        paint: v(paint.isVector3 ? paint : lin(paint)),
        paint2: v(primer.isVector3 ? primer : lin(primer)),
        seed: v(seed),
        spin: v(new THREE.Vector4()),
        spinC: v(new THREE.Vector3()),
        spinA: v(new THREE.Vector3(0, 0, 1)),
        tName: v(null),
        nameBox: v(new THREE.Vector4()),
        nameInk: v(new THREE.Vector3()),
        glow: v(new THREE.Vector3()),
        ...extra,
      },
    });
  }
}
