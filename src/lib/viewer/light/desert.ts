// The yard in flat paint: a painted desert. Every surface is one clean
// colour in the sun and one, mixed with plum, out of it, with the shadow's
// edge cut sharp between them. The yard stands on a painted ground
// (desert-ground.ts), on one flat field of apricot.
//
// It's the lit yard's own shapes, sun and shadows (layer.ts). Only the
// ground and the plain roofs are made here.

import { wallsOf } from "@/lib/house/look";
import type { Painted, Place } from "./desert-ground";
import { PLUM } from "./desert-plant";
import { addPlainRoof, type Building } from "./house";
import { M, Mesh } from "./mesh";
import { rgb } from "./pencil-plant";
import { buildingAt, spreads, STANDS, wayOf } from "./rise";
import { ENVIRONMENT, HEAD, HUSH, ILLUSTRATION, MASK, SHADOW } from "./shaders";
import { fill, type XZ } from "./shape";
import { GROUND_Y, PHOTOS, type LitYard } from "./yard";

/* ── What the yard stands on ─────────────────────────────────────── */

/** The painted ground, on the field; from `paint` on in its triangles, the
 *  paint, and from `roofs` on, the roofs. `along` is which way the place
 *  runs: its longest wall. */
export function buildBase({ ring }: Place, bands: Painted[], yard: LitYard, houses: Building[]): { mesh: Mesh; paint: number; roofs: number; along: XZ } {
  const g = new Mesh(8000, wayOf("desert"));
  const deep = 0.07;

  // What it lies on casts no shadow itself.
  const R = yard.reach * 1.6;
  const k = g.nv;
  for (const [x, z] of [[-R, -R], [R, -R], [R, R], [-R, R]]) g.v([x, GROUND_Y - deep, z], [0, 1, 0], [1, 1, 1], M.field);
  g.q(k, k + 1, k + 2, k + 3);

  // Each band a hair over the last, and painted out from the middle after it.
  const paint = g.ni;
  const [cx, cz] = ring.reduce((t, p) => [t[0] + p[0] / ring.length, t[1] + p[1] / ring.length], [0, 0]);
  let turn = -1;
  bands.forEach((b, i) => {
    if (b.c !== bands[i - 1]?.c) turn++;
    g.from = spreads(cx, cz, turn * 0.09);
    const y = GROUND_Y - deep * (1 - (i + 1) / bands.length);
    fill(g, b.ring, 1e9, (x, z) => ({ p: [x, y, z], n: [0, 1, 0], c: b.c }), M.paint);
  });
  g.from = STANDS;

  const roofs = g.ni;
  houses.forEach((b, i) => addPlainRoof(g, b, buildingAt(i)));

  let along: XZ = [1, 0];
  let longest = 0;
  for (const r of houses.length ? houses.map((b) => b.outline) : [ring])
    for (const w of wallsOf(r)) if (w.len > longest) [longest, along] = [w.len, [w.u[0], w.u[1]]];
  return { mesh: g, paint, roofs, along };
}

/* ── Shaders ─────────────────────────────────────────────────────── */

const FIELD = "#f6bd8d";

const PAINT = `
const vec3 PLUM=${rgb(PLUM)}, FIELD=${rgb(FIELD)};
float lum(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
vec3 vivid(vec3 c,float k){ float l=lum(c); return clamp(l+(c-l)*k,0.,1.); }
/** A colour out of the sun. */
vec3 shaded(vec3 c){ return mix(c*vec3(.76,.66,.77),PLUM,.15); }
/** How much sun gets there, its edge cut clean. The same spots are asked
 *  about at every pixel, so it's still while the view moves; the picture at
 *  rest turns them a little each time, and the steps between them go. */
float sharp(vec3 p,float soft){
  vec4 q=uSVP*vec4(p,1.); vec3 c=q.xyz*.5+.5; if(c.x<0.||c.y<0.||c.x>1.||c.y>1.||c.z>1.) return 1.;
  float b=uShB.x/uShK.y,r=(uShB.y*1.4+soft)*uShK.x,a=uFrame*1.7,v=0.;
  for(int i=0;i<16;i++){ float f=sqrt((float(i)+.5)/16.),t=float(i)*2.39996+a; v+=textureLod(uSh,c.xy+vec2(cos(t),sin(t))*f*r,0.).r<c.z-b?0.:1.; }
  return smoothstep(.25,.75,v/16.);
}
/** A line across a pattern that repeats every 1: w is half its width. */
float rule(float x,float w){ float d=abs(fract(x)-.5),e=max(fwidth(x),1e-4); return (1.-smoothstep(w-e*.5,w+e*.5,.5-d))*clamp(1.6-e*2.4,0.,1.); }
`;

