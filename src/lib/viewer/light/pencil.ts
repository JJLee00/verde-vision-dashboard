// The yard drawn in coloured pencil on tracing paper. It's the lit yard's
// own shapes, sun and shadows (layer.ts), coloured in strokes instead of
// light, with the ruled lines of the drawing run a little past each corner.
//
// Everything drawn is fixed to what it's drawn on, so it turns with the
// yard instead of sliding over it. Strokes are where a surface meets a
// stack of sheets in space; how far apart the sheets are follows the size of
// a pixel there, in doublings that fade from one to the next, so strokes
// stay a pencil's width apart however near or far they are.

import { SIZES, standing, wallsOf } from "@/lib/house/look";
import { roofEdges, wallTop, type Building } from "./house";
import { add, mul, type V3 } from "./mesh";
import { PAPER, rgb } from "./pencil-plant";
import { buildingAt, COPING_AT, stepsOf, wayOf } from "./rise";
import { ENVIRONMENT, HEAD, HUSH, ILLUSTRATION, MASK, SHADOW } from "./shaders";
import type { XZ } from "./shape";
import type { LitYard } from "./yard";

/* ── The ruled lines ─────────────────────────────────────────────── */

/** Ten numbers a line: its two ends, how far it runs past them, how wide it
 *  is in pixels, when it's drawn as the yard builds itself, and how dark. */
export const LINE_SIZE = 10;

/** Corners sharper than this end a line; gentler ones are a curve's. */
const CORNER = Math.cos((28 * Math.PI) / 180);

/** A shape without the corners nobody would draw: none further off its line
 *  than this, in metres. */
const NEAR = 0.02;
function plain(ring: XZ[]): XZ[] {
  if (ring.length < 5) return ring;
  const run = (a: number, b: number): XZ[] => {
    const [p, q] = [ring[a], ring[b % ring.length]];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    let [worst, at] = [NEAR, -1];
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((ring[i][0] - p[0]) * (q[1] - p[1]) - (ring[i][1] - p[1]) * (q[0] - p[0])) / l;
      if (d > worst) [worst, at] = [d, i];
    }
    return at < 0 ? [p] : [...run(a, at), ...run(at, b)];
  };
  // From one corner to the one furthest from it, and back.
  const off = ring.map((p) => Math.hypot(p[0] - ring[0][0], p[1] - ring[0][1]));
  const far = off.indexOf(Math.max(...off));
  return [...run(0, far), ...run(far, ring.length)];
}

