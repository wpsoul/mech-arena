// The camera and everything after the solid surfaces: shadows, bounced light, reflections, smoothing over time, focus, motion blur, glow, film.
import * as THREE from 'three';
import { COMMON, GGX, LAYERS, QUAD, VIEW } from './glsl.js';
const HALF = THREE.HalfFloatType,
  V2 = THREE.Vector2,
  V3 = THREE.Vector3,
  V4 = THREE.Vector4,
  M4 = THREE.Matrix4;
const halton = (i, b) => {
  let f = 1,
    r = 0;
  while (i > 0) {
    f /= b;
    r += f * (i % b);
    i = Math.floor(i / b);
  }
  return r;
};

const AO = `${COMMON}${VIEW}${LAYERS} in vec2 uv; out vec4 o; uniform sampler2D tLit; uniform mat4 view; uniform float frame; uniform vec2 px;
void main(){ float d=textureLod(tDepth,uv,0.).x; if(d>=1.){ o=vec4(0.,0.,0.,1.); return; } vec3 P=vpos(uv,d), V=normalize(-P), N=normalize(mat3(view)*octDec(textureLod(t1,uv,0.).xy)); P+=N*.003;
  float rnd=ign(gl_FragCoord.xy,frame), rn2=hash12(gl_FragCoord.xy+frame*3.1), R=.55, scr=min(.35,R*proj[1][1]*.5/-P.z), ao=0.; vec3 gi=vec3(0.);
  for(int s=0;s<2;s++){ float ph=(float(s)+rnd)*PI*.5; vec2 dir=vec2(cos(ph),sin(ph)); vec3 D=vec3(dir,0.), oD=D-dot(D,V)*V, ax=normalize(cross(oD,V)), pn=N-ax*dot(N,ax); float ln=length(pn); float gm=sign(dot(oD,pn))*acos(clamp(dot(pn,V)/max(ln,1e-4),-1.,1.)); float vis=0.; vec2 asp=vec2(proj[0][0]/proj[1][1],1.);
    for(int k=0;k<2;k++){ float sd=k==0?-1.:1., lo=cos(gm+sd*PI*.5), h=lo;
      for(int i=0;i<7;i++){ float q=(float(i)+rn2)/7.; q=q*q+.004; vec2 u=uv+sd*dir*asp*q*scr; if(any(lessThan(u,vec2(0.)))||any(greaterThan(u,vec2(1.)))) break; vec3 S=vposAt(u)-P; float l=length(S); S/=l; float w=sat(1.-l*l/(R*R)); float hc=mix(lo,dot(S,V),w); if(hc>h){ vec3 c=min(textureLod(tLit,u,2.).rgb,vec3(6.)); gi+=c*max(dot(N,S),0.)*(hc-h)*w*ln; h=hc; } }
      float a=sd*acos(clamp(h,-1.,1.)); a=gm+clamp(a-gm,-PI*.5,PI*.5); vis+=ln*.25*(cos(gm)+2.*a*sin(gm)-cos(2.*a-gm)); }
    ao+=vis; } o=vec4(gi*.26,sat(ao*.5)); }`;

const SSR = `${COMMON}${VIEW}${GGX}${LAYERS} in vec2 uv; out vec4 o; uniform sampler2D tLast; uniform mat4 view; uniform float frame; uniform vec2 px;
vec3 vndf(vec3 Ve,float a,vec2 U){ vec3 Vh=normalize(vec3(a*Ve.xy,Ve.z)); float l=dot(Vh.xy,Vh.xy); vec3 T1=l>0.?vec3(-Vh.y,Vh.x,0.)/sqrt(l):vec3(1.,0.,0.),T2=cross(Vh,T1); float r=sqrt(U.x*.9),p=2.*PI*U.y,t1_=r*cos(p),t2_=r*sin(p),s=.5*(1.+Vh.z); t2_=(1.-s)*sqrt(1.-t1_*t1_)+s*t2_; vec3 Nh=t1_*T1+t2_*T2+sqrt(max(0.,1.-t1_*t1_-t2_*t2_))*Vh; return normalize(vec3(a*Nh.xy,max(0.,Nh.z))); }
void main(){ float d=textureLod(tDepth,uv,0.).x, ro=ROUGH(uv); o=vec4(0.); if(d>=1.||ro>.72) return; vec3 P=vpos(uv,d), V=normalize(-P), N=normalize(mat3(view)*octDec(textureLod(t1,uv,0.).xy)); vec2 U=hash22(gl_FragCoord.xy+frame*vec2(5.3,7.1));
  vec3 up=abs(N.z)<.99?vec3(0,0,1):vec3(1,0,0), T=normalize(cross(up,N)), B=cross(N,T); float a=ro*ro; vec3 H=vndf(vec3(dot(V,T),dot(V,B),dot(V,N)),a,U); H=T*H.x+B*H.y+N*H.z; vec3 R=reflect(-V,H); if(dot(R,N)<.01) return;
  float L=min(4.5,R.z>0.?(-P.z-.12)/R.z*.96:4.5); vec3 A=P+N*.006, E=A+R*L; vec4 ca=proj*vec4(A,1.), ce=proj*vec4(E,1.); vec3 a3=vec3(ca.xy/ca.w*.5+.5,1./ca.w), e3=vec3(ce.xy/ce.w*.5+.5,1./ce.w); vec3 D=e3-a3; float jt=ign(gl_FragCoord.xy,frame+11.), last=0.; bool hit=false; float s=0.;
  for(int i=0;i<30;i++){ s=(float(i)+jt+.35)/30.; s=s*s*.6+s*.4; vec3 q=a3+D*s; if(any(lessThan(q.xy,vec2(0.)))||any(greaterThan(q.xy,vec2(1.)))) return; float z=-1./q.z, sz=vposAt(q.xy).z, th=.05+.03*-z+abs(D.z)*0.; if(z<sz-.004&&z>sz-th-.12*s*L){ hit=true; break; } last=s; }
  if(!hit) return; float hi=s; for(int i=0;i<5;i++){ float m=(last+hi)*.5; vec3 q=a3+D*m; if(-1./q.z<vposAt(q.xy).z-.002) hi=m; else last=m; } vec2 h=(a3+D*hi).xy; if(textureLod(tDepth,h,0.).x>=1.) return;
  vec2 e=smoothstep(vec2(0.),vec2(.08),h)*smoothstep(vec2(0.),vec2(.08),1.-h); vec2 pu=h-MOVE(h); o=vec4(min(textureLod(tLast,pu,0.).rgb,vec3(30.)),e.x*e.y*smoothstep(.72,.5,ro)); }`;