/** Stones laid in rows, each half a stone on from the last: how many of
 *  them a paving photo has across and down. */
const ROWS: Record<string, [number, number]> = { ivory_deck: [6, 12], silver_deck: [6, 12], yard_travertine: [6, 12], yard_paver: [4, 8] };
const at = (name: string) => `vM==${M.paved + PHOTOS.indexOf(name)}`;

/** Where the stones of a paving photo are, so each can be one flat colour:
 *  the middle of the one at `uv`, and how far off its nearest joint is, as
 *  parts of the photo. `sierra` is three sizes, set square. */
const LAID = `
const float SA[9]=float[9](0.,.15,.25,.35,.5,.65,.75,.85,1.), SB[9]=float[9](0.,.10,.25,.40,.5,.60,.75,.90,1.);
vec3 inRows(vec2 uv,vec2 n){ vec2 q=uv*n; float odd=.5*mod(floor(q.y),2.); q.x+=odd; vec2 f=fract(q),d=min(f,1.-f)/n; return vec3((floor(q)+.5-vec2(odd,0.))/n,min(d.x,d.y)); }
vec3 sierra(vec2 uv){
  vec2 g=floor(uv),f=uv-g; vec2 lo=vec2(0.),hi=vec2(1.); int row=0;
  for(int i=0;i<8;i++) if(f.y>=SA[i]){ lo.y=SA[i]; hi.y=SA[i+1]; row=i; }
  bool b=(row/2)%2==1;
  for(int i=0;i<8;i++){ float x=b?SB[i]:SA[i]; if(f.x>=x){ lo.x=x; hi.x=b?SB[i+1]:SA[i+1]; } }
  vec2 d=min(f-lo,hi-f); return vec3(g+(lo+hi)*.5,min(d.x,d.y));
}
`;

