// The lit yard's shaders. Sun with soft edges, light from the whole sky,
// and one bounce off whatever the sun hits. `M` in mesh.ts numbers the
// materials.

import { MAX_EMITTERS } from "./mesh";
import { LAMPS } from "./night";
import { GROUND_Y } from "./yard";
import { SKY } from "./sky";
import { DESERT_PLANT } from "./desert-plant";
import { PENCIL_PLANT } from "./pencil-plant";
import { RISE_GLSL } from "./rise";

export const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D; precision highp sampler2DArray;
uniform sampler3D uNz;
uniform vec3 uSun, uSunC;
const float PI = 3.14159265;
float vn(vec3 p){ vec3 i=floor(p), f=p-i; f=f*f*(3.-2.*f); return textureLod(uNz,(i+f+.5)/32.,0.).r; }
float fb(vec3 p){ return vn(p)*.55+vn(p*2.13+7.1)*.29+vn(p*4.41+3.7)*.16; }
vec3 sky(vec3 d){
  float h=clamp(d.y,0.,1.);
  float s=max(dot(normalize(vec3(d.x,.0001,d.z)),normalize(vec3(uSun.x,0.,uSun.z))),-1.)*.5+.5;
  vec3 hz=mix(vec3(.58,.50,.92),vec3(1.30,.86,.66),s*s);
  return mix(hz,vec3(.40,.44,.98),pow(h,.55))*.60;
}
`;

/** Where pools are dug (red) and hot tubs stand (green), from above. */
export const MASK = `uniform sampler2D uMask; uniform vec4 uBox;
vec2 dug(vec2 p){ vec2 q=(p-uBox.xy)*uBox.zw; return q.x<0.||q.y<0.||q.x>1.||q.y>1.?vec2(0.):textureLod(uMask,q,0.).rg; }
// At grazing angles the sight line can cross grade beyond the finite yard.
bool buried(vec3 eye,vec3 p){
  const float grade=${GROUND_Y};
  if(p.y>=grade || eye.y<=grade) return false;
  vec2 cut=dug(mix(eye.xz,p.xz,(eye.y-grade)/(eye.y-p.y)));
  return max(cut.r,cut.g)<.5;
}
`;

/** How many boxes of words there can be, and how far round each the yard
 *  takes to come back, in CSS pixels. */
export const HUSHED = 4;
const HUSH_SOFT = 104;

export const QUAD = `#version 300 es
out vec2 vU;
void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.); vU=p*.5+.5; gl_Position=vec4(p,0.,1.); }`;

// Sample coverage only at the three full-screen triangle vertices. The
// accumulated yard and plant buffers contain premultiplied coverage.
export const SOLAR_QUAD = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uT,uP;
uniform float uK,uDusk;
uniform mat3 uStars;
uniform vec3 uSkySun;
uniform vec4 uLens,uSoil;
out vec2 vU;
flat out vec4 vSolar;
flat out vec2 vFlare;
void main(){
  vU=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
  gl_Position=vec4(vU*2.-1.,0.,1.);
  vSolar=vec4(0.);
  vFlare=vec2(0.);
  vec3 sun=transpose(uStars)*uSkySun;
  if(sun.z<=.05 || uDusk>=1.) return;
  float focal=uSoil.w/uLens.y;
  vec2 uv=(sun.xy/sun.z*uSoil.w+uLens.zw)/uLens.xy;
  vec2 bounds=uLens.xy/uLens.y;
  float outside=length((uv-clamp(uv,0.,1.))*bounds);
  const float fadeDistance=.54;
  if(outside>=fadeDistance) return;
  // Follow the projected sun from the optical centre to the frame edge.
  // Sample that edge for occlusion even when the sun itself is off screen.
  vec2 centre=uLens.zw/uLens.xy;
  vec2 offset=uv-centre;
  vec2 extent=mix(centre,1.-centre,step(vec2(0.),offset));
  vec2 span=abs(offset)/max(extent,vec2(.001));
  vec2 edge=centre+offset/max(1.,max(span.x,span.y));
  float radius=clamp(.010*focal,.006,.024);
  // Let rays reach into the shot while the disc continues off screen.
  vFlare=edge+(uv-edge)/(1.+length((uv-edge)*bounds)*12.);
  float visible=0.;
  for(int i=0;i<21;i++){
    float a=float(i)*2.399963;
    vec2 pos=clamp(edge+vec2(cos(a),sin(a))*sqrt(float(i)/21.)*radius/bounds,0.,1.);
    vec2 cover=vec2(textureLod(uT,pos,0.).a,textureLod(uP,pos,0.).a)/uK;
    vec2 light=1.-clamp(cover,0.,1.);
    visible+=light.x*light.y;
  }
  vSolar=vec4(uv,radius,visible/21.*(1.-smoothstep(.02,fadeDistance,outside))*(1.-uDusk));
}`;