// keeps what earlier frames learned; used for bounced light and reflections
const TEMP = `${COMMON}${LAYERS} in vec2 uv; out vec4 o; uniform sampler2D tNow,tOld,tDepth; uniform float keep; uniform vec2 px;
void main(){ vec4 c=textureLod(tNow,uv,0.), a=c, b=c*c; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ if(x==0&&y==0) continue; vec4 s=textureLod(tNow,uv+vec2(x,y)*px,0.); a+=s; b+=s*s; } a/=9.; b=sqrt(max(b/9.-a*a,0.)); vec2 u=uv-MOVE(uv); if(any(lessThan(u,vec2(0.)))||any(greaterThan(u,vec2(1.)))||keep<=0.){ o=a; return; } vec4 h=textureLod(tOld,u,0.); h=clamp(h,a-b*1.6-.002,a+b*1.6+.002); o=mix(c,h,keep); }`;
const BLUR = `${COMMON}${VIEW}${LAYERS} in vec2 uv; out vec4 o; uniform sampler2D tNow; uniform vec2 px; uniform float ref,frame,step_;
void main(){ float d0=textureLod(tDepth,uv,0.).x; if(d0>=1.){ o=textureLod(tNow,uv,0.); return; } vec3 P=vpos(uv,d0), N=octDec(textureLod(t1,uv,0.).xy); float ro=ROUGH(uv), rad=ref>.5?mix(.4,3.4,sat(ro*1.9-.15)):2.2, W=0.; vec4 s=vec4(0.); float a0=ign(gl_FragCoord.xy,frame)*6.283; 
  for(int i=0;i<9;i++){ float r=sqrt(float(i)/8.)*rad*step_, a=a0+float(i)*2.4; vec2 u=uv+vec2(cos(a),sin(a))*r*px; float d=textureLod(tDepth,u,0.).x; vec3 Q=vpos(u,d), n=octDec(textureLod(t1,u,0.).xy); float w=exp(-abs(Q.z-P.z)*28./max(1.,-P.z*.35))*pow(sat(dot(n,N)),ref>.5?24.:8.)+1e-4; vec4 c=textureLod(tNow,u,0.); if(ref>.5) w/=1.+lum(c.rgb)*.4; s+=c*w; W+=w; } o=s/W; }`;

const MIX = `${COMMON}${VIEW}${LAYERS} in vec2 uv; out vec4 o; uniform sampler2D tAO,tRef; uniform vec2 px,hpx; uniform vec3 haze; uniform float frame;
vec4 up(sampler2D t,float z){ vec2 q=uv/hpx-.5, f=fract(q), b=(floor(q)+.5)*hpx; vec4 s=vec4(0.); float W=0.; for(int i=0;i<4;i++){ vec2 k=vec2(i&1,i>>1), u=b+k*hpx; float w=(i%2==0?1.-f.x:f.x)*(i<2?1.-f.y:f.y); float zz=vposAt(u).z; w*=1./(.004+abs(zz-z)/max(1.,-z*.3)); s+=textureLod(t,u,0.)*w; W+=w; } return s/max(W,1e-5); }
void main(){ float d=textureLod(tDepth,uv,0.).x; vec4 L=textureLod(t0,uv,0.); if(L.a>.5){ vec2 v=SMEAR(uv); float l=length(v/px); if(l>.5){ v*=min(1.,20./l); vec4 s=vec4(L.rgb,1.); float j=ign(gl_FragCoord.xy,frame)-.5; for(int i=-6;i<=6;i++){ vec4 c=textureLod(t0,uv+v*(float(i)+j)/6.,0.); if(c.a>.5) s+=vec4(min(c.rgb,vec3(20.)),1.); } L.rgb=s.rgb/s.a; } }
  if(d>=1.){ o=vec4(L.rgb,1.); return; } vec3 P=vpos(uv,d); vec4 I=textureLod(t2,uv,0.), S=textureLod(t3,uv,0.);
#ifdef LITE
  vec2 rl=unpack2(I.a); I.a=rl.x; float ld=rl.y*rl.y; S.a=L.a>.5?.6:L.a/.49;
#else
  float ld=textureLod(t4,uv,0.).z;
#endif
  vec4 ao=up(tAO,P.z), rf=up(tRef,P.z); vec3 alb=I.rgb; float A=ao.a; vec3 V=normalize(-P); 
  float li=max(lum(I.rgb),1e-5); alb=min(I.rgb/li*ld,vec3(1.)); vec3 mb=max(vec3(A),((alb*2.0404-.3324)*A+(alb*-4.7951+.6417))*A*A+(alb*2.7552+.6903)*A); float so=sat(pow(A+.35,1.+2.*I.a)-.12); vec3 tint=S.rgb/max(lum(S.rgb),1e-5)*S.a; tint=min(tint,vec3(1.));
  vec3 c=L.rgb*mix(1.,A,.35)+I.rgb*mb+ao.rgb*alb+mix(S.rgb*so,rf.rgb*tint,rf.a); float dist=length(P); c=mix(c,haze,1.-exp(-max(dist-1.,0.)*.0085)); o=vec4(c,1.); }`;

