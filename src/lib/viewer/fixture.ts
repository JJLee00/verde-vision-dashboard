// Dev-only sample ProjectFile for /viewer/fixture (guarded to
// NODE_ENV=development in the page). Mirrors what the Vision Pro app
// uploads: LOCAL coordinates in meters, Y up. Lets the viewer be built
// and reviewed without touching the shared Supabase project.

import type { ProjectFileJSON, LocalPoint } from "./types";

const FT = 0.3048; // ft → m

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(n++).padStart(12, "0")}`;

const pt = (xFt: number, zFt: number): LocalPoint => ({
  id: id(),
  positionX: xFt * FT,
  positionY: 0,
  positionZ: zFt * FT,
});

const place = (
  model: string,
  xFt: number,
  zFt: number,
  container: string,
  scale = 1
) => ({
  id: id(),
  plantModelName: model,
  positionX: xFt * FT,
  positionY: 0,
  positionZ: zFt * FT,
  rotationX: 0,
  rotationY: 0,
  rotationZ: 0,
  rotationW: 1,
  scaleX: scale,
  scaleY: scale,
  scaleZ: scale,
  containerType: container,
});

export const FIXTURE_PROJECT: ProjectFileJSON = {
  projectName: "Rio Verde Residence (sample)",
  createdDate: "2026-07-14T17:00:00Z",
  clientEmail: "demo@useverdevision.com",
  boundaryPoints: [
    pt(-31, 10),
    pt(-24, 24),
    pt(20, 24),
    pt(31, 14),
    pt(31, -24),
    pt(-31, -24),
  ],
  boundaryIsClosed: true,
  featurePolygons: [
    {
      id: id(),
      featureType: "House",
      vertices: [pt(-31, -24), pt(-2, -24), pt(-2, -12), pt(-31, -12)],
    },
    {
      id: id(),
      featureType: "Patio",
      vertices: [pt(-2, -24), pt(14, -24), pt(14, -10), pt(-2, -10)],
    },
    {
      id: id(),
      featureType: "Walkway",
      vertices: [pt(9, -10), pt(13, -10), pt(13, 0), pt(9, 0)],
    },
    {
      id: id(),
      featureType: "Pool",
      vertices: [
        pt(13, 1.5),
        pt(27, 1.5),
        pt(28, 0),
        pt(28, -6),
        pt(27, -7.5),
        pt(13, -7.5),
        pt(12, -6),
        pt(12, 0),
      ],
    },
  ],
  hardscapeAreas: [
    {
      id: id(),
      style: "decomposedGranite",
      vertices: [pt(-30, 12), pt(-14, 16), pt(-16, 22), pt(-28, 20)],
    },
  ],
  removalMarkers: [
    {
      id: id(),
      positionX: 17 * FT,
      positionY: 0,
      positionZ: 18 * FT,
      radiusMeters: 0.45,
      heightMeters: 0.6,
    },
  ],
  placements: [
    place("HoneyMesquite", -18, 14, '36" Box', 6),
    place("Orange_Tree", 25, -16, '24" Box', 0.75),
    place("MexFanPalm", 10, 4, '36" Box', 1.5),
    place("MexFanPalm", 27, -12.5, '36" Box', 1.5),
    place("SaguaroSpear", -10, 6, "Medium", 1.5),
    place("MexicanFencePost", -27, 4, "15g", 0.6),
    place("MexicanFencePost", -25.2, 1, "15g", 0.6),
    place("ArgentineToothpick", 4, 18, "15g", 0.15),
    place("GoldenBarrel", 0, -4, "5g"),
    place("GoldenBarrel", 3, -6, "5g"),
    place("GoldenBarrel", 1.5, -8, "15g", 1.3),
    place("GoldenBarrel", 5.2, -3, "5g"),
    place("Aloe Vera", -6, -9, "5g", 0.5),
    place("Aloe Vera", -4, -11, "5g", 0.5),
    place("Aloe Vera", -7.5, -11.5, "15g"),
    place("AgaveAmericana", -16, -4, "15g", 0.7),
    place("AgaveAmericana", 8, 12, "15g", 0.7),
    place("GrayBoulder", -22, 18, "Medium", 2),
    place("GrayBoulder", 24, 7, "Large", 4),
    place("FlatBoulder", 8, -13, "Medium", 0.7),
    place("NightPathlight", 11, -2, "Small"),
    place("NightUplight", -19, 12, "Small"),
    // One of every plan symbol, so the whole set can be judged at once.
    // Keep them clear of the house rectangle (x -31..-2, z -24..-12):
    // it is drawn over the planting, and nine of these used to sit under it.
    place("TexasEbonyMd", -4, 19, '36" Box'),
    place("PaloVerde", 15, 20, '36" Box'),
    place("MulgaAcaciaLg", 26, 16, '24" Box'),
    place("Vitex", -24, 8, '24" Box'),
    place("YellowBells", -28, 1, "15g"),
    place("TexasSage", -26, -5, "15g"),
    place("GreenHopseed", -21, -9, "15g"),
    place("Jojoba", -30, -9, "15g"),
    place("LittleJohnBottlebrush", -29, -14, "5g"),
    place("DesertSpoonLg", -29, -4, "15g"),
    place("AgaveTruncata", -30, 15, "15g"),
    place("BlackTipAgave", -12, -6, "15g"),
    place("BlueGlowAgave", -10, -13, "5g"),
    place("YuccaRostrataMd", -22, -13, "15g"),
    place("AloeFerox", 1, -16, "15g"),
    place("HesperaloeMd", 17, 15, "5g"),
    place("Ocotillo", 21, 11, "15g"),
    place("OrganPipe", 27, 10, "15g"),
    place("SantaRitaPricklyPear", 18, 6, "5g"),
    place("MoroccanMound", 6, 9, "5g"),
    place("TotemPole", 2, 4, "15g"),
    place("Firebarrel", -2, -1, "5g"),
    place("MadagascarPalm", -12, 2, "15g"),
    place("Firestick", -8, 7, "5g"),
    place("AZBoulder1", -18, 9, "Medium"),
    place("PurpleLantana", 23, -14, "5g"),
    place("YellowLantana", 27, -19, "5g"),
    place("WhiteDawnLantana", 18, -19, "5g"),
    // A drift at real planting spacing — groundcover is specified as a mass,
    // not as individuals, and the symbols have to read as one when they meet.
    place("YellowLantana", 20.5, -8, "5g"),
    place("YellowLantana", 22.8, -8.8, "5g"),
    place("PurpleLantana", 24.6, -7.2, "5g"),
    place("YellowLantana", 22.2, -6.3, "5g"),
    place("PurpleLantana", 26.4, -8.4, "5g"),
    place("WhiteDawnLantana", 25.1, -5.6, "5g"),
    place("NightFloodlight", 4, -12, "Small"),
  ],
  northHeadingDegrees: null,
};

// Open planting beds for checking beam direction, coverage and overlap.
export function lightingFixture(total=12): ProjectFileJSON {
  const wash=(x:number,z:number)=>({...place("NightFloodlight",x,z,"Small"),rotationY:1,rotationW:0});
  return {...FIXTURE_PROJECT, projectName:"Solana",removalMarkers:[],
    houseLooks:{[FIXTURE_PROJECT.featurePolygons![0].id]:{roof:"hip",tile:"#a25d42",wall:"#e2d4b9",
      openings:[
        {wall:0,kind:"wide",at:1.8}, {wall:0,kind:"slider",at:5.5},
        {wall:2,kind:"wide",at:2}, {wall:2,kind:"door",at:5.6},
      ]}},
    placements:[
      wash(-24,-6),wash(-10,-6),
      place("MexicanFencePost",-17,-8,"15g"),
      place("NightUplight",-17,-10,"Small"),
      place("OrganPipe",-5,6,"15g"),
      place("GoldenBarrel",-9,7,"15g"),
      place("GoldenBarrel",-7,9,"5g"),
      place("AZBoulder1",-10,4,"Medium"),
      place("AloeFerox",4,-9,"15g"),
      place("AgaveAmericana",-22,6,"15g"),
      place("YellowLantana",-15,11,"5g"),
      place("PurpleLantana",4,8,"5g"),
      place("MexicanFencePost",23,7,"15g"),
      place("YellowLantana",20,10,"5g"),
      place("GoldenBarrel",18,13,"5g"),
      place("GoldenBarrel",21,14,"5g"),
      place("NightUplight",-5,4,"Small"),
      place("AgaveAmericana",16,8,"15g"),
      place("NightUplight",16,6,"Small"),
      ...[-8,-4,0,4,8,12,16].map((z,i)=>place("NightPathlight",i%2?9:13,z,"Small")),
      ...Array.from({length:Math.max(0,total-12)},(_,i)=>place("NightPathlight",-28+i%10*4,Math.floor(i/10)*3-10,"Small")),
    ]};
}