export const DEPTH_VS = HEAD + RISE_GLSL + `invariant gl_Position;
layout(location=0) in vec3 aP; uniform mat4 uVP;
void main(){ vec3 n=vec3(0.),p=placed(aP,n); gl_Position=uVP*vec4(p,1.); }`;
export const DEPTH_FS = HEAD + `void main(){}`;

/** The same for the ground, which a pool is cut out of. */
export const CUT_VS = HEAD + RISE_GLSL + `invariant gl_Position;
layout(location=0) in vec3 aP; uniform mat4 uVP; out vec2 vG;
void main(){ vec3 n=vec3(0.),p=placed(aP,n); vG=p.xz; gl_Position=uVP*vec4(p,1.); }`;
export const CUT_FS = HEAD + MASK + `in vec2 vG;
void main(){ vec2 d=dug(vG); if(max(d.r,d.g)>.5) discard; }`;

/** The sun's own view of the yard: where it lands, and what colour leaves. */
export const RSM_VS = HEAD + `layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec4 aC;
uniform mat4 uVP; uniform float uGround; out vec3 vP,vN,vC; flat out float vG;
void main(){ vP=aP; vN=aN; float m=aC.a*255.; vC=m>15.5?vec3(.42,.36,.28):pow(aC.rgb,vec3(2.2)); vG=uGround; gl_Position=uVP*vec4(aP,1.); }`;
export const RSM_FS = HEAD + MASK + `in vec3 vP,vN,vC; flat in float vG;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2;
void main(){ if(vG>.5){ vec2 d=dug(vP.xz); if(max(d.r,d.g)>.5) discard; } o0=vec4(vP,1.); o1=vec4(normalize(vN),1.); o2=vec4(vC,1.); }`;

/** Light from sixteen parts of the sky at once, for every corner. */
export const BAKE_FS = HEAD + `uniform sampler2D uPos,uNrm,uAtlas; uniform mat4 uD[16]; uniform vec3 uDir[16]; uniform float uBias,uOff; out vec4 o;
void main(){
  ivec2 t=ivec2(gl_FragCoord.xy); vec4 P=texelFetch(uPos,t,0); if(P.w<.5){o=vec4(0.);return;}
  vec4 N=texelFetch(uNrm,t,0); vec3 sum=vec3(0.); bool leaf=N.w>.5;
  for(int i=0;i<16;i++){
    vec3 d=uDir[i]; float c=dot(N.xyz,d); c=leaf?max(0.,c*.74+.26):max(0.,c); if(c<=0.) continue;
    vec4 q=uD[i]*vec4(P.xyz+(N.xyz+d)*uOff,1.); vec2 uv=q.xy*.5+.5; float z=q.z*.5+.5;
    vec2 cell=vec2(float(i%4),float(i/4)); float s=textureLod(uAtlas,(cell+clamp(uv,.002,.998))/4.,0.).r;
    float v=smoothstep(uBias*2.,0.,z-s); sum+=c*(sky(d)*v+(1.-v)*vec3(.055,.038,.05));
  }
  o=vec4(sum*2.,1.);
}`;

export const BOUNCE_FS = HEAD + `uniform sampler2D uPos,uNrm,uR0,uR1,uR2; uniform int uA,uB,uSz; uniform float uArea,uNear; out vec4 o;
void main(){
  ivec2 t=ivec2(gl_FragCoord.xy); vec4 P=texelFetch(uPos,t,0); if(P.w<.5){o=vec4(0.);return;}
  vec4 N=texelFetch(uNrm,t,0); vec3 sum=vec3(0.); bool leaf=N.w>.5;
  for(int i=uA;i<uSz*uSz;i+=uB){
    ivec2 k=ivec2(i%uSz,i/uSz); vec4 p=texelFetch(uR0,k,0); if(p.w<.5) continue;
    vec3 n=texelFetch(uR1,k,0).xyz, d=p.xyz-P.xyz; float r2=dot(d,d); vec3 l=d/sqrt(r2+1e-5);
    float a=dot(N.xyz,l); a=leaf?max(0.,a*.6+.4):max(0.,a); float b=max(0.,-dot(n,l)); if(a*b<=0.) continue;
    sum+=texelFetch(uR2,k,0).rgb*(a*b/max(r2,uNear));
  }
  o=vec4(sum*uSunC*uArea/PI,0.);
}`;

/** How much of the sun reaches a spot. Its shadow is softer the further
 *  it is from what casts it. `uShK`: the map's units a metre, and its depth
 *  in metres; `uShB`: the margin and the least softness, in metres. */