// A part that spins is drawn as twelve copies, one pixel of a 4 x 3 tile for each. This pass spreads the tile: a pixel gets what stands behind the part and as much of the part as the shutter saw of it.
const VEIL = `${COMMON}${VIEW}${LAYERS} in vec2 uv; out vec4 o; uniform sampler2D tNow; uniform vec2 px; uniform float frame;
void main(){ vec4 C=textureLod(tNow,uv,0.); o=C; 
#ifdef LITE
  if(max(max(max(textureLod(t0,uv+px*vec2(3.,2.),0.).a,textureLod(t0,uv+px*vec2(-3.,2.),0.).a),max(textureLod(t0,uv+px*vec2(3.,-2.),0.).a,textureLod(t0,uv+px*vec2(-3.,-2.),0.).a)),textureLod(t0,uv,0.).a)<.5) return;
#else
  if(textureLod(t0,uv+px*vec2(1.5,1.),0.).a+textureLod(t0,uv+px*vec2(-1.5,1.),0.).a+textureLod(t0,uv+px*vec2(1.5,-1.),0.).a+textureLod(t0,uv+px*vec2(-1.5,-1.),0.).a+textureLod(t0,uv,0.).a<=0.) return;
#endif

  float x0=mod(frame,2.)<.5?-2.:-1., n=0., zs=0., W=0.; vec3 s=vec3(0.); vec3 cs[12]; float zz[12]; bool sp[12];
  for(int i=0;i<12;i++){ vec2 u=uv+vec2(x0+float(i&3),float(i/4)-1.)*px; cs[i]=min(textureLod(tNow,u,0.).rgb,vec3(60.)); zz[i]=vpos(u,textureLod(tDepth,u,0.).x).z; sp[i]=textureLod(t0,u,0.).a>.5; if(sp[i]){ float w=1./(1.+lum(cs[i])*.25); s+=cs[i]*w; W+=w; zs+=zz[i]; n+=1.; } }
  if(n<.5) return; s/=W; zs/=n; bool own=textureLod(t0,uv,0.).a>.5; float z=vpos(uv,textureLod(tDepth,uv,0.).x).z; if(!own&&z>zs+.03) return; // it stands in front of the spinning part
  vec3 b=vec3(0.); float m=0.; for(int i=0;i<12;i++) if(!sp[i]&&zz[i]<=zs+.03){ b+=cs[i]; m+=1.; } vec3 back=own?(m>0.?b/m:s):C.rgb; o=vec4(mix(back,s,n/(n+m)),1.); }`;

const TAA = `${COMMON}${LAYERS} in vec2 uv; out vec4 o; uniform sampler2D tNow,tOld,tDepth; uniform vec2 px,opx,jitter; uniform float reset,still;
vec3 toY(vec3 c){ c=c/(1.+lum(c)); return vec3(dot(c,vec3(.25,.5,.25)),dot(c,vec3(.5,0.,-.5)),dot(c,vec3(-.25,.5,-.25))); } vec3 fromY(vec3 y){ vec3 c=vec3(y.x+y.y-y.z,y.x+y.z,y.x-y.y-y.z); c=max(c,vec3(0.)); return c/max(1.-lum(c),1e-3); }
vec3 cat(sampler2D t,vec2 u,vec2 p){ vec2 q=u/p, c=floor(q-.5)+.5, f=q-c, w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f), w12=w1+w2, o2=w2/w12; vec2 a=(c-1.)*p,b=(c+2.)*p,m=(c+o2)*p; vec4 r=vec4(0.); 
  r+=vec4(textureLod(t,vec2(m.x,a.y),0.).rgb,1.)*w12.x*w0.y; r+=vec4(textureLod(t,vec2(a.x,m.y),0.).rgb,1.)*w0.x*w12.y; r+=vec4(textureLod(t,m,0.).rgb,1.)*w12.x*w12.y; r+=vec4(textureLod(t,vec2(b.x,m.y),0.).rgb,1.)*w3.x*w12.y; r+=vec4(textureLod(t,vec2(m.x,b.y),0.).rgb,1.)*w12.x*w3.y; return max(r.rgb/r.a,vec3(0.)); }
void main(){ vec2 u=uv; vec2 q=u/px-.5-jitter; vec2 b=floor(q+.5); vec3 s=vec3(0.),m1=vec3(0.),m2=vec3(0.),mn=vec3(9.),mx=vec3(-9.); float W=0.,near=2.; vec2 nu=u; float best=0.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 t=b+vec2(x,y), k=(t+.5)*px; vec3 c=toY(textureLod(tNow,k,0.).rgb); vec2 e=t-q; float w=exp(-2.4*dot(e,e)); s+=c*w; W+=w; best=max(best,w); m1+=c; m2+=c*c; mn=min(mn,c); mx=max(mx,c); float d=textureLod(tDepth,k,0.).x; if(d<near){ near=d; nu=k; } }
  s/=W; m1/=9.; m2=sqrt(max(m2/9.-m1*m1,0.)); vec2 v=MOVE(nu), h=uv-v; if(reset>.5||any(lessThan(h,vec2(0.)))||any(greaterThan(h,vec2(1.)))){ o=vec4(fromY(s),0.); return; }
  vec3 old=toY(cat(tOld,h,opx)); float mv=length(v/opx), g=mix(1.6,1.05,sat(mv*.08)); vec3 lo=max(mn,m1-m2*g), hi=min(mx,m1+m2*g); if(still>.5){ lo=mn-m2*.6; hi=mx+m2*.6; } vec3 mid=(lo+hi)*.5, ex=(hi-lo)*.5+1e-4, dl=old-mid, ud=abs(dl/ex); float mu=max(ud.x,max(ud.y,ud.z)); if(mu>1.) old=mid+dl/mu; float al=mix(.055,.14,sat(mv*.03))*(.25+.75*best); if(still>.5) al=.035*(.3+.7*best); o=vec4(fromY(mix(old,s,al)),1.); }`;