export function ruledLines(yard: LitYard, houses: Building[]): Float32Array {
  const out: number[] = [];
  const line = (a: V3, b: V3, past: number, wide: number, at: number, dark: number) => {
    if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) > 0.02) out.push(...a, ...b, past, wide, at, dark);
  };
  /** Once round a shape. A line runs past its ends only where there's a
   *  corner: `past` is nothing along a curve. */
  const round = (shape: XZ[], y: number, past: number, wide: number, at: number, dark: number) => {
    const ring = plain(shape);
    const n = ring.length;
    const way = ring.map((a, i) => {
      const b = ring[(i + 1) % n];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    });
    const sharp = ring.map((_, i) => {
      const [p, q] = [way[(i + n - 1) % n], way[i]];
      return p[0] * q[0] + p[1] * q[1] < CORNER;
    });
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [a, b]: V3[] = [[ring[i][0], y, ring[i][1]], [ring[j][0], y, ring[j][1]]];
      if (sharp[i] && sharp[j]) line(a, b, past, wide, at, dark);
      else {
        // Half of it each, so only the end at the corner runs on.
        const m = mul(add(a, b), 0.5);
        line(m, a, sharp[i] ? past : 0, wide, at, dark);
        line(m, b, sharp[j] ? past : 0, wide, at, dark);
      }
    }
  };

  for (const [ring, kind] of yard.drawn) {
    if (kind === "lot") round(ring, 0, 2.4, 1.3, 0, 0.62);
    else if (kind === "pool") round(ring, 0.014, 0.16, 1.9, 0, 0.85);
    else if (kind === "coping") round(ring, 0.014, 0.5, 1.8, COPING_AT, 0.8);
    else round(ring, -0.012, 0.45, 1.6, 0, 0.72);
  }

  // A house's lines are drawn once what they run along is there.
  const T = stepsOf(wayOf("pencil"));
  houses.forEach((b, i) => {
    const walls = wallsOf(b.outline);
    if (walls.length < 3) return;
    const due = buildingAt(i);
    const up = due + T.wallsFor;
    const ring = walls.map((w) => w.a);
    const flat = b.look.roof === "flat";
    const top = flat ? wallTop(b) + 0.09 : b.height;
    round(ring, 0, 0.5, 2, 0, 0.85);
    // The setting out: the house's own lines carried on over the ground.
    round(ring, 0, 3.4, 1, 0, 0.3);
    for (const c of ring) line([c[0], 0, c[1]], [c[0], top, c[1]], flat ? 0.42 : 0, 2.1, up - 0.2, 0.9);
    if (flat) {
      round(ring, top, 0.85, 2.3, up + 0.15, 0.94);
      round(ring, top - 0.012, 1.5, 1, up + 0.3, 0.45);
    } else
      for (const [p, q, eave] of roofEdges(b))
        line(p, q, eave ? 0.5 : 0.2, eave ? 2.1 : 1.8, due + (eave ? T.roof + 0.3 : T.tiles + T.tilesFor - 0.1), eave ? 0.85 : 0.7);
    for (const o of standing(walls, b.look.openings)) {
      const w = walls[o.wall];
      const k = SIZES[o.kind];
      const spot = (u: number, y: number): V3 => [w.a[0] + w.u[0] * u + w.out[0] * 0.01, y, w.a[1] + w.u[1] * u + w.out[1] * 0.01];
      const [l, r] = [o.at - k.wide / 2, o.at + k.wide / 2];
      const t = up + 0.3;
      line(spot(l, k.foot), spot(l, k.top), 0.07, 1.3, t, 0.8);
      line(spot(r, k.foot), spot(r, k.top), 0.07, 1.3, t, 0.8);
      line(spot(l, k.top), spot(r, k.top), 0.1, 1.4, t, 0.85);
      if (k.foot > 0) line(spot(l, k.foot), spot(r, k.foot), 0.1, 1.4, t, 0.85);
    }
  });
  return new Float32Array(out);
}

/* ── Shaders ─────────────────────────────────────────────────────── */

/** Noise and strokes. `uPx` is how many of the picture's pixels make one of
 *  the page's. */
const HAND = `
uniform float uPx;
const vec3 PAPER=${rgb(PAPER)};
/** Noise with cells \`px\` of the page's pixels across, that stays on the
 *  surface: \`m\` is metres to a pixel there. */
float grain(vec3 p,float m,float px){ float l=log2(max(m*px*uPx,1e-5)),k=floor(l),s=exp2(-k); return mix(vn(p*s),vn(p*s*.5+3.7),smoothstep(0.,1.,l-k)); }
float tooth(vec3 p,float m){ return smoothstep(.22,.78,grain(p,m,1.7)*.62+grain(p.zxy*1.31+9.,m,3.6)*.38); }
/** One set of strokes, g metres apart. No two are pressed alike, and each
 *  comes and goes along its length. */
float one(float u,float g,float k,float seed,vec3 p){
  float x=u/g+(vn(p/(g*26.)+seed)-.5)*1.5,i=floor(x+.5),d=abs(x-i)*2.,j=fract(sin(i*91.17+seed)*4375.85),e=vn(p/(g*11.)+i*5.17+seed);
  return smoothstep(0.,.36,k*(.74+.62*e)+.22*j*k-d*.84);
}
/** How much pencil there is: strokes across u (metres), gap pixels
 *  apart, and darker is more of them, pressed harder. */
float strokes(float u,vec3 p,float m,float gap,float k,float seed,float tt){
  if(k<=.004) return 0.;
  float w=length(vec2(dFdx(u),dFdy(u))),l=log2(max(w*gap*uPx,1e-5)),n=floor(l),g=exp2(n);
  float a=mix(one(u,g,k,seed,p),one(u,g*2.,k,seed,p),smoothstep(0.,1.,l-n));
  return clamp((.34*k+a*.68)*(.60+.55*grain(p+seed,m,46.))*(1.16-tt*.50),0.,.95);
}
void lay(inout vec3 c,vec3 pig,float k){ c=mix(c,pig,k); }
`;

