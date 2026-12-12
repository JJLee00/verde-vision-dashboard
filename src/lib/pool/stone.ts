// IDs also travel on patios. Keep the two unqualified pilot IDs intact.
export const colors = [
  {name:"ivory", source:"ivory", tint:[1,1,1]},
  {name:"silver", source:"silver", tint:[1,1,1]},
  {name:"gold", source:"ivory", tint:[1,.86,.62]},
  {name:"walnut", source:"ivory", tint:[.79,.70,.60]},
  {name:"noche", source:"silver", tint:[.75,.59,.47]},
  {name:"ash", source:"silver", tint:[.63,.66,.70]},
];
export const treatments = ["tumbled","brushed","honed"];
export const stoneKey = (name:string, finish="tumbled") => finish==="tumbled" ? name : name+"-"+finish;
export const stones = treatments.flatMap((finish,j)=>colors.map((c,i)=>{
  const base = c.source==="ivory" ? [234,214,181] : [189,186,181];
  const rgb = base.map((v,k)=>Math.round(v*c.tint[k]));
  return {...c, finish, id:stoneKey(c.name,finish), index:1+i+j*colors.length,
    label:[c.name,finish].map(s=>s[0].toUpperCase()+s.slice(1)).join(" · "),
    hex:"#"+rgb.map(v=>v.toString(16).padStart(2,"0")).join("")};
}));
const byId = new Map(stones.map(s=>[s.id,s]));
export const stoneFor = (id?:string) => id ? byId.get(id) : undefined;

// Physical tile repeats in metres, matching HardscapeArea and the paver unit layouts.
export const paving = [
  {style:"Paving Stones 081", key:"paver", size:.7232},
  {style:"Sierra Blend Cobble", key:"sierra", size:1.524},
  {style:"Travertine", key:"travertine", size:3.66},
  {style:"Flagstone", key:"flagstone", size:1.5},
  {style:"Artificial Turf", key:"turf", size:.5},
  {style:"Concrete", key:"concrete", size:2},
  {style:"Decomposed Granite", key:"dg", size:1},
];
export const pavingFor = (style:string) => paving.find(p=>p.style===style || p.key===style);
