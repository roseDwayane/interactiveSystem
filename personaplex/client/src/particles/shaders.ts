/* GLSL for the particle head, background terrain and halo.
   Ported from Humanoid_Particle_Shader/index.html, with audio-reactive uniforms added:
   uGlow   – face core brightness (driven by the server voice RMS)
   uVoice  – smoothed server voice level 0..1
   uMic    – smoothed user microphone level 0..1
   uRip[4] – ripple rings: (start time, strength) per ring, start < 0 means unused
*/

export const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

export const RIPPLES = 4;

export const headVert = /* glsl */ `
uniform float uTime, uT, uPR, uCore, uNerve, uLineStep;
uniform float uGlow, uVoice, uMic;
uniform vec2 uRip[${RIPPLES}];
uniform vec3 uOrbC;
attribute vec3 aOrb, aCloud, aNrm;
attribute vec4 aRnd;
attribute float aKind, aArc, aLine;
varying vec3 vColor;
varying float vAlpha;
${NOISE}
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
float ss(float t){ t=clamp(t,0.0,1.0); return t*t*t*(t*(t*6.0-15.0)+10.0); }

void main(){
  /* timeline (s): 0→1.1 orb bursts into dust; 1.1→1.9 dust spins; 1.9→4.4 head assembles top-down */
  float e1 = ss((uT - aRnd.x*0.4) / 0.9);
  float delay2 = aRnd.y*0.45 + (1.10 - position.y)/2.46 * 0.9;
  float e2 = ss((uT - 1.9 - delay2) / 1.3);

  /* orb (standby) — breathes a little with the user's voice */
  vec3 o = aOrb; float rl = length(o);
  o.xz = rot(uTime*(0.9/(0.25+rl))*(0.7+0.6*aRnd.y)) * o.xz;
  o.yz = rot(0.5) * o.yz; o.xy = rot(-0.3) * o.xy;
  float isCore = 1.0 - step(0.12, rl);
  vec3 orbP = uOrbC + o*(1.0 + 0.06*sin(uTime*2.5)*isCore + 0.18*uMic);

  /* dust cloud */
  vec3 c = aCloud;
  c.xz = rot(uTime*0.35 + e1*1.2) * c.xz;
  c.xy = rot(0.3) * c.xy;
  vec3 q = c*1.6 + vec3(0.0, uTime*0.4, 0.0);
  c += vec3(snoise(q), snoise(q+vec3(31.4,7.1,0.0)), snoise(q+vec3(0.0,17.7,5.3))) * 0.12;

  /* head (hair particles drift up along the normal, then fade) */
  vec3 h = position; float life = 1.0;
  if (aKind > 1.5 && aKind < 2.5) {
    float f = fract(uTime*(0.06+0.09*aRnd.z) + aRnd.w);
    h += aNrm*(0.005 + f*0.14*(0.4+aRnd.y)) + vec3(0.0, f*0.12, 0.0);
    life = sin(3.14159*f);
  }

  vec3 p = mix(orbP, c, e1);
  float spin = sin(3.14159*e2) * (1.0-e2);
  vec3 hh = h; hh.xz = rot(spin*1.4*(0.5+aRnd.z)) * hh.xz;
  p = mix(p, hh, e2);

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  /* head shading: Fresnel rim, back side nearly invisible, orange face core, gold nerves */
  vec3 nV = normalize(normalMatrix * aNrm);
  float facing = dot(nV, normalize(-mv.xyz));
  float rim = pow(1.0 - abs(facing), 1.3) * (1.0 + 0.35*uMic);
  float front = smoothstep(-0.05, 0.25, facing);
  float fadeBottom = smoothstep(-1.36, -0.95, position.y);

  vec3 deep   = vec3(0.00, 0.42, 1.00);
  vec3 cyan   = vec3(0.35, 0.95, 1.00);
  vec3 orange = vec3(1.00, 0.40, 0.04);
  vec3 yellow = vec3(1.00, 0.85, 0.35);
  vec3 gold   = vec3(1.00, 0.70, 0.22);

  vec3 col = mix(deep, cyan, rim*rim);
  /* face core: radius and brightness follow the voice */
  float rad = 1.0 + 0.55*uVoice;
  float fx = position.x/(0.22*rad), fy = (position.y-0.42)/(0.20*rad);
  float core = exp(-(fx*fx+fy*fy)*0.9) * smoothstep(0.1, 0.5, aNrm.z) * uCore * uGlow * (0.88+0.12*sin(uTime*1.3));
  /* heart core: steady blue-white */
  float hx = position.x/0.17, hy = (position.y+0.68)/0.15;
  float heart = 0.85 * exp(-(hx*hx+hy*hy)*0.9) * smoothstep(0.1, 0.5, aNrm.z) * uCore;

  /* ripple rings spreading over the face from the core, one per voice onset */
  float dR = length(vec2(position.x, (position.y-0.42)*0.85));
  float rip = 0.0;
  for (int i = 0; i < ${RIPPLES}; i++) {
    float age = uTime - uRip[i].x;
    if (uRip[i].x < 0.0 || age < 0.0 || age > 1.4) continue;
    float r = age * 1.1;
    float band = exp(-pow((dR - r)/0.07, 2.0));
    rip += band * uRip[i].y * (1.0 - age/1.4);
  }
  rip *= smoothstep(-0.1, 0.4, aNrm.z) * front;

  col = mix(col, orange, clamp(core*1.6, 0.0, 1.0));
  col = mix(col, yellow, clamp(core*1.6-1.15, 0.0, 1.0)*0.7);
  col = mix(col, vec3(0.45, 0.80, 1.0), clamp(heart*1.6, 0.0, 1.0));
  col = mix(col, vec3(0.92, 0.98, 1.0), clamp(heart*1.6-0.95, 0.0, 1.0)*0.6);
  col = mix(col, vec3(1.0, 0.62, 0.25), clamp(rip, 0.0, 1.0)*0.85);
  core = max(core, heart);

  float headA;
  float lineOn = step(mod(aLine + 0.5, uLineStep), 0.9);
  if (aKind < 0.5)      headA = (0.24 + 0.9*rim*rim + 0.7*core + 0.9*rip) * front * fadeBottom * (0.85+0.15*aRnd.w) * lineOn;
  else if (aKind < 1.5) headA = (0.05 + 0.25*rim + 0.42*core + 0.35*rip) * front * fadeBottom;
  else if (aKind < 2.5) headA = 0.35 * life * (0.4+0.6*rim);
  else {
    float pulse = 0.45 + 0.55*pow(0.5+0.5*sin(aArc*9.0 - uTime*(3.0+4.0*uVoice) + aRnd.x*0.4), 3.0);
    col = mix(gold, vec3(1.0,0.92,0.6), pulse*0.6);
    headA = (0.3 + 0.45*pulse) * uNerve * front * (0.7 + 0.5*uVoice);
  }

  /* orb and dust colours / alpha */
  vec3 orbCol = mix(vec3(0.35, 0.80, 1.0), vec3(0.1, 0.4, 1.0), smoothstep(0.0, 0.5, rl));
  float orbA = mix(0.10*(1.0-smoothstep(0.25, 1.1, rl)), 0.010, isCore);

  float isGold = step(aRnd.z, 0.3);
  vec3 cloudCol = mix(vec3(0.2, 0.75, 1.0), vec3(1.0, 0.72, 0.3), isGold);
  float twinkle = 0.5 + 0.5*sin(uTime*7.0 + aRnd.w*40.0);
  float cloudA = step(aRnd.w, 0.14) * (0.45 + 0.55*twinkle);
  float arc = smoothstep(0.85, 1.0, aRnd.x) * (1.0-isGold);
  cloudA += arc * 0.5;

  vColor = mix(mix(orbCol, cloudCol, e1), col, e2);
  vAlpha = mix(mix(orbA, cloudA, e1), headA, e2);

  float sz = mix(mix(1.3, 1.5, isCore), 2.1, e1);
  float headSz = aKind < 0.5 ? 1.15 + 0.6*rip : (aKind < 1.5 ? 1.2 + 1.4*core : (aKind < 2.5 ? 1.7 : 1.2));
  sz = mix(sz, headSz, e2);
  gl_PointSize = sz * uPR * (3.0 / -mv.z);
}`;