/** Which way the strokes run, on any face. */
const WAYS = `
const vec3 D_WALL=vec3(.643,.416,.643), D_ROOF=vec3(.28,.12,.953), D_LAND=vec3(.36,.0,.933), D_OVER=vec3(.78,.1,-.618), D_GLASS=vec3(-.62,.48,.62);
`;

/** The yard itself, with the lit yard's own corners (`MAIN_VS`). `photos` is
 *  how many paving photos there are. */
export const pencilFS = (photos: number) => HEAD + MASK + SHADOW + ILLUSTRATION + `
in vec3 vP,vN,vC,vE,vR; in vec2 vA; flat in int vM;
uniform vec3 uEye; uniform vec2 uMid; uniform float uClip,uGround;
uniform vec4 uPh[${photos}];
out vec4 o;
${HAND}${WAYS}
float lum(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
vec3 vivid(vec3 c,float k){ float l=lum(c); return clamp(l+(c-l)*k,0.,1.); }
void main(){
  if(vM==10 && buried(uEye,vP)) discard;
  if(uGround>.5){ vec2 d=dug(vP.xz); if(max(d.r,d.g)>.5) discard; }
  vec3 N=normalize(vN),V=normalize(uEye-vP),L=uSun,W=vec3(vR.x+uMid.x,vR.y,vR.z+uMid.y);
  if(dot(N,V)<-.15) N=-N;
  vec3 ax=dFdx(W),ay=dFdy(W); float m=pow(max(max(length(ax),length(ay)),1e-5),.65)*pow(max(min(length(ax),length(ay)),1e-5),.35);
  float tt=tooth(W,m),nl=max(0.,dot(N,L));
  vec3 B=W;
  float under=vA.y-vP.y; bool wet=vM==10&&under>0.;
  float s; { vec3 sp=vP+N*uShB.x*1.1+L*.012+(vec3(vn(W*6.),vn(W*6.+9.),vn(W*6.+21.))-.5)*.03;
    if(wet){ vec3 Lw=-refract(-L,vec3(0,1,0),.752),q=vP+Lw*(under/Lw.y); vec2 d=dug(q.xz); s=sunAt(q+L*.12,.045)*smoothstep(.25,.75,max(d.r,d.g)); }
    else s=dot(N,L)>-.2?sunAt(sp,.02):0.; }
  float dark=1.-s*min(1.,nl*1.9),nook=1.-clamp(lum(vE)*2.3,0.,1.); // nothing, out in the open
  vec3 A=pow(vC,vec3(1./2.2)),c=PAPER; float a=1.,broad=vn(W*.42+5.)*.65+vn(W*1.3+2.)*.35;
  float uL=dot(B,D_LAND),uO=dot(B,D_OVER);
  if(vM==0||vM==12){
    float f=1.-smoothstep(0.,1.,vA.x+(broad-.5)*.35); a=f;
    c=mix(PAPER,vec3(.884,.738,.594),.72)+soilGrain(W.xz,m)*.58;
    lay(c,${rgb("#cf9467")},strokes(uL,W,m,4.2,f*(.20+.34*broad),1.,tt));
    lay(c,${rgb("#b9724c")},strokes(uO,W,m,4.8,f*.30*smoothstep(.30,1.05,broad+.12),2.,tt));
    lay(c,${rgb("#7b5a6b")},strokes(uL,W,m,2.9,f*dark*.86,3.,tt));
    lay(c,${rgb("#4a3b4d")},strokes(uO,W,m,3.8,f*dark*.34,4.,tt));
  } else if(vM>=16){
    int k=vM-16; vec4 ph=uPh[k]; vec3 mean=vec3(.55,.45,.34); float joint=0.,tone=1.; bool rim=vA.x>500.;
    if(ph.x>=0.){
      vec2 uv=W.xz/ph.y; mean=textureLod(uPhoto,vec3(uv,ph.x),9.).rgb;
      if(!rim){
        float lod=log2(max(length(dFdx(uv)),length(dFdy(uv)))*1024.),keep=clamp(2.2-lod*.36,0.,1.),lm=lum(mean);
        tone=mix(1.,lum(texture(uPhoto,vec3(uv,ph.x),2.5).rgb)/lm,.8);
        joint=ph.z>0.?smoothstep(.80,.45,lum(texture(uPhoto,vec3(uv,ph.x)).rgb)/lm)*keep:0.;
      }
    }
    mean=pow(mean*vC,vec3(1./2.2)); float depth=clamp((1.-lum(mean))*1.3-.17,0.,1.); mean=vivid(mean,1.5); mean=mix(${rgb("#c99f72")},mean*.94,smoothstep(.22,.55,depth)*.85); if(mean.g>mean.r) mean=mix(mean,${rgb("#8ba457")},.55);
    if(rim){
      vec2 u=vec2(vA.x-1000.,vA.y); float e=abs(fract(u.x/.61+.5)-.5)*.61,w=max(.001,fwidth(u.x));
      lay(c,${rgb("#faf3e2")},.7); lay(c,mean*.94,strokes(uL,W,m,4.,.06+depth*.25,11.,tt));
      joint=(1.-smoothstep(.003,.005+w,e))*min(1.,.012/w);
    } else lay(c,mean,strokes(uL,W,m,3.8,clamp((.16+depth*1.1)*tone,0.,.95),11.,tt));
    lay(c,${rgb("#6b4a3a")},joint*(.42+.35*tt)*.75);
    lay(c,${rgb("#7b5a6b")},strokes(uL,W,m,2.9,dark*.78,12.,tt));
    lay(c,${rgb("#4a3b4d")},strokes(uO,W,m,3.8,max(dark*.22,nook*.42),13.,tt));
  } else if(vM==1&&N.y<.62){
    // a wall: paper where the sun is, its own colour over that
    float away=1.-s*nl*1.45; lay(c,${rgb("#fbf5e6")},(1.-clamp(away,0.,1.))*.75);
    float hue=max(A.r,max(A.g,A.b))-min(A.r,min(A.g,A.b));
    lay(c,vivid(A,1.3)*.93,strokes(dot(B,D_GLASS),W,m,4.2,clamp((1.-lum(A))*1.5+hue*.75-.20,0.,.95),21.,tt));
    lay(c,${rgb("#8a6674")},strokes(dot(B,D_WALL),W,m,3.6,clamp(away,0.,1.)*.52,22.,tt));
    lay(c,${rgb("#5d4558")},strokes(dot(B,D_GLASS),W,m,4.4,max(0.,nook-.36)*.62,23.,tt));
  } else if(vM==1||vM==2){
    vec3 r=vivid(A,1.55); r=mix(r,r*vec3(1.08,.92,.80),.75); float depth=1.-lum(A);
    float each=vM==2?.72+.56*fract(sin(vA.x*77.7)*437.5):.85+.3*broad;
    lay(c,r,strokes(dot(B,D_ROOF),W,m,vM==2?2.6:3.6,clamp((.24+depth*.62)*each,0.,.95),31.,tt));
    if(vM==2) lay(c,r*.72,strokes(uO,W,m,3.4,clamp(.7-nl*.9,0.,1.)*.7,32.,tt));
    lay(c,${rgb("#7b4a52")},strokes(dot(B,D_ROOF),W,m,2.9,dark*(vM==2?.42:.66),33.,tt));
    lay(c,${rgb("#4a3b4d")},strokes(uO,W,m,3.8,nook*.30,34.,tt));
  } else if(vM==10){
    float deep=1.-exp(-max(under,0.)*1.1),side=1.-N.y;
    if(wet){ lay(c,${rgb("#6fb0b6")},strokes(uL,W,m,3.4,.34+.40*deep+side*.15,41.,tt)); lay(c,${rgb("#2f6b7a")},strokes(uO,W,m,3.6,clamp(side*.45+(1.-s)*.42+deep*.12,0.,1.),42.,tt)); }
    else { lay(c,vivid(A,.75),strokes(dot(B,D_WALL),W,m,3.2,.55,43.,tt)); lay(c,${rgb("#4a3b4d")},strokes(uL,W,m,3.2,dark*.5,44.,tt)); }
  } else if(vM==14){
    lay(c,${rgb("#8fa3b0")},.45); // with a pale slant left where the sky's in it
    float g=dot(W,vec3(.55,.62,.55)),pale=smoothstep(.30,.46,abs(fract(g*.62+.2)-.5))*smoothstep(.5,1.6,W.y);
    lay(c,${rgb("#4a5d73")},strokes(dot(B,D_GLASS),W,m,2.8,.74-.42*pale,51.,tt)); lay(c,${rgb("#333f58")},strokes(dot(B,D_WALL),W,m,3.6,(.16+dark*.22+.22*smoothstep(1.7,.4,W.y))*(1.-pale),52.,tt));
  } else if(vM==15){ vec3 g=mix(vivid(A,1.2),${rgb("#9db365")},.62); lay(c,g,.62+.30*tt); lay(c,${rgb("#4f6d3c")},grain(W,m,7.)*.45*tt); lay(c,${rgb("#4f4a63")},dark*.40);
  } else {
    vec3 q=vM==9?mix(A,${rgb("#8c4a30")},.6):vivid(A,1.25);
    lay(c,q,strokes(dot(B,D_WALL),W,m,vM==3?4.2:2.4,vM==3?.16+(1.-lum(A))*.5:.86,61.,tt)); lay(c,${rgb("#4a3b4d")},strokes(uL,W,m,3.,dark*.5,62.,tt));
  }
  if(vM==12) c=mix(A*(.67+.39*nl),c,.25+.65*smoothstep(0.,2.5,vA.y)*smoothstep(9.,36.,length(uEye-vP)));
  o=vec4(afterDark(c,vP,N,vM,vA)*a,a);
}`;