const DOF = `${COMMON}${VIEW} in vec2 uv; out vec4 o; uniform sampler2D tNow; uniform vec2 px; uniform float focus,blur,frame; float coc(vec2 u){ float z=-vposAt(u).z; return clamp((z-focus)/z*blur,-blur*.6,blur); }
void main(){ float c0=coc(uv); vec4 s=vec4(textureLod(tNow,uv,0.).rgb,1.); if(blur<.3){ o=vec4(s.rgb,1.); return; } float R=max(abs(c0),1.), a0=ign(gl_FragCoord.xy,frame)*6.283, mx=blur; 
  for(int i=1;i<34;i++){ float r=sqrt(float(i)/34.)*mx, a=a0+float(i)*2.39996; vec2 u=uv+vec2(cos(a),sin(a))*r*px; float c=coc(u); float w=smoothstep(r-1.2,r+.6,max(c>c0+.5?min(abs(c),abs(c0)):abs(c),0.)); vec3 k=min(textureLod(tNow,u,0.).rgb,vec3(60.)); w/=max(1.,c*c*.05); s+=vec4(k,1.)*w; } o=vec4(s.rgb/s.a,1.); }`;

const TILE = `${COMMON}${LAYERS} in vec2 uv; out vec4 o; uniform vec2 cell; void main(){ vec2 b=vec2(0.); float l=0.; for(int y=0;y<8;y++) for(int x=0;x<8;x++){ vec2 v=SMEAR(uv+(vec2(x,y)/7.-.5)*cell); float q=dot(v,v); if(q>l){ l=q; b=v; } } o=vec4(b,0.,1.); }`;
const NEIGH = `${COMMON} in vec2 uv; out vec4 o; uniform sampler2D tNow; uniform vec2 cell; void main(){ vec2 b=vec2(0.); float l=0.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 v=textureLod(tNow,uv+vec2(x,y)*cell,0.).xy; float q=dot(v,v); if(q>l){ l=q; b=v; } } o=vec4(b,0.,1.); }`;
const MOTION = `${COMMON}${VIEW}${LAYERS} in vec2 uv; out vec4 o; uniform sampler2D tNow,tTile; uniform vec2 px; uniform float frame,amount;
void main(){ vec3 c=textureLod(tNow,uv,0.).rgb; float j=ign(gl_FragCoord.xy,frame); vec2 vm=textureLod(tTile,uv+(vec2(j,fract(j*7.3))-.5)*px*18.,0.).xy*amount; float lm=length(vm/px); if(lm<.7){ o=vec4(c,1.); return; } vm*=min(1.,72./lm); lm=min(lm,72.); vec2 v0=SMEAR(uv)*amount; float l0=max(length(v0/px),.5), z0=-vposAt(uv).z; const int K=15; vec4 s=vec4(c,1.)*(float(K)/(l0*1.4+1.)*.35+.3);
  for(int i=0;i<K;i++){ float t=(float(i)+j)/float(K)-.5; vec2 u=uv+vm*t; float ds=abs(t)*lm, z=-vposAt(u).z, l=length(SMEAR(u)*amount/px); float f=sat(1.-(z-z0)*9.), b=sat(1.-(z0-z)*9.); float w=f*sat(1.-ds/max(l*.5,.5))+b*sat(1.-ds/max(l0*.5,.5))+2.*smoothstep(1.05,.95,ds/max(l*.5,.5))*smoothstep(1.05,.95,ds/max(l0*.5,.5)); s+=vec4(min(textureLod(tNow,u,0.).rgb,vec3(80.)),1.)*w; } o=vec4(s.rgb/s.a,1.); }`;

const DOWN = `${COMMON} in vec2 uv; out vec4 o; uniform sampler2D tNow; uniform vec2 px; uniform float first; vec3 f(vec2 k){ vec3 c=textureLod(tNow,uv+k*px,0.).rgb; if(first>.5) c=min(c,vec3(60.))/(1.+lum(c)*.03); return c; }
void main(){ vec3 a=f(vec2(-2,2)),b=f(vec2(0,2)),c=f(vec2(2,2)),d=f(vec2(-2,0)),e=f(vec2(0)),g=f(vec2(2,0)),h=f(vec2(-2,-2)),i=f(vec2(0,-2)),j=f(vec2(2,-2)),k=f(vec2(-1,1)),l=f(vec2(1,1)),m=f(vec2(-1,-1)),n=f(vec2(1,-1)); o=vec4(e*.125+(a+c+h+j)*.03125+(b+d+g+i)*.0625+(k+l+m+n)*.125,1.); }`;
const UP = `${COMMON} in vec2 uv; out vec4 o; uniform sampler2D tNow; uniform vec2 px; void main(){ vec3 s=vec3(0.); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) s+=textureLod(tNow,uv+vec2(x,y)*px,0.).rgb*float((2-abs(x))*(2-abs(y))); o=vec4(s/16.,1.); }`;

