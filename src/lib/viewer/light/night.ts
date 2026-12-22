import { angle } from "../gl/fixtures";
import type { GLPlant } from "../gl/layer";
import { FT } from "./yard";

export type Lighting = { mix: number; count: number; lamps: Float32Array; bounds: Float32Array };
const LIMIT = 120,
  GROUP = 8;

// Nearby lights share a bounding rectangle. Skip a group before doing any
// beam or attenuation calculations. Positions are in the yard's metre frame.
export function lightsFor(plants: GLPlant[], mid: number[], eye: number[]): Lighting {
  const lights = plants.filter((p) => ["NightUplight", "NightPathlight", "NightFloodlight"].includes(p.model));
  if (lights.length > LIMIT) {
    const distance = (p: GLPlant) => Math.hypot(p.x - eye[0], p.z - eye[2]);
    lights.sort((a, b) => distance(a) - distance(b)).length = LIMIT;
  }
  lights.sort((a, b) => a.x - b.x);
  const lamps = new Float32Array(LIMIT * 4),
    bounds = new Float32Array((LIMIT / GROUP) * 4);
  lights.forEach((p, i) => {
    const x = (p.x - mid[0]) * FT,
      z = (p.z - mid[1]) * FT;
    const path = p.model === "NightPathlight",
      flood = p.model === "NightFloodlight";
    // Store the vertical cosine in the heading length. The disjoint
    // ranges [1,3] and [4,6] retain fixture type even for vertical beams.
    const r = path ? 1.35 : flood ? 8 : 6;
    const scale = path ? 0 : (flood ? 5 : 2) + Math.cos(angle(p.model, p.tilt));
    lamps.set([x, z, -Math.sin(p.rot) * scale, Math.cos(p.rot) * scale], 4 * i);
    const k = Math.floor(i / GROUP) * 4;
    if (i % GROUP === 0) bounds.set([x - r, z - r, x + r, z + r], k);
    else
      bounds.set(
        [
          Math.min(x - r, bounds[k]),
          Math.min(z - r, bounds[k + 1]),
          Math.max(x + r, bounds[k + 2]),
          Math.max(z + r, bounds[k + 3]),
        ],
        k,
      );
  });
  return { mix: 0, count: lights.length, lamps, bounds };
}

export function bindLights(
  gl: WebGL2RenderingContext,
  u: Record<string, WebGLUniformLocation | null>,
  lights: Lighting,
) {
  if (!u.uNight) return;
  gl.uniform1f(u.uNight, lights.mix);
  if (!lights.mix) return;
  gl.uniform1i(u.uCount, lights.count);
  if (lights.count) {
    gl.uniform4fv(u.uLamps, lights.lamps);
    gl.uniform4fv(u.uBounds, lights.bounds);
  }
}

export const LAMPS = `
uniform highp float uNight;
uniform highp vec4 uLamps[${LIMIT}],uBounds[${LIMIT / GROUP}];
uniform highp int uCount;
highp vec3 lamplight(highp vec3 pos, highp vec3 normal){
  highp vec3 light=vec3(0.);
  for(int base=0;base<uCount;base+=${GROUP}){
    highp vec4 box=uBounds[base/${GROUP}];
    if(any(lessThan(pos.xz,box.xy))||any(greaterThan(pos.xz,box.zw)))continue;
    for(int i=base;i<min(base+${GROUP},uCount);i++){
      highp vec4 lamp=uLamps[i];
      highp float kind=length(lamp.zw);
      bool path=kind<.5,flood=kind>3.5;
      highp vec3 delta=pos-vec3(lamp.x,path?.5:flood?.102:.164,lamp.y);
      highp float d2=dot(delta,delta), limit=path?1.8:flood?64.:36.;
      if(d2>limit)continue;
      highp vec3 ray=delta*inversesqrt(max(.0001,d2));
      highp float vertical=kind-(flood?5.:2.);
      highp vec2 face=lamp.zw*sqrt(max(0.,1.-vertical*vertical))/max(kind,.01);
      highp float axis=path?-ray.y:dot(ray.xz,face)+ray.y*vertical;
      highp float beam=path?smoothstep(.34,.90,axis):flood?smoothstep(.643,.985,axis):smoothstep(.866,.954,axis);
      highp float scatter=path?.018:.12/(1.+d2*5.);
      highp float cosine=mix(1.,.18+.82*max(0.,dot(normal,-ray)),min(1.,dot(normal,normal)));
      highp float energy=(beam*cosine*(flood&&vertical>0.?smoothstep(-.18,.09,ray.y):1.)+scatter)*(1.-smoothstep(.28,1.,d2/limit))/(1.+d2*(path?2.85:flood?.23:.28));
      light+=1.4*energy*(path?vec3(2.0,1.11,.49):flood?vec3(1.28,.78,.39):vec3(2.3,1.28,.47));
      light+=vec3(3.,1.95,.91)*exp(-d2*(path?235.:175.));
    }
  }
  return light/(1.+.39*light);
}
`;