export const SHADOW = `uniform sampler2D uSh; uniform mat4 uSVP; uniform vec2 uShK,uShB; uniform int uTaps; uniform float uFrame;
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
float sunAt(vec3 p,float soft){
  vec4 q=uSVP*vec4(p,1.); vec3 c=q.xyz*.5+.5; if(c.x<0.||c.y<0.||c.x>1.||c.y>1.) return 1.;
  float a=ign(gl_FragCoord.xy+5.588238*uFrame)*6.2832,g=0.,n=0.,bias=uShB.x/uShK.y,R=uShK.x*.9; int B=uTaps/2;
  for(int i=0;i<B;i++){ float f=sqrt((float(i)+.5)/float(B)),t=float(i)*2.39996+a; float s=textureLod(uSh,c.xy+vec2(cos(t),sin(t))*f*R,0.).r; if(s<c.z-bias){g+=s;n++;} }
  if(n<.5) return 1.;
  float pen=clamp((c.z-g/n)*uShK.y*.032+uShB.y+soft,uShB.y,.62)*uShK.x,v=0.;
  for(int i=0;i<uTaps;i++){ float f=sqrt((float(i)+.5)/float(uTaps)),t=float(i)*2.39996+a+1.3; v+=textureLod(uSh,c.xy+vec2(cos(t),sin(t))*f*pen,0.).r<c.z-bias?0.:1.; }
  return v/float(uTaps);
}
`;

/** While the yard builds itself, its own shade hasn't settled (`uSeal`, 1
 *  once it has): till then a spot has the open sky's light. `uDrop`: how far
 *  the pools' water is below where it will be. `vR` is where a spot will
 *  stand, so its grain comes up with it. */
export const MAIN_VS = HEAD + RISE_GLSL + `invariant gl_Position;
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec4 aC; layout(location=3) in vec2 aA;
uniform mat4 uVP; uniform sampler2D uE; uniform float uEk,uSeal,uDrop;
out vec3 vP,vN,vC,vE,vR; out vec2 vA; flat out int vM;
void main(){
  vec3 n=aN,p=placed(aP,n); vP=p; vR=uT<50.&&aO.w>1.5&&aO.w<3.5?p:aP; vN=n; vC=pow(aC.rgb,vec3(2.2)); vM=int(aC.a*255.+.5); vA=aA; if(vM==10) vA.y-=uDrop;
  if(uT<50.){
    // A tiled roof is bare boards till its tiles are on, and a wall's blocks
    // are each their own till they're one wall.
    int kind=int(aO.w); if(kind==11&&vM==2){ vM=5; vC=vec3(.46,.35,.24); }
    if(kind==8) vC*=mix(.80+.34*chance(aO.xy+fract(aO.w)*7.),1.,uDone);
  }
  vE=texelFetch(uE,ivec2(gl_VertexID%1024,gl_VertexID/1024),0).rgb*uEk;
  float seal=aO.z<0.?0.:uSeal;
  if(seal<1.){ vec3 s=vec3(0.); for(int i=0;i<12;i++){ float y=(float(i)+.5)/12.,a=float(i)*2.39996+.4,q=sqrt(1.-y*y); vec3 d=vec3(q*cos(a),y,q*sin(a)); s+=max(0.,dot(n,d))*sky(d); } vE=mix(s/6.,vE,seal); }
  gl_Position=uVP*vec4(p,1.);
}`;

/** `photos` is how many paving photos there are. */
// The same granite grain continues across the edge of the detailed yard.
// Blend two rotated, differently scaled samples to hide repeated markings.
const SOIL = `
uniform highp sampler2DArray uPhoto;
uniform float uSoilSlot;
vec3 soilGrain(vec2 p,float footprint){
  if(uSoilSlot<0. || footprint>.5) return vec3(0.);
  float lod=log2(max(1.,footprint*512.));
  vec3 a=textureLod(uPhoto,vec3(p*.5,uSoilSlot),lod).rgb;
  vec3 b=textureLod(uPhoto,vec3(mat2(.21,-.20,.20,.21)*p,uSoilSlot),max(0.,lod-.8)).rgb;
  vec3 grain=(mix(a,b,.42)-vec3(.292,.162,.076))*vec3(.68,1.,1.52);
  return clamp(grain,vec3(-.14),vec3(.22))*(1.-smoothstep(.075,.5,footprint));
}`;

export const ENVIRONMENT = SOIL + SKY;

