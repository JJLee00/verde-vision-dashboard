// The yard building itself as the view comes down into 3D. Every corner of
// every mesh is given one of these when it's made, and the shaders move it
// to its place from there, so nothing is rebuilt while it plays: paving
// drops in stone by stone, turf and concrete spread from their middle,
// pools sink and fill, walls come up out of their lines on the plan, and
// the roof is laid on them from the eaves to the ridge.
//
// Times are seconds from when the view sets off.

/** Two numbers the kind has a use for, when it starts, and its kind. */
export type Rise = readonly [a: number, b: number, at: number, kind: number];

export const STANDS: Rise = [0, 0, 0, 0];
/** Drops in, about its own middle. */
export const drops = (x: number, z: number, at: number): Rise => [x, z, at, 1];
/** Spreads out from a middle. */
export const spreads = (x: number, z: number, at: number): Rise => [x, z, at, 2];
/** A blade of grass, from its root. */
export const sprouts = (x: number, z: number, at: number): Rise => [x, z, at, 3];
/** Goes down from the ground, or up from it, to its own depth or height. */
export const sinks = (at: number): Rise => [0, 0, at, 4];
/** Comes up the last hand's breadth: coping, and paving's edges. */
export const lifts = (at: number): Rise => [0, 0, at, 5];
/** A line of the plan, there only till `at`. */
export const marks = (at: number): Rise => [0, 0, at, 6];
/** Only there once it's all done. */
export const LAST: Rise = [0, 0, 0, 7];

/* ── How a house goes up ─────────────────────────────────────────── */

/** In blocks that tumble down row by row, with its tiles raining on after;
 *  in big pieces, whole walls and then the roof; or folded up out of the
 *  plan, its roof shut over it like a box. */
export type Way = "blocks" | "pieces" | "fold";
/** The looks with a way of their own. Any other's goes up in blocks. */
const OWN: Record<string, Way> = { desert: "pieces", pencil: "fold" };
export const wayOf = (look: string): Way => OWN[look] ?? "blocks";
/** How it gets to its place, where that depends on the way. */
export type Rising = Rise | ((way: Way) => Rise);

/** When each step starts, from when the house's turn comes, and how long
 *  the walls and the tiles take. From when the view sets off: when the
 *  yard's own shade settles and for how long, when the plants start, and
 *  when it's all done. */
const STEPS = {
  blocks: { walls: -0.1, wallsFor: 1.75, open: 1.35, roof: 1.5, tiles: 1.95, tilesFor: 0.75, shade: [2.5, 1.5], plants: 2.5, done: 4.4 },
  pieces: { walls: -0.05, wallsFor: 1.35, open: 1.1, roof: 1.5, tiles: 1.5, tilesFor: 0, shade: [2.2, 1.4], plants: 2.3, done: 4 },
  fold: { walls: 0.05, wallsFor: 1.5, open: 0, roof: 1.72, tiles: 2.35, tilesFor: 0.35, shade: [1.9, 1.5], plants: 2.4, done: 4.2 },
} satisfies Record<Way, object>;
export const stepsOf = (way: Way) => STEPS[way];

/** The kind's the whole part of the number, and `part`, 0 to 1, the rest. */
const packed = (kind: number, part: number) => kind + Math.min(0.999, Math.max(0, part));
/** A height goes in as a part of this, in metres. */
const HIGH = 32;
/** Its sides and its back are there only till the wall's one wall: their
 *  time's kept under 0. */
const till = (at: number, body: boolean) => (body ? -at : at);
/** A block: falls from over its place, turning, and lands square. `c` is
 *  its middle. */