/** The yard itself, with the lit yard's own corners (`MAIN_VS`). */
export const desertFS = () => HEAD + MASK + SHADOW + ILLUSTRATION + `
in vec3 vP,vN,vC,vE,vR; in vec2 vA; flat in int vM;
uniform vec3 uEye; uniform vec2 uMid,uAlong; uniform float uClip,uGround;
uniform vec4 uPh[${PHOTOS.length}];
out vec4 o;
${PAINT}${LAID}
void main(){
  if(vM==10 && buried(uEye,vP)) discard;
  if(uGround>.5){ vec2 d=dug(vP.xz); if(max(d.r,d.g)>.5) discard; }
  vec3 N=normalize(vN),V=normalize(uEye-vP),L=uSun,W=vec3(vR.x+uMid.x,vR.y,vR.z+uMid.y);
  if(dot(N,V)<-.15) N=-N;
  float nl=dot(N,L),s=nl>.0?sharp(vP+N*uShB.x*1.1+L*.012,.012)*smoothstep(.0,.06,nl):0.;
  if(vM==${M.field}){ float a=1.-s; o=vec4(afterDark(shaded(FIELD),vP,N,vM,vA)*a,a); return; }
  float face=smoothstep(.08,.86,nl); // how squarely it looks at the sun
  // a brush's unevenness, broad and barely there
  float b=vn(W*.55+3.)*.55+vn(W*1.7)*.45,m=max(length(dFdx(W)),length(dFdy(W)));
  vec3 A=pow(vC,vec3(1./2.2)),c=A; float body=mix(.984,1.014,b);
  if(vM==${M.paint}){
    // Preserve the flat band colour.
  } else if(vM>=16){
    vec4 ph=uPh[vM-16]; vec3 mean=vec3(.60,.50,.40); bool rim=vA.x>500.,lawn=${at("yard_turf")}; vec2 uv=W.xz/ph.y;
    if(ph.x>=0.) mean=textureLod(uPhoto,vec3(uv,ph.x),9.).rgb;
    if(lawn){
      // mown in stripes, the way the house runs
      float x=dot(W.xz,uAlong)/2.2; float w=max(fwidth(x),1e-4),k=smoothstep(.25-w,.25+w,abs(fract(x)-.5));
      c=mix(${rgb("#8ab547")},${rgb("#a2c85c")},k); float f=vn(vec3(W.x*30.,3.,W.z*30.)); c*=1.+(f-.5)*.16*clamp(1.4-m*30.,0.,1.);
    } else if(rim){
      float k=vA.x-1000.; c=mix(${rgb("#fff2dc")},vivid(pow(mean*vC,vec3(1./2.2)),1.2),.22); c=mix(c,c*vec3(.84,.74,.70),rule(k/.61,.006));
    } else {
      // each stone one colour, with a fine joint round it
      vec3 t=vec3(0.,0.,1.); float tone=0.,joint=0.;
      ${Object.entries(ROWS)
        .map(([name, [x, y]]) => `if(${at(name)}) t=inRows(uv,vec2(${x}.,${y}.));`)
        .join("\n      ")}
      if(${at("yard_sierra")}){ t=sierra(uv); if(ph.x>=0.) mean=textureLod(uPhoto,vec3(t.xy,ph.x),5.).rgb; }
      else if(t.z<1.){ float h=fract(sin(dot(floor(t.xy*97.+.5),vec2(127.1,311.7)))*43758.5453); tone=h<.34?-1.:h>.72?1.:0.; }
      if(t.z<1.){ float w=.0045,e=max(m,1e-4); joint=(1.-smoothstep(w-e*.5,w+e*.5,t.z*ph.y))*min(1.,w*2.4/e); }
      else if(${at("yard_flagstone")}&&ph.x>=0.){ vec3 near=textureLod(uPhoto,vec3(uv,ph.x),max(0.,log2(max(m/ph.y*1024.,1e-5)))).rgb; joint=smoothstep(.62,.46,lum(near)/lum(mean)); mean=mix(textureLod(uPhoto,vec3(uv,ph.x),5.2).rgb,mean,.3); }
      c=pow(mean*vC,vec3(1./2.2));
      // a little nearer the sand it lies on
      c=mix(vivid(pow(c,vec3(.62)),1.45),vec3(.95,.80,.66),.28)*(1.+tone*.032); c=mix(c,c*vec3(.80,.67,.62),joint*.8);
    }
  } else if(vM==${M.stucco}){
    // as it was picked: late light's is kept a touch deeper
    float l=pow(max(lum(vC),1e-3),1./1.22); c=pow(clamp(vC*pow(l,-.22),0.,1.),vec3(1./2.2)); c=vivid(c,1.12);
  } else if(vM==${M.plain}){
    c=vivid(A,1.12);
    if(vA.x>-50.) c*=1.-.10*rule(vA.x/.46,.10)-.05*rule(vA.y/.92,.035);
  } else if(vM==${M.pool}){
    float under=vA.y-vP.y;
    if(under>0.){
      // its floor is lighter the nearer it is, and its sides are all one
      c=mix(${rgb("#9fe0d2")},${rgb("#45bfc0")},smoothstep(.1,.8,under)); c=mix(c,${rgb("#1d9db0")},smoothstep(.8,2.1,under));
      c=mix(mix(${rgb("#127a90")},${rgb("#1f8fa1")},smoothstep(-.2,.6,nl)),c,smoothstep(.35,.6,N.y));
      o=vec4(afterDark(c*body,vP,N,vM,vA),1.); return;
    }
    c=vA.x>=1.?${rgb("#1d8fa3")}:mix(A,${rgb("#d7ece0")},.7);
  } else if(vM==${M.glass}){
    // dark, with the light across it at a slant
    float x=dot(W,vec3(.55,.62,.55))*.62+.2,e=max(fwidth(x),1e-4),k=smoothstep(.30-e,.30+e,abs(fract(x)-.5));
    c=mix(${rgb("#3a3158")},${rgb("#5a4f7d")},k); o=vec4(afterDark(mix(c*.86,c,s),vP,N,vM,vA),1.); return;
  } else if(vM==${M.metal}) c=${rgb("#5b2c4a")};
  else if(vM==${M.wood}) c=${rgb("#f2a338")}*mix(1.,lum(A)/.335,.55);
  else if(vM==${M.stone}) c=mix(A,${rgb("#fff2dc")},.75);
  vec3 day=c*mix(vM==${M.stucco}?vec3(.95,.91,.89):vec3(.84,.76,.79),vec3(1.05,1.03,.99),N.y>.97?.9:face);
  // what's in shade still has a lighter side
  vec3 night=shaded(c)*mix(.93,1.05,clamp(dot(N,vec3(-.5,.6,-.62))*.5+.5,0.,1.));
  o=vec4(afterDark(mix(night,day,s)*body,vP,N,vM,vA),1.);
}`;

