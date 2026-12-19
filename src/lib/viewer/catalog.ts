// Species metadata for the living-blueprint viewer, keyed by the app's
// PlacedPlant.plantModelName.
//
// MATURE SPREAD IS NOT KEPT HERE. It is read from catalog.json, which is
// generated from the app's own PlantItem.sampleCatalog — the same figures
// the app prints in its info panel. It used to be written out below as
// well, and the two drifted: an Argentine Toothpick stood at ten feet here
// and three on the printed sheet of the same design. One number per plant,
// and the app owns it.
//
// What stays here is how a species is DRAWN — its glyph and its code —
// which is a drawing decision rather than a fact about the plant. The
// matureWidthFt written in each entry below is a fallback, used only for
// models the app no longer ships.
//
// renderHeightFt caps how tall the stylized glyph draws; several species
// have mature heights that would dwarf the drawing.
import appCatalog from "@/lib/catalog.json";

export type GlyphKind =
  | "tree"
  | "palm"
  | "saguaro"
  | "columnar"
  | "barrel"
  | "rosette"
  | "shrub"
  | "boulder"
  | "poolPrefab"
  | "light"
  | "furniture";

export type SpeciesMeta = {
  code: string; // short plan-symbol label, e.g. "HM"
  name: string;
  botanical?: string;
  kind: GlyphKind;
  matureHeightFt: number;
  matureWidthFt: number;
  renderHeightFt: number;
  // Built-in placeholder prices. NOT used for pricing since Oct 4 2026 —
  // every price comes from the org's grid (src/lib/price-book.ts), blank =
  // $0. Kept only so this hand-written table stays a straight copy.
  prices: Record<string, number>;
};