/** The water's surface, over the pool that's been drawn under it; and, with
 *  `uFlow` from 0 up, what runs down a spillway. */
export const PENCIL_WATER_FS = HEAD + MASK + SHADOW + `
in vec3 vP,vC; in vec2 vA; uniform vec3 uEye; uniform vec2 uMid; uniform float uFlow,uNight; out vec4 o;
${HAND}${WAYS}
void main(){
  if(buried(uEye,vP)) discard;
  bool own=vA.x>.5; if(uFlow<0.&&!own&&dug(vP.xz).g>.5) discard;
  vec3 W=vec3(vP.x+uMid.x,vP.y,vP.z+uMid.y),B=W+(vec3(vn(W*1.6),0.,vn(W*1.6+9.))-.5)*.16; float m=max(length(dFdx(W)),length(dFdy(W))),tt=tooth(W,m);
  float s=sunAt(vP+vec3(0.,.03,0.),.05),k=strokes(dot(B,D_LAND),W,m,3.6,uFlow<0.?.40+(1.-s)*.2:.2,71.,tt),
    glint=smoothstep(.66,.84,vn(vec3(dot(B.xz,vec2(.933,-.36))*.55,dot(B.xz,vec2(.36,.933))*2.6,2.)))*s;
  vec3 c=mix(${rgb("#4c96a6")},PAPER*1.03,glint*.8); float a=max(k,glint*.7)*(uFlow<0.?1.:uFlow);
  o=vec4(c*mix(vec3(1.),vec3(.18,.26,.31),uNight)*a,a);
}`;