// Only yard surfaces receive these local lights. No extra shadow or reflection passes.
const HOUSE_AND_POOL = `
uniform vec4 uPanes[${MAX_EMITTERS}],uPoolLights[${MAX_EMITTERS}];
uniform int uPaneCount,uPoolCount;
vec3 localGlow(vec3 p,vec3 n,int material,vec2 uv){
  if(material==14){
    vec2 edge=min(uv,1.-uv);
    float trim=smoothstep(0.,.12,min(edge.x,edge.y));
    float warmth=.55+.27*trim+.23*uv.y;
    return vec3(1.12,.57,.205)*warmth;
  }
  if(material==10 && p.y<uv.y){
    vec3 light=vec3(.004,.042,.055);
    for(int i=0;i<uPoolCount;i++){
      vec3 d=p-uPoolLights[i].xyz;
      float r=dot(d,d)/uPoolLights[i].w;
      light+=vec3(.035,.48,.56)*exp(-.38*r)+vec3(.2,.7,.9)*exp(-6.*r)
            +vec3(1.3,1.7,1.8)*exp(-220.*r);
    }
    return light;
  }
  float spill=0.;
  if(n.y>.45 && abs(p.y)<.32){
    for(int i=0;i<uPaneCount;i++){
      vec2 d=p.xz-uPanes[i].xy, outDir=uPanes[i].zw;
      float forward=dot(d,outDir);
      if(forward<=0.||forward>3.5)continue;
      float side=dot(d,vec2(-outDir.y,outDir.x));
      spill+=exp(-forward*1.15-side*side/(.54+.32*forward))*smoothstep(0.,.18,forward);
    }
  }
  return vec3(.16,.072,.021)*min(spill,1.);
}
`;

// The illustrated themes work in display colours, before their paper finish.
export const ILLUSTRATION = SOIL + LAMPS + HOUSE_AND_POOL + `
vec3 afterDark(vec3 day, vec3 pos, vec3 normal,int material,vec2 uv){
  if(uNight<=0.) return day;
  vec3 light=lamplight(pos,normal);
  vec3 moon=day*vec3(.147,.156,.19)+vec3(.013,.014,.021);
  return mix(day,moon+(day+.07)*light*.78+.78*localGlow(pos,normal,material,uv),uNight);
}
`;