export const CATALOG: Record<string, SpeciesMeta> = {
  WhalesTongueAgave: {"code": "WTA", "name": "Whale's Tongue Agave", "botanical": "Agave ovatifolia", "kind": "rosette", "matureHeightFt": 3.116184801567258, "renderHeightFt": 3.116184801567258, "matureWidthFt": 5.412559535872592, "prices": {"5g": 0, "15g": 0}},
  OctopusAgave: {"code": "OA", "name": "Octopus Agave", "botanical": "Agave vilmoriniana", "kind": "rosette", "matureHeightFt": 3.8264375033341054, "renderHeightFt": 3.8264375033341054, "matureWidthFt": 7.809048171431375, "prices": {"5g": 0, "15g": 0, "24\" Box": 0}},
  FernLeafLavender: {"code": "FLL", "name": "Fern Leaf Lavender", "botanical": "Lavandula multifida", "kind": "shrub", "matureHeightFt": 4.539938993603041, "renderHeightFt": 4.539938993603041, "matureWidthFt": 4.016666666666667, "prices": {"1g": 0, "5g": 0}},
  EuphorbiaRoyleanaAR4: {"code": "ER", "name": "Euphorbia Royleana", "botanical": "Euphorbia Royleana", "kind": "rosette", "matureHeightFt": 4.8791465081876595, "renderHeightFt": 4.8791465081876595, "matureWidthFt": 3.0, "prices": {"5g": 0, "15g": 0, "24\" Box": 0}},
  EuphorbiaRoyleanaAR5: {"code": "ER", "name": "Euphorbia Royleana", "botanical": "Euphorbia Royleana", "kind": "rosette", "matureHeightFt": 4.8791465081876595, "renderHeightFt": 4.8791465081876595, "matureWidthFt": 3.0, "prices": {"5g": 0, "15g": 0, "24\" Box": 0}},
  EuphorbiaRoyleanaAR7: {"code": "ER", "name": "Euphorbia Royleana", "botanical": "Euphorbia Royleana", "kind": "rosette", "matureHeightFt": 4.8791465081876595, "renderHeightFt": 4.8791465081876595, "matureWidthFt": 3.0, "prices": {"5g": 0, "15g": 0, "24\" Box": 0}},
  "Aloe Vera": {
    code: "AV",
    name: "Aloe Vera",
    botanical: "Aloe barbadensis miller",
    kind: "rosette",
    matureHeightFt: 2,
    matureWidthFt: 2,
    renderHeightFt: 2,
    prices: { "5g": 55, "15g": 120 },
  },
  AgaveAmericana: {
    code: "AG",
    name: "Agave Americana",
    botanical: "Agave americana",
    kind: "rosette",
    matureHeightFt: 6,
    matureWidthFt: 8,
    renderHeightFt: 5,
    prices: { "5g": 70, "15g": 125 },
  },
  MexicanFencePost: {
    code: "MFP",
    name: "Mexican Fence Post",
    botanical: "Pachycereus marginatus",
    kind: "columnar",
    matureHeightFt: 10,
    matureWidthFt: 3,
    renderHeightFt: 9,
    prices: { "5g": 85, "15g": 180 },
  },
  HoneyMesquite: {
    code: "HM",
    name: "Honey Mesquite",
    botanical: "Prosopis glandulosa",
    kind: "tree",
    matureHeightFt: 15,
    matureWidthFt: 20,
    renderHeightFt: 15,
    prices: { "15g": 125, '24" Box': 275, '36" Box': 450, '48" Box': 750 },
  },
  Orange_Tree: {
    code: "OT",
    name: "Orange Tree",
    botanical: "Citrus sinensis",
    kind: "tree",
    matureHeightFt: 20,
    matureWidthFt: 15,
    renderHeightFt: 13,
    prices: { "15g": 150, '24" Box': 325, '36" Box': 550 },
  },
  GrayBoulder: {
    code: "RK",
    name: "Gray Boulder",
    botanical: "Granite, surface select",
    kind: "boulder",
    matureHeightFt: 3,
    matureWidthFt: 3,
    renderHeightFt: 2.4,
    prices: { Small: 95, Medium: 195, Large: 350 },
  },
  GoldenBarrel: {
    code: "GB",
    name: "Golden Barrel Cactus",
    botanical: "Echinocactus grusonii",
    kind: "barrel",
    matureHeightFt: 3,
    matureWidthFt: 2,
    renderHeightFt: 1.6,
    prices: { "5g": 65, "15g": 140 },
  },
  MexFanPalm: {
    code: "FP",
    name: "Mexican Fan Palm",
    botanical: "Washingtonia robusta",
    kind: "palm",
    matureHeightFt: 70,
    matureWidthFt: 10,
    renderHeightFt: 26,
    prices: { '24" Box': 295, '36" Box': 495, '48" Box': 795 },
  },
  SaguaroSpear: {
    code: "SG",
    name: "Saguaro",
    botanical: "Carnegiea gigantea",
    kind: "saguaro",
    matureHeightFt: 40,
    matureWidthFt: 3,
    renderHeightFt: 14,
    prices: { Small: 600, Medium: 900, Large: 1200 },
  },
  ArgentineToothpick: {
    code: "AT",
    name: "Argentine Toothpick",
    botanical: "Stetsonia coryne",
    kind: "columnar",
    matureHeightFt: 30,
    matureWidthFt: 10,
    renderHeightFt: 11,
    prices: { "15g": 185, '24" Box': 395 },
  },
  FlatBoulder: {
    code: "RKF",
    name: "Flat Boulder",
    botanical: "Granite, surface select",
    kind: "boulder",
    matureHeightFt: 1,
    matureWidthFt: 4,
    renderHeightFt: 1.1,
    prices: { Small: 75, Medium: 165, Large: 295 },
  },
  AZBoulder1: {
    code: "AZ1",
    name: "AZ Boulder",
    botanical: "Granite, surface select",
    kind: "boulder",
    matureHeightFt: 1,
    matureWidthFt: 4.5,
    renderHeightFt: 1,
    prices: { Small: 75, Medium: 165, Large: 295 },
  },
  SwimmingPool: {
    code: "SP",
    name: "Swimming Pool",
    kind: "poolPrefab",
    matureHeightFt: 3,
    matureWidthFt: 6,
    renderHeightFt: 0,
    prices: { Small: 32000, Large: 58000 },
  },
  NightUplight: {
    code: "UL",
    name: "Landscape Uplight",
    kind: "light",
    matureHeightFt: 0.7,
    matureWidthFt: 0.2,
    renderHeightFt: 0.7,
    prices: { Small: 45 },
  },
  NightFloodlight: {
    code: "FL",
    name: "Flood Light",
    kind: "light",
    matureHeightFt: 0.4,
    matureWidthFt: 0.3,
    renderHeightFt: 0.4,
    prices: { Small: 65 },
  },
  NightPathlight: {
    code: "PL",
    name: "Path Light",
    kind: "light",
    matureHeightFt: 1.5,
    matureWidthFt: 0.5,
    renderHeightFt: 1.5,
    prices: { Small: 38 },
  },
  TotemPole: {
    code: "TP",
    name: "Totem Pole Cactus",
    botanical: "Pachycereus schottii f. monstrosus",
    kind: "columnar",
    matureHeightFt: 12,
    matureWidthFt: 2,
    renderHeightFt: 10,
    prices: { "5g": 95, "15g": 195 },
  },
  AgaveTruncata: {
    code: "AGT",
    name: "Agave Truncata",
    botanical: "Agave parryi var. truncata",
    kind: "rosette",
    matureHeightFt: 2,
    matureWidthFt: 3,
    renderHeightFt: 2,
    prices: { "5g": 75, "15g": 145 },
  },
  TropicalAgave: {
    code: "TAG",
    name: "Tropical Agave",
    kind: "rosette",
    matureHeightFt: 3,
    matureWidthFt: 4,
    renderHeightFt: 3,
    prices: { "5g": 75, "15g": 145 },
  },
  Firebarrel: {
    code: "FB",
    name: "Fire Barrel Cactus",
    kind: "barrel",
    matureHeightFt: 3,
    matureWidthFt: 2,
    renderHeightFt: 1.6,
    prices: { "5g": 70, "15g": 150 },
  },
  AgaveGeminiflora: {
    code: "AGM",
    name: "Agave Geminiflora",
    kind: "rosette",
    matureHeightFt: 2,
    matureWidthFt: 3,
    renderHeightFt: 2,
    prices: { "5g": 70, "15g": 140 },
  },
  YellowBells: {
    code: "YB",
    name: "Yellow Bells",
    botanical: "Tecoma stans",
    kind: "shrub",
    matureHeightFt: 15,
    matureWidthFt: 10,
    renderHeightFt: 9,
    prices: { "5g": 65, "15g": 130 },
  },

  /* Species the Vision Pro app ships that this table was missing.
     Sizes come from PlantItem.swift; prices are blank because every
     price has come from the org's grid since Oct 4 2026. */
  PaloVerde: {
    code: "PV",
    name: "Blue Palo Verde",
    botanical: "Parkinsonia florida",
    kind: "tree",
    matureHeightFt: 30,
    matureWidthFt: 30,
    renderHeightFt: 24,
    prices: {},
  },
  TexasEbonyMd: {
    code: "TE",
    name: "Texas Ebony",
    botanical: "Ebenopsis ebano",
    kind: "tree",
    matureHeightFt: 30,
    matureWidthFt: 25,
    renderHeightFt: 22,
    prices: {},
  },
  TexasEbonySm: {
    code: "TE",
    name: "Texas Ebony",
    botanical: "Ebenopsis ebano",
    kind: "tree",
    matureHeightFt: 30,
    matureWidthFt: 25,
    renderHeightFt: 22,
    prices: {},
  },
  Vitex: {
    code: "CT",
    name: "Chaste Tree",
    botanical: "Vitex agnus-castus",
    kind: "tree",
    matureHeightFt: 20,
    matureWidthFt: 20,
    renderHeightFt: 17,
    prices: {},
  },
  MulgaAcaciaLg: {
    code: "MU",
    name: "Mulga",
    botanical: "Acacia aneura",
    kind: "tree",
    matureHeightFt: 20,
    matureWidthFt: 15,
    renderHeightFt: 16,
    prices: {},
  },
  MulgaAcaciaSm: {
    code: "MU",
    name: "Mulga",
    botanical: "Acacia aneura",
    kind: "tree",
    matureHeightFt: 20,
    matureWidthFt: 15,
    renderHeightFt: 16,
    prices: {},
  },
  Jojoba: {
    code: "JO",
    name: "Jojoba",
    botanical: "Simmondsia chinensis",
    kind: "shrub",
    matureHeightFt: 8,
    matureWidthFt: 8,
    renderHeightFt: 7,
    prices: {},
  },
  TexasSage: {
    code: "TX",
    name: "Texas Sage",
    botanical: "Leucophyllum frutescens",
    kind: "shrub",
    matureHeightFt: 8,
    matureWidthFt: 8,
    renderHeightFt: 7,
    prices: {},
  },
  GreenHopseed: {
    code: "GH",
    name: "Green Hopseed",
    botanical: "Dodonaea viscosa",
    kind: "shrub",
    matureHeightFt: 12,
    matureWidthFt: 8,
    renderHeightFt: 10,
    prices: {},
  },
  RedBirdOfParadise: {
    code: "RBP",
    name: "Red Bird of Paradise",
    botanical: "Caesalpinia pulcherrima",
    kind: "shrub",
    matureHeightFt: 8,
    matureWidthFt: 8,
    renderHeightFt: 7,
    prices: {},
  },
  LittleJohnBottlebrush: {
    code: "LJ",
    name: "Little John Bottlebrush",
    botanical: "Callistemon 'Little John'",
    kind: "shrub",
    matureHeightFt: 3,
    matureWidthFt: 4,
    renderHeightFt: 3,
    prices: {},
  },
  AloeFerox: {
    code: "ALF",
    name: "Aloe Ferox",
    botanical: "Aloe ferox",
    kind: "rosette",
    matureHeightFt: 10,
    matureWidthFt: 6,
    renderHeightFt: 8,
    prices: {},
  },
  BlackTipAgave: {
    code: "AGB",
    name: "Black Tip Agave",
    botanical: "Agave 'Black Tip'",
    kind: "rosette",
    matureHeightFt: 3,
    matureWidthFt: 6,
    renderHeightFt: 3,
    prices: {},
  },
  BlueGlowAgave: {
    code: "AGG",
    name: "Blue Glow Agave",
    botanical: "Agave 'Blue Glow'",
    kind: "rosette",
    matureHeightFt: 2,
    matureWidthFt: 3,
    renderHeightFt: 2,
    prices: {},
  },
  DesertSpoonLg: {
    code: "DSP",
    name: "Desert Spoon",
    botanical: "Dasylirion wheeleri",
    kind: "rosette",
    matureHeightFt: 5,
    matureWidthFt: 6,
    renderHeightFt: 5,
    prices: {},
  },
  DesertSpoonSm: {
    code: "DSP",
    name: "Desert Spoon",
    botanical: "Dasylirion wheeleri",
    kind: "rosette",
    matureHeightFt: 5,
    matureWidthFt: 6,
    renderHeightFt: 5,
    prices: {},
  },
  HesperaloeLg: {
    code: "RYU",
    name: "Red Yucca",
    botanical: "Hesperaloe parviflora",
    kind: "rosette",
    matureHeightFt: 5,
    matureWidthFt: 5,
    renderHeightFt: 5,
    prices: {},
  },
  HesperaloeMd: {
    code: "RYU",
    name: "Red Yucca",
    botanical: "Hesperaloe parviflora",
    kind: "rosette",
    matureHeightFt: 5,
    matureWidthFt: 5,
    renderHeightFt: 5,
    prices: {},
  },
  HesperaloeSm: {
    code: "RYU",
    name: "Red Yucca",
    botanical: "Hesperaloe parviflora",
    kind: "rosette",
    matureHeightFt: 5,
    matureWidthFt: 5,
    renderHeightFt: 5,
    prices: {},
  },
  YuccaRostrataMd: {
    code: "BYU",
    name: "Beaked Yucca",
    botanical: "Yucca rostrata",
    kind: "rosette",
    matureHeightFt: 12,
    matureWidthFt: 6,
    renderHeightFt: 10,
    prices: {},
  },
  YuccaRostrataSm: {
    code: "BYU",
    name: "Beaked Yucca",
    botanical: "Yucca rostrata",
    kind: "rosette",
    matureHeightFt: 12,
    matureWidthFt: 6,
    renderHeightFt: 10,
    prices: {},
  },
  MoroccanMound: {
    code: "MOM",
    name: "Moroccan Mound",
    botanical: "Euphorbia resinifera",
    kind: "rosette",
    matureHeightFt: 3,
    matureWidthFt: 5,
    renderHeightFt: 3,
    prices: {},
  },
  SantaRitaPricklyPear: {
    code: "SRP",
    name: "Santa Rita Prickly Pear",
    botanical: "Opuntia santa-rita",
    kind: "rosette",
    matureHeightFt: 5,
    matureWidthFt: 6,
    renderHeightFt: 5,
    prices: {},
  },
  Ocotillo: {
    code: "OCO",
    name: "Ocotillo",
    botanical: "Fouquieria splendens",
    kind: "rosette",
    matureHeightFt: 15,
    matureWidthFt: 12,
    renderHeightFt: 13,
    prices: {},
  },
  Firestick: {
    code: "FST",
    name: "Firestick",
    botanical: "Euphorbia tirucalli",
    kind: "rosette",
    matureHeightFt: 6,
    matureWidthFt: 4,
    renderHeightFt: 6,
    prices: {},
  },
  OrganPipe: {
    code: "OPC",
    name: "Organ Pipe Cactus",
    botanical: "Stenocereus thurberi",
    kind: "columnar",
    matureHeightFt: 16,
    matureWidthFt: 12,
    renderHeightFt: 14,
    prices: {},
  },
  MadagascarPalm: {
    code: "MDP",
    name: "Madagascar Palm",
    botanical: "Pachypodium lamerei",
    kind: "columnar",
    matureHeightFt: 15,
    matureWidthFt: 6,
    renderHeightFt: 13,
    prices: {},
  },
  PurpleLantana: {
    code: "LAP",
    name: "Purple Lantana",
    botanical: "Lantana montevidensis",
    kind: "shrub",
    matureHeightFt: 2,
    matureWidthFt: 6,
    renderHeightFt: 2,
    prices: {},
  },
  WhiteDawnLantana: {
    code: "LAW",
    name: "White Dawn Lantana",
    botanical: "Lantana 'White Dawn'",
    kind: "shrub",
    matureHeightFt: 2,
    matureWidthFt: 6,
    renderHeightFt: 2,
    prices: {},
  },
  YellowLantana: {
    code: "LAY",
    name: "Yellow Lantana",
    botanical: "Lantana 'New Gold'",
    kind: "shrub",
    matureHeightFt: 2,
    matureWidthFt: 6,
    renderHeightFt: 2,
    prices: {},
  },
};

