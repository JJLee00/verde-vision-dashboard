#!/usr/bin/env node
// Regenerates src/lib/catalog.json from the Vision Pro app's hardcoded
// catalog (PlantItem.sampleCatalog). The app repo is the source of truth
// for which plants exist and what sizes they come in; this script keeps
// the dashboard's Prices grid and Plant Library in sync with it.
//
// It also reads the surface styles (HardscapeStyle, in HardscapeArea.swift
// beside PlantItem.swift) — their names only. Surface PRICES are the org's,
// typed on the Hardscape Prices page; see src/lib/surfaces.ts.
//
//   node scripts/gen-catalog.mjs [path/to/PlantItem.swift]
//
// Rerun (and commit the JSON) whenever a plant or a surface style is added
// to the app.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SWIFT_PATH =
  process.argv[2] ??
  join(
    process.env.HOME ?? "",
    "Verde-Vision/Test/Test/Models/PlantItem.swift"
  );

// Mirrors ContainerSize.SizeType in PlantItem.swift. An unknown case must
// fail the run — silent drops would silently drop grid rows.
const SIZE_RAW = {
  oneGallon: "1g",
  fiveGallon: "5g",
  fifteenGallon: "15g",
  twentyFourBox: '24" Box',
  thirtySixBox: '36" Box',
  fortyEightBox: '48" Box',
  sixtyBox: '60" Box',
  small: "Small",
  medium: "Medium",
  large: "Large",
  each: "Each",
};

// Canonical column order for the Prices grid.
const SIZE_ORDER = Object.values(SIZE_RAW);

// Mirrors PlantItem.Category.
const CATEGORY_RAW = {
  tree: "Tree",
  shrub: "Shrub",
  flower: "Flower",
  grass: "Grass",
  succulent: "Succulent",
  groundcover: "Groundcover",
  hardscape: "Hardscape",
  lighting: "Lighting",
  furniture: "Furniture",
};

// Mirror the app's care enums (raw values are display-ready strings).
const SUN_RAW = { fullSun: "Full Sun", partialShade: "Partial Shade", fullShade: "Full Shade" };
const WATER_RAW = { low: "Low", moderate: "Moderate", high: "High" };
const GROWTH_RAW = { slow: "Slow", moderate: "Moderate", fast: "Fast" };
const LIFESPAN_RAW = {
  annual: "Annual",
  perennial: "Perennial",
  shortLived: "Short-lived (3\u20135 yrs)",
  longLived: "Long-lived (25+ yrs)",
  veryLongLived: "Very long-lived (100+ yrs)",
};

// Matches the app's InventoryStore.normalizePriceKey so keys line up on
// both ends: lowercase, alphanumeric words, single-space joined.
function plantKey(name) {
  return (name.toLowerCase().match(/[a-z0-9]+/g) ?? []).join(" ");
}

const swift = readFileSync(SWIFT_PATH, "utf8");

const start = swift.indexOf("static let sampleCatalog");
if (start === -1) throw new Error("sampleCatalog not found in " + SWIFT_PATH);
const endMarker = swift.indexOf("extension SIMD3", start);
// Furniture made by the Asset Swarm lives in its own generated file beside
// PlantItem.swift (sampleCatalog appends it), in the same PlantItem( format.
const FURNITURE_PATH = join(dirname(SWIFT_PATH), "FurnitureCatalog.swift");
let furniture = "";
try {
  furniture = readFileSync(FURNITURE_PATH, "utf8");
} catch {
  // An app checkout from before the Furniture section: no furniture.
}
const body = swift.slice(start, endMarker === -1 ? undefined : endMarker) + "\n" + furniture;