export const mainFS = (photos: number) => HEAD + MASK + SHADOW + LAMPS + SOIL + HOUSE_AND_POOL + `
in vec3 vP,vN,vC,vE,vR; in vec2 vA; flat in int vM;
uniform vec3 uEye; uniform vec2 uMid; uniform float uClip,uGround;
uniform vec4 uPh[${photos}];
out vec4 o;
float relief(vec3 p){
  if(vM==1) return fb(p*5.)*.020+vn(p*31.)*.0016;
  if(vM==2) return fb(p*13.+vA.x)*.010+vn(p*60.)*.0012;
  if(vM==3){ float b=vn(vec3(p.x*9.,p.y*9.,p.z*34.)+vA.x*9.); return b*.0035-smoothstep(.72,.8,vn(vec3(p.x*28.,p.y*28.,p.z*70.)+vA.x*5.))*.0035+fb(p*7.+vA.x)*.005; }
  if(vM==5){ vec3 k=vA.x>=2.?vec3(55.,55.,5.):vA.x>=1.?vec3(55.,5.,55.):vec3(5.,55.,55.); return vn(p*k)*.0035; }
  if(vM==0) return vn(p*38.)*.006+vn(p*95.)*.003+fb(p*6.)*.012;
  if(vM==12) return fb(p*9.)*.02;
  if(vM==10) return vn(p*60.)*.0015;
  return 0.;
}
float lum(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
/** A paving photo, its relief read from its light and dark. uPh: where it
 *  is in the set (under 0 until it has loaded), metres it covers, how deep
 *  its joints are, and how much of its colour to keep. */
vec3 paved(int k,vec2 uv,vec3 N,inout vec3 n,vec3 flatC){
  vec4 ph=uPh[k]; if(ph.x<0.) return flatC;
  vec3 a=texture(uPhoto,vec3(uv,ph.x)).rgb; float e=.004/ph.y;
  float lod=max(0.,log2(max(length(dFdx(uv)),length(dFdy(uv)))*1024.)),keep=clamp(1.6-lod*.4,0.,1.);
  if(keep>0.&&ph.z>0.&&N.y>.5){
    float h=sqrt(lum(a)),hx=sqrt(lum(texture(uPhoto,vec3(uv+vec2(e,0.),ph.x)).rgb)),hz=sqrt(lum(texture(uPhoto,vec3(uv+vec2(0.,e),ph.x)).rgb));
    n=normalize(N-vec3(hx-h,0.,hz-h)*(ph.z*keep/.004));
  }
  return a;
}
void main(){
  if(vP.y<uClip || (vM==10 && buried(uEye,vP))) discard;
  if(uGround>.5){ vec2 d=dug(vP.xz); if(max(d.r,d.g)>.5) discard; }
  vec3 N=normalize(vN),V=normalize(uEye-vP),A=vC,W=vec3(vR.x+uMid.x,vR.y,vR.z+uMid.y);
  if(vM!=15&&dot(N,V)<-.15) N=-N;
  vec3 n=N;
  // Only filter the ground. Retain the camera's crisp focus on the design.
  float soilPixel=max(length(dFdx(W.xz)),length(dFdy(W.xz)));
  float distant=smoothstep(12.,52.,length(uEye-vP));
  if(vM<6||vM==12||vM==10){
    float e=vM==0||vM==5||vM==3?.006:.010,h=relief(W);
    vec3 gr=vec3(relief(W+vec3(e,0,0)),relief(W+vec3(0,e,0)),relief(W+vec3(0,0,e)))-h; gr/=e; gr-=N*dot(gr,N); n=normalize(N-gr*(vM==0?.55:.8));
  }
  // paint: broad, soft shifts of tone inside every surface
  float b=fb(W*1.7+vA.x),f=vn(W*23.+vA.x),fade=1.;
  if(vM==1){ A*=mix(.88,1.10,b)*mix(.97,1.03,f); A=mix(A,A*vec3(1.02,.955,.91),smoothstep(.5,.72,fb(W*.9+4.))); }
  else if(vM==2){ float q=fb(W*8.+vA.x*3.); A*=mix(.74,1.22,q); A=mix(A,A*vec3(1.55,1.42,1.28)+.012,smoothstep(.60,.78,fb(W*5.+vA.x))*.42); }
  else if(vM==3){ float w=vn(vec3(W.x*3.,W.y*3.,W.z*15.)+vA.x*7.); A*=mix(.88,1.09,w)*mix(.95,1.05,b); A=mix(A,A*vec3(.86,.70,.58),smoothstep(.66,.82,vn(vec3(W.x*28.,W.y*28.,W.z*70.)+vA.x*5.))*.55); }
  else if(vM==5){ vec3 k=vA.x>=2.?vec3(40.,40.,3.):vA.x>=1.?vec3(40.,3.,40.):vec3(3.,40.,40.); A*=mix(.72,1.18,vn(W*k+vA.x*9.)); }
  else if(vM==0){
    n=normalize(mix(n,vec3(0.,1.,0.),.8*distant));
    A*=vec3(.85,.938,1.015)*mix(.87,1.09,fb(W*2.4));
    A*=1.+soilGrain(W.xz,soilPixel*(1.+distant*4.))*3.7;
    A*=mix(vec3(1.),vec3(.93,.86,.81),smoothstep(.49,.72,fb(W*.7+2.)));
  }
  else if(vM==12){
    // Preserve the original gravel at every zoom. vA.y is metres beyond its edge.
    float soft=smoothstep(0.,2.5,vA.y)*smoothstep(9.,36.,length(uEye-vP));
    n=normalize(mix(n,vec3(0.,1.,0.),.86*soft));
    A=mix(A*mix(.82,1.14,fb(W*5.)),vec3(.55,.44,.35),soft*.8);
  }
  else if(vM==10&&vA.x>=1.){
    // a band of small glass tile round the water's edge
    vec2 q=vec2(vA.x-1.,W.y+.2)/.066,g=abs(fract(q)-.5),c=floor(q); float w=max(fwidth(q.x),fwidth(q.y));
    A*=mix(1.,mix(.72,1.35,fract(sin(dot(c,vec2(12.99,78.23)))*43758.5)),clamp(1.4-w,0.,1.));
    A=mix(A,vec3(.62,.60,.55),smoothstep(.43-w*.5,.47+w*.5,max(g.x,g.y))*.8*clamp(1.2-w,0.,1.));
  }
  else if(vM>=16){
    vec3 tint=vC;
    if(vA.x>500.){
      // coping: each stone its own piece of the photo, a joint between
      vec2 u=vec2(vA.x-1000.,vA.y); float k=floor(u.x/.61),e=abs(fract(u.x/.61+.5)-.5)*.61,w=max(.001,fwidth(u.x));
      A=paved(vM-16,u/1.5+fract(k*vec2(.618,.388)),N,n,vec3(.66,.53,.36))*tint;
      A*=mix(.92,1.06,fract(k*.618))*(1.-.6*(1.-smoothstep(.002,.004+w,e))*min(1.,.008/w));
    } else {
      A=paved(vM-16,W.xz/uPh[vM-16].y,N,n,vec3(.45,.40,.33))*tint;
      A*=mix(.90,1.08,fb(vec3(W.xz*.8,3.)));
    }
  }
  if(vM==0||vM==12) fade=1.-smoothstep(0.,1.,vA.x+(fb(vec3(W.xz*.55,1.))-.5)*.75+(vn(vec3(W.xz*4.,3.))-.5)*.12);
  bool leaf=vM==15; vec3 L=uSun; float nl=dot(n,L);
  // a little wander in the shadow's edge, so it reads as a brush and not a ruler
  vec3 sp=vP+N*(leaf?.0:uShB.x*1.1)+L*(leaf?.05:.012); if(!leaf) sp+=(vec3(vn(W*6.),vn(W*6.+9.),vn(W*6.+21.))-.5)*.022;
  // under water: the sun bends in through the surface, if the pool's edge lets it
  float under=vA.y-vP.y; bool wet=vM==10&&under>0.; vec3 Lw=-refract(-L,vec3(0,1,0),.752); float rim=1.;
  if(wet){ vec3 q=vP+Lw*(under/Lw.y); vec2 d=dug(q.xz); rim=smoothstep(.25,.75,max(d.r,d.g)); sp=q+L*.12; }
  float s=(nl>-.45||leaf||wet)?sunAt(sp,leaf?.04:wet?.045:0.)*rim:0.;
  vec3 E=vE,dir;
  if(leaf){ float back=max(0.,dot(-V,L)),wrap=max(0.,nl*.80+.20); dir=uSunC*s*(wrap*wrap*1.15+.02+pow(back,3.)*.35*vec3(1.1,.95,.45)); }
  else dir=uSunC*s*max(0.,nl);
  // walls, roof tiles and paving keep the colour that was picked, even in light this warm
  vec3 c=A*(dir*(vM==1?vec3(.70,1.,1.66):vM==2?vec3(.80,1.08,1.40):vM>=16?vec3(.84,1.04,1.34):vec3(1.))+E);
  // sheen
  vec3 Hh=normalize(L+V); float nh=max(0.,dot(n,Hh)),fr=pow(1.-max(0.,dot(n,V)),5.);
  float gl=vM==2?.10:vM==3||vM>=16?.12:vM==9?.5:vM==5?.06:.03,pw=vM==9?60.:vM==3||vM>=16?34.:18.;
  c+=uSunC*s*max(0.,nl)*pow(nh,pw)*gl*(pw+8.)/25.+sky(reflect(-V,n))*fr*gl*1.6*clamp(E.g*2.2,0.,1.);
  if(wet){
    float d=under*(1./max(.66,V.y)+1./Lw.y)*.55; vec3 T=exp(-vec3(1.05,.22,.12)*d),q=vec3((W+Lw*(under/Lw.y)).xz*2.1,under*.8);
    float w1=abs(vn(q*1.3+vec3(0,0,2.3))-.5),w2=abs(vn(q*2.1+vec3(5.,3.,1.))-.5),ca=pow(1.-clamp(min(w1,w2*1.2)*5.,0.,1.),3.);
    c=A*(uSunC*s*(.54+ca*.70)*max(0.,dot(n,Lw))*.62+E*.9)*T+vec3(.012,.13,.20)*(1.-T)*(.35+s*.75);
  }
  if(vM==14){ vec3 R=reflect(-V,N); c=A*A*.55+sky(normalize(vec3(R.x,abs(R.y)*.6+.05,R.z)))*(.10+.55*fr); }
  if(uNight>0.){
    vec3 moon=(A*.72+vec3(.06))*vec3(.078,.09,.117)*(.56+.44*s);
    vec3 lamps=lamplight(vP,leaf?vec3(0.):n);
    c=mix(c,moon+(A+.065)*lamps*.82+localGlow(vP,N,vM,vA),uNight);
  }
  o=vec4(c*fade,fade);
}`;

