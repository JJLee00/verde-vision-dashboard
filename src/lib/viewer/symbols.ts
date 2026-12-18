// Plan symbols — the marks a plant draws on the ground.
//
// A symbol is never artwork: it is an EDGE (a radius function r(theta), in
// [0,1]) plus an optional INTERIOR (radial leaves, branching limbs, or
// stipple) plus a centre mark. The same definition is meant to drive the
// blueprint PDF in the visionOS app and this viewer, so that plan mode here
// and the printed sheet are the same drawing.
//
// And it does: `npm run gen:plan-symbols` writes this table out as
// Test/Test/Blueprint/plan-symbols.json in the app, whose PDF exporter draws
// from it with a line-for-line port of drawPlanSymbol below. Change a symbol
// here → rerun that, commit the JSON in the app. `npm run check:plan-symbols`
// fails while the app's copy is behind. Change how a symbol is DRAWN (this
// file's drawing code, not the table) → change PlanSymbols.swift to match.
//
// Keyed by PlacedPlant.plantModelName, with a fallback derived from the
// viewer catalog's GlyphKind so a model nobody has classified yet still
// draws something sensible.
//
// A SYMBOL IS ONE DRAWING AT EVERY SIZE. Interiors used to be skipped below
// a projected radius, and the stipple was counted from the plant's size on
// screen — so detail blinked in and out as the camera moved and a plant was
// not the same mark twice. Everything here is now decided by the symbol
// itself, never by how large it happens to be rendered. The cost is that a
// small symbol is denser than it would otherwise be; the gain is that the
// drawing holds still.

import appCatalog from "@/lib/catalog.json";
import furniturePlans from "./furniture/plan.json";

export type EdgeKind =
  | "plain"
  | "poly"
  | "none"
  | "double"
  | "broken"
  | "scallop"
  | "tooth"
  | "spiky"
  | "notch"
  | "lumpy"
  | "cluster"
  | "pads"
  | "wand"
  | "uplight"
  | "flood"
  | "pathlight";

/** A line segment in unit-symbol space: x1, y1, x2, y2, each in [-1,1]. */
export type Seg = [number, number, number, number];

/** A tapering limb: start x, y and half-width, then the same at the far end,
 *  which is rounded off. Widths are fractions of the symbol's radius. */
export type Limb = [number, number, number, number, number, number];

export type Interior =
  | { kind: "radial"; n: number; thick: number; inner: number; outer: number }
  | { kind: "lines"; segs: Seg[]; fine?: Seg[] }
  | { kind: "limbs"; limbs: Limb[] }
  | { kind: "branch"; limbs: number; depth: number; spread: number }
  | { kind: "tex"; density: number };

export type CentreMark = "dot" | "plus" | "hub" | "none";

export type PlanSymbol = {
  edge: EdgeKind;
  /** bump / tooth / point count, or how many circles in a cluster */
  n: number;
  /** how deep those bumps cut, 0..1 */
  d: number;
  interior?: Interior;
  centre: CentreMark;
  /** dashed outline, for groundcover masses */
  dash?: [number, number];
  /** cluster: a dot per stem */
  stems?: boolean;
  /** cluster: pulled in tight, for a mound rather than a ring */
  tight?: boolean;
  /** edge "poly": the outline's own vertices, unit radius, drawn as given.
   *  A list, because some marks are several closed shapes rather than one
   *  silhouette — an artichoke agave is four overlapping leaves. */
  polys?: [number, number][][];
  /** weight of the `lines` interior's `fine` set, against the main one.
   *  Defaults to the 0.6 most of the drawings use. */
  fineScale?: number;
  /** centre mark radius as a fraction of the symbol's, when the drawing
   *  calls for its own. A barrel's areole is a quarter of the plant. */
  centreR?: number;
};

/* ---------- edges: r(theta) in [0,1] ---------- */

export function edgeRadius(sym: PlanSymbol, t: number): number {
  const { edge, n, d } = sym;
  switch (edge) {
    case "none":
      return 1;
    case "poly":
      if (!sym.polys) return 1;
      return Math.max(...sym.polys.map((ring) => polyRadius(ring, t)));
    case "scallop":
      return 1 - d + d * (0.5 + 0.5 * Math.cos(n * t));
    case "tooth":
      return 1 - d * (((t * n) / (2 * Math.PI)) % 1);
    case "spiky": {
      const f = ((t * n) / (2 * Math.PI)) % 1;
      return 1 - d + d * Math.pow(1 - Math.abs(2 * f - 1), 2);
    }
    case "notch": {
      const f = ((t * n) / (2 * Math.PI)) % 1;
      return 1 - d * Math.exp(-Math.pow(f - 0.5, 2) / 0.004);
    }
    case "lumpy":
      return (
        1 -
        d * 0.5 +
        d * 0.5 * (Math.sin(n * t + 0.7) + 0.6 * Math.sin(2.3 * n * t)) * 0.5
      );
    default:
      return 1;
  }
}

/** Where the ray at angle `t` leaves an explicit outline. Lets a hand-drawn
 *  polygon answer the same r(theta) question the generated edges do, so the
 *  generic callers (canopy discs, stipple clipping) keep working. */
function polyRadius(poly: [number, number][], t: number): number {
  const dx = Math.cos(t);
  const dy = Math.sin(t);
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    const ex = bx - ax;
    const ey = by - ay;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const u = (ax * ey - ay * ex) / den; // distance along the ray
    const v = (ax * dy - ay * dx) / den; // position along the edge, 0..1
    if (u >= 0 && v >= 0 && v <= 1) return u;
  }
  return 1;
}

/* ---------- stable per-plant jitter ---------- */