const pieces = body.split(/PlantItem\(\s*\n/);
const allChunks = pieces.slice(1);
if (allChunks.length === 0) throw new Error("No PlantItem entries parsed");
// What's written just above each entry: the comment lines that end the piece
// before it. They belong to the entry below them, not the one above.
const above = new Map(
  allChunks.map((chunk, i) => [chunk, pieces[i].match(/(?:[ \t]*\/\/[^\n]*\n)*[ \t]*$/)[0]]),
);

// Hardscape surfaces (turf, paver styles) come from a factory whose name is
// an expression, not a literal — they bill per sq ft, not per container, so
// they are not catalog rows. Skip factory chunks; still fail on anything
// that has no name line at all.
const chunks = allChunks.filter((chunk) => {
  const nameLine = chunk.match(/name:\s*(.+)/)?.[1];
  if (!nameLine) throw new Error("PlantItem entry without a name line");
  return /^"/.test(nameLine.trim());
});

const plants = chunks.map((chunk) => {
  const name = chunk.match(/name:\s*"([^"]+)"/)?.[1];
  if (!name) throw new Error("PlantItem entry without a name");
  const botanicalName = chunk.match(/botanicalName:\s*"([^"]+)"/)?.[1] ?? null;
  const categoryCase = chunk.match(/category:\s*\.(\w+)/)?.[1];
  const category = CATEGORY_RAW[categoryCase];
  if (!category) throw new Error(`${name}: unknown category .${categoryCase}`);
  const thumbnail = chunk.match(/thumbnailName:\s*"([^"]+)"/)?.[1] ?? null;

  // modelName and heightMultiplier were read and discarded until the
  // dashboard could edit a design. Both are now load-bearing: a swap or a
  // resize has to write the mesh the app should render AND the scale that
  // goes with it. Scale is the container's heightMultiplier, and those are
  // per-plant — carrying the old plant's scale across a swap renders the new
  // species at the old one's proportions. They are per-SIZE because a plant
  // may ship a different mesh per container ("size ladders").
  const sizes = [
    ...chunk.matchAll(
      /ContainerSize\(type:\s*\.(\w+),\s*price:\s*([\d.]+),\s*heightMultiplier:\s*([\d.]+),\s*modelName:\s*"([^"]*)",\s*laborCost:\s*([\d.]+)/g
    ),
  ].map(([, typeCase, price, heightMultiplier, modelName, laborCost]) => {
    const size = SIZE_RAW[typeCase];
    if (!size) throw new Error(`${name}: unknown size .${typeCase}`);
    return {
      size,
      price: Number(price),
      laborCost: Number(laborCost),
      heightMultiplier: Number(heightMultiplier),
      modelName,
    };
  });
  if (sizes.length === 0) throw new Error(`${name}: no ContainerSize entries`);

  const num = (field) => {
    const m = chunk.match(new RegExp(field + String.raw`:\s*(-?[\d.]+)`));
    return m ? Number(m[1]) : null;
  };
  // Swift text may hold escaped quotes (4' 11\" long), which don't end it.
  const str = (field) => {
    const m = chunk.match(new RegExp(field + String.raw`:\s*"((?:[^"\\]|\\.)+)"`));
    return m ? m[1].replace(/\\(["'\\])/g, "$1") : null;
  };
  const enumCase = (field, map, label) => {
    const c = chunk.match(new RegExp(field + String.raw`:\s*\.(\w+)`))?.[1];
    if (!c) return null;
    if (!(c in map)) throw new Error(`${name}: unknown ${label} .${c}`);
    return map[c];
  };

  // Furniture states its footprint in a generated comment just above the
  // entry ("footprint-cm: 200 x 75"); plan symbols draw it as that rectangle.
  const footprint = above.get(chunk).match(/footprint-cm:\s*([\d.]+)\s*x\s*([\d.]+)/);
  if (category === "Furniture") {
    // A piece with no footprint, or one that isn't as wide as it says it is,
    // draws as the wrong thing on every plan: stop instead.
    if (!footprint) throw new Error(`${name}: no "footprint-cm: W x D" line above its entry`);
    const widthFt = Number(chunk.match(/matureWidthFt:\s*([\d.]+)/)?.[1]);
    const longFt = Math.max(Number(footprint[1]), Number(footprint[2])) / 30.48;
    if (!(Math.abs(widthFt - longFt) < 0.15)) {
      throw new Error(`${name}: matureWidthFt ${widthFt} isn't its footprint's longer side (${longFt.toFixed(1)} ft)`);
    }
  }

  return {
    key: plantKey(name),
    name,
    botanicalName,
    category,
    thumbnail,
    sizes,
    matureHeightFt: num("matureHeightFt"),
    matureWidthFt: num("matureWidthFt"),
    matureModelName: str("matureModelName"),
    matureHeightMultiplier: num("matureHeightMultiplier"),
    sun: enumCase("sun", SUN_RAW, "sun"),
    water: enumCase("water", WATER_RAW, "water"),
    origin: str("origin"),
    description: str("description"),
    coldToleranceFahrenheit: num("coldToleranceFahrenheit"),
    bloomPeriod: str("bloomPeriod"),
    growthRate: enumCase("growthRate", GROWTH_RAW, "growthRate"),
    lifespan: enumCase("lifespan", LIFESPAN_RAW, "lifespan"),
    ...(footprint ? { footprintCm: [Number(footprint[1]), Number(footprint[2])] } : {}),
  };
});

const dupes = plants.map((p) => p.key).filter((k, i, a) => a.indexOf(k) !== i);
if (dupes.length > 0) throw new Error("Duplicate plant keys: " + dupes);

// Default labor rate per size = the catalog's most common laborCost for
// that size (ghost placeholder in the Labor rates card).
const laborBysize = new Map();
for (const p of plants)
  for (const s of p.sizes) {
    const counts = laborBysize.get(s.size) ?? new Map();
    counts.set(s.laborCost, (counts.get(s.laborCost) ?? 0) + 1);
    laborBysize.set(s.size, counts);
  }
const laborDefaults = Object.fromEntries(
  [...laborBysize.entries()]
    .sort((a, b) => SIZE_ORDER.indexOf(a[0]) - SIZE_ORDER.indexOf(b[0]))
    .map(([size, counts]) => [
      size,
      [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0],
    ])
);

const usedSizes = SIZE_ORDER.filter((s) => laborBysize.has(s));

// ── Surface styles ─────────────────────────────────────────────
// HardscapeStyle's cases and raw values: the case names key the org's
// surface prices ("surface:<case>"), the raw values are what a design's
// hardscapeAreas carry.
const HARDSCAPE_PATH = join(dirname(SWIFT_PATH), "HardscapeArea.swift");
const hardscape = readFileSync(HARDSCAPE_PATH, "utf8");

const enumStart = hardscape.indexOf("enum HardscapeStyle");
if (enumStart === -1) throw new Error("HardscapeStyle not found in " + HARDSCAPE_PATH);
const enumCases = hardscape.slice(enumStart, hardscape.indexOf("var id:", enumStart));
const styleCases = [...enumCases.matchAll(/case\s+(\w+)\s*=\s*"([^"]+)"/g)];
if (styleCases.length === 0) throw new Error("No HardscapeStyle cases parsed");

const surfaces = styleCases.map(([, caseName, style]) => ({ case: caseName, style }));

const out = {
  source: "Verde-Vision app PlantItem.sampleCatalog (incl. FurnitureCatalog.swift)",
  generatedAt: new Date().toISOString().slice(0, 10),
  sizeOrder: usedSizes,
  laborDefaults,
  plants,
  surfaces,
};

const outPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../src/lib/catalog.json"
);
writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n");
console.log(
  `Wrote ${plants.length} plants (${usedSizes.length} sizes) and ${surfaces.length} surface styles to ${outPath}`
);