export const WATER_VS = HEAD + `layout(location=0) in vec3 aP; layout(location=2) in vec4 aC; layout(location=3) in vec2 aA;
uniform mat4 uVP; uniform float uDrop; out vec3 vP,vC; out vec2 vA;
void main(){ vP=aP-vec3(0.,uDrop,0.); vC=aC.rgb; vA=aA; gl_Position=uVP*vec4(vP,1.); }`;
export const WATER_FS = HEAD + MASK + SHADOW + `uniform float uNight;in vec3 vP,vC; in vec2 vA;
uniform vec3 uEye; uniform vec2 uMid,uRes,uFoc; uniform float uRefl; uniform sampler2D uUnder,uMir; out vec4 o;
float ht(vec2 p){ vec2 q=p+vec2(vn(vec3(p*1.3,3.)),vn(vec3(p*1.3,8.)))*.5; return sin(q.x*7.+q.y*11.)*.10+sin(q.x*-9.+q.y*15.+1.)*.07+sin(q.x*17.+q.y*6.+2.)*.045+sin(q.x*23.-q.y*27.)*.018; }
/** 1 out in the water, falling to 0 at its edge, so what the ripples bend
 *  is never the stone beside it. */
float open(vec2 p,bool own){ float a=0.; for(int i=0;i<8;i++){ float t=float(i)*.7854; vec2 d=dug(p+vec2(cos(t),sin(t))*.14); a+=own?d.g:max(0.,d.r-d.g); } return smoothstep(.5,1.,a/8.); }
void main(){
  if(buried(uEye,vP)) discard;
  bool own=vA.x>.5; if(!own&&dug(vP.xz).g>.5) discard; float mid=open(vP.xz,own);
  vec2 w=vP.xz+uMid; float e=.01,h=ht(w); vec3 d=uEye-vP;
  vec3 n=normalize(vec3((h-ht(w+vec2(e,0)))/e*.022,1.,(h-ht(w+vec2(0,e)))/e*.022)),V=normalize(d);
  vec2 uv=gl_FragCoord.xy/uRes,k=uFoc/length(d);
  vec3 und=texture(uUnder,uv+n.xz*.62*mid*k).rgb; float F=.03+.97*pow(1.-max(0.,dot(n,V)),4.2); vec3 R=reflect(-V,n),rf=sky(normalize(vec3(R.x,abs(R.y)+.02,R.z)));
  rf*=mix(vec3(1.),vec3(.073,.085,.106),uNight);
  if(uRefl>.5&&!own){ vec4 m=texture(uMir,uv+n.xz*vec2(1.2,1.7)*mid*k); rf=rf*(1.-m.a)+m.rgb; }
  float s=sunAt(vP+vec3(0.,.03,0.),0.); vec3 Hh=normalize(uSun+V); float g=pow(max(0.,dot(n,Hh)),420.)*26.;
  o=vec4(mix(und,rf,clamp(F*1.25,0.,.85))+uSunC*s*g*(1.-.99*uNight),1.);
}`;
/** Water running down a spillway: thin, white where it breaks. */
export const FALL_FS = HEAD + SHADOW + `in vec3 vP,vC; in vec2 vA; uniform vec3 uEye; uniform vec2 uMid; uniform float uFlow; out vec4 o;
void main(){
  vec2 w=vP.xz+uMid; float s=sunAt(vP+uSun*.08,.05),a=vn(vec3(w*34.,vP.y*2.2)),b=vn(vec3(w*13.+5.,vP.y*1.1)),k=smoothstep(.35,.85,a*.6+b*.5);
  vec3 c=vec3(.50,.66,.74)*(sky(vec3(0.,1.,0.))*1.1+uSunC*s*.16)+vec3(1.,.97,.92)*k*(uSunC*s*.17+.16);
  float al=mix(.30,.82,k)*uFlow; o=vec4(c*al,al);
}`;