export function rngFor(seed: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return function () {
    h += 0x6d2b79f5;
    let v = h;
    v = Math.imul(v ^ (v >>> 15), v | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- hand-drawn artwork ---------- */

// Agave Americana — traced from agave-symbol.svg (800x800 box, tips at r=370),
// normalised to unit radius. Eight leaves: the outline, the fold down the
// middle of each leaf and the split between them, then the shoulder creases.
// Kept exactly as supplied, including the slight asymmetry of the hand trace.

const AGAVE_OUTLINE: [number, number][] = [
  [0, -1], [0.1216, -0.3243], [0.6892, -0.7162], [0.3649, -0.1486],
  [1, 0], [0.3649, 0.1486], [0.7162, 0.7162], [0.1216, 0.3378],
  [0, 1], [-0.1351, 0.3649], [-0.7162, 0.6757], [-0.3378, 0.1486],
  [-1, 0], [-0.3243, -0.1486], [-0.6892, -0.7297], [-0.1351, -0.3243],
];

// Leaf splits (centre to each valley) and the long centre folds (centre to
// each tip) — the SVG draws both at stroke-width 5.
const AGAVE_FOLDS: Seg[] = [
  [0, 0, -0.1351, -0.3243], [0, 0, 0.1216, -0.3243], [0, 0, 0.3649, -0.1486],
  [0, 0, 0.3649, 0.1486], [0, 0, 0.1216, 0.3378], [0, 0, -0.1351, 0.3649],
  [0, 0, -0.3378, 0.1486], [0, 0, -0.3243, -0.1486], [0, 0, 0, -1],
  [0, 0, 0, 1], [0, 0, -0.6892, -0.7297], [0, 0, 0.7162, 0.7162],
  [0, 0, -1, 0], [0, 0, 1, 0], [0, 0, -0.7162, 0.6757],
  [0, 0, 0.6892, -0.7162],
];

// Shoulder creases — stroke-width 3 in the SVG, so 0.6 of the main weight.
const AGAVE_SHOULDERS: Seg[] = [
  [-0.1351, -0.3243, 0, -0.6892], [0, -0.6892, 0.1216, -0.3243],
  [0.1216, -0.3243, 0.4595, -0.4865], [0.4595, -0.4865, 0.3649, -0.1486],
  [0.3649, -0.1486, 0.6892, 0], [0.6892, 0, 0.3649, 0.1486],
  [0.3649, 0.1486, 0.4459, 0.4595], [0.4459, 0.4595, 0.1216, 0.3378],
  [0.1216, 0.3378, 0, 0.6757], [0, 0.6757, -0.1351, 0.3649],
  [-0.1351, 0.3649, -0.4595, 0.4459], [-0.4595, 0.4459, -0.3378, 0.1486],
  [-0.3378, 0.1486, -0.6757, 0], [-0.6757, 0, -0.3243, -0.1486],
  [-0.3243, -0.1486, -0.4595, -0.473], [-0.4595, -0.473, -0.1351, -0.3243],
];

// Agave Truncata — traced from agave-truncata-symbol.svg (800x800 box),
// normalised so the mark exactly fills a unit radius. An artichoke agave is
// not a star: it is four broad overlapping leaves seen from above, with the
// tips of the rank behind showing in the gaps between them. The leaves are
// curves in the source, flattened to points here because every vertex is
// projected onto the ground individually — a canvas bezier would be drawn
// in screen space and would not lie flat.

const TRUNCATA_LEAVES: [number, number][][] = [
  [
    [0, 0], [-0.0029, -0.0414], [-0.0048, -0.0856], [-0.006, -0.1321],
    [-0.0067, -0.1801], [-0.0075, -0.2289], [-0.0087, -0.2778], [-0.0105, -0.3261],
    [-0.0135, -0.3731], [-0.0179, -0.418], [-0.0241, -0.4603], [-0.0324, -0.4992],
    [-0.0433, -0.5339], [-0.061, -0.5707], [-0.0854, -0.6019], [-0.1166, -0.628],
    [-0.1545, -0.6494], [-0.1992, -0.6666], [-0.2507, -0.68], [-0.3092, -0.6902],
    [-0.3747, -0.6975], [-0.4471, -0.7024], [-0.5267, -0.7053], [-0.6133, -0.7067],
    [-0.7071, -0.7071], [-0.7067, -0.6133], [-0.7053, -0.5267], [-0.7024, -0.4471],
    [-0.6975, -0.3747], [-0.6902, -0.3092], [-0.68, -0.2507], [-0.6666, -0.1992],
    [-0.6494, -0.1545], [-0.628, -0.1166], [-0.6019, -0.0854], [-0.5707, -0.061],
    [-0.5339, -0.0433], [-0.4992, -0.0324], [-0.4603, -0.0241], [-0.418, -0.0179],
    [-0.3731, -0.0135], [-0.3261, -0.0105], [-0.2778, -0.0087], [-0.2289, -0.0075],
    [-0.1801, -0.0067], [-0.1321, -0.006], [-0.0856, -0.0048], [-0.0414, -0.0029],
  ],
  [
    [0, 0], [0.0029, -0.0414], [0.0048, -0.0856], [0.006, -0.1321],
    [0.0067, -0.1801], [0.0075, -0.2289], [0.0087, -0.2778], [0.0105, -0.3261],
    [0.0135, -0.3731], [0.0179, -0.418], [0.0241, -0.4603], [0.0324, -0.4992],
    [0.0433, -0.5339], [0.061, -0.5707], [0.0854, -0.6019], [0.1166, -0.628],
    [0.1545, -0.6494], [0.1992, -0.6666], [0.2507, -0.68], [0.3092, -0.6902],
    [0.3747, -0.6975], [0.4471, -0.7024], [0.5267, -0.7053], [0.6133, -0.7067],
    [0.7071, -0.7071], [0.7067, -0.6133], [0.7053, -0.5267], [0.7024, -0.4471],
    [0.6975, -0.3747], [0.6902, -0.3092], [0.68, -0.2507], [0.6666, -0.1992],
    [0.6494, -0.1545], [0.628, -0.1166], [0.6019, -0.0854], [0.5707, -0.061],
    [0.5339, -0.0433], [0.4992, -0.0324], [0.4603, -0.0241], [0.418, -0.0179],
    [0.3731, -0.0135], [0.3261, -0.0105], [0.2778, -0.0087], [0.2289, -0.0075],
    [0.1801, -0.0067], [0.1321, -0.006], [0.0856, -0.0048], [0.0414, -0.0029],
  ],
  [
    [0, 0], [0.0414, 0.0029], [0.0856, 0.0048], [0.1321, 0.006],
    [0.1801, 0.0067], [0.2289, 0.0075], [0.2778, 0.0087], [0.3261, 0.0105],
    [0.3731, 0.0135], [0.418, 0.0179], [0.4603, 0.0241], [0.4992, 0.0324],
    [0.5339, 0.0433], [0.5707, 0.061], [0.6019, 0.0854], [0.628, 0.1166],
    [0.6494, 0.1545], [0.6666, 0.1992], [0.68, 0.2507], [0.6902, 0.3092],
    [0.6975, 0.3747], [0.7024, 0.4471], [0.7053, 0.5267], [0.7067, 0.6133],
    [0.7071, 0.7071], [0.6133, 0.7067], [0.5267, 0.7053], [0.4471, 0.7024],
    [0.3747, 0.6975], [0.3092, 0.6902], [0.2507, 0.68], [0.1992, 0.6666],
    [0.1545, 0.6494], [0.1166, 0.628], [0.0854, 0.6019], [0.061, 0.5707],
    [0.0433, 0.5339], [0.0324, 0.4992], [0.0241, 0.4603], [0.0179, 0.418],
    [0.0135, 0.3731], [0.0105, 0.3261], [0.0087, 0.2778], [0.0075, 0.2289],
    [0.0067, 0.1801], [0.006, 0.1321], [0.0048, 0.0856], [0.0029, 0.0414],
  ],
  [
    [0, 0], [-0.0414, 0.0029], [-0.0856, 0.0048], [-0.1321, 0.006],
    [-0.1801, 0.0067], [-0.2289, 0.0075], [-0.2778, 0.0087], [-0.3261, 0.0105],
    [-0.3731, 0.0135], [-0.418, 0.0179], [-0.4603, 0.0241], [-0.4992, 0.0324],
    [-0.5339, 0.0433], [-0.5707, 0.061], [-0.6019, 0.0854], [-0.628, 0.1166],
    [-0.6494, 0.1545], [-0.6666, 0.1992], [-0.68, 0.2507], [-0.6902, 0.3092],
    [-0.6975, 0.3747], [-0.7024, 0.4471], [-0.7053, 0.5267], [-0.7067, 0.6133],
    [-0.7071, 0.7071], [-0.6133, 0.7067], [-0.5267, 0.7053], [-0.4471, 0.7024],
    [-0.3747, 0.6975], [-0.3092, 0.6902], [-0.2507, 0.68], [-0.1992, 0.6666],
    [-0.1545, 0.6494], [-0.1166, 0.628], [-0.0854, 0.6019], [-0.061, 0.5707],
    [-0.0433, 0.5339], [-0.0324, 0.4992], [-0.0241, 0.4603], [-0.0179, 0.418],
    [-0.0135, 0.3731], [-0.0105, 0.3261], [-0.0087, 0.2778], [-0.0075, 0.2289],
    [-0.0067, 0.1801], [-0.006, 0.1321], [-0.0048, 0.0856], [-0.0029, 0.0414],
  ],
];

const TRUNCATA_TIPS: Seg[] = [
  [-0.3896, -0.7071, 0, -0.9957],
  [0, -0.9957, 0.3896, -0.7071],
  [0.7071, -0.3896, 0.9957, 0],
  [0.9957, 0, 0.7071, 0.3896],
  [0.3896, 0.7071, 0, 0.9957],
  [0, 0.9957, -0.3896, 0.7071],
  [-0.7071, 0.3896, -0.9957, 0],
  [-0.9957, 0, -0.7071, -0.3896],
];

const TRUNCATA_FOLDS: Seg[] = [
  [-0.7071, -0.7071, 0.7071, 0.7071],
  [0.7071, -0.7071, -0.7071, 0.7071],
];

// Honey Mesquite — traced from mesquite-symbol.svg. One canopy section,
// repeated on the quarter turns: a mesquite reads as a few big soft masses
// with gaps between them, not as one outline. Normalised to a unit radius.
//
// The source draws the section with 481 points, roughly one every 2.5 units
// of 800. Simplified to 101 by Douglas-Peucker at 0.6 units, which is 0.03 pt
// on a printed symbol and a third of a pixel at the viewer's deepest zoom —
// every undulation of the edge survives, and four sections cost 400 points
// per plant per frame instead of 1,900.

const MESQUITE_SECTION: [number, number][] = [
  [0.0123, -0.0879], [0.0036, -0.1429], [-0.0275, -0.2055], [-0.0439, -0.2641],
  [-0.0588, -0.2832], [-0.0962, -0.312], [-0.1087, -0.3251], [-0.1161, -0.3399],
  [-0.1241, -0.3842], [-0.1328, -0.3987], [-0.1471, -0.4108], [-0.182, -0.4319],
  [-0.1943, -0.4445], [-0.2002, -0.466], [-0.1964, -0.5101], [-0.1993, -0.5268],
  [-0.2077, -0.5412], [-0.2308, -0.5673], [-0.2371, -0.5828], [-0.2347, -0.6077],
  [-0.2067, -0.677], [-0.2028, -0.7303], [-0.1946, -0.7557], [-0.1711, -0.7902],
  [-0.0819, -0.8949], [-0.0426, -0.9314], [0.0123, -0.9717], [0.0312, -0.9737],
  [0.0893, -0.9897], [0.1182, -0.9887], [0.1368, -0.9822], [0.1814, -0.959],
  [0.1995, -0.9533], [0.2184, -0.9516], [0.2685, -0.956], [0.2976, -0.9527],
  [0.3236, -0.9393], [0.3628, -0.9078], [0.3795, -0.8987], [0.3977, -0.8934],
  [0.4477, -0.8879], [0.4667, -0.8829], [0.4914, -0.8678], [0.5308, -0.8222],
  [0.5453, -0.81], [0.5622, -0.8012], [0.6101, -0.7862], [0.6357, -0.7719],
  [0.6547, -0.7496], [0.6788, -0.7055], [0.6907, -0.6907], [0.7055, -0.6788],
  [0.7496, -0.6547], [0.7719, -0.6357], [0.7862, -0.6101], [0.8012, -0.5622],
  [0.81, -0.5453], [0.8222, -0.5308], [0.8678, -0.4914], [0.8829, -0.4667],
  [0.8879, -0.4477], [0.8934, -0.3977], [0.8987, -0.3795], [0.9078, -0.3628],
  [0.9393, -0.3236], [0.9527, -0.2976], [0.956, -0.2685], [0.9516, -0.2184],
  [0.9533, -0.1995], [0.959, -0.1814], [0.9822, -0.1368], [0.9887, -0.1182],
  [0.9897, -0.0893], [0.9737, -0.0312], [0.9717, -0.0123], [0.9314, -0.0673],
  [0.901, -0.1008], [0.7692, -0.2115], [0.7364, -0.2263], [0.6893, -0.2292],
  [0.6706, -0.2332], [0.6146, -0.2571], [0.5885, -0.2623], [0.5673, -0.2554],
  [0.5366, -0.229], [0.5215, -0.2223], [0.504, -0.2211], [0.466, -0.2248],
  [0.4445, -0.219], [0.4319, -0.2066], [0.4108, -0.1717], [0.3987, -0.1574],
  [0.3842, -0.1488], [0.3399, -0.1407], [0.3251, -0.1334], [0.312, -0.1209],
  [0.2832, -0.0834], [0.2641, -0.0685], [0.2055, -0.0521], [0.1429, -0.021],
  [0.0879, -0.0123],
];

/** The same ring on all four quarter turns. */
const quarters = (ring: [number, number][]): [number, number][][] =>
  [0, 1, 2, 3].map((k) => {
    const a = (k * Math.PI) / 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return ring.map(([x, y]) => [x * c - y * s, x * s + y * c] as [number, number]);
  });

// Golden Barrel — from golden-barrel-symbol.svg. That drawing is exactly
// regular, so it is generated from its own figures rather than stored as 72
// points: 36 teeth on five degree steps from straight up, alternating the
// full radius with 0.915149 of it, six ribs on the sixties, and a solid
// centre at 0.0909. Rebuilt this way every vertex lands within a thousandth
// of a unit of the source — the shape IS the arithmetic.

// Mulga Acacia — from mulga-symbol.svg, which is not an outline at all: it
// is 156 filled tapering branches dividing down to twigs, with no ring round
// them. The gaps between the twig ends ARE the edge of the canopy.
//
// The source draws each branch as a quad and each joint as its own circle.
// Every one of those circles turns out to sit exactly on its branch's far
// end, at exactly that end's half-width — it is the round cap, not an extra
// mark. So this keeps the skeleton instead: start and end, each with a
// width, 156 of them. Half the numbers, and the drawing is identical.

const MULGA_LIMBS: Limb[] = [
  [0,0,0.0384,-0.1182,-0.3748,0.0192], [-0.1182,-0.3748,0.0192,-0.4159,-0.5261,0.0089],
  [-0.4158,-0.5261,0.0089,-0.5787,-0.5574,0.0044], [-0.5787,-0.5574,0.0044,-0.7876,-0.5362,0.003],
  [-0.7876,-0.5362,0.003,-0.8287,-0.4915,0.0024], [-0.7876,-0.5362,0.0029,-0.8062,-0.5489,0.0024],
  [-0.7876,-0.5362,0.003,-0.7636,-0.5927,0.0024], [-0.5787,-0.5573,0.0044,-0.6245,-0.7397,0.003],
  [-0.6245,-0.7397,0.003,-0.6912,-0.6813,0.0024], [-0.6245,-0.7397,0.003,-0.6443,-0.7632,0.0024],
  [-0.6245,-0.7397,0.003,-0.5466,-0.7826,0.0024], [-0.4158,-0.5261,0.0089,-0.293,-0.8109,0.0044],
  [-0.293,-0.8109,0.0044,-0.439,-0.8294,0.003], [-0.439,-0.8294,0.0029,-0.515,-0.8534,0.0024],
  [-0.439,-0.8294,0.0029,-0.4498,-0.8498,0.0024], [-0.439,-0.8294,0.0029,-0.4079,-0.8879,0.0024],
  [-0.293,-0.8109,0.0044,-0.2511,-0.9105,0.003], [-0.2511,-0.9105,0.003,-0.3254,-0.9098,0.0024],
  [-0.2511,-0.9105,0.0029,-0.254,-0.9211,0.0024], [-0.2511,-0.9105,0.003,-0.1927,-0.9772,0.0024],
  [-0.1182,-0.3748,0.0192,0.0866,-0.6828,0.0089], [0.0866,-0.6828,0.0089,-0.0202,-0.8572,0.0044],
  [-0.0202,-0.8572,0.0044,-0.1093,-0.9175,0.003], [-0.1093,-0.9176,0.0029,-0.1591,-0.9407,0.0024],
  [-0.1093,-0.9175,0.0029,-0.1167,-0.9802,0.0024], [-0.1093,-0.9176,0.003,-0.0673,-0.966,0.0024],
  [-0.0202,-0.8572,0.0044,0.0414,-0.9233,0.0029], [0.0414,-0.9233,0.003,0.0098,-0.9881,0.0024],
  [0.0414,-0.9233,0.003,0.0445,-0.9916,0.0024], [0.0414,-0.9233,0.003,0.0767,-0.9598,0.0024],
  [0.0866,-0.6828,0.0089,0.2287,-0.8379,0.0044], [0.2287,-0.8379,0.0044,0.1535,-0.903,0.003],
  [0.1534,-0.903,0.003,0.1102,-0.9826,0.0024], [0.1535,-0.903,0.003,0.1609,-0.9471,0.0024],
  [0.1535,-0.903,0.003,0.2186,-0.9555,0.0024], [0.2287,-0.8379,0.0044,0.3236,-0.8804,0.0029],
  [0.3236,-0.8804,0.0029,0.2802,-0.9158,0.0024], [0.3236,-0.8804,0.003,0.3391,-0.9224,0.0024],
  [0.3236,-0.8804,0.003,0.3945,-0.9134,0.0024], [0,0,0.0384,0.3306,-0.1334,0.0192],
  [0.3306,-0.1334,0.0192,0.5103,-0.374,0.0089], [0.5103,-0.374,0.0089,0.501,-0.6513,0.0044],
  [0.501,-0.6513,0.0044,0.4697,-0.819,0.003], [0.4697,-0.819,0.003,0.4373,-0.8838,0.0024],
  [0.4696,-0.819,0.003,0.4807,-0.8382,0.0024], [0.4697,-0.819,0.003,0.525,-0.7979,0.0024],
  [0.501,-0.6513,0.0044,0.6585,-0.7059,0.003], [0.6585,-0.7059,0.003,0.6048,-0.7359,0.0024],
  [0.6585,-0.7059,0.0029,0.6673,-0.7153,0.0024], [0.6585,-0.7059,0.0029,0.7152,-0.6759,0.0024],
  [0.5103,-0.374,0.0089,0.7578,-0.3876,0.0044], [0.7578,-0.3876,0.0044,0.7802,-0.4978,0.003],
  [0.7802,-0.4978,0.0029,0.7488,-0.6021,0.0024], [0.7802,-0.4978,0.0029,0.8122,-0.5182,0.0024],
  [0.7802,-0.4979,0.003,0.8596,-0.4245,0.0024], [0.7578,-0.3876,0.0044,0.8679,-0.2793,0.0029],
  [0.8679,-0.2793,0.0029,0.9182,-0.3739,0.0024], [0.8679,-0.2793,0.003,0.93,-0.2993,0.0024],
  [0.8679,-0.2793,0.0029,0.9622,-0.2314,0.0024], [0.3306,-0.1334,0.0192,0.6526,0.1685,0.0089],
  [0.6526,0.1685,0.0089,0.8021,0.003,0.0044], [0.8021,0.003,0.0044,0.9432,-0.0729,0.003],
  [0.9431,-0.0729,0.0029,0.9628,-0.1235,0.0024], [0.9431,-0.0729,0.0029,0.9523,-0.0736,0.0024],
  [0.9431,-0.0729,0.003,0.9553,-0.0256,0.0024], [0.8021,0.003,0.0044,0.9126,0.0508,0.003],
  [0.9126,0.0508,0.003,0.9767,0.0147,0.0024], [0.9126,0.0508,0.003,0.9626,0.0535,0.0024],
  [0.9126,0.0508,0.003,0.9549,0.0921,0.0024], [0.6526,0.1685,0.0089,0.8134,0.2491,0.0044],
  [0.8134,0.2491,0.0044,0.9122,0.1949,0.0029], [0.9122,0.1949,0.0029,0.9675,0.1417,0.0024],
  [0.9122,0.1949,0.0029,0.9544,0.2039,0.0024], [0.9122,0.1949,0.003,0.9359,0.2647,0.0024],
  [0.8134,0.2491,0.0044,0.8601,0.411,0.003], [0.8601,0.411,0.003,0.8938,0.3569,0.0024],
  [0.8601,0.411,0.0029,0.8722,0.4168,0.0024], [0.8601,0.411,0.003,0.8375,0.4702,0.0024],
  [0,0,0.0384,0.0936,0.3197,0.0192], [0.0936,0.3197,0.0192,0.3536,0.5385,0.0089],
  [0.3536,0.5385,0.0089,0.6079,0.5789,0.0044], [0.6079,0.5789,0.0044,0.7325,0.5932,0.003],
  [0.7325,0.5932,0.003,0.8089,0.5335,0.0024], [0.7325,0.5932,0.003,0.7762,0.6286,0.0024],
  [0.7325,0.5932,0.0029,0.703,0.6932,0.0024], [0.6079,0.5789,0.0044,0.5548,0.7374,0.003],
  [0.5547,0.7374,0.003,0.6415,0.7403,0.0024], [0.5548,0.7374,0.003,0.5868,0.78,0.0024],
  [0.5548,0.7374,0.003,0.5317,0.8188,0.0024], [0.3536,0.5385,0.0089,0.3009,0.7834,0.0044],
  [0.3009,0.7834,0.0044,0.3701,0.8531,0.003], [0.3701,0.8531,0.0029,0.4448,0.865,0.0024],
  [0.3701,0.8531,0.0029,0.3882,0.8949,0.0024], [0.3701,0.8531,0.003,0.3292,0.9198,0.0024],
  [0.3009,0.7834,0.0044,0.2086,0.8718,0.003], [0.2086,0.8718,0.003,0.2763,0.9236,0.0024],
  [0.2086,0.8718,0.0029,0.2324,0.9709,0.0024], [0.2086,0.8718,0.003,0.1765,0.9748,0.0024],
  [0.0936,0.3197,0.0192,-0.1442,0.6538,0.0089], [-0.1442,0.6538,0.0089,0.0023,0.8347,0.0044],
  [0.0024,0.8347,0.0044,0.0745,0.9287,0.0029], [0.0745,0.9287,0.003,0.1354,0.9852,0.0024],
  [0.0745,0.9287,0.003,0.0784,0.9774,0.0024], [0.0745,0.9287,0.003,0.0234,0.9983,0.0024],
  [0.0024,0.8347,0.0044,-0.0864,0.9614,0.003], [-0.0864,0.9614,0.003,-0.041,0.9903,0.0024],
  [-0.0864,0.9614,0.003,-0.0853,0.949,0.0024], [-0.0864,0.9614,0.003,-0.1342,0.9677,0.0024],
  [-0.1442,0.6538,0.0089,-0.3273,0.7431,0.0044], [-0.3273,0.7431,0.0044,-0.2917,0.9109,0.0029],
  [-0.2917,0.9109,0.0029,-0.2309,0.944,0.0024], [-0.2917,0.9109,0.003,-0.2911,0.9089,0.0024],
  [-0.2917,0.9109,0.003,-0.3623,0.9074,0.0024], [-0.3273,0.7431,0.0044,-0.4331,0.8307,0.0029],
  [-0.4331,0.8307,0.003,-0.3919,0.8811,0.0024], [-0.4331,0.8307,0.0029,-0.4476,0.8583,0.0024],
  [-0.4331,0.8307,0.003,-0.5048,0.8369,0.0024], [0,0,0.0384,-0.4034,0.0455,0.0192],
  [-0.4034,0.0455,0.0192,-0.5068,0.4373,0.0089], [-0.5068,0.4373,0.0089,-0.6056,0.6089,0.0044],
  [-0.6056,0.6089,0.0044,-0.5693,0.7193,0.003], [-0.5693,0.7193,0.003,-0.5665,0.7835,0.0024],
  [-0.5693,0.7193,0.003,-0.6003,0.7586,0.0024], [-0.5693,0.7193,0.003,-0.639,0.7391,0.0024],
  [-0.6056,0.6089,0.0044,-0.6793,0.6402,0.003], [-0.6793,0.6402,0.003,-0.6589,0.705,0.0024],
  [-0.6793,0.6402,0.0029,-0.6968,0.6567,0.0024], [-0.6793,0.6402,0.0029,-0.7416,0.615,0.0024],
  [-0.5068,0.4373,0.0089,-0.7423,0.3456,0.0044], [-0.7423,0.3456,0.0044,-0.7698,0.4888,0.0029],
  [-0.7698,0.4888,0.0029,-0.8128,0.5793,0.0024], [-0.7698,0.4888,0.003,-0.8348,0.53,0.0024],
  [-0.7698,0.4888,0.003,-0.8357,0.4699,0.0024], [-0.7423,0.3456,0.0044,-0.8622,0.3458,0.003],
  [-0.8622,0.3458,0.003,-0.8796,0.4243,0.0024], [-0.8622,0.3458,0.003,-0.9003,0.361,0.0024],
  [-0.8622,0.3458,0.003,-0.9288,0.3009,0.0024], [-0.4034,0.0455,0.0192,-0.6142,-0.1075,0.0089],
  [-0.6142,-0.1075,0.0089,-0.8318,0.0843,0.0044], [-0.8318,0.0843,0.0044,-0.9511,0.1515,0.003],
  [-0.9511,0.1515,0.0029,-0.9736,0.214,0.0024], [-0.9511,0.1515,0.0029,-0.9588,0.1527,0.0024],
  [-0.9511,0.1515,0.003,-0.9759,0.0974,0.0024], [-0.8318,0.0843,0.0044,-0.9501,-0.0061,0.003],
  [-0.9501,-0.0061,0.0029,-0.9865,0.0605,0.0024], [-0.9501,-0.0061,0.003,-0.9718,-0.0063,0.0024],
  [-0.9501,-0.0061,0.0029,-0.9642,-0.0716,0.0024], [-0.6143,-0.1075,0.0089,-0.8028,-0.2871,0.0044],
  [-0.8028,-0.2871,0.0044,-0.8912,-0.203,0.003], [-0.8912,-0.203,0.003,-0.9516,-0.1503,0.0024],
  [-0.8912,-0.203,0.003,-0.9366,-0.2134,0.0024], [-0.8912,-0.2031,0.003,-0.9118,-0.2734,0.0024],
  [-0.8028,-0.2871,0.0044,-0.857,-0.3696,0.003], [-0.857,-0.3696,0.003,-0.9116,-0.3372,0.0024],
  [-0.857,-0.3696,0.003,-0.9124,-0.3935,0.0024], [-0.857,-0.3696,0.003,-0.8687,-0.4305,0.0024],
];

// Lantana — from lantana.svg. A scalloped rim with tapering spokes running
// out from the crown, and no two spokes the same length.
//
// The rim is exactly regular, so it is generated: 28 scallops, each a
// quadratic from one rim point to the next through a control pulled in to
// 0.89697, every point landing within a hundredth of a unit of the source.
// Flattened to five samples a scallop, which at plan size is a point every
// tenth of a millimetre. Only the spokes are hand-placed, so only the spokes
// are stored — and they are the same tapering limb the mulga is built from,
// run to nothing at the tip.

const LANTANA_RIM: [number, number][] = (() => {
  const N = 28;
  const ctrl = 296 / 330;
  const at = (k: number, r: number): [number, number] => {
    const a = -Math.PI / 2 + (k * Math.PI * 2) / N;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const out: [number, number][] = [];
  for (let k = 0; k < N; k++) {
    const p0 = at(k, 1);
    const c = at(k + 0.5, ctrl);
    const p1 = at(k + 1, 1);
    for (let i = 0; i < 5; i++) {
      const t = i / 5;
      const m = 1 - t;
      out.push([
        m * m * p0[0] + 2 * m * t * c[0] + t * t * p1[0],
        m * m * p0[1] + 2 * m * t * c[1] + t * t * p1[1],
      ]);
    }
  }
  return out;
})();

const LANTANA_SPOKES: Limb[] = [
  [0,-0.0212,0.0152,0,-0.5303,0], [0.0112,-0.018,0.0288,0.5235,-0.8378,0],
  [0.0189,-0.0096,0.0288,0.8802,-0.4485,0], [0.0211,0.0018,0.0197,0.3925,0.0343,0],
  [0.0136,0.0163,0.0273,0.4578,0.5455,0], [0,0.0212,0.0152,0,0.5303,0],
  [-0.0109,0.0182,0.0303,-0.5072,0.8442,0], [-0.0202,0.0066,0.0288,-0.8905,0.2894,0],
  [-0.0212,0,0.0136,-0.3091,0,0], [-0.0147,-0.0153,0.0273,-0.5052,-0.5232,0],
];

/** The three lantanas are one drawing. They are told apart by the dash on
 *  the rim, which is what already distinguished them and what survives a
 *  monochrome print — colour would not. */
const LANTANA = (dash: [number, number]): PlanSymbol => ({
  edge: "poly",
  n: 28,
  d: 0,
  polys: [LANTANA_RIM],
  interior: { kind: "limbs", limbs: LANTANA_SPOKES },
  centre: "dot",
  centreR: 0.0485,
  dash,
});

const MULGA: PlanSymbol = {
  edge: "none",
  n: 0,
  d: 0,
  interior: { kind: "limbs", limbs: MULGA_LIMBS },
  centre: "dot",
  centreR: 0.0414,
};

const GOLDEN_BARREL_RING: [number, number][] = Array.from(
  { length: 72 },
  (_, i): [number, number] => {
    const a = -Math.PI / 2 + (i * Math.PI) / 36;
    const r = i % 2 === 0 ? 1 : 0.915149;
    return [Math.cos(a) * r, Math.sin(a) * r];
  },
);

// Drawn at 5 against the outline's 4 in the source. They carry the symbol's
// main weight here; a quarter more on a rib is not a difference a plan holds.
const GOLDEN_BARREL_RIBS: Seg[] = Array.from({ length: 6 }, (_, k): Seg => {
  const a = -Math.PI / 2 + (k * Math.PI) / 3;
  return [0, 0, Math.cos(a), Math.sin(a)];
});

const GOLDEN_BARREL: PlanSymbol = {
  edge: "poly",
  n: 36,
  d: 0,
  polys: [GOLDEN_BARREL_RING],
  interior: { kind: "lines", segs: GOLDEN_BARREL_RIBS },
  centre: "dot",
  centreR: 0.0909,
};

const MESQUITE: PlanSymbol = {
  edge: "poly",
  n: 4,
  d: 0,
  polys: quarters(MESQUITE_SECTION),
  centre: "dot",
};

const AGAVE_TRUNCATA: PlanSymbol = {
  edge: "poly",
  n: 4,
  d: 0,
  polys: TRUNCATA_LEAVES,
  interior: { kind: "lines", segs: TRUNCATA_TIPS, fine: TRUNCATA_FOLDS },
  fineScale: 0.8, // the folds are 4 against the outlines' 5
  centre: "dot",
};

const AGAVE_STAR: PlanSymbol = {
  edge: "poly",
  n: 8,
  d: 0,
  polys: [AGAVE_OUTLINE],
  interior: { kind: "lines", segs: AGAVE_FOLDS, fine: AGAVE_SHOULDERS },
  centre: "dot",
};

// Aloe Vera — from a pencil sketch (Oct 26 2026). Eight long leaves meeting
// at the crown, each its own closed outline, and nothing else: no folds and
// no centre mark, because the sixteen edges running together ARE the centre.
//
// The sketch is a photo of a notebook page, so its leaves are as long as the
// camera's angle made them. Only the leaf is taken from it — its half-width
// measured at 21 stations along all sixteen sides. The leaf is a kite with a
// soft shoulder: a straight side out from the crown, a straight side in to
// the tip, and a smooth minimum of the two between. Fitted to the stations
// within 0.004 of the radius — widest (0.128) at 0.42 of the way out. A
// harder shoulder fits the numbers a little closer and looks less like the
// drawing, which has no corner in it. The leaves are then set regular,
// every 45 degrees, half a step off the axes as drawn. The crown side opens
// at 0.405, just under tan 22.5 (0.414), so neighbours run together at the
// centre, as drawn, without crossing.

const ALOE_VERA_LEAVES: [number, number][][] = (() => {
  const n = 3; // how hard the shoulder turns
  const width = (s: number) => Math.pow(Math.pow(0.405 * s, -n) + Math.pow(0.265 * (1 - s), -n), -1 / n);
  const N = 20; // stations a side; the straight runs need none, the shoulder gets a twentieth
  const stations = Array.from({ length: N - 1 }, (_, i) => (i + 1) / N);
  return Array.from({ length: 8 }, (_, k) => {
    const a = Math.PI / 8 + (k * Math.PI) / 4;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const at = (s: number, w: number): [number, number] => [s * c - w * sn, s * sn + w * c];
    return [
      [0, 0],
      ...stations.map((s) => at(s, width(s))),
      at(1, 0),
      ...stations.map((s) => at(s, -width(s))).reverse(),
    ];
  });
})();

const ALOE_VERA: PlanSymbol = {
  edge: "poly",
  n: 8,
  d: 0,
  polys: ALOE_VERA_LEAVES,
  centre: "none",
};

/** A rim of `n` evenly spaced points joined by arcs that bow IN: each arc a
 *  quadratic from one point to the next through a control pulled in to
 *  `ctrl`, six samples an arc. Generated, as the lantana's rim is. The
 *  midpoint of each arc lands at (cos(pi/n) + ctrl) / 2 of the radius. */
const cuspedRim = (n: number, ctrl: number): [number, number][] => {
  const at = (k: number, r: number): [number, number] => {
    const a = -Math.PI / 2 + (k * Math.PI * 2) / n;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const p0 = at(k, 1);
    const c = at(k + 0.5, ctrl);
    const p1 = at(k + 1, 1);
    for (let i = 0; i < 6; i++) {
      const t = i / 6;
      const m = 1 - t;
      out.push([
        m * m * p0[0] + 2 * m * t * c[0] + t * t * p1[0],
        m * m * p0[1] + 2 * m * t * c[1] + t * t * p1[1],
      ]);
    }
  }
  return out;
};

// Green Hopseed — from a pencil sketch (Oct 26 2026): a rim of sixteen
// points joined by arcs that bow IN, and a dot at the centre. Nothing inside
// it; the old branching interior read as a small tree.
//
// Measured off the photo: the points are evenly spaced, and the deepest part
// of each arc sits at 0.905 of the points' radius (median of all sixteen),
// which a control at 0.829 gives. The dot is 0.09 of the radius, as drawn.
const GREEN_HOPSEED_RIM = cuspedRim(16, 0.829);

const GREEN_HOPSEED: PlanSymbol = {
  edge: "poly",
  n: 16,
  d: 0,
  polys: [GREEN_HOPSEED_RIM],
  centre: "dot",
  centreR: 0.09,
};

// Yellow Bells ('Sundance') — from a pencil sketch (Oct 27 2026): the same
// kind of rim as the hopseed's, sixteen points with arcs bowing in, but a
// little deeper (each arc's deepest point at 0.895 of the radius, median of
// all sixteen; a control at 0.809), a smaller centre dot (0.072), and nine
// small upright Ys scattered inside — the flowers on their stalks.
//
// The Ys keep the places they were drawn in (their junctions, read off the
// photo and normalised to the rim's radius, y down as on the page); their
// shape is the sketch's average, so all nine are one mark: a stem 0.13 of
// the radius below the junction and two arms 0.12 long, spread 60 degrees
// either side of upright.
const YELLOW_BELLS_FLOWERS: Seg[] = (() => {
  const at: [number, number][] = [
    [-0.16, -0.692], [0.36, -0.538], [-0.435, -0.297], [0.488, 0], [-0.525, 0.253],
    [-0.134, 0.253], [0.301, 0.451], [0.631, 0.484], [-0.338, 0.648],
  ];
  const ax = 0.12 * Math.sin(Math.PI / 3);
  const ay = 0.12 * Math.cos(Math.PI / 3);
  return at.flatMap(([x, y]): Seg[] => [
    [x, y, x, y + 0.13],
    [x, y, x - ax, y - ay],
    [x, y, x + ax, y - ay],
  ]);
})();

const YELLOW_BELLS: PlanSymbol = {
  edge: "poly",
  n: 16,
  d: 0,
  polys: [cuspedRim(16, 0.809)],
  interior: { kind: "lines", segs: YELLOW_BELLS_FLOWERS },
  centre: "dot",
  centreR: 0.072,
};

/* ---------- AZ Boulder — traced from sketches/az-boulder.svg ---------- */

// A rock in plan is three things: its silhouette, the top face that takes
// the light, and the facets falling away between the two. The sketch draws
// exactly that, and all of it in straight lines, so the mark is two closed
// outlines and seven edges between them.
//
// Normalised so its length spans the unit radius, the way the scan's
// catalog spread is measured (its longest side, 1.029 m at the middle size,
// against 0.762 m across), with the short axis held at that ratio rather
// than the sketch's squarer one. Each size draws the rock it places (see
// sizeFactor): the Large mark prints 4.5 x 3.3 ft, the headset's 4.4 x 3.25.
// Fitted to the radius at its corners instead, it came out a tenth short.
const AZ_BOULDER_OUTLINE: [number, number][] = [
  [-1,0.3075], [-0.5545,-0.3358], [0.3223,-0.7404], [1,-0.4855],
  [0.9052,0.2792], [-0.3365,0.7404], [-0.8436,0.7081],
];

const AZ_BOULDER_FACE: [number, number][] = [
  [-0.4502,-0.1012], [0.2464,-0.4734], [0.526,-0.3844], [0.4217,0.0526],
  [-0.2464,0.3358], [-0.4881,0.2144],
];

// Each one runs from a corner of the top face out to the silhouette.
const AZ_BOULDER_FACETS: Seg[] = [
  [-0.5545,-0.3358,-0.4502,-0.1012], [-0.4502,-0.1012,-1,0.3075],
  [0.3223,-0.7404,0.2464,-0.4734], [0.526,-0.3844,1,-0.4855],
  [0.4217,0.0526,0.9052,0.2792], [-0.2464,0.3358,-0.3365,0.7404],
  [-0.4881,0.2144,-0.8436,0.7081],
];

const AZ_BOULDER: PlanSymbol = {
  edge: "poly",
  n: 7,
  d: 0,
  polys: [AZ_BOULDER_OUTLINE, AZ_BOULDER_FACE],
  interior: { kind: "lines", segs: AZ_BOULDER_FACETS },
  centre: "none",
};

/* ---------- Ocotillo — traced from sketches/ocotillo.svg ---------- */

// Eight canes out of one crown, each whipping to a bud. No outline, because
// an ocotillo has none — the gaps between the canes ARE its edge, the same
// reason the mulga is branches and nothing else.
//
// Each cane is 9 chained limbs sampled by arc length off the sketch's
// beziers, tapering from the sketch's own stroke to half of it, and each
// bud is a stub of its own so the limb's round cap draws it. Scaled so the
// outermost bud's far edge lands on the spread exactly: at Ocotillo's 12 ft
// that puts the cane at about an inch across where it leaves the crown,
// which is what a cane measures — and the limbs scale with the symbol, so
// unlike the rest of the linework the weight has to be the real figure or
// the mark prints as the heaviest thing on the sheet. It did, at 1.45x.
const OCOTILLO_CANES: Limb[] = [
  [0,0,0.0127,0.1049,-0.063,0.012], [0.1049,-0.063,0.012,0.1588,-0.1646,0.0114],
  [0.1588,-0.1646,0.0114,0.1495,-0.2818,0.0108], [0.1495,-0.2818,0.0108,0.0919,-0.3909,0.0101],
  [0.0919,-0.3909,0.0101,0.0022,-0.4677,0.0095], [0.0022,-0.4677,0.0095,-0.0608,-0.5597,0.0089],
  [-0.0608,-0.5597,0.0089,-0.0707,-0.6808,0.0082], [-0.0707,-0.6808,0.0082,-0.0144,-0.7826,0.0076],
  [-0.0144,-0.7826,0.0076,0.0718,-0.8537,0.007], [0.0521,-0.8374,0.0465,0.0718,-0.8537,0.0465],
  [0,0,0.0127,0.033,-0.132,0.012], [0.033,-0.132,0.012,0.0065,-0.2527,0.0114],
  [0.0065,-0.2527,0.0114,-0.0993,-0.3296,0.0108], [-0.0993,-0.3296,0.0108,-0.223,-0.3228,0.0101],
  [-0.223,-0.3228,0.0101,-0.3573,-0.2925,0.0095], [-0.3573,-0.2925,0.0095,-0.4824,-0.278,0.0089],
  [-0.4824,-0.278,0.0089,-0.5983,-0.3194,0.0082], [-0.5983,-0.3194,0.0082,-0.631,-0.4422,0.0076],
  [-0.631,-0.4422,0.0076,-0.6128,-0.5705,0.007], [-0.6164,-0.5452,0.0465,-0.6128,-0.5705,0.0465],
  [0,0,0.0127,-0.0814,-0.0867,0.012], [-0.0814,-0.0867,0.012,-0.1812,-0.1463,0.0114],
  [-0.1812,-0.1463,0.0114,-0.2966,-0.1404,0.0108], [-0.2966,-0.1404,0.0108,-0.3869,-0.0696,0.0101],
  [-0.3869,-0.0696,0.0101,-0.4641,0.0259,0.0095], [-0.4641,0.0259,0.0095,-0.5597,0.091,0.0089],
  [-0.5597,0.091,0.0089,-0.6704,0.1126,0.0082], [-0.6704,0.1126,0.0082,-0.777,0.0676,0.0076],
  [-0.777,0.0676,0.0076,-0.8368,-0.0254,0.007], [-0.8229,-0.0038,0.0465,-0.8368,-0.0254,0.0465],
  [0,0,0.0127,-0.1294,-0.0337,0.012], [-0.1294,-0.0337,0.012,-0.2619,0.0005,0.0114],
  [-0.2619,0.0005,0.0114,-0.3298,0.1051,0.0108], [-0.3298,0.1051,0.0108,-0.3008,0.2379,0.0101],
  [-0.3008,0.2379,0.0101,-0.2507,0.3627,0.0095], [-0.2507,0.3627,0.0095,-0.2688,0.485,0.0089],
  [-0.2688,0.485,0.0089,-0.3872,0.5584,0.0082], [-0.3872,0.5584,0.0082,-0.515,0.5927,0.0076],
  [-0.515,0.5927,0.0076,-0.6382,0.6128,0.007], [-0.6129,0.6087,0.0465,-0.6382,0.6128,0.0465],
  [0,0,0.0127,-0.0967,0.0975,0.012], [-0.0967,0.0975,0.012,-0.1605,0.2031,0.0114],
  [-0.1605,0.2031,0.0114,-0.1614,0.3219,0.0108], [-0.1614,0.3219,0.0108,-0.0814,0.4254,0.0101],
  [-0.0814,0.4254,0.0101,0.0222,0.5048,0.0095], [0.0222,0.5048,0.0095,0.1059,0.595,0.0089],
  [0.1059,0.595,0.0089,0.1372,0.7146,0.0082], [0.1372,0.7146,0.0082,0.0666,0.8257,0.0076],
  [0.0666,0.8257,0.0076,-0.0296,0.8917,0.007], [-0.0085,0.8772,0.0465,-0.0296,0.8917,0.0465],
  [0,0,0.0127,-0.0136,0.1457,0.012], [-0.0136,0.1457,0.012,0.0383,0.2751,0.0114],
  [0.0383,0.2751,0.0114,0.1301,0.37,0.0108], [0.1301,0.37,0.0108,0.2695,0.4115,0.0101],
  [0.2695,0.4115,0.0101,0.4084,0.4032,0.0095], [0.4084,0.4032,0.0095,0.5506,0.391,0.0089],
  [0.5506,0.391,0.0089,0.6763,0.4259,0.0082], [0.6763,0.4259,0.0082,0.6948,0.5695,0.0076],
  [0.6948,0.5695,0.0076,0.6593,0.6889,0.007], [0.6666,0.6643,0.0465,0.6593,0.6889,0.0465],
  [0,0,0.0127,0.0839,0.1176,0.012], [0.0839,0.1176,0.012,0.1879,0.2223,0.0114],
  [0.1879,0.2223,0.0114,0.3203,0.2286,0.0108], [0.3203,0.2286,0.0108,0.4167,0.1253,0.0101],
  [0.4167,0.1253,0.0101,0.4987,0.0076,0.0095], [0.4987,0.0076,0.0095,0.5848,-0.1008,0.0089],
  [0.5848,-0.1008,0.0089,0.71,-0.1651,0.0082], [0.71,-0.1651,0.0082,0.8518,-0.1469,0.0076],
  [0.8518,-0.1469,0.0076,0.9171,-0.0296,0.007], [0.9046,-0.0519,0.0465,0.9171,-0.0296,0.0465],
  [0,0,0.0127,0.1515,0.0155,0.012], [0.1515,0.0155,0.012,0.2983,0.0099,0.0114],
  [0.2983,0.0099,0.0114,0.3814,-0.0965,0.0108], [0.3814,-0.0965,0.0108,0.3469,-0.2402,0.0101],
  [0.3469,-0.2402,0.0101,0.2993,-0.3779,0.0095], [0.2993,-0.3779,0.0095,0.3131,-0.5182,0.0089],
  [0.3131,-0.5182,0.0089,0.4255,-0.6123,0.0082], [0.4255,-0.6123,0.0082,0.5709,-0.6262,0.0076],
  [0.5709,-0.6262,0.0076,0.7015,-0.5705,0.007], [0.678,-0.5806,0.0465,0.7015,-0.5705,0.0465],
];

const OCOTILLO: PlanSymbol = {
  edge: "none",
  n: 0,
  d: 0,
  interior: { kind: "limbs", limbs: OCOTILLO_CANES },
  centre: "dot",
  centreR: 0.0507,
};

/* ---------- the catalog ---------- */

const radial = (
  n: number,
  thick: number,
  inner = 0.05,
  outer = 0.9,
): Interior => ({ kind: "radial", n, thick, inner, outer });
const branch = (limbs: number, depth: number, spread: number): Interior => ({
  kind: "branch",
  limbs,
  depth,
  spread,
});
const tex = (density: number): Interior => ({ kind: "tex", density });

const TREE = (n: number, d: number, i: Interior): PlanSymbol => ({
  edge: "scallop",
  n,
  d,
  interior: i,
  centre: "plus",
});
const ROSETTE = (n: number, d: number, thick: number, outer = 0.9): PlanSymbol => ({
  edge: "spiky",
  n,
  d,
  interior: radial(n, thick, 0.05, outer),
  centre: "dot",
});
const CLUSTER = (n: number, stems = true, tight = false): PlanSymbol => ({
  edge: "cluster",
  n,
  d: 0,
  centre: "none",
  stems,
  tight,
});

export const SYMBOLS: Record<string, PlanSymbol> = {
  WhalesTongueAgave: {"edge": "poly", "n": 0, "d": 0, "polys": [[[0.39, 0.0], [0.6005, -0.1542], [0.7831, -0.1633], [0.9084, -0.0545], [1.0, 0.0], [0.9084, 0.0545], [0.7831, 0.1633], [0.6005, 0.1542]], [[0.3281, 0.2108], [0.5886, 0.195], [0.7471, 0.286], [0.7579, 0.4252], [0.8034, 0.5163], [0.7016, 0.5128], [0.5705, 0.5608], [0.4218, 0.4544]], [[0.162, 0.3548], [0.3897, 0.4822], [0.4739, 0.6445], [0.3885, 0.7313], [0.378, 0.8278], [0.2982, 0.7725], [0.1767, 0.7802], [0.1092, 0.6103]], [[-0.0555, 0.386], [0.0672, 0.6164], [0.0502, 0.7984], [-0.0753, 0.9069], [-0.1423, 0.9898], [-0.1833, 0.8914], [-0.2731, 0.7519], [-0.2381, 0.5725]], [[-0.2554, 0.2947], [-0.2767, 0.5548], [-0.3894, 0.6988], [-0.5287, 0.6897], [-0.6254, 0.7217], [-0.6075, 0.6215], [-0.6363, 0.4849], [-0.5098, 0.3529]], [[-0.3742, 0.1099], [-0.5328, 0.3171], [-0.7054, 0.3774], [-0.7791, 0.2805], [-0.8731, 0.2564], [-0.8071, 0.1853], [-0.7974, 0.0639], [-0.6196, 0.0212]], [[-0.3742, -0.1099], [-0.6196, -0.0212], [-0.7974, -0.0639], [-0.8869, -0.2036], [-0.9595, -0.2817], [-0.8562, -0.3083], [-0.7054, -0.3774], [-0.5328, -0.3171]], [[-0.2554, -0.2947], [-0.5098, -0.3529], [-0.6363, -0.4849], [-0.6075, -0.6215], [-0.6254, -0.7217], [-0.5287, -0.6897], [-0.3894, -0.6988], [-0.2767, -0.5548]], [[-0.0555, -0.386], [-0.2381, -0.5725], [-0.2731, -0.7519], [-0.1668, -0.8111], [-0.1295, -0.9007], [-0.0685, -0.8253], [0.0502, -0.7984], [0.0672, -0.6164]], [[0.162, -0.3548], [0.1092, -0.6103], [0.1767, -0.7802], [0.3277, -0.8489], [0.4154, -0.9096], [0.427, -0.8036], [0.4739, -0.6445], [0.3897, -0.4822]], [[0.3281, -0.2108], [0.4218, -0.4544], [0.5705, -0.5608], [0.7016, -0.5128], [0.8034, -0.5163], [0.7579, -0.4252], [0.7471, -0.286], [0.5886, -0.195]], [[0.0867, 0.024], [0.2953, -0.0371], [0.3835, -0.0204], [0.4301, 0.0764], [0.4626, 0.128], [0.4081, 0.1556], [0.3184, 0.2146], [0.2342, 0.1836]], [[0.0353, 0.0828], [0.2131, 0.2077], [0.255, 0.2871], [0.1991, 0.3666], [0.1799, 0.4216], [0.1268, 0.3974], [0.0307, 0.3828], [0.0025, 0.2976]], [[-0.0427, 0.0792], [-0.0295, 0.2961], [-0.0654, 0.3784], [-0.1548, 0.3661], [-0.2073, 0.3845], [-0.2207, 0.3306], [-0.2801, 0.2627], [-0.2311, 0.1875]], [[-0.0886, 0.016], [-0.2499, 0.1615], [-0.3366, 0.1848], [-0.4206, 0.1178], [-0.4723, 0.0854], [-0.4352, 0.0369], [-0.38, -0.0552], [-0.2907, -0.0638]], [[-0.0677, -0.0593], [-0.2821, -0.0947], [-0.3543, -0.148], [-0.3384, -0.2439], [-0.345, -0.3018], [-0.2867, -0.303], [-0.1937, -0.3315], [-0.1313, -0.2671]], [[0.0041, -0.0899], [-0.1019, -0.2796], [-0.1052, -0.3693], [-0.0193, -0.397], [0.0199, -0.4363], [0.0554, -0.3936], [0.1384, -0.3582], [0.1269, -0.2692]], [[0.0728, -0.0528], [0.1551, -0.254], [0.2231, -0.3125], [0.3279, -0.2886], [0.3885, -0.2819], [0.3761, -0.2221], [0.3663, -0.1151], [0.2896, -0.0686]]], "interior": {"kind": "lines", "segs": [[0.435, 0.0, 0.83, 0.0], [0.3659, 0.2352, 0.6668, 0.4285], [0.1807, 0.3957, 0.3138, 0.687], [-0.0619, 0.4306, -0.1181, 0.8216], [-0.2849, 0.3288, -0.5191, 0.599], [-0.4174, 0.1226, -0.7247, 0.2128], [-0.4174, -0.1226, -0.7964, -0.2338], [-0.2849, -0.3288, -0.5191, -0.599], [-0.0619, -0.4306, -0.1075, -0.7476], [0.1807, -0.3957, 0.3448, -0.755], [0.3659, -0.2352, 0.6668, -0.4285], [0.1301, 0.036, 0.384, 0.1063], [0.053, 0.1242, 0.1493, 0.35], [-0.0641, 0.1188, -0.172, 0.3191], [-0.1328, 0.024, -0.392, 0.0709], [-0.1016, -0.0889, -0.2863, -0.2505], [0.0062, -0.1349, 0.0165, -0.3622], [0.1093, -0.0793, 0.3225, -0.2339]]}, "centre": "dot"},
  OctopusAgave: {"edge": "poly", "n": 0, "d": 0, "polys": [[[1.0, 0.0], [0.8891, 0.1568], [0.4817, 0.1753], [0.849, 0.4902], [0.751, 0.6302], [0.6374, 0.7596], [0.4958, 0.8587], [0.1446, 0.3972], [0.1726, 0.9789], [0.0, 0.6883], [-0.0618, 0.3502], [-0.0894, 0.2457], [-0.5, 0.866], [-0.6428, 0.766], [-0.6654, 0.5583], [-0.866, 0.5], [-0.9397, 0.342], [-0.7879, 0.1389], [-0.2209, 0.0], [-0.2987, -0.0527], [-0.442, -0.1609], [-0.782, -0.4515], [-0.766, -0.6428], [-0.5933, -0.7071], [-0.115, -0.1992], [-0.3362, -0.9237], [-0.1736, -0.9848], [-0.0, -0.9663], [0.1678, -0.9516], [0.2198, -0.6039], [0.5, -0.866], [0.6428, -0.766], [0.6224, -0.5223], [0.846, -0.4884], [0.9179, -0.3341], [0.9848, -0.1736]]], "interior": {"kind": "lines", "segs": [[0.18, 0.0, 0.82, 0.0], [0.13518, 0.113436, 0.6158199999999999, 0.516764], [0.031068, 0.176202, 0.141532, 0.8026979999999999], [-0.09, 0.15588, -0.41, 0.71012], [-0.169146, 0.061560000000000004, -0.770554, 0.28044], [-0.07955999999999999, -0.028961999999999998, -0.36244, -0.13193799999999997], [-0.0207, -0.035856, -0.0943, -0.163344], [0.030203999999999998, -0.171288, 0.137596, -0.780312], [0.11203199999999999, -0.094014, 0.5103679999999999, -0.42828599999999994]]}, "centre": "dot"},
  FernLeafLavender: {"edge": "poly", "n": 0, "d": 0, "polys": [[[0.9647, 0.0], [0.9166, 0.1616], [0.8746, 0.3183], [0.8626, 0.498], [0.763, 0.6403], [0.5915, 0.7049], [0.5, 0.866], [0.342, 0.9397], [0.1492, 0.8463], [0.0, 0.8593], [-0.1714, 0.9718], [-0.3375, 0.9273], [-0.365, 0.6323], [-0.5163, 0.6153], [-0.766, 0.6428], [-0.866, 0.5], [-0.8614, 0.3135], [-0.6663, 0.1175], [-0.9893, 0.0], [-0.9743, -0.1718], [-0.9397, -0.342], [-0.866, -0.5], [-0.766, -0.6428], [-0.5661, -0.6747], [-0.4684, -0.8114], [-0.3204, -0.8804], [-0.1292, -0.7327], [-0.0, -0.9885], [0.1736, -0.9848], [0.3327, -0.9141], [0.4864, -0.8425], [0.5742, -0.6844], [0.766, -0.6428], [0.866, -0.5], [0.7134, -0.2596], [0.9455, -0.1667]]], "interior": {"kind": "lines", "segs": [[0.173646, 0.0, 0.7910539999999999, 0.0], [0.13734, 0.115254, 0.62566, 0.5250459999999999], [0.026855999999999998, 0.152334, 0.122344, 0.693966], [-0.0657, 0.11381399999999998, -0.29929999999999995, 0.518486], [-0.155052, 0.05643, -0.706348, 0.25706999999999997], [-0.169146, -0.061560000000000004, -0.770554, -0.28044], [-0.084312, -0.146052, -0.384088, -0.6653479999999999], [0.031247999999999998, -0.177264, 0.142352, -0.8075359999999999], [0.13788, -0.115704, 0.62812, -0.527096]]}, "centre": "dot"},
  EuphorbiaRoyleanaAR4: {"edge": "poly", "n": 0, "d": 0, "polys": [[[0.7951, 0.0], [0.9848, 0.1736], [0.9397, 0.342], [0.8436, 0.487], [0.7462, 0.6261], [0.5439, 0.6482], [0.4302, 0.7451], [0.2943, 0.8084], [0.1399, 0.7934], [0.0, 0.8023], [-0.1464, 0.8302], [-0.2963, 0.814], [-0.497, 0.8609], [-0.639, 0.7615], [-0.7379, 0.6192], [-0.8342, 0.4816], [-0.8348, 0.3038], [-0.7686, 0.1355], [-0.9463, 0.0], [-0.9848, -0.1736], [-0.9397, -0.342], [-0.8526, -0.4922], [-0.7542, -0.6328], [-0.5434, -0.6476], [-0.4277, -0.7408], [-0.2926, -0.8039], [-0.1469, -0.8331], [-0.0, -0.8095], [0.1406, -0.7972], [0.2791, -0.7667], [0.4017, -0.6958], [0.5459, -0.6506], [0.766, -0.6428], [0.866, -0.5], [0.9397, -0.342], [0.9631, -0.1698]]], "interior": {"kind": "lines", "segs": [[0.143118, 0.0, 0.651982, 0.0], [0.134316, 0.11269799999999999, 0.611884, 0.5134019999999999], [0.025182, 0.142812, 0.11471799999999999, 0.6505879999999999], [-0.08946, 0.154962, -0.40753999999999996, 0.705938], [-0.15026399999999998, 0.054684, -0.6845359999999999, 0.249116], [-0.169146, -0.061560000000000004, -0.770554, -0.28044], [-0.076986, -0.133344, -0.350714, -0.607456], [0.025308, -0.14349599999999998, 0.11529199999999999, -0.653704], [0.13788, -0.115704, 0.62812, -0.527096]]}, "centre": "dot"},
  EuphorbiaRoyleanaAR5: {"edge": "poly", "n": 0, "d": 0, "polys": [[[0.8172, 0.0], [0.8333, 0.1469], [0.7025, 0.2557], [0.7097, 0.4097], [0.6278, 0.5268], [0.4395, 0.5238], [0.2168, 0.3754], [0.1866, 0.5126], [0.1132, 0.6418], [0.0, 0.6266], [-0.1074, 0.6089], [-0.2954, 0.8117], [-0.4319, 0.748], [-0.5137, 0.6121], [-0.3633, 0.3048], [-0.8416, 0.4859], [-0.8573, 0.312], [-0.839, 0.1479], [-1.0, 0.0], [-0.9848, -0.1736], [-0.7892, -0.2872], [-0.6641, -0.3834], [-0.589, -0.4942], [-0.5518, -0.6576], [-0.3892, -0.6742], [-0.2247, -0.6174], [-0.1183, -0.6711], [-0.0, -0.7862], [0.0835, -0.4735], [0.1698, -0.4666], [0.41, -0.7102], [0.5271, -0.6282], [0.5866, -0.4922], [0.6632, -0.3829], [0.9397, -0.342], [0.9848, -0.1736]]], "interior": {"kind": "lines", "segs": [[0.147096, 0.0, 0.670104, 0.0], [0.113004, 0.094824, 0.514796, 0.431976], [0.020376, 0.115524, 0.09282399999999999, 0.526276], [-0.07774199999999999, 0.13463999999999998, -0.354158, 0.61336], [-0.15431399999999998, 0.056159999999999995, -0.7029859999999999, 0.25584], [-0.142056, -0.051696, -0.6471439999999999, -0.235504], [-0.070056, -0.121356, -0.319144, -0.552844], [0.01503, -0.08522999999999999, 0.06847, -0.38826999999999995], [0.105588, -0.08859600000000001, 0.481012, -0.403604]]}, "centre": "dot"},
  EuphorbiaRoyleanaAR7: {"edge": "poly", "n": 0, "d": 0, "polys": [[[0.8312, 0.0], [0.659, 0.1162], [0.8108, 0.2951], [0.7472, 0.4314], [0.6391, 0.5362], [0.5362, 0.6391], [0.34, 0.5889], [0.2159, 0.5933], [0.0952, 0.5401], [0.0, 0.1654], [-0.0365, 0.2071], [-0.1671, 0.459], [-0.2261, 0.3917], [-0.3214, 0.383], [-0.385, 0.323], [-0.4046, 0.2336], [-0.7678, 0.2794], [-0.8046, 0.1419], [-0.9926, 0.0], [-0.9848, -0.1736], [-0.8084, -0.2942], [-0.7195, -0.4154], [-0.6405, -0.5374], [-0.5213, -0.6213], [-0.2058, -0.3564], [-0.2167, -0.5954], [-0.11, -0.624], [-0.0, -0.6249], [0.0448, -0.2539], [0.1946, -0.5346], [0.324, -0.5612], [0.5639, -0.672], [0.7579, -0.6359], [0.8568, -0.4947], [0.9397, -0.342], [0.9848, -0.1736]]], "interior": {"kind": "lines", "segs": [[0.149616, 0.0, 0.681584, 0.0], [0.115038, 0.096516, 0.5240619999999999, 0.43968399999999996], [0.017136000000000002, 0.097218, 0.078064, 0.442882], [-0.040698, 0.070506, -0.18540199999999998, 0.321194], [-0.138204, 0.050291999999999996, -0.629596, 0.22910799999999998], [-0.145512, -0.052956, -0.6628879999999999, -0.241244], [-0.037044, -0.064152, -0.168756, -0.29224799999999995], [0.008064, -0.045702, 0.036736, -0.208198], [0.136422, -0.114462, 0.621478, -0.521438]]}, "centre": "dot"},
  /* trees — branch interiors; limb count and forking describe the canopy */
  PaloVerde: TREE(9, 0.13, branch(4, 3, 125)),
  TexasEbonyLg: TREE(14, 0.1, branch(5, 3, 150)),
  TexasEbonyMd: TREE(14, 0.1, branch(5, 3, 150)),
  TexasEbonySm: TREE(14, 0.1, branch(5, 3, 150)),
  HoneyMesquite: MESQUITE,
  Vitex: { edge: "notch", n: 7, d: 0.17, interior: branch(3, 2, 105), centre: "plus" },
  Orange_Tree: { edge: "double", n: 0, d: 0, interior: tex(10), centre: "plus" },
  MulgaAcaciaLg: MULGA,
  MulgaAcaciaSm: MULGA,

  /* shrubs */
  YellowBells: YELLOW_BELLS,
  Jojoba: { edge: "scallop", n: 26, d: 0.06, interior: tex(7), centre: "dot" },
  TexasSage: { edge: "tooth", n: 30, d: 0.08, interior: tex(13), centre: "dot" },
  GreenHopseed: GREEN_HOPSEED,
  RedBirdOfParadise: { edge: "scallop", n: 28, d: 0.09, interior: branch(6, 2, 150), centre: "dot" },
  LittleJohnBottlebrush: { edge: "double", n: 0, d: 0, centre: "dot" },

  /* rosettes — leaf count and thickness ARE the species */
  AgaveAmericana: AGAVE_STAR,
  AgaveTruncata: AGAVE_TRUNCATA,
  TropicalAgave: ROSETTE(12, 0.36, 2.4),
  AloeFerox: ROSETTE(13, 0.34, 2.2),
  "Aloe Vera": ALOE_VERA,
  BlueGlowAgave: ROSETTE(14, 0.3, 1.6),
  BlackTipAgave: ROSETTE(16, 0.3, 1.3),
  AgaveGeminiflora: ROSETTE(24, 0.3, 0.9),
  YuccaRostrataMd: ROSETTE(18, 0.34, 1.0, 0.94),
  YuccaRostrataSm: ROSETTE(18, 0.34, 1.0, 0.94),
  HesperaloeLg: { edge: "spiky", n: 20, d: 0.4, interior: radial(20, 0.9, 0.1, 0.98), centre: "dot" },
  HesperaloeMd: { edge: "spiky", n: 20, d: 0.4, interior: radial(20, 0.9, 0.1, 0.98), centre: "dot" },
  HesperaloeSm: { edge: "spiky", n: 20, d: 0.4, interior: radial(20, 0.9, 0.1, 0.98), centre: "dot" },
  DesertSpoonLg: ROSETTE(32, 0.22, 0.7),
  DesertSpoonSm: ROSETTE(32, 0.22, 0.7),

  /* columnar and barrel — clumps are clusters, ribs sit at the rim */
  OrganPipe: CLUSTER(7),
  ArgentineToothpick: CLUSTER(5),
  MexicanFencePost: CLUSTER(4),
  MoroccanMound: CLUSTER(6, false, true),
  MadagascarPalm: { edge: "spiky", n: 14, d: 0.48, interior: radial(14, 1.1, 0.14, 0.96), centre: "hub" },
  TotemPole: { edge: "lumpy", n: 7, d: 0.19, centre: "hub" },
  GoldenBarrel: GOLDEN_BARREL,
  Firebarrel: { edge: "tooth", n: 20, d: 0.11, interior: radial(14, 1.4, 0.55, 0.92), centre: "dot" },

  /* pads, canes and wands — no canopy to outline */
  SantaRitaPricklyPear: { edge: "pads", n: 5, d: 0, centre: "none" },
  Ocotillo: OCOTILLO,
  Firestick: { edge: "wand", n: 9, d: 0, centre: "none" },

  /* groundcover masses — dash as well as colour, so they survive mono printing */
  WhiteDawnLantana: LANTANA([7, 4]),
  PurpleLantana: LANTANA([2, 3]),
  YellowLantana: LANTANA([11, 4]),

  /* rock */
  AZBoulder1: AZ_BOULDER,
  GrayBoulder: { edge: "lumpy", n: 5, d: 0.15, centre: "none" },
  FlatBoulder: { edge: "lumpy", n: 4, d: 0.11, centre: "none" },

  /* catalog entries this viewer knows that the app no longer ships */
  MexFanPalm: { edge: "spiky", n: 11, d: 0.5, interior: radial(11, 1.2, 0.1, 1.0), centre: "hub" },
  SaguaroSpear: { edge: "tooth", n: 22, d: 0.08, centre: "hub" },

  /* lighting — equipment, not planting */
  NightUplight: { edge: "uplight", n: 0, d: 0, centre: "none" },
  NightFloodlight: { edge: "flood", n: 0, d: 0, centre: "none" },
  NightPathlight: { edge: "pathlight", n: 0, d: 0, centre: "none" },
};

export const BY_KIND: Record<string, PlanSymbol> = {
  tree: TREE(14, 0.1, branch(4, 3, 130)),
  shrub: { edge: "scallop", n: 20, d: 0.09, interior: tex(8), centre: "dot" },
  rosette: ROSETTE(13, 0.33, 2.0),
  columnar: CLUSTER(5),
  barrel: { edge: "tooth", n: 26, d: 0.09, interior: radial(18, 1.0, 0.6, 0.94), centre: "dot" },
  boulder: { edge: "lumpy", n: 5, d: 0.15, centre: "none" },
  palm: { edge: "spiky", n: 11, d: 0.5, interior: radial(11, 1.2, 0.1, 1.0), centre: "hub" },
  saguaro: { edge: "tooth", n: 22, d: 0.08, centre: "hub" },
  light: { edge: "pathlight", n: 0, d: 0, centre: "none" },
  furniture: FOOTPRINT(1, 1),
};

/** Furniture is drawn as it is from above: the outline of its model, and the
 *  few lines inside it a drafter would add, both written by
 *  scripts/gen-furniture.py. Measured in halves of its longer side, which is
 *  the radius it's drawn at, so it prints at its true size. Its corners pass
 *  that radius, as a rectangle's do. */
for (const [model, p] of Object.entries(furniturePlans as unknown as Record<string, { outline: [number, number][]; lines: Seg[] }>)) {
  SYMBOLS[model] = {
    edge: "poly",
    n: 0,
    d: 0,
    centre: "none",
    polys: [p.outline],
    ...(p.lines.length ? { interior: { kind: "lines", segs: p.lines } } : {}),
  };
}
// A piece with no drawing yet is its footprint, at its true size too.
for (const plant of appCatalog.plants as { category: string; sizes?: { modelName?: string }[]; footprintCm?: number[] }[]) {
  if (plant.category !== "Furniture" || !plant.footprintCm) continue;
  const [w, d] = plant.footprintCm;
  for (const size of plant.sizes ?? []) {
    if (size.modelName && !SYMBOLS[size.modelName]) SYMBOLS[size.modelName] = FOOTPRINT(w, d);
  }
}

/** A plain rectangle, `w` by `d`, its longer side the symbol's width. */
function FOOTPRINT(w: number, d: number): PlanSymbol {
  const x = w / Math.max(w, d);
  const y = d / Math.max(w, d);
  return { edge: "poly", n: 0, d: 0, centre: "none", polys: [[[x, y], [-x, y], [-x, -y], [x, -y]]] };
}

/** The symbol for a placed model. `null` means "draw nothing here" — the
 *  pool prefab brings its own footprint. */
export function symbolFor(modelName: string, kind: string): PlanSymbol | null {
  if (kind === "poolPrefab") return null;
  return SYMBOLS[modelName] ?? BY_KIND[kind] ?? BY_KIND.rosette;
}

/* ---------- drawing ---------- */

type Project = (x: number, y: number, z: number) => [number, number, number];

export type DrawOpts = {
  /** the plant's yaw, radians — so a bed of one species reads as individuals */
  rot: number;
  stroke: string;
  /** stroke for the thinner interior linework */
  detail: string;
  lw: number;
  /** the mark's projected radius in px. Used ONLY to keep the centre mark
   *  in proportion as the symbol grows — never to decide what to draw. */
  markR: number;
  /** stable jitter seed; the model name is a good one */
  seed: string;
  /** height to draw at, world units — defaults to the ground. A tree's
   *  canopy carries the same mark, just lifted into the air. */
  y?: number;
};

const GROUND_Y = 0.02;

/** Draw one plan symbol flat on the ground plane, through `project`. */
export function drawPlanSymbol(
  ctx: CanvasRenderingContext2D,
  project: Project,
  x: number,
  z: number,
  R: number,
  sym: PlanSymbol,
  o: DrawOpts,
): void {
  const P = (wx: number, wz: number) => project(wx, o.y ?? GROUND_Y, wz);
  const line = (
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    w: number,
    col: string,
  ) => {
    const a = P(x1, z1);
    const b = P(x2, z2);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.lineWidth = w;
    ctx.strokeStyle = col;
    ctx.stroke();
  };

  ctx.save();
  ctx.lineJoin = "round";
  ctx.strokeStyle = o.stroke;
  ctx.lineWidth = o.lw;
  ctx.setLineDash(sym.dash ?? []);

  const rng = rngFor(o.seed);

  if (sym.edge === "cluster") {
    const rr = R * (sym.tight ? 0.4 : 0.44);
    const ring = R * (sym.tight ? 0.46 : 0.54);
    for (let i = 0; i < sym.n; i++) {
      const a = (i / sym.n) * Math.PI * 2 + o.rot;
      const cx = x + Math.cos(a) * ring;
      const cz = z + Math.sin(a) * ring;
      ring3D(ctx, P, cx, cz, rr, null, 0);
      ctx.stroke();
      if (sym.stems) {
        const s = P(cx, cz);
        ctx.beginPath();
        ctx.arc(s[0], s[1], 1.5, 0, 7);
        ctx.fillStyle = o.stroke;
        ctx.fill();
      }
    }
    ctx.restore();
    return;
  }

  if (sym.edge === "pads") {
    for (let i = 0; i < sym.n; i++) {
      const a = (i / sym.n) * Math.PI * 2 + o.rot;
      const cx = x + Math.cos(a) * R * 0.42;
      const cz = z + Math.sin(a) * R * 0.42;
      ctx.beginPath();
      for (let k = 0; k <= 28; k++) {
        const th = (k / 28) * Math.PI * 2;
        const px = Math.cos(th) * R * 0.27;
        const pz = Math.sin(th) * R * 0.46;
        const s = P(cx + px * Math.cos(a) - pz * Math.sin(a), cz + px * Math.sin(a) + pz * Math.cos(a));
        if (k) ctx.lineTo(s[0], s[1]);
        else ctx.moveTo(s[0], s[1]);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (sym.edge === "wand") {
    for (let i = 0; i < sym.n; i++) {
      const a = (i / sym.n) * Math.PI * 2 + o.rot + (rng() - 0.5) * 0.28;
      const L = R * (0.74 + rng() * 0.26);
      line(x + Math.cos(a) * R * 0.07, z + Math.sin(a) * R * 0.07, x + Math.cos(a) * L, z + Math.sin(a) * L, o.lw, o.stroke);
    }
    ctx.restore();
    return;
  }

  if (sym.edge === "uplight" || sym.edge === "flood" || sym.edge === "pathlight") {
    drawFixture(ctx, P, x, z, R, sym.edge, o);
    ctx.restore();
    return;
  }

  /* closed outline — unless the drawing has none. A mulga is branches and
     nothing else: a ring round it would be an outline the tree does not
     have, and the gaps between the twigs ARE the canopy edge. */
  if (sym.edge === "none") {
    // No outline — and no stroke either. Leaving the stroke outside this
    // branch painted whatever path happened to be current: in plan that was
    // the canopy disc built at zero alpha, in 3D the disc being filled right
    // before. Both showed up as rings the drawing does not have.
    ctx.beginPath();
  } else {
    if (sym.edge === "poly" && sym.polys) {
      // Drawn vertex for vertex, not resampled by angle: a star this sharp
      // loses its points to a 96-step sweep.
      polyRing3D(ctx, P, x, z, R, sym.polys, o.rot);
    } else {
      ring3D(ctx, P, x, z, R, sym, o.rot);
    }
    ctx.stroke();
  }
  if (sym.edge === "double") {
    ring3D(ctx, P, x, z, R * 0.87, sym, o.rot);
    ctx.lineWidth = o.lw * 0.65;
    ctx.strokeStyle = o.detail;
    ctx.stroke();
    ctx.lineWidth = o.lw;
    ctx.strokeStyle = o.stroke;
  }
  ctx.setLineDash([]);

  /* interior, only when there is room for it */
  const it = sym.interior;
  if (it) {
    if (it.kind === "radial") {
      for (let i = 0; i < it.n; i++) {
        const a = (i / it.n) * Math.PI * 2 + o.rot + (rng() - 0.5) * 0.07;
        const ri = R * it.inner;
        const ro = R * it.outer * (0.93 + rng() * 0.07);
        if (it.thick <= 1.2) {
          line(x + Math.cos(a) * ri, z + Math.sin(a) * ri, x + Math.cos(a) * ro, z + Math.sin(a) * ro, o.lw * 0.6, o.detail);
        } else {
          const nx = -Math.sin(a);
          const nz = Math.cos(a);
          const w = it.thick * R * 0.026;
          const p1 = P(x + Math.cos(a) * ri - nx * w, z + Math.sin(a) * ri - nz * w);
          const tip = P(x + Math.cos(a) * ro, z + Math.sin(a) * ro);
          const p2 = P(x + Math.cos(a) * ri + nx * w, z + Math.sin(a) * ri + nz * w);
          ctx.beginPath();
          ctx.moveTo(p1[0], p1[1]);
          ctx.lineTo(tip[0], tip[1]);
          ctx.lineTo(p2[0], p2[1]);
          ctx.lineWidth = o.lw * 0.7;
          ctx.strokeStyle = o.detail;
          ctx.stroke();
        }
      }
    } else if (it.kind === "lines") {
      const cs = Math.cos(o.rot);
      const sn = Math.sin(o.rot);
      const put = (seg: Seg, w: number, col: string) => {
        const [x1, y1, x2, y2] = seg;
        line(
          x + (x1 * cs - y1 * sn) * R,
          z + (x1 * sn + y1 * cs) * R,
          x + (x2 * cs - y2 * sn) * R,
          z + (x2 * sn + y2 * cs) * R,
          w,
          col,
        );
      };
      for (const seg of it.segs) put(seg, o.lw, o.stroke);
      // the lighter weight in the source drawing, against the outline's
      for (const seg of it.fine ?? []) put(seg, o.lw * (sym.fineScale ?? 0.6), o.detail);
    } else if (it.kind === "limbs") {
      // Each limb is a tapered quad with its far end rounded off, which is
      // exactly how the source draws it — and the round cap is what keeps a
      // twig from looking cut rather than grown.
      const cs = Math.cos(o.rot);
      const sn = Math.sin(o.rot);
      const at = (px: number, py: number) =>
        P(x + (px * cs - py * sn) * R, z + (px * sn + py * cs) * R);
      ctx.fillStyle = o.stroke;
      for (const [x0, y0, r0, x1, y1, r1] of it.limbs) {
        const dx = x1 - x0;
        const dy = y1 - y0;
        const L = Math.hypot(dx, dy) || 1;
        const nx = -dy / L;
        const ny = dx / L;
        const a1 = at(x0 + nx * r0, y0 + ny * r0);
        const b1 = at(x1 + nx * r1, y1 + ny * r1);
        const b2 = at(x1 - nx * r1, y1 - ny * r1);
        const a2 = at(x0 - nx * r0, y0 - ny * r0);
        ctx.beginPath();
        ctx.moveTo(a1[0], a1[1]);
        ctx.lineTo(b1[0], b1[1]);
        ctx.lineTo(b2[0], b2[1]);
        ctx.lineTo(a2[0], a2[1]);
        ctx.closePath();
        ctx.fill();
        // The cap, at the projected end width — no second projection needed.
        const cap = Math.hypot(b1[0] - b2[0], b1[1] - b2[1]) / 2;
        if (cap > 0.35) {
          ctx.beginPath();
          ctx.arc((b1[0] + b2[0]) / 2, (b1[1] + b2[1]) / 2, cap, 0, 7);
          ctx.fill();
        }
      }
    } else if (it.kind === "branch") {
      const grow = (bx: number, bz: number, a: number, L: number, d: number, sp: number) => {
        const x2 = bx + Math.cos(a) * L;
        const z2 = bz + Math.sin(a) * L;
        line(bx, bz, x2, z2, o.lw * (0.35 + 0.35 * d), o.detail);
        if (d > 0) {
          for (const s of [-1, 1]) {
            grow(x2, z2, a + (s * (sp * Math.PI)) / 360 * (0.55 + rng() * 0.6), L * (0.55 + rng() * 0.15), d - 1, sp * 0.85);
          }
        }
      };
      for (let i = 0; i < it.limbs; i++) {
        grow(x, z, (i / it.limbs) * Math.PI * 2 + o.rot + (rng() - 0.5) * 0.5, R * 0.4, it.depth, it.spread);
      }
    } else {
      ctx.fillStyle = o.detail;
      for (const [dx, dz] of stipple(sym, it.density, R, o.rot, rng)) {
        const s = P(x + dx, z + dz);
        ctx.beginPath();
        ctx.arc(s[0], s[1], 0.8, 0, 7);
        ctx.fill();
      }
    }
  }

  /* centre mark */
  const c = P(x, z);
  ctx.fillStyle = o.stroke;
  ctx.strokeStyle = o.stroke;
  // Centre marks ride the symbol's own size, with a floor so they survive
  // on a plan of a whole acre. A fixed 1.6 px dot looked like a speck once
  // the symbol was any bigger than its printed size — but the fraction has
  // to be small, because it is a fraction of a 25 ft canopy as readily as a
  // 2 ft barrel. The drawn symbols put their own centre at about a
  // twenty-fifth of the radius, so that is the figure.
  if (sym.centre === "dot") {
    ctx.beginPath();
    ctx.arc(c[0], c[1], Math.max(1.3, o.markR * (sym.centreR ?? 0.04)), 0, 7);
    ctx.fill();
  } else if (sym.centre === "hub") {
    ctx.beginPath();
    ctx.arc(c[0], c[1], Math.max(2, o.markR * 0.16), 0, 7);
    ctx.fill();
  } else if (sym.centre === "plus") {
    const s = Math.max(2.8, o.markR * 0.07);
    ctx.beginPath();
    ctx.moveTo(c[0] - s, c[1]);
    ctx.lineTo(c[0] + s, c[1]);
    ctx.moveTo(c[0], c[1] - s);
    ctx.lineTo(c[0], c[1] + s);
    ctx.lineWidth = o.lw;
    ctx.stroke();
  }
  ctx.restore();
}

/** A stipple's dots, as offsets from the symbol's centre in feet: a fixed
 *  count placed in the symbol's own frame — the same dots in the same
 *  places whatever the zoom, rather than more of them as it grows. Draws on
 *  `rng` as `drawPlanSymbol` does. */
export function stipple(sym: PlanSymbol, density: number, R: number, rot: number, rng: () => number): [number, number][] {
  const out: [number, number][] = [];
  const tries = Math.round(density * 20);
  for (let i = 0; i < tries; i++) {
    const a = rng() * Math.PI * 2;
    const rr = R * Math.sqrt(rng()) * 0.9;
    if (rr <= R * edgeRadius(sym, a - rot) * 0.9) out.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  return out;
}

/** The symbol's outline at a given height: `steps + 1` points round it,
 *  the last the first again. */
export function symbolRing(
  x: number,
  y: number,
  z: number,
  R: number,
  sym: PlanSymbol | null,
  rot: number,
  steps = 72,
): [number, number, number][] {
  const flat = sym && (sym.edge === "cluster" || sym.edge === "pads" || sym.edge === "wand");
  const out: [number, number, number][] = [];
  for (let k = 0; k <= steps; k++) {
    const a = (k / steps) * Math.PI * 2;
    const rr = R * (sym && !flat ? edgeRadius(sym, a - rot) : 1);
    out.push([x + Math.cos(a) * rr, y, z + Math.sin(a) * rr]);
  }
  return out;
}

/** Build (not stroke) the symbol's outline at a given height, so callers
 *  keep their own fill/stroke. Used for a tree's canopy discs, which then
 *  carry the same edge as the mark on the ground beneath them. */
export function symbolPath3D(
  ctx: CanvasRenderingContext2D,
  project: Project,
  x: number,
  y: number,
  z: number,
  R: number,
  sym: PlanSymbol | null,
  rot: number,
  steps = 72,
): void {
  ctx.beginPath();
  symbolRing(x, y, z, R, sym, rot, steps).forEach((p, k) => {
    const s = project(...p);
    if (k) ctx.lineTo(s[0], s[1]);
    else ctx.moveTo(s[0], s[1]);
  });
  ctx.closePath();
}

function ring3D(
  ctx: CanvasRenderingContext2D,
  P: (x: number, z: number) => [number, number, number],
  x: number,
  z: number,
  R: number,
  sym: PlanSymbol | null,
  rot: number,
  steps = 96,
) {
  ctx.beginPath();
  for (let k = 0; k <= steps; k++) {
    const a = (k / steps) * Math.PI * 2;
    const rr = R * (sym ? edgeRadius(sym, a - rot) : 1);
    const s = P(x + Math.cos(a) * rr, z + Math.sin(a) * rr);
    if (k) ctx.lineTo(s[0], s[1]);
    else ctx.moveTo(s[0], s[1]);
  }
  ctx.closePath();
}

/** An explicit outline, placed on the ground and rotated with the plant. */
function polyRing3D(
  ctx: CanvasRenderingContext2D,
  P: (x: number, z: number) => [number, number, number],
  x: number,
  z: number,
  R: number,
  polys: [number, number][][],
  rot: number,
) {
  const cs = Math.cos(rot);
  const sn = Math.sin(rot);
  ctx.beginPath();
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const [px, py] = poly[i];
      const s = P(x + (px * cs - py * sn) * R, z + (px * sn + py * cs) * R);
      if (i) ctx.lineTo(s[0], s[1]);
      else ctx.moveTo(s[0], s[1]);
    }
    ctx.closePath();
  }
}

function drawFixture(
  ctx: CanvasRenderingContext2D,
  P: (x: number, z: number) => [number, number, number],
  x: number,
  z: number,
  R: number,
  kind: "uplight" | "flood" | "pathlight",
  o: DrawOpts,
) {
  // A fixture is drawn at a legible minimum, not at its true 3 inch footprint.
  const r = Math.max(R, 1.1);
  if (kind === "pathlight") {
    for (const f of [0.95, 0.6]) {
      ring3D(ctx, P, x, z, r * f, null, 0, 40);
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = o.lw * 0.8;
      ctx.strokeStyle = o.detail;
      ctx.stroke();
    }
    ctx.setLineDash([]);
    const c = P(x, z);
    ctx.beginPath();
    ctx.arc(c[0], c[1], 2.2, 0, 7);
    ctx.fillStyle = o.stroke;
    ctx.fill();
    return;
  }
  const half = kind === "uplight" ? 0.38 : 0.8; // radians of beam
  // A fixture throws its beam along its own +Z (NightLighting.facingYaw in
  // the app turns +Z to face away from the designer), which in a symbol's
  // frame is a quarter turn on from +X.
  const aim = o.rot + Math.PI / 2;
  const c = P(x, z);
  ctx.beginPath();
  ctx.moveTo(c[0], c[1]);
  for (let k = 0; k <= 16; k++) {
    const a = aim - half + (2 * half * k) / 16;
    const s = P(x + Math.cos(a) * r * 2.2, z + Math.sin(a) * r * 2.2);
    ctx.lineTo(s[0], s[1]);
  }
  ctx.closePath();
  ctx.setLineDash([2, 2]);
  ctx.lineWidth = o.lw * 0.8;
  ctx.strokeStyle = o.detail;
  ctx.stroke();
  ctx.setLineDash([]);
  // the fixture itself: a small solid triangle pointing where it aims
  const tip = P(x + Math.cos(aim) * r * 0.9, z + Math.sin(aim) * r * 0.9);
  const b1 = P(x + Math.cos(aim + 2.4) * r * 0.7, z + Math.sin(aim + 2.4) * r * 0.7);
  const b2 = P(x + Math.cos(aim - 2.4) * r * 0.7, z + Math.sin(aim - 2.4) * r * 0.7);
  ctx.beginPath();
  ctx.moveTo(tip[0], tip[1]);
  ctx.lineTo(b1[0], b1[1]);
  ctx.lineTo(b2[0], b2[1]);
  ctx.closePath();
  ctx.fillStyle = o.stroke;
  ctx.fill();
}
