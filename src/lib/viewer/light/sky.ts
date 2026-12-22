import type { GLView } from "../gl/layer";

// Cumulative probabilities. No clock or event state is saved with a project.
export const events = [
  ["shooting star", 0.68, 0.92],
  ["bright meteor", 0.9, 1.35],
  ["fireball", 0.97, 1.85],
  ["meteor shower", 0.992, 3.8],
  ["fragmenting meteor", 0.999, 2.5],
  ["supernova", 1, 5.8],
] as const;

export function skyClock(preview?: HTMLElement | null) {
  let lastTrigger = "";
  let next = 0,
    start = 0,
    kind = -1,
    x = 0,
    y = 0,
    drift = 0;
  const frame = new Float32Array(9);
  return (
    gl: WebGL2RenderingContext,
    u: Record<string, WebGLUniformLocation | null>,
    view: GLView,
    night: number,
    still: boolean,
  ) => {
    gl.uniform1f(u.uDusk, night);
    if (!night) {
      next = 0;
      kind = -1;
      return;
    }
    // Treat yard zoom like moving closer. Orbit still turns the sky, but
    // the distant stars and meteor trails keep a fixed angular scale.
    const skyFocal = view.H * 1.32;
    const t = performance.now() / 1000;
    if (!next) next = t + 10 + Math.random() * 18;
    const trigger = preview?.dataset.trigger ?? "";
    const requested = Number(trigger.split(":")[0]);
    if (preview ? trigger && trigger !== lastTrigger && events[requested] : t >= next && !still) {
      lastTrigger = trigger;
      const roll = Math.random();
      kind = preview ? requested : events.findIndex((e) => roll < e[1]);
      start = t;
      next = t + 24 + Math.random() * 55;
      // Freeze the world-space patch of sky where this event started.
      frame.set([...view.rt, ...view.up, ...view.fw]);
      const sign = preview ? 1 : Math.random() < 0.5 ? -1 : 1;
      x = (0.5 - sign * (0.13 + Math.random() * 0.14)) * view.W;
      y = (0.065 + 0.075 * Math.random()) * view.H;
      if (preview) {
        x = (kind === 5 ? 0.5 : 0.32) * view.W;
        y = 0.12 * view.H;
      }
      drift = (sign * Math.min(view.W * 0.36, view.H * 0.61)) / skyFocal;
    }
    if ((still && !preview) || (kind >= 0 && t - start > events[kind][2])) kind = -1;
    const [mx, my] = view.mid ?? [view.W / 2, view.H / 2];
    gl.uniformMatrix3fv(u.uStars, false, [...view.rt, ...view.up, ...view.fw]);
    gl.uniform4f(u.uLens, view.W / skyFocal, view.H / skyFocal, mx / skyFocal, (view.H - my) / skyFocal);
    gl.uniform1f(u.uTimeSky, still ? 0 : t % 3600);
    gl.uniformMatrix3fv(u.uPatch, false, frame);
    gl.uniform4f(u.uEvent, (x - mx) / skyFocal, (my - y) / skyFocal, drift, kind);
    gl.uniform1f(u.uAge, kind < 0 ? 0 : (t - start) / events[kind][2]);
    return kind >= 0;
  };
}

