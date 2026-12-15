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
/** Comes up out of the ground, `high` metres of it. `inside` is a wall's
 *  back, which is only ever seen before the roof's on: it's plastered then. */
export const rises = (high: number, at: number, inside = false): Rise => [high, inside ? 1 : 0, at, 4];
/** Goes down from the ground, or up from it, to its own depth or height. */
export const sinks = (at: number): Rise => [0, 0, at, 5];
/** Let down whole onto the walls, about the building's middle. */
export const lowers = (x: number, z: number, at: number): Rise => [x, z, at, 6];
/** Comes up the last hand's breadth: coping, and paving's edges. */
export const lifts = (at: number): Rise => [0, 0, at, 7];
/** A line of the plan, there only till `at`. */
export const marks = (at: number): Rise => [0, 0, at, 8];

/** Everything's in its place by here. */
export const RISEN = 3.8;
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
export const WALLS_FOR = 1;
/** A roof starts this long after its walls do, and its tiles after that. */
export const ROOF_AFTER = 0.95;
export const TILES_AFTER = 1.32;
/** How long the tiles take from the eaves to the ridge. */
export const TILES_UP = 0.85;
/** Another building follows the last one by this. */
export const buildingAt = (i: number) => WALLS_AT + Math.min(i, 3) * 0.15;
/** And another surface. */
export const surfaceAt = (i: number) => 0.2 + Math.min(i, 5) * 0.1;
/** How long paving takes from its middle to its edge. */
export const PAVE_OUT = 0.85;
/** Plants start up once the roof's on its way. */
export const PLANTS_AT = 2.05;

/** How full the pools are, 0 to 1. */
export const filled = (t: number) => ease(t, 0.95, 1.25);
/** How much of a spillway is running. */
export const running = (t: number) => ease(t, 2.1, 0.5);
/** How much of the finished yard's own shade has settled on it. */
export const settled = (t: number) => ease(t, 0.8, 1.7);

export const SPREAD = 1.05;
/** When a spread has come `far` of the way out, 0 to 1. */
export const reachedAt = (at: number, far: number) => at + SPREAD * (1 - Math.cbrt(1 - Math.min(1, far)));

/** Where a corner is now. Shared word for word by every program that draws
 *  it, so they agree to the last bit. */
export const RISE_GLSL = `
layout(location=4) in vec4 aO; uniform float uT;
float due(float at,float dur){ return clamp((uT-at)/dur,0.,1.); }
vec3 placed(vec3 p){
  if(uT>50.||aO.w<.5) return p;
  float e;
  if(aO.w<1.5){ float u=due(aO.z,.42); if(u<=0.) return p-vec3(0.,900.,0.); e=1.-u; p.xz=mix(aO.xy,p.xz,1.-.65*e*e*e); p.y+=.5*(1.-u*u); return p; }
  if(aO.w<2.5){ e=1.-due(aO.z,${SPREAD.toFixed(2)}); if(e>=1.) return p-vec3(0.,900.,0.); p.xz=mix(aO.xy,p.xz,1.-e*e*e); return p; }
  if(aO.w<3.5){ e=due(aO.z,.4)-1.; if(e<=-1.) return p-vec3(0.,900.,0.); e=1.+2.1*e*e*e+1.1*e*e; p.xz=mix(aO.xy,p.xz,e); p.y=-.022+(p.y+.022)*e; return p; }
  if(aO.w<4.5){ e=due(aO.z,${WALLS_FOR.toFixed(2)})-1.; e=1.+1.7*e*e*e+.7*e*e; p.y-=(aO.x+.15)*(1.-e); return p; }
  if(aO.w<5.5){ e=due(aO.z,${POOL_FOR.toFixed(2)}); p.y*=.015+.985*e*e*(3.-2.*e); return p; }
  if(aO.w<6.5){ float u=due(aO.z,.46); if(u<=0.) return p-vec3(0.,900.,0.); p.xz=mix(aO.xy,p.xz,.9+.1*u); p.y+=1.2*(1.-u*u); return p; }
  if(aO.w<7.5){ e=1.-due(aO.z,.36); p.y-=.17*e*e*e; return p; }
  p.y+=.3*(1.-smoothstep(aO.z,aO.z+.3,uT)); return p;
}
`;