export const tumbles = (c: number[], at: number, body = false): Rise => [c[0], c[2], till(at, body), packed(8, c[1] / HIGH)];
/** A roof tile, from high up. */
export const rains = (c: number[], at: number): Rise => [c[0], c[2], at, packed(9, c[1] / HIGH)];
/** A big piece: down from over its place, with a small bounce. */
export const lands = (c: number[], at: number, body = false): Rise => [c[0], c[2], till(at, body), packed(10, c[1] / HIGH)];
/** A roof that lands before its tiles do: bare boards till they're on. */
export const boards = (c: number[], at: number): Rise => [c[0], c[2], at, packed(11, c[1] / HIGH)];
/** A door or a window: in from outside, the way `out` points. */
export const slots = (c: number[], out: readonly number[], at: number): Rise => [c[0], c[2], at, packed(12, (Math.atan2(out[1], out[0]) / (2 * Math.PI) + 1) % 1)];
/** A line on the ground, as the way it faces and how far out it is. */
const lineOf = (a: readonly number[], out: readonly number[]) => [Math.atan2(out[1], out[0]), a[0] * out[0] + a[1] * out[1]] as const;
/** A wall that lies on the plan, its outside up, and is tipped up about its
 *  foot: `a` is on that line. `over` keeps one off another as they lie. */
export const hinges = (a: readonly number[], out: readonly number[], at: number, over: number, body = false): Rise => [...lineOf(a, out), till(at, body), packed(13, over / HIGH)];
/** A slope of the roof shut like a lid, from its eave at height `y`; or
 *  half of a `flat` one, from its edge. */
export const lids = (a: readonly number[], out: readonly number[], y: number, at: number, flat = false): Rise => [...lineOf(a, out), at, packed(flat ? 15 : 14, y / HIGH)];

/** What the shaders are given when nothing's moving. */
export const STILL = 99;

const ease = (t: number, at: number, dur: number) => {
  const u = Math.min(1, Math.max(0, (t - at) / dur));
  return u * u * (3 - 2 * u);
};
/* The order of things. Each step starts as the last is finishing, so there's
   one thing to watch at a time; a stone's own drop stays quick, or it floats. */
export const POOL_AT = 0.15;
const POOL_FOR = 0.85;
export const COPING_AT = 0.6;
/** How long the coping takes to go once round the rim. */
export const COPING_ROUND = 0.7;
const WALLS_AT = 0.7;
/** Another building follows the last one by this. */
export const buildingAt = (i: number) => WALLS_AT + Math.min(i, 3) * 0.15;
/** And another surface. */
export const surfaceAt = (i: number) => 0.2 + Math.min(i, 5) * 0.1;
/** How long paving takes from its middle to its edge. */
export const PAVE_OUT = 0.85;
/** How full the pools are, 0 to 1. */
export const filled = (t: number) => ease(t, 0.95, 1.25);
/** How much of a spillway is running. */
export const running = (t: number) => ease(t, 2.1, 0.5);
/** How much of the finished yard's own shade has settled on it. */
export const settled = (t: number, way: Way) => ease(t, STEPS[way].shade[0], STEPS[way].shade[1]);

export const SPREAD = 1.05;
/** When a spread has come `far` of the way out, 0 to 1. */
export const reachedAt = (at: number, far: number) => at + SPREAD * (1 - Math.cbrt(1 - Math.min(1, far)));

/** How steep a roof is: house.ts builds it so, and a lid's shut to it. */
export const PITCH = 0.4;

/** Where a corner is now, and which way it faces. Shared word for word by
 *  every program that draws it, so they agree to the last bit. `uDone` is
 *  how far a wall's blocks have closed up into one. */