export const COPY_FS = `#version 300 es
precision highp float; in vec2 vU; uniform sampler2D uT; out vec4 o;
void main(){ o=vec4(texture(uT,vU).rgb,1.); }`;
export const ACC_FS = `#version 300 es
precision highp float; precision highp sampler2D; in vec2 vU; uniform sampler2D uT; out vec4 o;
void main(){ o=min(texture(uT,vU),vec4(40.)); }`;
export const DOWN_FS = `#version 300 es
precision highp float; precision highp sampler2D; in vec2 vU; uniform sampler2D uT; uniform vec2 uPx; uniform float uK,uCut; out vec4 o;
void main(){ vec4 s=vec4(0.); for(int y=-1;y<=2;y++) for(int x=-1;x<=2;x++) s+=textureLod(uT,vU+(vec2(x,y)-.5)*uPx,0.); s/=16.*uK; s.rgb=max(vec3(0.),s.rgb-uCut); o=s; }`;
export const BLUR_FS = `#version 300 es
precision highp float; precision highp sampler2D; in vec2 vU; uniform sampler2D uT; uniform vec2 uPx; out vec4 o;
void main(){ vec4 s=vec4(0.); float w=0.; for(int i=-9;i<=9;i++){ float k=exp(-float(i*i)/32.); s+=textureLod(uT,vU+uPx*float(i),0.)*k; w+=k; } o=s/w; }`;

/** How much of the yard there is at a spot: none behind the words on it
 *  (\`quiet\` in layer.ts), so a look's own page is what they stand on. Each
 *  of \`uHush\` is a box in CSS pixels, from the top left. */
export const HUSH = `
uniform vec4 uHush[${HUSHED}]; uniform float uHushK[${HUSHED}]; uniform vec2 uPage;
float aloud(vec2 u){
  vec2 p=vec2(u.x,1.-u.y)*uPage; float k=1.;
  for(int i=0;i<${HUSHED};i++){
    if(uHushK[i]<=0.) continue;
    vec2 d=max(max(uHush[i].xy-p,p-uHush[i].zw),0.);
    k*=1.-uHushK[i]*(1.-smoothstep(0.,${HUSH_SOFT}.,length(d)));
  }
  return k;
}`;

/** The picture as it's shown: its light graded, the plants laid over in
 *  their own colours, and `uMix` of it over today's drawing. */