export const LINE_VS = HEAD + `
layout(location=0) in vec3 aA; layout(location=1) in vec3 aB; layout(location=2) in vec4 aK;
uniform mat4 uVP; uniform vec3 uEye; uniform vec2 uRes; uniform float uT,uPx;
out vec3 vP; out vec3 vS; flat out vec3 vK;
float h(float n){ return fract(sin(n*12.9898)*43758.5453); }
void main(){
  vec3 d=aB-aA; float n=length(d); d/=n; float id=float(gl_InstanceID);
  float g=uT>50.?1.:clamp((uT-aK.z)/.7,0.,1.); g=1.-(1.-g)*(1.-g);
  float p0=aK.x*(.65+.6*h(id+.1)),p1=aK.x*(.65+.6*h(id+.7));
  vec3 a=aA-d*p0,b=mix(a,aB+d*p1,g);
  vec3 a2=a+normalize(uEye-a)*.075,b2=b+normalize(uEye-b)*.075;
  vec4 A=uVP*vec4(a2,1.),B=uVP*vec4(b2,1.);
  gl_Position=vec4(2.,2.,2.,1.); vP=a; vS=vec3(0.); vK=vec3(0.);
  if(g<=0.||(A.w<.05&&B.w<.05)) return;
  float l=n+p0+p1,x0=0.,x1=l*g;
  if(A.w<.05){ float t=(.05-A.w)/(B.w-A.w); A=mix(A,B,t); a=mix(a,b,t); x0=mix(x0,x1,t); }
  else if(B.w<.05){ float t=(.05-B.w)/(A.w-B.w); B=mix(B,A,t); b=mix(b,a,t); x1=mix(x1,x0,t); }
  vec2 w=normalize(B.xy/B.w*uRes-A.xy/A.w*uRes),r=vec2(-w.y,w.x);
  bool far=(gl_VertexID&1)==1; float side=(gl_VertexID&2)==2?1.:-1.,wide=aK.y*uPx*.5+1.8*uPx+1.;
  vec4 C=far?B:A; C.xy+=(r*side*wide+w*(far?1.:-1.)*aK.y*uPx*.3)*2./uRes*C.w; gl_Position=C;
  // Straight across the screen, so it's divided back by its depth there.
  vP=far?b:a; float x=far?x1:x0; vS=vec3(side*wide*C.w,C.w,x);
  vK=vec3(aK.y*uPx*.5,aK.w,id);
}`;
export const LINE_FS = HEAD + `
in vec3 vP; in vec3 vS; flat in vec3 vK; uniform vec2 uMid; out vec4 o;
${HAND}
void main(){
  vec3 W=vec3(vP.x+uMid.x,vP.y,vP.z+uMid.y); float s=vS.x/vS.y,m=max(length(dFdx(W)),length(dFdy(W)));
  float wide=vK.x,off=(grain(W,m,60.)-.5)*2.2*uPx,press=grain(W+5.3,m,38.),d=abs(s-off);
  float w=wide*(.72+.6*press),a=1.-smoothstep(w-.55,w+.65,d);
  a*=vK.y*(.62+.5*press)*(.62+.52*tooth(W,m)); a=min(a,.94);
  o=vec4(${rgb("#4b3026")}*a,a);
}`;