export const RISE_GLSL = `
layout(location=4) in vec4 aO; uniform float uT,uDone;
const vec3 GONE=vec3(0.,-900.,0.);
float due(float at,float dur){ return clamp((uT-at)/dur,0.,1.); }
float chance(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
vec3 about(vec3 v,vec3 k,float a){ float c=cos(a),s=sin(a); return v*c+cross(k,v)*s+k*dot(k,v)*(1.-c); }
/** How high something dropped from 1 is: down, and up again once, a little. */
float fall(float u,float back){ float v=u/.74; if(v<1.) return 1.-v*v; v=(u-.74)/.26; return back*4.*v*(1.-v); }
/** From 0 to 1 and a little over on the way: more with a bigger k. */
float over(float u,float k){ float v=u-1.; return 1.+(1.+k)*v*v*v+k*v*v; }
vec3 placed(vec3 p,inout vec3 n){
  if(uT>50.) return aO.z<0.?p+GONE:p;
  int kind=int(aO.w); if(kind==0) return p;
  float at=abs(aO.z),part=fract(aO.w),y0=part*${HIGH}.,e,u;
  if(kind==1){ u=due(at,.42); if(u<=0.) return p+GONE; e=1.-u; p.xz=mix(aO.xy,p.xz,1.-.65*e*e*e); p.y+=.5*(1.-u*u); return p; }
  if(kind==2){ e=1.-due(at,${SPREAD.toFixed(2)}); if(e>=1.) return p+GONE; p.xz=mix(aO.xy,p.xz,1.-e*e*e); return p; }
  if(kind==3){ u=due(at,.4); if(u<=0.) return p+GONE; e=over(u,1.1); p.xz=mix(aO.xy,p.xz,e); p.y=-.022+(p.y+.022)*e; return p; }
  if(kind==4){ e=due(at,${POOL_FOR.toFixed(2)}); p.y*=.015+.985*e*e*(3.-2.*e); return p; }
  if(kind==5){ e=1.-due(at,.36); p.y-=.17*e*e*e; return p; }
  if(kind==6){ p.y+=.3*(1.-smoothstep(at,at+.3,uT)); return p; }
  if(kind==7) return p+GONE;
  vec3 c=vec3(aO.x,y0,aO.y),q;
  if(kind<10){ // a block, or a tile
    bool tile=kind==9; u=due(at,tile?.5:.62); if(u<=0.) return p+GONE;
    float h=chance(aO.xy+part),g=chance(aO.yx+part*3.1),spin=1.-min(1.,u/.74),a=(g<.5?-1.:1.)*(tile?2.6:1.5+h)*spin;
    vec3 k=normalize(vec3(cos(h*6.2832),.35*(g-.5),sin(h*6.2832)));
    q=about(p-c,k,a)*smoothstep(0.,.16,u); if(!tile) q*=mix(.955,1.,uDone);
    n=about(n,k,a); q+=c; q.y+=(tile?3.2+2.4*g:5.+2.5*h)*fall(u,.022);
    q.xz+=vec2(cos(g*6.2832),sin(g*6.2832))*spin*spin*(tile?.5:.8); return q;
  }
  if(kind<12){ // a wall, or a roof
    u=due(at,.68); if(u<=0.) return p+GONE;
    float h=chance(aO.xy)*6.2832,a=.16*(1.-min(1.,u/.74)); vec3 k=vec3(cos(h),0.,sin(h));
    q=about(p-c,k,a)*smoothstep(0.,.14,u)+c; n=about(n,k,a); q.y+=7.*fall(u,.045); return q;
  }
  if(kind==12){ // a door or a window
    u=due(at,.4); if(u<=0.) return p+GONE;
    float a=part*6.2831853; c.y=1.3; return c+(p-c)*smoothstep(0.,.45,u)+vec3(cos(a),0.,sin(a))*1.7*(1.-over(u,1.4));
  }
  vec3 N=vec3(cos(aO.x),0.,sin(aO.x)); float r=dot(p.xz,N.xz)-aO.y,m=dot(n,N),y=n.y; vec3 foot=p-N*r;
  if(kind==13){ // a wall: rolled out over the plan, then tipped up
    float s=1.-due(at-.6,.42); if(s>=1.) return p+GONE; s=1.-s*s*s;
    float a=1.5707963*(1.-over(due(at,.62),1.)),h=p.y*s,k=cos(a),z=sin(a);
    n+=N*(m*k-y*z-m); n.y=y*k+m*z; foot.y=h*k+r*z+(y0+.03)*z; return foot+N*(r*k-h*z);
  }
  // a lid: up out of the top of its wall, then shut
  float s=1.-due(at-.42,.5); if(s>=1.) return p+GONE; s=1.-s*s; r=-r; m=-m;
  float lie=kind==15?0.:${Math.atan(PITCH).toFixed(6)},a=(1.5707963-lie)*(1.-over(due(at,.62),1.2)),k=cos(lie),z=sin(lie),h=p.y-y0,up=(r*k+h*z)*s,off=h*k-r*z;
  k=cos(a+lie); z=sin(a+lie); foot.y=y0+up*z+off*k; q=foot-N*(up*k-off*z);
  k=cos(a); z=sin(a); n-=N*(m*k-y*z-m); n.y=y*k+m*z; return q;
}
`;