export const OUT_FS = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 vU; uniform sampler2D uT,uB,uP,uPlain; uniform float uK,uAsp,uMix; uniform vec3 uSharp; out vec4 o;${HUSH}${ENVIRONMENT}
// A picture with fewer pixels than the screen, its edges drawn up again:
// never past its neighbours, so nothing rings.
vec4 crisp(sampler2D s){
  vec4 c=texture(s,vU); if(uSharp.z<=0.) return c;
  vec4 a=texture(s,vU+vec2(uSharp.x,0.)),b=texture(s,vU-vec2(uSharp.x,0.)),d=texture(s,vU+vec2(0.,uSharp.y)),e=texture(s,vU-vec2(0.,uSharp.y));
  return clamp(c+(c-(a+b+d+e)*.25)*uSharp.z,min(c,min(min(a,b),min(d,e))),max(c,max(max(a,b),max(d,e))));
}
vec3 agx(vec3 v){
  const mat3 m=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
  v=m*max(v,vec3(1e-6)); v=clamp(log2(v),-12.47393,4.026069); v=(v+12.47393)/16.5; vec3 a=v*v,b=a*a;
  return 15.5*b*a-40.14*b*v+31.96*b-6.868*a*v+.4298*a+.1191*v-.00232;
}
vec3 agxo(vec3 v){
  const mat3 m=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);
  return clamp(m*v,0.,1.);
}
float lum(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
void main(){
  vec4 t=crisp(uT)/uK,pl=crisp(uP)/uK; float d=length((vU-.5)*vec2(uAsp,1.));
  vec3 paper=mix(vec3(.945,.872,.760),vec3(.838,.752,.684),smoothstep(.15,1.05,length((vU-vec2(.38,.62))*vec2(uAsp*.8,1.))));
  float gr=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;
  vec3 c=(t.rgb/max(t.a,1e-3)+texture(uB,vU).rgb*.16*(1.-uDusk))*1.30,x=agx(c);
  x=pow(x,vec3(1.36)); float l=lum(x); x=agxo(l+(x-l)*1.30);
  // shade leans violet, light leans gold
  l=lum(x); x+=vec3(.014,-.004,.040)*(1.-smoothstep(.05,.55,l)); x*=mix(vec3(1.),vec3(1.025,1.0,.955),smoothstep(.45,.95,l));
  float k=aloud(vU);
  if(t.a*k<.9999)paper=landscape(vU,paper,k);
  x=mix(paper,x,clamp(t.a,0.,1.)*k)*(1.-pl.a*k)+pl.rgb*k; x*=1.-.20*smoothstep(.55,1.15,d);
  x=lensFlare(x,vU,k,1.);
  if(uMix<1.) x=mix(texture(uPlain,vU).rgb,x,uMix);
  o=vec4(x+gr/190.,1.);
}`;

/** The end of every plant's colouring step: how much sun reaches that spot
 *  past the house and the walls, warm in the light and cool in the shade.
 *  Nothing else about a plant changes. uJob: 0 as painted, 1 lit, 2 casting
 *  a shadow. */
export const PLANT_LIGHT = LAMPS + `
uniform highp mat4 uToYard; uniform highp mat4 uSunM; uniform highp vec4 uPic; uniform highp vec2 uWallK;
uniform highp vec3 uLit; uniform highp vec3 uDim; uniform highp sampler2D uWalls; uniform highp float uJob,uEnd;
${PENCIL_PLANT}${DESERT_PLANT}
void main(){
  plant();
  if(uJob>1.5){ highp vec3 k=fract(vec3(gl_FragCoord.xyx)*.1031); k+=dot(k,k.yzx+33.33); if(o.a<mix(.10,.85,fract((k.x+k.y)*k.z))) discard; return; }
  if(uJob<.5||o.a<=0.) return;
  highp vec4 q=uToYard*vec4(gl_FragCoord.xy*uPic.xy*2.-1.,gl_FragCoord.z*2.-1.,1.); highp vec4 s=uSunM*vec4(q.xyz/q.w,1.);
  highp vec3 c=s.xyz*.5+.5; highp float v=0.;
  if(c.x<0.||c.y<0.||c.x>1.||c.y>1.) v=1.;
  else {
    highp float a=fract(52.9829189*fract(dot(gl_FragCoord.xy+5.588238*uPic.w,vec2(.06711056,.00583715))))*6.2832;
    for(int i=0;i<6;i++){ highp float f=sqrt((float(i)+.5)/6.),t=float(i)*2.39996+a; v+=textureLod(uWalls,c.xy+vec2(cos(t),sin(t))*f*uWallK.x,0.).r<c.z-uWallK.y?0.:1.; }
    v/=6.;
  }
  if(uEnd>1.5){ o.rgb=flatly(o.rgb/o.a,v); o.a=firm(o.a); o.rgb*=o.a; }
  else if(uEnd>.5) o.rgb=pencilled(o.rgb/o.a,q.xyz/q.w+uPenO,uPenM/abs(q.w),v)*o.a;
  highp vec3 day=uEnd>.5?o.rgb:o.rgb*mix(uDim,uLit,v);
  if(uNight>0.){
    highp vec3 lamps=lamplight(q.xyz/q.w,vec3(0.));
    highp vec3 moon=o.rgb*vec3(.37,.405,.46)*(.78+.22*v)+vec3(.023,.026,.034)*o.a;
    day=mix(day,moon+(o.rgb+.08*o.a)*lamps*.87,uNight);
  }
  o.rgb=day;
}`;