// Furniture made by the Asset Swarm is described entirely by the app's
// catalog (category Furniture, one size), so its entries are derived here
// rather than written out: a short code from the name's initials, unique
// across the whole table.
for (const plant of appCatalog.plants) {
  if (plant.category !== "Furniture") continue;
  const used = new Set(Object.values(CATALOG).map((m) => m.code));
  const initials = plant.name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase())
    .join("")
    .slice(0, 3);
  let code = initials;
  for (let i = 2; used.has(code); i++) code = `${initials}${i}`;
  for (const size of plant.sizes ?? []) {
    if (!size.modelName || CATALOG[size.modelName]) continue;
    CATALOG[size.modelName] = {
      code,
      name: plant.name,
      kind: "furniture",
      matureHeightFt: plant.matureHeightFt ?? 3,
      matureWidthFt: plant.matureWidthFt ?? 3,
      renderHeightFt: plant.matureHeightFt ?? 3,
      prices: {},
    };
  }
}

/** Mature spread as the app states it, keyed by the model name a placement
 *  carries. Built once from the generated catalog. */
const APP_WIDTH_FT: Record<string, number> = appDims("matureWidthFt");

/** Mature height as the app states it. This replaces renderHeightFt, which
 *  was 29 hand-picked numbers overriding the real figure by anything from
 *  0.73 to 0.35 — trees shrunk by a fifth, a fan palm by nearly two thirds,
 *  boulders drawn TALLER than they are. A saguaro really does tower over a
 *  lantana, and the drawing is more use when it says so. */