export const SKY = `
uniform mat3 uStars,uPatch;
uniform vec4 uLens,uEvent;
uniform float uDusk,uTimeSky,uAge;
vec3 seed3(vec3 p){
  p=fract(p*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yxz+33.33);
  return fract((p.xxy+p.yxx)*p.zyx);
}
float cloud(vec2 p){
  vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(seed3(vec3(i,2)).x,seed3(vec3(i+vec2(1,0),2)).x,f.x),
    mix(seed3(vec3(i+vec2(0,1),2)).x,seed3(vec3(i+1.,2)).x,f.x),f.y);
}
vec3 stars(vec3 dir,float scale,float px){
  vec3 p=dir*scale,r=seed3(floor(p));
  vec3 v=(fract(p)-.2-.6*r)/(px*scale);
  float m=fract(r.z*357.1),power=m*m*m*m;
  float d=dot(v,v), core=exp(-d/(.42+.65*power));
  float pulse=1.+(.07+.24*r.x)*sin(r.x*377.+uTimeSky*(.63+1.7*r.y));
  return mix(vec3(.64,.79,1.),vec3(1.,.88,.69),r.y*r.y)*
    (core*(.44+1.07*power)+.085*power*exp(-d*.115))*pulse;
}
vec3 transient(vec3 dir,float px){
  if(uEvent.w<0.)return vec3(0.);
  vec3 q=dir*uPatch;
  if(q.z<.1)return vec3(0.);
  vec2 p=(q.xy/q.z-uEvent.xy)/px;
  float t=uAge,k=uEvent.w;
  if(k>4.5){
    float flash=smoothstep(0.,.17,t)*(1.-smoothstep(.17,1.,t));
    float d=length(p), ring=(d-54.*sqrt(t))/3.;
    vec2 rays=abs(p);
    float flare=exp(-min(rays.x,rays.y)*1.2-d*.046);
    return flash*(vec3(1.,.94,.84)*(exp(-d*.19)*2.4+flare*.45)+
      vec3(.38,.60,1.)*(exp(-d*.042)*.66+exp(-ring*ring)*.13));
  }
  vec3 c=vec3(0.);
  for(int i=0;i<7;i++){
    if(i>0&&k!=3.&&k!=4.)break;
    float f=float(i);
    vec3 r=seed3(vec3(f,3.,uEvent.x));
    float age=k==3.?t*3.2-f*.35:t;
    vec2 a=p,travel=vec2(uEvent.z/px,-abs(uEvent.z/px)*(.19+r.y*.09));
    if(k==3.)a-=(r.xy-.5)*abs(travel.x)*vec2(1.2,.27);
    if(k==4.&&i>0){
      age=(age-.53)/.47;
      a-=travel*.53;
      travel=travel*(.25+.27*r.x)+vec2(0.,(r.y-.5)*56.);
    }
    if(age<=0.||age>=1.)continue;
    vec2 delta=a-travel*age;
    float tail=clamp(-dot(delta,travel)/dot(travel,travel),0.,min(age,k==0.?.23:.43));
    float d=length(delta+travel*tail);
    float fade=smoothstep(0.,.12,age)*(1.-smoothstep(.58,1.,age));
    float radius=k==0.||i>0?.72:k==1.?1.:1.55;
    float streak=exp(-d*d/(radius*radius))+.21*exp(-d/(radius*3.));
    c+=(k==2.||k==4.?vec3(1.,.68,.31):vec3(.72,.88,1.))*fade*
      (streak*exp(-tail*10.)+.56*exp(-length(delta)/(radius*2.6)));
  }
  return c;
}
vec3 firmament(vec2 uv){
  vec3 dir=normalize(uStars*vec3(uv*uLens.xy-uLens.zw,1.));
  float px=uLens.y/uPage.y;
  float h=smoothstep(.04,.99,uv.y);
  vec3 sky=mix(vec3(.055,.081,.145),vec3(.019,.036,.096),h);
  sky+=vec3(.077,.069,.108)*exp(-pow(abs(uv.y-.49)*3.9,2.));
  vec2 field=vec2(dot(dir,vec3(.85,-.34,.41)),dot(dir,normalize(vec3(.36,.91,.015))));
  float dust=0.,amp=.48;
  vec2 a=field*8.;
  for(int i=0;i<6;i++){
    dust+=amp*cloud(a);
    a=mat2(1.63,1.24,-1.24,1.63)*a+2.7;
    amp*=.53;
  }
  float band=field.y-.06+.049*sin(field.x*5.)+.12*(dust-.5);
  float milk=exp(-band*band*77.)*(.20+3.15*dust*dust)*(1.-.55*exp(-1200.*band*band));
  // Keep the yard's feathered edges and foreground clear of sky detail.
  // Looking up reveals the sky all the way to the bottom of the frame.
  float visibility=max(smoothstep(.53,.81,uv.y),smoothstep(.015,.18,dir.y));
  sky+=visibility*(mix(vec3(.055,.10,.195),vec3(.18,.109,.186),dust)*milk+vec3(.027,.038,.066)*dust);
  sky+=smoothstep(.42,.97,uDusk)*visibility*(stars(dir,76.,px)+stars(dir,144.,px)*(.36+.52*milk)+transient(dir,px));
  return sky;
}
`;
