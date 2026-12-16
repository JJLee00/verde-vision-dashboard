// The plants in flat paint. On its own, because the plants' shader ends with
// it whichever look is on (see pencil-plant.ts).

import { rgb } from "./pencil-plant";

/** What shade is mixed from, everywhere in this look. */
export const PLUM = "#6b3d78";

/** A plant in flat paint: its own colours brought down to a few tones, warm
 *  in the sun and plum out of it. `v` is how much sun gets there. */
export const DESERT_PLANT = `
highp vec3 flatly(highp vec3 c,highp float v){
  highp float l=dot(c,vec3(.2126,.7152,.0722)),x=l*4.5,f=floor(x),q=.055+.95*(f+smoothstep(.28,.72,x-f))/4.5;
  c*=(q*.72+l*.28)/max(l,.03); l=dot(c,vec3(.2126,.7152,.0722)); c=clamp(l+(c-l)*1.34,0.,1.);
  return mix(mix(c*vec3(.74,.64,.80),${rgb(PLUM)},.16),c*vec3(1.10,1.05,.93)+vec3(.030,.018,.0),v);
}
/** Paint has an edge: what's half there is there, or isn't. */
highp float firm(highp float a){ return smoothstep(.45,.72,a); }
`;
