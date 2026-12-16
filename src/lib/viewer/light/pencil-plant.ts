// The plants in coloured pencil. On its own, because the plants' shader ends
// with it whichever look is on.

/** A colour as a shader writes it. */
export const rgb = (h: string) => `vec3(${[1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4)).join(",")})`;
/** The sheet. */
export const PAPER = "#f1e6cc";

/** A plant in pencil: the end of its own colouring step (`PLANT_LIGHT`).
 *  \`w\` is where it is in the yard and \`v\` how much sun gets there. */
export const PENCIL_PLANT = `
uniform highp sampler3D uNz; uniform highp float uPen,uPenM; uniform highp vec3 uPenO;
highp float pn(highp vec3 p){ highp vec3 i=floor(p), f=p-i; f=f*f*(3.-2.*f); return textureLod(uNz,(i+f+.5)/32.,0.).r; }
highp float pg(highp vec3 p,highp float m,highp float px){ highp float l=log2(max(m*px*uPen,1e-5)),k=floor(l),s=exp2(-k); return mix(pn(p*s),pn(p*s*.5+3.7),smoothstep(0.,1.,l-k)); }
highp vec3 pencilled(highp vec3 c,highp vec3 w,highp float m,highp float v){
  highp float l=dot(c,vec3(.2126,.7152,.0722)); highp float t=smoothstep(.22,.78,pg(w,m,1.7)*.62+pg(w.zxy*1.31+9.,m,3.6)*.38);
  highp vec3 u=clamp(l+(c-l)*1.38,0.,1.)*1.02+.02; highp float k=clamp(.52+.80*(1.-l),0.,1.)*(.62+.50*t)*(.74+.46*pg(vec3(w.x*2.2+w.z*2.2,w.y*.55,w.z),m,9.));
  highp vec3 o=mix(${rgb(PAPER)},u,clamp(k,0.,.95)); return mix(o,o*vec3(.70,.62,.74),(1.-v)*.62*(.7+.4*t));
}
`;