const APP_HEIGHT_FT: Record<string, number> = appDims("matureHeightFt");

/** The largest scale the app places each model at: the size its catalog
 *  figures describe, for the things that don't grow. */
const APP_FULL_SCALE: Record<string, number> = (() => {
  const out: Record<string, number> = {};
  for (const plant of appCatalog.plants) {
    for (const size of plant.sizes ?? []) {
      if (size.modelName) out[size.modelName] = Math.max(out[size.modelName] ?? 0, size.heightMultiplier);
    }
  }
  return out;
})();

/** How large a placement draws against its catalog figures. A plant draws
 *  at its mature size whatever pot it went in as: that is what a planting
 *  plan shows. A boulder doesn't grow. A Small one is a smaller rock, so it
 *  draws at its own scale against the largest size, the one the catalog
 *  measures. BlueprintExporter's planRadiusFeet does the same in the app. */
export function sizeFactor(model: string, kind: GlyphKind, scale: number): number {
  const full = APP_FULL_SCALE[model];
  if (kind !== "boulder" || !full) return 1;
  return (scale || 1) / full;
}

function appDims(field: "matureWidthFt" | "matureHeightFt"): Record<string, number> {
  const out: Record<string, number> = {};
  for (const plant of appCatalog.plants) {
    const v = plant[field];
    if (typeof v !== "number") continue;
    if (plant.matureModelName) out[plant.matureModelName] = v;
    for (const size of plant.sizes ?? []) {
      if (size.modelName) out[size.modelName] = v;
    }
  }
  return out;
}

