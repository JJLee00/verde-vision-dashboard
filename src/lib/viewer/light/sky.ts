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
    }
    // Treat yard zoom like moving closer. Orbit still turns the sky, but
    // the distant stars and meteor trails keep a fixed angular scale.
    const skyFocal = view.H * 1.32;
    const [mx, my] = view.mid ?? [view.W / 2, view.H / 2];
    const t = performance.now() / 1000;
    if (night && !next) next = t + 10 + Math.random() * 18;
    const trigger = preview?.dataset.trigger ?? "";
    const requested = Number(trigger.split(":")[0]);
    // Keep a meteor above the ridge when only a strip of sky is visible.
    const skyHeight = my + (view.focal * view.fw[1] - skyFocal * .095) / Math.max(.01, view.up[1]);
    if (night && skyHeight > view.H * .09 && (preview ? trigger && trigger !== lastTrigger && events[requested] : t >= next && !still)) {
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
      y = Math.min(y, skyHeight * .38);
      x = (x - mx) / skyFocal;
      y = (my - y) / skyFocal;
      drift = (sign * Math.min(view.W * 0.36, view.H * 0.61, skyHeight * 1.8)) / skyFocal;
    }
    if ((still && !preview) || (kind >= 0 && t - start > events[kind][2])) kind = -1;
    gl.uniformMatrix3fv(u.uStars, false, [...view.rt, ...view.up, ...view.fw]);
    gl.uniform4f(u.uLens, view.W / skyFocal, view.H / skyFocal, mx / skyFocal, (view.H - my) / skyFocal);
    gl.uniform1f(u.uTimeSky, still ? 0 : t % 3600);
    gl.uniform1f(u.uWind, still ? 0 : t * 0.004);
    gl.uniformMatrix3fv(u.uPatch, false, frame);
    gl.uniform4f(u.uEvent, x, y, drift, kind);
    gl.uniform1f(u.uAge, kind < 0 ? 0 : (t - start) / events[kind][2]);
    return kind >= 0;
  };
}