const FILM = `${COMMON} in vec2 uv; out vec4 o; uniform sampler2D tNow,tGlow; uniform vec2 px; uniform float expo,frame,glow,grain;
vec3 agx(vec3 c){ const mat3 A=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104); c=A*c; c=clamp(log2(max(c,1e-10)),-12.47393,4.026069); c=(c+12.47393)/16.5; vec3 x2=c*c,x4=x2*x2; c=15.5*x4*x2-40.14*x4*c+31.96*x4-6.868*x2*c+.4298*x2+.1191*c-.00232;
  float l=dot(c,vec3(.2126,.7152,.0722)); c=pow(max(c,0.),vec3(1.55)); l=dot(c,vec3(.2126,.7152,.0722)); c=l+(c-l)*1.24; const mat3 I=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); return max(I*c,0.); }
void main(){ vec2 q=uv-.5; float r2=dot(q,q); vec2 ca=q*r2*.0025; vec3 c=vec3(textureLod(tNow,uv+ca,0.).r,textureLod(tNow,uv,0.).g,textureLod(tNow,uv-ca,0.).b); vec3 n=vec3(0.); for(int i=0;i<4;i++){ vec2 k=vec2(i<2?(i==0?1.:-1.):0.,i<2?0.:(i==2?1.:-1.))*px; vec3 t=textureLod(tNow,uv+k,0.).rgb; n+=t/(1.+t); } vec3 cc=c/(1.+c); cc=clamp(cc+(cc*4.-n)*.2,0.,.995); c=cc/(1.-cc);
  c+=(textureLod(tGlow,uv,0.).rgb)*glow; c*=expo*(1.-r2*.62); c=agx(c); c=mix(c,smoothstep(0.,1.,c),.32); float l=lum(c); vec3 g=vec3(hash12(gl_FragCoord.xy+frame*17.3),hash12(gl_FragCoord.xy+frame*17.3+91.),hash12(gl_FragCoord.xy+frame*17.3+47.))-.5; g=mix(vec3(g.x),g,.35); c+=g*grain*(1.-l*.7)*(.35+sqrt(l)); o=vec4(c+(hash12(gl_FragCoord.xy)-.5)/255.,1.); }`;
const COPY = `${COMMON} in vec2 uv; out vec4 o; uniform sampler2D tNow; void main(){ o=textureLod(tNow,uv,0.); }`;

// --- light from the hall, made once from the real arena -----------------------------------------------------------------------
const FACE = `vec3 face(int f,vec2 q){ q=q*2.-1.; if(f==0) return vec3(1.,-q.y,-q.x); if(f==1) return vec3(-1.,-q.y,q.x); if(f==2) return vec3(q.x,1.,q.y); if(f==3) return vec3(q.x,-1.,-q.y); if(f==4) return vec3(q.x,-q.y,1.); return vec3(-q.x,-q.y,-1.); }`;
const PRE = `${COMMON}${FACE} in vec2 uv; out vec4 o; uniform samplerCube src; uniform int f; uniform float rough,size,mode; float vdc(uint b){ b=(b<<16u)|(b>>16u); b=((b&0x55555555u)<<1u)|((b&0xAAAAAAAAu)>>1u); b=((b&0x33333333u)<<2u)|((b&0xCCCCCCCCu)>>2u); b=((b&0x0F0F0F0Fu)<<4u)|((b&0xF0F0F0F0u)>>4u); b=((b&0x00FF00FFu)<<8u)|((b&0xFF00FF00u)>>8u); return float(b)*2.3283064365386963e-10; }
void main(){ vec3 N=normalize(face(f,uv)), up=abs(N.z)<.99?vec3(0,0,1):vec3(1,0,0), T=normalize(cross(up,N)), B=cross(N,T); vec3 s=vec3(0.); float W=0.; const uint K=160u; for(uint i=0u;i<K;i++){ vec2 u=vec2((float(i)+.5)/float(K),vdc(i)); float ph=6.28318*u.x; 
  if(mode>.5){ float r=sqrt(u.y), z=sqrt(1.-u.y); vec3 L=T*cos(ph)*r+B*sin(ph)*r+N*z; s+=min(textureLod(src,L,4.5).rgb,vec3(30.)); W+=1.; }
  else { float a=rough*rough, ct=sqrt((1.-u.y)/(1.+(a*a-1.)*u.y)), st=sqrt(max(0.,1.-ct*ct)); vec3 H=T*cos(ph)*st+B*sin(ph)*st+N*ct, L=2.*dot(N,H)*H-N; float nl=dot(N,L); if(nl>0.){ float D=a*a/(PI*sq(ct*ct*(a*a-1.)+1.)), pdf=D/4.+1e-4, sa=1./(float(K)*pdf), sp=4.*PI/(6.*size*size); s+=min(textureLod(src,L,max(0.,.5*log2(sa/sp)+.7)).rgb,vec3(400.))*nl; W+=nl; } } } o=vec4(s/W,1.); }`;

