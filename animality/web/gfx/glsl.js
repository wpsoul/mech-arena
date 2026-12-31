// Shared shader code.
export const PI = `#define PI 3.14159265359\n`;
export const COMMON = `precision highp float; precision highp int; precision highp sampler2D; precision highp samplerCube;
#define PI 3.14159265359
#define sat(x) clamp(x,0.,1.)
float sq(float x){return x*x;} float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec2 octEnc(vec3 n){ n/=abs(n.x)+abs(n.y)+abs(n.z); return n.z>=0.?n.xy:(1.-abs(n.yx))*vec2(n.x>=0.?1.:-1.,n.y>=0.?1.:-1.); }
vec3 octDec(vec2 e){ vec3 v=vec3(e,1.-abs(e.x)-abs(e.y)); if(v.z<0.) v.xy=(1.-abs(v.yx))*vec2(v.x>=0.?1.:-1.,v.y>=0.?1.:-1.); return normalize(v); }
float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float hash13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
vec2 hash22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float ign(vec2 p,float f){ p+=5.588238*mod(f,64.); return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
float vnoise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(hash13(i),hash13(i+vec3(1,0,0)),f.x),mix(hash13(i+vec3(0,1,0)),hash13(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash13(i+vec3(0,0,1)),hash13(i+vec3(1,0,1)),f.x),mix(hash13(i+vec3(0,1,1)),hash13(i+vec3(1,1,1)),f.x),f.y),f.z); }
`;
export const QUAD = `out vec2 uv; void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.); uv=p*.5+.5; gl_Position=vec4(p,0.,1.); }`;
export const VIEW = `uniform mat4 proj,iproj; uniform sampler2D tDepth;
vec3 vpos(vec2 u,float d){ vec4 p=iproj*vec4(vec3(u,d)*2.-1.,1.); return p.xyz/p.w; }
vec3 vposAt(vec2 u){ return vpos(u,textureLod(tDepth,u,0.).x); }
`;
export const GGX = `float D_GGX(float nh,float a){ float d=nh*nh*(a*a-1.)+1.; return a*a/(PI*d*d); }
float V_Smith(float nv,float nl,float a){ return .5/(nl*sqrt(nv*nv*(1.-a*a)+a*a)+nv*sqrt(nl*nl*(1.-a*a)+a*a)+1e-5); }
vec3 F_Schlick(vec3 f0,float vh){ return f0+(max(vec3(1.-0.),f0)-f0)*pow(1.-vh,5.); }
vec2 envBRDF(float r,float nv){ vec4 q=r*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04); float a=min(q.x*q.x,exp2(-9.28*nv))*q.x+q.y; return vec2(-1.04,1.04)*a+q.zw; }
`;
// What the solid surfaces leave for the later passes. A desktop card keeps five layers. A phone gets four, 32 bytes a pixel: no phone has to offer more, and Safari refuses a larger set on older ones.
export const PACK = `
float pack2(vec2 k, float r){ k=floor(clamp(k,0.,1.)*62.+r); return k.x*63.+k.y-1984.; } // two numbers in one half float: whole numbers up to 2048 are exact in it
vec2 unpack2(float a){ a=floor(a+1984.5); float x=floor(a/63.); return vec2(x,a-x*63.)/62.; }
float packMove(vec2 v, float r){ v*=min(1.,.3/max(max(abs(v.x),abs(v.y)),1e-6)); return pack2(sign(v)*sqrt(abs(v)/.3)*.5+.5,r); }
vec2 unpackMove(float a){ vec2 q=unpack2(a)*2.-1.; return q*abs(q)*.3; }
`;
export const LAYERS = `${PACK} uniform sampler2D t0,t1,t2,t3,t4;
#ifdef LITE
#define MOVE(u) textureLod(t1,u,0.).zw
#define SMEAR(u) unpackMove(textureLod(t3,u,0.).a)
#define ROUGH(u) unpack2(textureLod(t2,u,0.).a).x
#else
#define MOVE(u) textureLod(t4,u,0.).xy
#define SMEAR(u) textureLod(t1,u,0.).zw
#define ROUGH(u) textureLod(t2,u,0.).w
#endif
`;