/** The sheet: the paper, the yard, its plants. */
export const PENCIL_OUT_FS = `#version 300 es
precision highp float; precision highp sampler2D; precision highp sampler3D;
in vec2 vU; uniform sampler3D uNz; uniform sampler2D uT,uP,uPlain;
float vn(vec3 p){ vec3 i=floor(p), f=p-i; f=f*f*(3.-2.*f); return textureLod(uNz,(i+f+.5)/32.,0.).r; }
 uniform float uK,uMix; uniform vec2 uRes; uniform vec3 uSharp; uniform float uPx; out vec4 o;${HUSH}${ENVIRONMENT}
const vec3 PAPER=${rgb(PAPER)};
vec4 crisp(sampler2D s){
  vec4 c=texture(s,vU); if(uSharp.z<=0.) return c;
  vec4 a=texture(s,vU+vec2(uSharp.x,0.)),b=texture(s,vU-vec2(uSharp.x,0.)),d=texture(s,vU+vec2(0.,uSharp.y)),e=texture(s,vU-vec2(0.,uSharp.y));
  return clamp(c+(c-(a+b+d+e)*.25)*uSharp.z,min(c,min(min(a,b),min(d,e))),max(c,max(max(a,b),max(d,e))));
}
void main(){
  vec4 t=crisp(uT)/uK,p=crisp(uP)/uK; vec2 px=vU*uRes; vec3 c=PAPER; float q=aloud(vU); t*=q; p*=q;
  if(t.a<.9999) c=landscape(vU,PAPER,q);
  c=c*(1.-clamp(t.a,0.,1.))+t.rgb; c=c*(1.-p.a)+p.rgb;
  // the sheet itself: uneven, and faintly fibrous
  vec2 s=px/uPx; float cloud=vn(vec3(s/420.,1.))*.6+vn(vec3(s/170.,5.))*.4,fibre=vn(vec3(s.x/26.,s.y/3.2,9.))*.6+vn(vec3(s.x/5.,s.y/2.1,2.))*.4;
  c*=mix(vec3(.972,.962,.938),vec3(1.022,1.020,1.014),cloud)*(1.+(fibre-.5)*.030);
  c*=1.-.07*smoothstep(.55,1.2,length((vU-.5)*vec2(uRes.x/uRes.y,1.)));
  c=lensFlare(c,vU,q,.52);
  if(uMix<1.) c=mix(texture(uPlain,vU).rgb,c,uMix);
  o=vec4(c+(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.,1.);
}`;