// The same passes with fewer samples, for phones: what is lost is made up over the next few pictures.
const LIGHT = {
  ao: [
    ['s<2', 's<1'],
    ['(float(s)+rnd)*PI*.5', 'rnd*PI'],
    ['i<7', 'i<6'],
    ['+rn2)/7.', '+rn2)/6.'],
    ['gi*.26,sat(ao*.5)', 'gi*.6,sat(ao)'],
  ],
  ssr: [
    ['i<30', 'i<16'],
    ['+.35)/30.', '+.35)/16.'],
    ['i<5', 'i<4'],
  ],
  dof: [
    ['i<34', 'i<16'],
    ['/34.', '/16.'],
  ],
  motion: [['K=15', 'K=9']],
  blur: [
    ['i<9', 'i<6'],
    ['float(i)/8.', 'float(i)/5.'],
  ],
  veil: [
    ['float x0=mod(frame,2.)<.5?-2.:-1.', 'float x0=-1.,y0=mod(frame,2.)<.5?-1.:0.'],
    ['cs[12]', 'cs[6]'],
    ['zz[12]', 'zz[6]'],
    ['sp[12]', 'sp[6]'],
    ['i<12', 'i<6'],
    ['i<12', 'i<6'],
    ['vec2(x0+float(i&3),float(i/4)-1.)*px', 'vec2(x0+float(i%3),y0+float(i/3))*2.*px'],
  ],
  pre: [
    ['K=160u', 'K=48u'],
    [',4.5)', ',3.5)'],
  ],
};
export class Pipeline {
  constructor(renderer, surf) {
    this.r = renderer;
    this.surf = surf;
    const lite = (this.lite = surf.lite);
    this.g = surf.g;
    const v = (x) => ({ value: x });
    this.frame = 0;
    this.scale = 0.72;
    this.qs = new THREE.Scene();
    this.qc = new THREE.Camera();
    this.tri = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)));
    this.tri.frustumCulled = false;
    this.qs.add(this.tri);
    this.u = {
      proj: v(new M4()),
      iproj: v(new M4()),
      view: v(new M4()),
      tDepth: v(null),
      t0: v(null),
      t1: v(null),
      t2: v(null),
      t3: v(null),
      t4: v(null),
      frame: this.g.frame,
      px: v(new V2()),
      hpx: v(new V2()),
      opx: v(new V2()),
      jitter: v(new V2()),
      haze: v(new V3(0.012, 0.0125, 0.0135)),
    };
    const pass = (fs, extra = {}) => {
      const m = new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: QUAD,
        fragmentShader: fs,
        depthTest: false,
        depthWrite: false,
        defines: lite ? { LITE: 1 } : {},
        uniforms: { ...this.u, tNow: v(null), tOld: v(null), ...extra },
      });
      return m;
    };
    this.p = {
      ao: pass(AO, { tLit: v(null) }),
      ssr: pass(SSR, { tLast: v(null) }),
      temp: pass(TEMP, { keep: v(0.9) }),
      blur: pass(BLUR, { ref: v(0), step_: v(1) }),
      veil: pass(VEIL),
      mix: pass(MIX, { tAO: v(null), tRef: v(null) }),
      taa: pass(TAA, { reset: v(1), still: v(0) }),
      dof: pass(DOF, { focus: v(5), blur: v(8) }),
      tile: pass(TILE, { cell: v(new V2()) }),
      neigh: pass(NEIGH, { cell: v(new V2()) }),
      motion: pass(MOTION, { tTile: v(null), amount: v(1) }),
      down: pass(DOWN, { first: v(0) }),
      up: pass(UP),
      film: pass(FILM, { tGlow: v(null), expo: v(1), glow: v(0.028), grain: v(0.035) }),
      copy: pass(COPY),
      pre: pass(PRE, { src: v(null), f: v(0), rough: v(0), size: v(256), mode: v(0) }),
    };
    if (lite)
      for (const k in LIGHT)
        for (const [a, b] of LIGHT[k]) {
          const m = this.p[k];
          if (!m.fragmentShader.includes(a)) throw new Error(`light pass ${k}: ${a}`);
          m.fragmentShader = m.fragmentShader.replace(a, b);
        }
    this.p.up.blending = THREE.CustomBlending;
    this.p.up.blendSrc = THREE.OneFactor;
    this.p.up.blendDst = THREE.OneFactor;
    this.p.up.transparent = true;
    // shadows: four lamp banks side by side in one map
    const S = (this.sN = lite ? 704 : 1408),
      dt = new THREE.DepthTexture(S * 4, S * 2, THREE.UnsignedIntType);
    dt.minFilter = dt.magFilter = THREE.NearestFilter;
    this.shadow = new THREE.WebGLRenderTarget(S * 4, S * 2, { depthTexture: dt, depthBuffer: true, format: THREE.RedFormat });
    this.g.tShadow.value = dt;
    this.lampCam = [0, 1, 2, 3].map(() => {
      const c = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      c.up.set(0, 1, 0);
      return c;
    });
    this.cast = [];
    this.vp0 = new M4();
    this.old = { cam: new M4() };
    this.fresh = 0;
    this.pq = new M4();
  }
  rt(w, h, o = {}) {
    return new THREE.WebGLRenderTarget(w, h, {
      type: HALF,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      generateMipmaps: false,
      ...o,
    });
  }
  size(w, h) {
    w = Math.max(16, Math.round(w));
    h = Math.max(16, Math.round(h));
    if (this.w === w && this.h === h && this.sc === this.scale) return;
    this.w = w;
    this.h = h;
    this.sc = this.scale;
    for (const t of this.all ?? []) t.dispose();
    const iw = Math.max(16, Math.round(w * this.scale)),
      ih = Math.max(16, Math.round(h * this.scale)),
      hw = iw >> 1,
      hh = ih >> 1;
    this.iw = iw;
    this.ih = ih;
    const d = new THREE.DepthTexture(iw, ih, THREE.FloatType);
    d.minFilter = d.magFilter = THREE.NearestFilter;
    this.G = new THREE.WebGLRenderTarget(iw, ih, {
      count: this.lite ? 4 : 5,
      type: HALF,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthTexture: d,
      depthBuffer: true,
    });
    for (const i of this.lite ? [0, 1, 2, 3] : [1, 2, 3, 4])
      this.G.textures[i].minFilter = this.G.textures[i].magFilter = THREE.NearestFilter;
    const T = (a, b, o) => this.rt(a, b, o);
    this.ao = [T(hw, hh), T(hw, hh), T(hw, hh)];
    this.rf = [T(hw, hh), T(hw, hh), T(hw, hh)];
    this.lit = [
      T(iw, ih, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }),
      T(iw, ih, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }),
    ];
    this.hist = [T(w, h), T(w, h)];
    this.a = T(w, h);
    this.b = T(w, h);
    const tw = Math.ceil(w / 40),
      th = Math.ceil(h / 40);
    this.t1 = T(tw, th, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.t2 = T(tw, th, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.bl = [];
    const g0 = this.lite ? 2 : 1;
    for (let i = 0, a = w >> g0, b = h >> g0; i < (this.lite ? 5 : 6); i++, a = Math.max(2, a >> 1), b = Math.max(2, b >> 1))
      this.bl.push(T(a, b));
    this.all = [this.G, ...this.ao, ...this.rf, ...this.lit, ...this.hist, this.a, this.b, this.t1, this.t2, ...this.bl];
    this.fresh = 0;
    this.u.px.value.set(1 / iw, 1 / ih);
    this.u.hpx.value.set(1 / hw, 1 / hh);
    this.u.opx.value.set(1 / w, 1 / h);
  }
  draw(m, target, set, face = 0, mip = 0) {
    for (const k in set) {
      const u = m.uniforms[k];
      if (u.value?.isVector2 && Array.isArray(set[k])) u.value.set(...set[k]);
      else u.value = set[k];
    }
    m.uniformsNeedUpdate = true;
    this.tri.material = m;
    this.r.setRenderTarget(target, face, mip);
    this.r.render(this.qs, this.qc);
  }
  // --- the hall as a source of light
  bake(scene, lamps, at, list) {
    list.forEach((l, i) => {
      this.g.lampP.value[i].copy(l.at);
      this.g.lampC.value[i].copy(l.color);
      this.g.lampS.value[i].set(1, 1, 0.1, 0);
    });
    for (const m of this.g.lightM.value) m.makeTranslation(9, 9, 9);
    const r = this.r,
      N = this.lite ? 128 : 256,
      src = new THREE.WebGLCubeRenderTarget(N, { type: HALF, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }),
      cc = new THREE.CubeCamera(0.05, 80, src);
    cc.position.copy(at);
    scene.add(cc);
    const mips = 6,
      env = new THREE.WebGLCubeRenderTarget(N, {
        type: HALF,
        depthBuffer: false,
        generateMipmaps: false,
        minFilter: THREE.LinearMipmapLinearFilter,
      });
    env.texture.mipmaps = Array.from({ length: mips + 1 }, () => ({}));
    const irr = new THREE.WebGLCubeRenderTarget(16, { type: HALF, depthBuffer: false });
    const P = this.p.pre;
    const black = new THREE.WebGLCubeRenderTarget(1, { type: HALF, depthBuffer: false });
    if (!this.g.env.value) {
      this.g.env.value = black.texture;
      this.g.irr.value = black.texture;
    }
    for (let pass = 0; pass < 2; pass++) {
      this.probe(cc, scene);
      for (let m = 0; m <= mips; m++)
        for (let f = 0; f < 6; f++) {
          env.viewport.set(0, 0, N >> m, N >> m);
          this.draw(P, env, { src: src.texture, f, rough: Math.max(0.03, (m / mips) ** 2), size: N, mode: 0, px: this.u.px.value }, f, m);
        }
      lamps(false);
      this.probe(cc, scene);
      for (let f = 0; f < 6; f++) this.draw(P, irr, { src: src.texture, f, mode: 1 }, f, 0);
      lamps(true);
      this.g.env.value = env.texture;
      this.g.irr.value = irr.texture;
      this.g.envMips.value = mips;
    }
    scene.remove(cc);
    r.setRenderTarget(null);
    src.dispose();
  }
  probe(cc, scene) {
    // each face gets the shader's own camera matrices
    const r = this.r;
    cc.coordinateSystem = r.coordinateSystem;
    if (!cc.ready) {
      cc.updateCoordinateSystem();
      cc.ready = true;
    }
    cc.updateMatrixWorld(true);
    const mip = cc.renderTarget.texture.generateMipmaps;
    cc.renderTarget.texture.generateMipmaps = false;
    cc.children.forEach((c, i) => {
      if (i === 5) cc.renderTarget.texture.generateMipmaps = mip;
      c.updateMatrixWorld(true);
      c.matrixWorldInverse.copy(c.matrixWorld).invert();
      const vp = new M4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
      for (const k of ['VP', 'VP0', 'VPj']) this.g[k].value.copy(vp);
      this.g.eye.value.setFromMatrixPosition(c.matrixWorld);
      r.setRenderTarget(cc.renderTarget, i);
      r.setClearColor(0x000000, 1);
      r.clear();
      r.render(scene, c);
    });
  }
  shadows(casters, lamps, boxes) {
    // boxes: a sphere round each machine; its layer says whose parts to draw
    const r = this.r,
      S = this.sN,
      bias = new M4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    r.setRenderTarget(this.shadow);
    const half = this.lite && this.fresh > 0;
    if (!half) r.clear();
    const ac = r.autoClear;
    r.autoClear = false;
    this.shadow.scissorTest = true;
    for (let k = 0; k < 2; k++)
      lamps.forEach((l, i) => {
        const M = this.g.lightM.value[k * 4 + i],
          b = boxes[k],
          had = this.cast[k * 4 + i];
        if (half && b && had && (i + this.frame) % 2) {
          M.copy(had.M).multiply(new M4().makeTranslation(had.c.x - b.center.x, had.c.y - b.center.y, had.c.z - b.center.z));
          return;
        }
        /* on a phone two of the four lamps are drawn anew in each picture, the other two shadows travel along with the robot */ if (!b) {
          M.makeTranslation(9, 9, 9);
          this.cast[k * 4 + i] = null;
          return;
        }
        const c = b.center,
          R = b.radius,
          cam = this.lampCam[i],
          d = l.at.clone().sub(c),
          L = d.length();
        cam.position.copy(c).addScaledVector(d, (R + 0.3) / L);
        cam.lookAt(c);
        cam.left = cam.bottom = -R;
        cam.right = cam.top = R;
        cam.near = 0;
        cam.far = 2 * R + 0.8;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld(true);
        const x = ((i & 1) + k * 2) * S,
          y = (i >> 1) * S;
        this.shadow.viewport.set(x, y, S, S);
        this.shadow.scissor.set(x, y, S, S);
        r.setRenderTarget(this.shadow);
        if (half) r.clear();
        for (const c of casters) if (c.mask & b.mask) r.render(c.mesh, cam);
        M.multiplyMatrices(bias, new M4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
        if (this.lite) this.cast[k * 4 + i] = { M: M.clone(), c: c.clone() };
        this.g.shadowS.value[k * 4 + i].set(2 * R, 2 * R + 0.8, l.size / L, 0);
      });
    lamps.forEach((l, i) => {
      this.g.lampP.value[i].copy(l.at);
      this.g.lampC.value[i].copy(l.color);
    });
    r.autoClear = ac;
    this.shadow.viewport.set(0, 0, S * 4, S * 2);
    this.shadow.scissorTest = false;
  }
  render(scene, fx, cam, o) {
    // o: { lamps, box, focus, blur, shutter, dt, still, cut, expo, overlay }
    const r = this.r,
      u = this.u,
      g = this.g,
      F = ++this.frame;
    g.frame.value = F % 1024;
    cam.updateMatrixWorld(true);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    if (o.cut) this.fresh = 0;
    this.shadows(o.casters, o.lamps, o.boxes);
    const n = (F % 16) + 1,
      jx = halton(n, 2) - 0.5,
      jy = halton(n, 3) - 0.5,
      vp = new M4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
      pj = cam.projectionMatrix.clone();
    pj.elements[8] += (2 * jx) / this.iw;
    pj.elements[9] += (2 * jy) / this.ih;
    g.VP.value.copy(vp);
    g.VP0.value.copy(this.fresh ? this.vp0 : vp);
    g.VPj.value.multiplyMatrices(pj, cam.matrixWorldInverse);
    g.eye.value.setFromMatrixPosition(cam.matrixWorld);
    g.camK.value = Math.min(1.2, o.shutter / Math.max(o.dt, 1e-3)) * (o.cut ? 0 : 1);
    g.jit.value = halton((F % 32) + 1, 2);
    r.setRenderTarget(this.G);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(scene, cam);
    const [t0, t1, t2, t3, t4] = this.G.textures;
    u.t0.value = t0;
    u.t1.value = t1;
    u.t2.value = t2;
    u.t3.value = t3;
    u.t4.value = t4 ?? null;
    u.tDepth.value = this.G.depthTexture;
    u.proj.value.copy(pj);
    u.iproj.value.copy(pj).invert();
    u.view.value.copy(cam.matrixWorldInverse);
    u.jitter.value.set(jx, jy);
    const P = this.p,
      hw = 1 / this.ao[0].width,
      hh = 1 / this.ao[0].height,
      half = new V2(hw, hh),
      full = u.px.value,
      out = u.opx.value,
      with_ = (m, px) => {
        m.uniforms.px = { value: px };
        return m;
      },
      last = this.lit[F & 1],
      now = this.lit[1 - (F & 1)],
      keep = this.fresh > 1;
    this.draw(with_(P.ao, half), this.ao[0], { tLit: t0 });
    this.draw(with_(P.temp, half), this.ao[2], { tNow: this.ao[0].texture, tOld: this.ao[1].texture, keep: keep ? 0.9 : 0 });
    this.draw(with_(P.blur, half), this.ao[0], { tNow: this.ao[2].texture, ref: 0, step_: 1.6 });
    [this.ao[1], this.ao[2]] = [this.ao[2], this.ao[1]];
    this.draw(with_(P.ssr, half), this.rf[0], { tLast: keep ? last.texture : t0 });
    this.draw(with_(P.temp, half), this.rf[2], { tNow: this.rf[0].texture, tOld: this.rf[1].texture, keep: keep ? 0.88 : 0 });
    this.draw(with_(P.blur, half), this.rf[0], { tNow: this.rf[2].texture, ref: 1, step_: 1.5 });
    [this.rf[1], this.rf[2]] = [this.rf[2], this.rf[1]];
    const spins = o.spins;
    last.texture.generateMipmaps = false;
    this.draw(P.mix, spins ? last : now, { tAO: this.ao[0].texture, tRef: this.rf[0].texture });
    if (spins) this.draw(P.veil, now, { tNow: last.texture });
    last.texture.generateMipmaps = true;
    if (o.glass) {
      r.autoClear = false;
      r.setRenderTarget(now);
      r.render(o.glass, cam);
      r.autoClear = true;
    }
    const H0 = this.hist[F & 1],
      H1 = this.hist[1 - (F & 1)];
    this.draw(P.taa, H1, { tNow: now.texture, tOld: H0.texture, reset: this.fresh ? 0 : 1, still: o.still ? 1 : 0 });
    this.draw(with_(P.dof, out), this.b, { tNow: H1.texture, focus: o.focus, blur: (o.blur * this.h) / 1080 });
    this.draw(P.tile, this.t1, { cell: [1 / this.t1.width, 1 / this.t1.height] });
    this.draw(P.neigh, this.t2, { tNow: this.t1.texture, cell: [1 / this.t1.width, 1 / this.t1.height] });
    this.draw(with_(P.motion, out), this.a, { tNow: this.b.texture, tTile: this.t2.texture, amount: 1 });
    r.autoClear = false;
    r.setRenderTarget(this.a);
    for (const s of fx) r.render(s, cam);
    r.autoClear = true; // sparks draw their own streaks
    let src = this.a;
    this.bl.forEach((t, i) => {
      const wide = this.lite && !i ? 2 : 1;
      this.draw(with_(P.down, new V2(wide / src.width, wide / src.height)), t, { tNow: src.texture, first: i ? 0 : 1 });
      src = t;
    });
    r.autoClear = false;
    for (let i = this.bl.length - 1; i > 0; i--)
      this.draw(with_(P.up, new V2(1 / this.bl[i].width, 1 / this.bl[i].height)), this.bl[i - 1], { tNow: this.bl[i].texture });
    r.autoClear = true;
    this.draw(with_(P.film, out), o.target ?? null, { tNow: this.a.texture, tGlow: this.bl[0].texture, expo: o.expo ?? 1 });
    this.vp0.copy(vp);
    this.fresh++;
  }
}