/** The water's surface: the shade that falls on it, and a few strokes of
 *  light; and, with \`uFlow\` from 0 up, what runs down a spillway. */
export const DESERT_WATER_FS = HEAD + MASK + SHADOW + `
in vec3 vP,vC; in vec2 vA; uniform vec3 uEye; uniform vec2 uMid,uAlong; uniform float uFlow,uNight; out vec4 o;
${PAINT}
/** Strokes of light, one to a cell and none in most. */
float strokes(vec2 p,float seed){
  vec2 q=p/vec2(2.1,.40); float row=floor(q.y); q.x+=fract(sin(row*71.3+seed)*4375.8)*7.; vec2 i=floor(q);
  vec4 h=fract(sin(vec4(dot(i,vec2(127.1,311.7)),dot(i,vec2(269.5,183.3)),dot(i,vec2(113.5,271.9)),dot(i,vec2(246.1,124.6)))+seed)*43758.5453);
  vec2 d=(fract(q)-.5)*vec2(2.1,.40); float l=mix(.24,.86,h.y*h.y); d.x-=(h.z-.5)*(2.1-2.*l)*.9; d.y-=sin(d.x*3.4+h.w*6.)*.035;
  float w=mix(.016,.042,h.y)*(1.-(d.x*d.x)/(l*l)),e=max(length(vec2(dFdx(p.y),dFdy(p.y))),1e-4);
  return h.x<.40?(1.-smoothstep(w-e*.6,w+e*.6,abs(d.y)))*step(abs(d.x),l)*clamp(w/e*1.6,0.,1.)*step(0.,w):0.;
}
void main(){
  if(buried(uEye,vP)) discard;
  bool own=vA.x>.5; if(uFlow<0.&&!own&&dug(vP.xz).g>.5) discard;
  vec2 w=vP.xz+uMid,p=vec2(dot(w,uAlong),dot(w,vec2(-uAlong.y,uAlong.x)));
  if(uFlow>=0.){ float k=smoothstep(.42,.62,vn(vec3(w*16.,vP.y*1.4))); vec3 c=mix(${rgb("#8fdcd6")},${rgb("#f4fffa")},k); float a=.9*uFlow; o=vec4(c*mix(vec3(1.),vec3(.18,.26,.31),uNight)*a,a); return; }
  float s=sharp(vP+vec3(0.,.03,0.),.02),g=strokes(p,1.)*mix(.35,.85,s),a=(1.-s)*.42;
  vec3 c=mix(${rgb("#2a4c86")}*a,${rgb("#f4fff6")},g); o=vec4(c*mix(vec3(1.),vec3(.18,.26,.31),uNight),a*(1.-g)+g);
}`;

/** The field, the yard on it, its plants. */
export const DESERT_OUT_FS = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 vU; uniform sampler2D uT,uP,uPlain; uniform float uK,uMix; uniform vec3 uSharp; out vec4 o;${HUSH}
#define PAINTED_DESERT ${rgb(FIELD)}
${ENVIRONMENT}
vec4 crisp(sampler2D s){
  vec4 c=texture(s,vU); if(uSharp.z<=0.) return c;
  vec4 a=texture(s,vU+vec2(uSharp.x,0.)),b=texture(s,vU-vec2(uSharp.x,0.)),d=texture(s,vU+vec2(0.,uSharp.y)),e=texture(s,vU-vec2(0.,uSharp.y));
  return clamp(c+(c-(a+b+d+e)*.25)*uSharp.z,min(c,min(min(a,b),min(d,e))),max(c,max(max(a,b),max(d,e))));
}
void main(){
  float q=aloud(vU); vec4 t=crisp(uT)/uK*q,p=crisp(uP)/uK*q; vec3 c=(t.a<.9999?landscape(vU,${rgb(FIELD)},q):vec3(0.))*(1.-clamp(t.a,0.,1.))+t.rgb; c=c*(1.-p.a)+p.rgb;
  c=lensFlare(c,vU,q,.78);
  if(uMix<1.) c=mix(texture(uPlain,vU).rgb,c,uMix);
  o=vec4(c+(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.,1.);
}`;