export function refreshPlantDimensions(models: string[], width: number | null, height: number | null) {
  for (const name of models) {
    if (width != null) APP_WIDTH_FT[name] = width;
    if (height != null) APP_HEIGHT_FT[name] = height;
  }
}

/** Meta for a model the catalog doesn't know yet (new scans land in the
 *  app before anyone updates this file). Draws a generic rosette at a
 *  modest size and shows the raw model name in the rail. */
export function speciesMeta(modelName: string): SpeciesMeta {
  const known = CATALOG[modelName];
  // The app's figure wins wherever it has one; the entry's own width is only
  // there for models the app has stopped shipping.
  const width = APP_WIDTH_FT[modelName];
  const height = APP_HEIGHT_FT[modelName];
  if (known) {
    if (width == null && height == null) return known;
    return {
      ...known,
      matureWidthFt: width ?? known.matureWidthFt,
      matureHeightFt: height ?? known.matureHeightFt,
      renderHeightFt: height ?? known.renderHeightFt,
    };
  }
  const code = modelName
    .replace(/[^A-Za-z]/g, "")
    .replace(/[a-z]/g, "")
    .slice(0, 3) || modelName.slice(0, 2).toUpperCase();
  return {
    code,
    name: modelName.replace(/[_-]/g, " "),
    kind: "rosette",
    matureHeightFt: 4,
    matureWidthFt: 4,
    renderHeightFt: 4,
    prices: {},
  };
}