export const pointFrag = /* glsl */ `
varying vec3 vColor; varying float vAlpha;
void main(){
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(vColor, smoothstep(0.5, 0.05, d) * vAlpha);
}`;

export const terrainVert = /* glsl */ `
uniform float uTime, uReveal, uPR, uTerrain, uVoice;
attribute float aGold; attribute vec2 aRnd;
varying vec3 vColor; varying float vAlpha;
void main(){
  vec3 p = position;
  p.y -= (1.0-uReveal)*1.2;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float depthFade = smoothstep(-12.0, -4.0, position.z);
  float flow = 0.35 + 0.65*pow(0.5+0.5*sin(position.x*2.2 - uTime*(1.8+2.5*uVoice) + aRnd.x*2.0), 2.0);
  float node = step(0.975, aRnd.y) * aGold;
  vec3 blue = vec3(0.02, 0.45, 1.0);
  vec3 gold = vec3(1.0, 0.72, 0.25);
  vColor = mix(blue, gold, aGold*flow);
  vColor = mix(vColor, vec3(1.0,0.95,0.7), node);
  float a = (0.5 + 0.6*smoothstep(-1.4, 0.6, position.y)) * (1.0-aGold*0.5) + aGold*flow*0.9 + node*0.9;
  vAlpha = a * depthFade * uReveal * uTerrain;
  gl_PointSize = (3.8 + 2.2*aGold*flow + 5.0*node) * uPR * (3.0 / -mv.z);
}`;

export const haloVert = /* glsl */ `
uniform float uTime, uHalo, uPR, uMic;
attribute float aRnd;
varying vec3 vColor; varying float vAlpha;
void main(){
  vec3 n = position;
  float ca = cos(uTime*0.1), sa = sin(uTime*0.1);
  n.xy = mat2(ca,-sa,sa,ca) * n.xy;
  float rr = length(n.xy);
  vec3 p = vec3(0.0, 0.40, -0.75) + n * (1.5 + 0.08*uMic);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float rim = pow(smoothstep(0.86, 1.0, rr), 1.5) * (1.0 - smoothstep(0.995, 1.0, rr));
  vColor = mix(vec3(0.0, 0.2, 0.7), vec3(0.3, 0.9, 1.0), rim);
  vAlpha = (0.012 + 0.4*rim) * uHalo * (0.8 + 0.2*aRnd) * (1.0 + 0.8*uMic);
  gl_PointSize = (1.2 + 1.2*rim) * uPR * (3.0 / -mv.z);
}`;