export const SKY = `
uniform mat3 uStars,uPatch;
uniform vec3 uSkySun;
flat in vec4 vSolar;
flat in vec2 vFlare;
uniform vec2 uRange;
uniform vec4 uLens,uEvent,uSoil;
uniform float uDusk,uTimeSky,uAge,uWind;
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
    vec2 a=p,travel=vec2(uEvent.z/px,-abs(uEvent.z/px)*(.19+(k==4.?.5:r.y)*.09));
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
    float radius=k==0.||i>0?.94:k==1.?1.14:1.55;
    float streak=exp(-d*d/(radius*radius))+.21*exp(-d/(radius*3.));
    c+=(k==2.||k==4.?vec3(1.,.68,.31):vec3(.72,.88,1.))*fade*
      (streak*exp(-tail*10.)*(1.-smoothstep(.15,.23,tail))+.43*exp(-length(delta)/(radius*3.4)));
  }
  return c;
}
vec3 firmament(vec2 uv,vec3 dir){
  float px=uLens.y/uPage.y;
  float h=smoothstep(.04,.99,uv.y);
  vec3 sky=mix(vec3(.068,.074,.092),vec3(.022,.025,.039),h);
  sky+=vec3(.104,.076,.079)*exp(-pow(abs(uv.y-.49)*3.9,2.));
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
  sky+=visibility*(mix(vec3(.068,.086,.116),vec3(.14,.108,.135),dust)*milk+vec3(.032,.036,.046)*dust);
  sky+=smoothstep(.42,.97,uDusk)*visibility*(stars(dir,76.,px)+stars(dir,144.,px)*(.36+.52*milk)+transient(dir,px));
  return sky;
}

// Sample a circle in noise space so the range joins up across north.
float ridge(vec2 p){
  float z=0., a=.054;
  for(int i=0;i<6;i++){
    z+=a*(1.-abs(2.*cloud(p)-1.));
    p=p*2.13+3.7;
    a*=.49;
  }
  return z;
}
vec3 daylight(vec3 ray){
  float h=max(ray.y,0.);
  vec3 blue=mix(vec3(1.,.89,.765),vec3(.60,.805,.945),smoothstep(.0,.20,h));
  blue=mix(blue,vec3(.21,.52,.82),smoothstep(.13,.72,h));
  if(h>.055){
    // Project thin cirrus onto a high plane, with a slow prevailing wind.
    vec2 p=ray.xz/(h+.055)*vec2(1.15,3.4);
    p+=vec2(1.,.25)*uWind;
    float mist=0.,amp=.51;
    for(int i=0;i<5;i++){
      mist+=amp*cloud(p);
      p=p*2.08+vec2(3.1,7.4);
      amp*=.49;
    }
    blue=mix(blue,vec3(1.,.976,.935),.74*smoothstep(.50,.83,mist)*smoothstep(.055,.2,h));
  }
  return blue;
}
// All lens distances are in screen heights, independent of aspect ratio.
float starburst(vec2 delta,float turn,float bloom){
  float d=length(delta);
  if(d>=.72) return 0.;
  float a=atan(delta.y,delta.x+.00001)+turn;
  float shimmer=.08*sin(uTimeSky*1.9+a*4.)+.06*sin(uTimeSky*3.1-a*6.);
  float blades=abs(cos(6.*a+.18+shimmer));
  float fine=abs(cos(10.*a+.48-shimmer));
  float rays=pow(blades,52.)*(.58+.42*cos(4.*a))+.38*pow(fine,120.);
  float halo=.56*exp(-d*14.)+.21*exp(-d*4.);
  return (halo*bloom+rays*.37*exp(-d*6.)*(1.+shimmer))*(1.-smoothstep(.35,.72,d));
}
vec3 lensFlare(vec3 color,vec2 uv,float clear,float strength){
  if(vSolar.w<=0.) return color;
  vec2 aspect=uLens.xy/uLens.y;
  vec2 centre=uLens.zw/uLens.xy;
  vec2 axis=(vFlare-centre)*aspect;
  vec2 q=(uv-vFlare)*aspect;
  float distanceToAxis=length(axis);
  float outside=length((vSolar.xy-clamp(vSolar.xy,0.,1.))*aspect);
  float side=smoothstep(0.,.09,outside);
  float burst=starburst(q,.09*dot(uStars[0],uSkySun),mix(.18,1.,side));
  // Horizontal lens streak follows the light on either side of the frame.
  float streak=.27*exp(-4.4*abs(q.x)-abs(q.y)*290.)+.12*exp(-4.*abs(q.x)-abs(q.y)*42.);
  vec3 glow=vec3(1.,.68,.26)*(burst+streak);
  // Reflections slide along the sun-to-centre line and merge as the
  // camera points straight at the sun.
  if(distanceToAxis>.04){
    vec2 dir=-axis/distanceToAxis;
    float along=dot(q,dir), across=dot(q,vec2(-dir.y,dir.x));
    vec4 centres=vec4(.27,.42,.49,.71)*distanceToAxis;
    vec4 radii=vec4(.018,.034,.011,.054);
    vec4 r=sqrt((along-centres)*(along-centres)+across*across)/radii;
    vec4 discs=1.-smoothstep(vec4(.44),vec4(1.18),r);
    float ring=1.-smoothstep(.0,.15,abs(r.w-.94));
    float thread=.08*exp(-abs(across)*165.-3.5*abs(along));
    vec3 ghosts=vec3(1.,.65,.26)*(.21*discs.x+.27*discs.z+thread)
               +vec3(1.,.40,.24)*(.14*discs.y+.05*discs.w+.078*ring);
    glow+=ghosts*smoothstep(.04,.44,distanceToAxis)*strength;
  }
  return color+glow*vSolar.w*strength*mix(.65,1.,clear);
}
// Carry the yard's small gravel beyond the mesh without extra geometry.
float looseGravel(vec2 p,float pixel){
  if(pixel>.13) return 0.;
  vec2 cell=p*3.8;
  vec3 r=seed3(vec3(floor(cell),13.));
  vec2 q=fract(cell)-.5-(r.xy-.5)*.54;
  float radius=.038+.103*r.z*r.z*r.z;
  float blur=max(.012,pixel*1.8);
  vec2 sun=normalize(uSkySun.xz);
  float shadow=1.-smoothstep(radius-blur,radius+blur,length(q+sun*radius*.64));
  float cover=1.-smoothstep(radius-blur,radius+blur,length(q));
  float face=.15*clamp(dot(q,sun)/radius,-1.,1.)+.16*(r.x-.48);
  return mix(-.18*shadow,face,cover)*(1.-smoothstep(.022,.13,pixel));
}
// Ray-plane intersection in metres. Keep the grain anchored to the world
// while the camera moves, and filter it out as the pixel footprint grows.
vec3 desertFloor(vec3 ray,vec3 base){
  float slope=max(-ray.y,.0001);
  float range=uSoil.y/slope;
  float footprint=range*uLens.y/(uPage.y*uSoil.w*slope);
  vec2 p=uSoil.xz+ray.xz*min(range,1600.);
  float rolls=cloud(p*.046)+.5*cloud(p*.137+7.)-.75;
  float soil=rolls*.053;
  soil+=.041*(cloud(p*.71)-.5)*(1.-smoothstep(.3,1.5,footprint));
  soil+=.035*(cloud(p*2.4)-.5)*(1.-smoothstep(.08,.5,footprint));
  float pixel=footprint*sqrt(slope);
  float distant=smoothstep(12.,52.,range);
  #ifdef PAINTED_DESERT
  vec3 grit=vec3(0.);
  #else
  vec3 grit=soilGrain(p,pixel*(1.+4.*distant))+looseGravel(p,pixel)* (1.-distant);
  #endif
  float haze=max(1.-smoothstep(.0,.042,slope),smoothstep(40.,340.,range));
  // Low, irregular washes break up the flat band beneath the mountains.
  float bank=cloud(p*.019+3.)+.38*cloud(p*.056);
  float wash=smoothstep(.5,.93,bank)*smoothstep(18.,80.,range);
  // Match the sunlit yard after its colour grade. Keep broad washes centred
  // on that tan so zooming out doesn't reveal a darker, pink perimeter.
  vec3 sand=vec3(.884,.738,.594)+(soil-.018*(wash-.45))*vec3(.87,1.,1.04)+grit*1.12;
  #ifdef PAINTED_DESERT
    sand=PAINTED_DESERT+soil*.35;
  #endif
  soil-=.066*wash;
  vec3 moon=vec3(.118,.12,.143)+soil*.48+grit*.23;
  vec3 basin=mix(sand,moon,uDusk);
  // Atmospheric colour belongs near the horizon, even in a high orbit.
  float dayHaze=1.-smoothstep(0.,.065,slope);
  return mix(basin,base,mix(dayHaze,haze,uDusk));
}
vec3 skyline(vec2 uv,vec3 skyRay,float h,float edge,vec3 base){
  vec3 day=vec3(0.),night=vec3(0.);
  if(uDusk<1.) day=daylight(skyRay);
  if(uDusk>0.) night=firmament(uv,skyRay);
  if(h<.22){
    vec2 bearing=normalize(skyRay.xz);
    float farPeak=ridge(bearing*5.)*.90+.006;
    float nearPeak=ridge(bearing*8.+19.)*.67-.003;
    vec2 cover=1.-smoothstep(vec2(farPeak,nearPeak)-edge,vec2(farPeak,nearPeak)+edge,vec2(h));
    float haze=smoothstep(-.025,.055,h);
    day=mix(day,vec3(.735,.71,.74),cover.x*haze);
    night=mix(night,vec3(.129,.124,.151),cover.x*smoothstep(-.03,.012,h));
    // Four Peaks sits between the distant range and the near foothills,
    // fixed to the opening bearing. Broad shoulders, a deeper
    // central saddle and the high eastern pair follow the reference profile.
    float x=dot(bearing,vec2(-uRange.y,uRange.x));
    if(dot(bearing,uRange)>.8){
      // Elevations traced across the reference skyline at even intervals.
      // Keep the offset saddles and foothills in one continuous silhouette.
      const float profile[65]=float[65](
         42.,44.,46.,47.,46.,47.,51.,52.,55.,56.,59.,62.,64.,65.,67.,69.,
         72.,74.,76.,77.,77.,75.,75.,77.,80.,88.,94.,90.,92.,96.,93.,90.,
         85.,92.,99.,97.,93.,97.,99.,100.,96.,92.,86.,83.,81.,79.,82.,85.,
         84.,80.,77.,75.,71.,68.,66.,65.,62.,58.,54.,50.,48.,46.,44.,41.,38.);
      // Catmull-Rom interpolation rounds the crests without flattening the saddles.
      float at=clamp(x*88.+32.,1.,62.999);
      int i=int(at);
      float t=fract(at);
      vec4 p=vec4(profile[i-1],profile[i],profile[i+1],profile[i+2]);
      float crest=p.y+.5*t*(p.z-p.x+t*(dot(p,vec4(2.,-5.,4.,-1.))+t*dot(p,vec4(-1.,3.,-3.,1.))));
      // Small breaks in the two saddles and the split crown of the third peak.
      // Leave the broad right summit and long shoulders smooth.
      vec4 cuts=abs(at-vec4(27.60,31.24,34.52,35.56));
      crest-=dot(1.-smoothstep(vec4(0.),vec4(.24,.36,.21,.24),cuts),vec4(2.,2.8,2.2,1.6));
      float summit=.00110*crest+.028*(ridge(bearing*35.)-.05);
      float mask=(1.-smoothstep(summit-edge,summit+edge,h))*smoothstep(.80,.93,dot(bearing,uRange));
      day=mix(day,vec3(.676,.667,.725),mask*haze);
      night=mix(night,vec3(.101,.103,.13),mask);
    }
    day=mix(day,vec3(.61,.62,.70),cover.y*haze);
    night=mix(night,vec3(.068,.073,.095),cover.y*smoothstep(-.03,.012,h));
  }
  return mix(base,mix(day,night,uDusk),smoothstep(0.,.022,h));
}
vec3 landscape(vec2 uv,vec3 paper,float clear){
  vec2 plane=uv*uLens.xy-uLens.zw;
  // The ground uses the yard camera. Anchor the range at its horizon,
  // keeping the apparent height of the peaks independent of yard zoom.
  vec3 ray=uStars*vec3(plane,uSoil.w);
  vec3 skyRay=normalize(uStars*vec3(plane,1.));
  float h=ray.y/length(vec3(plane,1.));
  float edge=1.25*uLens.y/uPage.y;
  vec3 base=mix(vec3(.88,.796,.731),vec3(.093,.094,.115),uDusk);
  vec3 scene=base;
  if(h<edge) scene=desertFloor(normalize(ray),base);
  if(h>-edge) scene=mix(scene,skyline(uv,skyRay,h,edge,base),smoothstep(-edge,edge,h));
  if(vSolar.z>0.){
    float d=length((uv-vSolar.xy)*uLens.xy/uLens.y);
    float px=1./uPage.y;
    float disc=1.-smoothstep(vSolar.z-px,vSolar.z+px,d);
    scene=mix(scene,vec3(1.,1.,.966),(1.-uDusk)*disc);
    scene+=vec3(1.,.64,.20)*(.47*exp(-d*32.)+.19*exp(-d*6.))*vSolar.w;
  }
  // Let the backing beneath the labels follow the sky above the horizon.
  float sky=smoothstep(-.045,.04,h);
  vec3 backing=mix(paper,vec3(.97,.95,.91),sky);
  return mix(scene,backing,mix(.58,.32,sky)*(1.-clear)*(1.-uDusk))*(1.-.44*(1.-clear)*uDusk);
}
`;
