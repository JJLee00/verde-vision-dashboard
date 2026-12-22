"use client";

import "./looks.css";
import { NightButton } from "@/lib/viewer/NightButton";
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { quatYaw } from "@/lib/blueprint/sheet";
import { xzMetersToRing } from "@/lib/blueprint/normalize";
import type { LatLng } from "@/lib/blueprint/types";
import { publishRevision } from "@/app/viewer/[id]/actions";
import {
  catalogOf,
  designChanged,
  designFromPlan,
  designOnPlan,
  newId,
  OFFERED_SURFACES,
  surfacePrice,
  surfaceRate,
} from "@/lib/site-plan/design";
import { geoToLocal } from "@/lib/site-plan/design";
import { localToGeo, type WalkFit } from "@/lib/site-plan/placed";
import { sheetDesign } from "@/lib/site-plan/sheet-design";
import { diffDesign, summarize } from "@/lib/versions";
import type { PlacedPlantJSON, ProjectFileJSON } from "@/lib/viewer/types";
import type { XZ } from "@/lib/site-plan/plan";
import {
  boundaryOutline,
  centroid,
  crosses,
  FEATURE_TYPES,
  FEET_PER_METER,
  isLineType,
  mainHouse,
  outlineOf,
  pathLength,
  polygonArea,
  withCurves,
  type FeatureType,
  type PlanDraft,
  type PlanFeature,
  type PlanFrame,
  type PlanImage,
  type PlanPlant,
  type PlanSurface,
  type SitePlan,
} from "@/lib/site-plan/plan";
import { clearSitePlan, saveHouseLooks, saveSitePlan } from "./actions";
import { BUILDINGS, carryLook, lookOf, parseLooks, type HouseLook, type OpeningKind } from "@/lib/house/look";
import { HousePanel } from "./house-panel";
import { pavingFor } from "@/lib/pool/stone";
import { AddressSearch, addressFor, HouseCheckLine, useHouseAddress } from "./address-search";
import { money, PlantActions, Schedule, SURFACE_TOOLS } from "./design-panels";
import { groundCover } from "@/lib/pool/build";
import { deskPoolPrice } from "@/lib/site-plan/design";
import { lettering } from "./lettering";
import { Floating, useBeyond, useWide, useWider, type Beyond } from "./floating";
import { useLook } from "./look";
import { LookPicker } from "./look-picker";
import { stoneFor } from "@/lib/pool/stone";
import { stoneOf } from "@/lib/pool/design";
import { usePoolEditor } from "./pool-editor";
import { PoolActions, poolShapeName } from "./pool-panel";
import { usePencilMarks } from "./pencil-bar";
import { InventoryBar, keepSlots, savedSlots, seedSlots, SLOT_COUNT, type Slot } from "./inventory-bar";
import { displayName, PlanPatterns, SurfacePatterns, SurfaceSwatch, TypeSwatch } from "./drawing";
import { feetInches, squareUp, sqFt, type View } from "./geometry";
import { AerialIcon, LockIcon, UploadIcon } from "./icons";
import { readPlanFile } from "./plan-image";
import { plantRadiusM, type SheetPlant } from "./plants";
import {
  BOUNDARY_ID,
  duplicate,
  imageFrame,
  nameOf,
  plantOf,
  removeShape,
  setLocked,
  Sheet,
  shapeOf,
  sheetPlant,
  styleOf,
  surfaceTarget,
  toggleSmooth,
  withEdges,
  type Doc,
  type DrawTarget,
  type ImageTool,
  type Layer,
  type Placing,
  type SheetHandle,
  type Tool,
} from "./sheet";

// The 3D view is the viewer's renderer — big, and only wanted once asked for.
import type { CameraHandle, CameraSpot } from "@/lib/viewer/LivingBlueprint";

const Blueprint3D = dynamic(() => import("@/lib/viewer/LivingBlueprint").then((m) => m.LivingBlueprint), {
  ssr: false,
  loading: () => <p className="p-6 text-sm text-muted">Loading the 3D view…</p>,
});

/**
 * The site plan builder: start from a plot plan (upload it, set its scale
 * and its north) or from the photo (find the property, lock the view), and
 * trace everything already in the yard over it — a plan uploaded onto the
 * photo is scaled and lined up to it — fading it back as the plan fills in (the
 * Blueprint tab, named for the headset's Blueprint mode, in blueprint blue)
 * — then design on it, in 2D or 3D: plants and new surfaces from an
 * inventory bar like the headset's, each picked plant's buttons floating
 * beside it as the headset's do (the Design tab, in the usual green).
 * Saves itself a moment after each finished change.
 *
 * After the corner walk the yard's shapes belong to the headset and the
 * Site tab only shows them. The design can still change here: it's the
 * project's own design, shown back on the photo through the walk's fit, and
 * a change is published as a revision the headset pulls — the same way the
 * 3D viewer's editor publishes. A yard made on the headset opens the same
 * way, with no photo: its own coordinates are the plan's (`yardPlan`).
 */

/* ── Undo ────────────────────────────────────────────────────────── */

type History = { doc: Doc; past: Doc[]; future: Doc[]; merge: string | null };
type HistoryAction =
  // `merge`: a run of the same small edit (typing a name) is one step.
  | { type: "apply"; change: (d: Doc) => Doc; merge?: string }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset"; doc: Doc };

const MAX_UNDO = 100;

function history(h: History, a: HistoryAction): History {
  switch (a.type) {
    case "undo":
      if (h.past.length === 0) return h;
      return { doc: h.past[h.past.length - 1], past: h.past.slice(0, -1), future: [h.doc, ...h.future], merge: null };
    case "redo":
      if (h.future.length === 0) return h;
      return { doc: h.future[0], past: [...h.past, h.doc], future: h.future.slice(1), merge: null };
    case "reset":
      return { doc: a.doc, past: [], future: [], merge: null };
    case "apply": {
      const changed = a.change(h.doc);
      if (changed === h.doc) return h;
      const doc = carryDoors(h.doc, changed);
      if (a.merge && a.merge === h.merge) return { ...h, doc, future: [] };
      return { doc, past: [...h.past, h.doc].slice(-MAX_UNDO), future: [], merge: a.merge ?? null };
    }
  }
}

/** A house reshaped: its doors and windows go to whichever of its walls is
 *  where theirs was. Part of the same step, so one undo puts both back. */
function carryDoors(was: Doc, doc: Doc): Doc {
  if (doc.features === was.features) return doc;
  let looks = doc.houseLooks;
  for (const [id, look] of Object.entries(looks)) {
    if (!look.openings.length) continue;
    const before = was.features.find((f) => f.id.toLowerCase() === id);
    const after = doc.features.find((f) => f.id.toLowerCase() === id);
    if (!before || !after || before === after) continue;
    const next = carryLook(look, outlineOf(before), outlineOf(after));
    if (next !== look) looks = { ...looks, [id]: next };
  }
  return looks === doc.houseLooks ? doc : { ...doc, houseLooks: looks };
}

const docOf = (plan: SitePlan | null): Doc => ({
  boundary: plan?.boundary ?? [],
  ...(plan?.boundarySmooth ? { boundarySmooth: plan.boundarySmooth } : {}),
  ...(plan?.boundaryLocked ? { boundaryLocked: true } : {}),
  features: plan?.features ?? [],
  ...(plan?.mainHouseId ? { mainHouseId: plan.mainHouseId } : {}),
  plants: plan?.plants ?? [],
  surfaces: plan?.surfaces ?? [],
  pools: plan?.pools ?? [],
  houseLooks: plan?.houseLooks ?? {},
});

/** A design the headset holds — placed by the corner walk, or made there:
 *  the published design, in the yard's frame, and the fit that carries the
 *  plan onto it (the walk's, or a yard's own from `yardPlan`). */
export type Walked = { project: ProjectFileJSON; fit: WalkFit };

/** The doc to start from. After the walk the design comes from the
 *  project, not the plan — the plan's own plants and pools were placed by
 *  the walk and have lived in the project since, with the headset's. */
function startOf(initial: SitePlan | null, walked: Walked | null): Doc {
  const doc = docOf(initial);
  if (!walked) return doc;
  const { plants, surfaces, pools } = designOnPlan(walked.project, walked.fit);
  return { ...doc, plants, surfaces, pools, houseLooks: parseLooks(walked.project.houseLooks) ?? {} };
}

/** A placement the catalog can't name, drawn on the plan where it stands. */
function otherOnPlan(p: PlacedPlantJSON, fit: WalkFit): SheetPlant {
  const [x, z] = localToGeo(fit, [p.positionX, p.positionZ]);
  return { id: p.id, model: p.plantModelName, scale: p.scaleX || 1, x, z, rotation: quatYaw(p) + fit.rotation };
}

/* ── The palette ─────────────────────────────────────────────────── */

/** What each thing is drawn with, the usual way first. */
const PALETTE: { target: FeatureType | "Boundary"; tools: Tool[] }[] = [
  { target: "House", tools: ["area", "rect"] },
  { target: "Boundary", tools: ["area", "rect"] },
  { target: "Pool", tools: ["area", "rect", "circle"] },
  { target: "Patio", tools: ["rect", "area", "circle"] },
  { target: "Driveway", tools: ["area", "rect"] },
  { target: "Walkway", tools: ["area", "rect"] },
  { target: "Deck", tools: ["rect", "area"] },
  { target: "Shed", tools: ["rect", "area"] },
  { target: "Garage", tools: ["rect", "area"] },
  { target: "Fence", tools: ["line"] },
  { target: "Retaining Wall", tools: ["line"] },
  { target: "AC Unit", tools: ["rect", "area"] },
  { target: "Fire Pit", tools: ["circle", "area"] },
  { target: "Other", tools: ["area", "rect", "circle"] },
];

const TOOL_LABEL: Record<Tool, string> = {
  select: "Select",
  area: "Shape",
  rect: "Rectangle",
  line: "Line",
  circle: "Circle",
  measure: "Measure",
  place: "Place",
};

/** A length in whole feet. */
const feetAcross = (m: number) => `${Math.round(m * FEET_PER_METER).toLocaleString("en-US")}′`;

/** A box with room added along its top, so a view fitted to it opens
 *  with the drawing clear of the step card docked there. */
const belowStepCard = (f: PlanFrame): PlanFrame => ({ ...f, cz: f.cz - f.halfHeight * 0.18, halfHeight: f.halfHeight * 1.18 });

/** Where a found address opens: the house and a typical lot around it. */
const AROUND_HOUSE = { cx: 0, cz: 0, halfWidth: 40, halfHeight: 30 };

const targetName = (t: DrawTarget) => (t === "Boundary" ? "Yard boundary" : t);

/** The Blueprint tab's ink: the dashboard's accent turned blueprint blue,
 *  so every selection, chip and button says which tab this is. */
const BLUEPRINT_INK = {
  "--accent": "#2d5a80",
  "--accent-bright": "#3a6d97",
  "--accent-dim": "#244a6a",
  "--accent-soft": "rgba(45, 90, 128, 0.2)",
} as React.CSSProperties;

/* ── The builder ─────────────────────────────────────────────────── */

export function SitePlanBuilder({
  projectId,
  projectName,
  initial,
  readOnly,
  designReadOnly,
  walked,
  prices,
  userId,
  planImageUrl,
  fixture,
}: {
  projectId: string;
  projectName: string;
  initial: SitePlan | null;
  /** Why the yard's shapes can't be changed here, or null when they can. */
  readOnly: string | null;
  /** Why the design can't be changed here, or null when it can. */
  designReadOnly: string | null;
  /** The design the headset holds: placed by the corner walk, or made there. */
  walked: Walked | null;
  /** The org's grid prices, "plant_key|size" → price; a blank is $0. */
  prices: Record<string, number>;
  /** The signed-in designer: uploads go in their folder. */
  userId: string;
  /** A link to the uploaded plan's picture, when there is one. */
  planImageUrl: string | null;
  /** The dev fixture: everything works, nothing saves. */
  fixture: boolean;
}) {
  const router = useRouter();
  const sheet = useRef<SheetHandle | null>(null);
  const [{ doc, past, future }, dispatch] = useReducer(history, null, () => ({
    doc: startOf(initial, walked),
    past: [],
    future: [],
    merge: null,
  }));
  const apply = (change: (d: Doc) => Doc, merge?: string) => dispatch({ type: "apply", change, merge });

  const [origin, setOrigin] = useState<LatLng | null>(initial?.origin ?? null);
  const [frame, setFrame] = useState<PlanFrame | null>(initial?.frame ?? null);
  const [framing, setFraming] = useState(!initial && !readOnly);
  const [address, setAddress] = useState(initial?.lookupAddress ?? "");
  // The photo's strength on each tab: full for tracing, faint under the
  // design. Always the satellite now; a plan saved with "None" (or the old
  // Map) opens with the photo off.
  const photoOff = initial != null && initial.underlay.kind !== "satellite";
  const [siteOpacity, setSiteOpacity] = useState(photoOff ? 0 : (initial?.underlay.opacity ?? 1));
  const [designOpacity, setDesignOpacity] = useState(photoOff ? 0 : (initial?.underlay.designOpacity ?? 0.35));
  const [planImage, setPlanImage] = useState<PlanImage | null>(initial?.planImage ?? null);
  const [imageUrl, setImageUrl] = useState<string | null>(planImageUrl);
  const [imageTool, setImageTool] = useState<ImageTool | null>(null);
  const [uploading, setUploading] = useState(false);
  // Started from an uploaded plan rather than the photo: the drawing is the
  // sheet, with no address needed.
  const [planFirst, setPlanFirst] = useState(initial?.startedFrom === "plan");
  // Just uploaded to start the plan: its scale, then its north, in steps.
  const [guided, setGuided] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [lotLines, setLotLines] = useState(false);
  const [grid, setGrid] = useState(true);
  const [gridSnap, setGridSnap] = useState(false);
  const [tool, setTool] = useState<Tool>("select");
  const [target, setTarget] = useState<DrawTarget>("House");
  const [toolFor, setToolFor] = useState<Partial<Record<DrawTarget, Tool>>>({});
  const [selected, setSelectedOnly] = useState<string | null>(null);
  // Plants picked together, two or more; `selected` is null while they are.
  const [group, setGroup] = useState<string[]>([]);
  // In 3D, the house picked, which of its doors and windows, and the kind
  // the next click on a wall puts there.
  const [houseOn, setHouseOn] = useState<{ id: string; opening: number | null; adding: OpeningKind | null } | null>(null);
  const [housesUp, setHousesUp] = useState(false);
  /** Picks one thing (or nothing), letting go of any group. */
  const setSelected = (id: string | null) => {
    setGroup([]);
    setSelectedOnly(id);
    setHouseOn(null);
  };
  const [confirmClear, setConfirmClear] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // A placed plan opens on its design: the yard's shapes are the headset's.
  const [layer, setLayer] = useState<Layer>(
    walked || initial?.plants?.length || initial?.surfaces?.length ? "design" : "site"
  );
  const [view, setView] = useState<"plan" | "3d">("plan");
  // 2D and 3D hand over the same ground: 3D opens straight down over what
  // the sheet showed and tilts down; back in 2D, it tilts up and fades,
  // and the sheet is under it on the same spot.
  const cam3d = useRef<CameraHandle>(null);
  const [dayLook, setLook] = useLook();
  const [footsteps, setFootsteps] = useState(true);
  const [walkRequested, setWalk] = useState(false);
  const [night,setNight]=useState(false);
  const look=night?"light":dayLook;
  // The browser can draw the lit view, so the themes: told once 3D is up.
  const [themed, setThemed] = useState(false);
  // What the bar is drawn in: the plan's is always the plain one.
  const barLook = view === "3d" && themed ? look : "light";
  // The rest of the page follows it, on the Design tab.
  const pageLook = layer === "design" ? barLook : "light";
  const marks = usePencilMarks(pageLook === "pencil");
  // How much of the 3D view's foot each bar takes up.
  const barRoom = { light: 116, pencil: 138, desert: 156 }[barLook];
  const [openFrom, setOpenFrom] = useState<CameraSpot | null>(null);
  const [opened3d, setOpened3d] = useState(0);
  const [leaving3d, setLeaving3d] = useState(false);
  const [in3d, setIn3d] = useState(false);
  /** It's taking a while: the sheet says so, as it's still what shows. */
  const [slow3d, setSlow3d] = useState(false);
  // A shape is part drawn on the sheet: the bar's Undo takes its last point.
  const [tracing, setTracing] = useState(false);
  // The 3D view gets ready while the pointer's on its button.
  const [warm3d, setWarm3d] = useState(false);
  const cool3d = useRef<ReturnType<typeof setTimeout>>(undefined);
  const opacity = layer === "design" ? designOpacity : siteOpacity;
  const setOpacity = layer === "design" ? setDesignOpacity : setSiteOpacity;
  const [placing, setPlacing] = useState<Placing | null>(null);
  // The inventory bar: what this browser last kept on it, or else what
  // this design uses most.
  const [slots, setSlots] = useState<Slot[]>(() => seedSlots(doc.plants, doc.surfaces));
  const [active, setActive] = useState(0);
  useEffect(() => {
    const kept = savedSlots();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- storage exists only in the browser, after hydration
    if (kept) setSlots(kept);
  }, []);

  const siteEditable = !readOnly && !framing && frame != null;
  // A plan started from an upload is traced at its scale, so it has to
  // have one first.
  const needsScale = planFirst && planImage != null && !planImage.scaled;
  const canTrace = siteEditable && !needsScale;
  const designEditable = !designReadOnly && !framing && frame != null && !needsScale;
  const editable = view === "plan" && (layer === "site" ? canTrace : designEditable);
  const empty =
    doc.features.length === 0 &&
    doc.boundary.length === 0 &&
    doc.plants.length === 0 &&
    doc.surfaces.length === 0 &&
    doc.pools.length === 0;

  /* ── Saving, before the walk ── */

  const draft: PlanDraft | null =
    (origin || planFirst) && frame && !readOnly
      ? {
          provider: initial?.provider ?? "trace",
          lookupAddress: address,
          ...(origin ? { origin } : {}),
          ...(planFirst ? { startedFrom: "plan" as const } : {}),
          frame,
          underlay: { kind: "satellite", opacity: siteOpacity, designOpacity },
          ...(planImage ? { planImage } : {}),
          ...(initial?.mapOffset ? { mapOffset: initial.mapOffset } : {}),
          boundary: doc.boundary,
          ...(doc.boundarySmooth ? { boundarySmooth: doc.boundarySmooth } : {}),
          ...(doc.boundaryLocked ? { boundaryLocked: true } : {}),
          features: doc.features,
          ...(doc.mainHouseId ? { mainHouseId: doc.mainHouseId } : {}),
          ...(doc.plants.length ? { plants: doc.plants } : {}),
          ...(doc.surfaces.length ? { surfaces: doc.surfaces } : {}),
          ...(doc.pools.length ? { pools: doc.pools } : {}),
          ...(Object.keys(doc.houseLooks).length ? { houseLooks: doc.houseLooks } : {}),
        }
      : null;
  const key = draft ? JSON.stringify(draft) : null;
  const [savedKey, setSavedKey] = useState(key);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Saves run one after another, so an older one can never land last.
  const chain = useRef<Promise<void>>(Promise.resolve());

  function save(k: string) {
    chain.current = chain.current.then(async () => {
      setSaving(true);
      const result = fixture
        ? ({ ok: true } as const)
        : await saveSitePlan(projectId, JSON.parse(k)).catch(
            (err: unknown) => ({ ok: false, error: err instanceof Error ? err.message : String(err) }) as const
          );
      setSaving(false);
      if (result.ok) {
        setSavedKey(k);
        setSaveError(null);
      } else setSaveError(result.error);
    });
    return chain.current;
  }

  // A moment after each finished change. Half-drawn shapes live in the
  // sheet, so they never reach here until they're finished.
  useEffect(() => {
    if (!key || key === savedKey) return;
    const timer = setTimeout(() => void save(key), 800);
    return () => clearTimeout(timer);
  });

  // After the walk the houses' looks still save themselves: they're this
  // dashboard's alone, so there's nothing to publish.
  const looksKey = JSON.stringify(doc.houseLooks);
  const [savedLooks, setSavedLooks] = useState(looksKey);
  const looksDirty = walked != null && !designReadOnly && looksKey !== savedLooks;
  function saveLooks(k: string) {
    chain.current = chain.current.then(async () => {
      const result = fixture
        ? ({ ok: true } as const)
        : await saveHouseLooks(projectId, JSON.parse(k)).catch(
            (err: unknown) => ({ ok: false, error: err instanceof Error ? err.message : String(err) }) as const
          );
      // Taken as saved either way, so a failure is said once, not every
      // second; the next change tries again with everything.
      setSavedLooks(k);
      if (!result.ok) say(`The house wasn't saved: ${result.error}`);
    });
    return chain.current;
  }
  useEffect(() => {
    if (!looksDirty) return;
    const timer = setTimeout(() => void saveLooks(looksKey), 800);
    return () => clearTimeout(timer);
  });

  const dirty = key != null && key !== savedKey;

  /* ── Publishing, after the walk ── */

  // The design as published. It moves on with each publish here.
  const [base, setBase] = useState<ProjectFileJSON | null>(walked?.project ?? null);
  const fit = walked?.fit ?? null;
  const others = useMemo(() => (base && fit ? designOnPlan(base, fit).others : []), [base, fit]);
  // Pools in the yard that can't be read as recipes: drawn, never edited.
  const fixedPools = useMemo(() => (base && fit ? designOnPlan(base, fit).fixedPools : []), [base, fit]);
  // The ground every pool takes, which the surfaces round them are priced
  // without.
  const deskCover = useMemo(() => doc.pools.flatMap(groundCover), [doc.pools]);
  const poolCover = useMemo(() => [...fixedPools.flatMap((p) => p.cover), ...deskCover], [fixedPools, deskCover]);

  // Before the walk, pools are the plan's; after it, the yard's — built
  // here or in the headset, published like any other change.
  const poolsEditable = designEditable;
  const pe = usePoolEditor({
    pools: doc.pools,
    apply: (change, merge) => apply((d) => ({ ...d, ...change(d) }), merge),
    undo: () => dispatch({ type: "undo" }),
    redo: () => dispatch({ type: "redo" }),
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    say,
    prices,
    editable: poolsEditable,
    selected,
    onSelect: setSelected,
    returnToPlan: () => { setView("plan"); setLeaving3d(false); },
    camera: {
      view: () => sheet.current?.view() ?? null,
      show: (v) => sheet.current?.show(v),
      fit: (b) => sheet.current?.fit(b),
    },
  });
  // The published design read back through the plan, so "unchanged" means
  // what the Design tab would publish, not a rounding of it.
  const baseline = useMemo(() => {
    if (!base || !fit) return null;
    const d = designOnPlan(base, fit);
    return designFromPlan(base, fit, d.plants, d.surfaces, d.others, d.pools);
  }, [base, fit]);
  const staged = useMemo(
    () => (base && fit ? designFromPlan(base, fit, doc.plants, doc.surfaces, others, doc.pools) : null),
    [base, fit, doc.plants, doc.surfaces, others, doc.pools]
  );
  const unpublished = baseline != null && staged != null && designChanged(baseline, staged);
  const changes = unpublished ? summarize(diffDesign(base, staged)) : null;
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState<string | null>(null);

  async function publish() {
    if (!staged || !unpublished || publishing) return;
    setPublishing(true);
    const result = fixture
      ? ({ ok: true, revision: 0 } as const)
      : await publishRevision(projectId, staged).catch(
          (err: unknown) => ({ ok: false, error: err instanceof Error ? err.message : String(err) }) as const
        );
    setPublishing(false);
    if (!result.ok) return say(`Not published: ${result.error}`);
    // What the server published: the pools stamped as the desk's.
    setBase("design" in result ? result.design : staged);
    setPublished(fixture ? "Sample — nothing was published" : `Published as revision ${result.revision}`);
  }

  function discard() {
    if (!base || !fit) return;
    const { plants, surfaces, pools } = designOnPlan(base, fit);
    apply((d) => ({ ...d, plants, surfaces, pools }));
    setSelected(null);
  }

  useEffect(() => {
    if (!dirty && !unpublished && !looksDirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, unpublished, looksDirty]);

  async function leave() {
    if (unpublished && !window.confirm("Leave without publishing? Your design changes will be lost.")) return;
    if (dirty && key) await save(key);
    if (looksDirty) await saveLooks(looksKey);
    router.push(`/dashboard/projects/${projectId}`);
  }

  /* ── Framing ── */

  function lock() {
    const box = sheet.current?.visibleBox();
    if (!box || !origin) return;
    if (empty) {
      // Nothing traced yet, so the plan can sit on the middle of the view.
      const [centre] = xzMetersToRing([[box.cx, box.cz]], origin);
      setOrigin(centre);
      sheet.current?.shift(-box.cx, -box.cz);
      setFrame({ ...box, cx: 0, cz: 0 });
    } else setFrame(box);
    setFraming(false);
    if (empty) pick("House");
  }

  /* ── What the tools make ── */

  function pick(t: FeatureType | "Boundary") {
    const tools = PALETTE.find((p) => p.target === t)!.tools;
    setImageTool(null);
    setTarget(t);
    setTool(toolFor[t] ?? tools[0]);
    setSelected(null);
  }

  function pickSurface(style: string) {
    const t = surfaceTarget(style);
    setTarget(t);
    setTool(toolFor[t] ?? SURFACE_TOOLS[0]);
    setPlacing(null);
    setSelected(null);
    if (view === "3d") {
      setView("plan");
      say("Surfaces are drawn on the plan.");
    }
  }

  function place(p: Placing | null) {
    setPlacing(p);
    setHouseOn(null);
    setTool(p ? "place" : "select");
    if (p) setSelected(null);
  }

  /** The bar armed a slot: plant what's in it, or draw it. */
  function arm(index: number, slot: Slot) {
    setActive(index);
    if (slot?.kind === "plant") place({ key: slot.key, size: slot.size });
    else if (slot?.kind === "surface") pickSurface(slot.style);
  }

  function changeSlots(next: Slot[], nextActive?: number) {
    setSlots(next);
    keepSlots(next);
    if (nextActive != null) setActive(nextActive);
  }

  // The 3D view hands back the project's own metres: the plan's before the
  // walk, the yard's after it — which the walk's fit lays back on the plan.
  const fromLocal = (x: number, z: number): XZ => (fit ? localToGeo(fit, [x, z]) : [x, z]);
  const toLocal = (x: number, z: number): XZ => (fit ? geoToLocal(fit, [x, z]) : [x, z]);
  /** Plan metres to the project's metre: 1, unless the walk's fit scales. */
  const localScale = () => {
    const [a, b] = [fromLocal(0, 0), fromLocal(1, 0)];
    return Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  };
  /** Up the sheet — north — in the project's own metres. */
  const localNorth = (): [number, number] => {
    const [a, b] = [toLocal(0, 0), toLocal(0, -1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  const spotOf = (v: View): CameraSpot => {
    const [x, z] = toLocal(v.cx, v.cz);
    return { at: [x, z], pxPerM: v.ppm * localScale(), north: localNorth() };
  };
  /** Where the 2D sheet is looking, for the 3D view to open over. */
  function sheetSpot(): CameraSpot | null {
    const shown = sheet.current?.view();
    return shown ? spotOf(shown) : null;
  }

  function readyUp() {
    setOpenFrom(sheetSpot());
    setIn3d(false);
    setOpened3d((n) => n + 1);
  }

  function changeView(v: "plan" | "3d") {
    if (v === view) return;
    setWalk(false);
    setHouseOn(null);
    if (v === "3d") {
      // The 3D view plants and picks; shapes and lengths are the plan's.
      if (tool !== "select" && tool !== "place") onTool("select");
      if (!warm3d) readyUp();
      setWarm3d(false);
      setLeaving3d(false);
    } else {
      const spot = cam3d.current?.flatten(localNorth());
      if (spot) {
        const [cx, cz] = fromLocal(spot.at[0], spot.at[1]);
        sheet.current?.show({ cx, cz, ppm: spot.pxPerM / localScale() });
        setLeaving3d(true);
      }
    }
    setView(v);
  }

  // The 3D view gone back to 2D stays long enough to tilt up and fade.
  useEffect(() => {
    if (!leaving3d) return;
    const t = setTimeout(() => setLeaving3d(false), 1260);
    return () => clearTimeout(t);
  }, [leaving3d]);

  function onTool(t: Tool) {
    setTool(t);
    if (t !== "place") setPlacing(null);
    if (t !== "select") setImageTool(null);
  }

  function switchLayer(l: Layer) {
    if (l === layer) return;
    setLayer(l);
    // The blueprint is flat: 3D is the design's.
    if (l === "site") {
      setView("plan");
      setLeaving3d(false);
    }
    setImageTool(null);
    setTool("select");
    setPlacing(null);
    setSelected(null);
  }

  function say(text: string) {
    setNotice(text);
    setTimeout(() => setNotice((n) => (n === text ? null : n)), 4000);
  }

  async function clearAll() {
    setConfirmClear(false);
    if (!fixture) {
      const result = await clearSitePlan(projectId);
      if (!result.ok) return say(result.error);
    }
    dispatch({ type: "reset", doc: docOf(null) });
    setOrigin(null);
    setFrame(null);
    setAddress("");
    setSelected(null);
    setTool("select");
    setLayer("site");
    setFraming(true);
    setSavedKey(null);
    // Back to the choice: a plan, or the photo.
    dropImage();
    setPlanFirst(false);
  }

  /* ── Picking plants together ── */

  /** The picked plants, as they are in the doc: a group, or one. */
  const chosen: PlanPlant[] =
    layer !== "design"
      ? []
      : group.length
        ? doc.plants.filter((p) => group.includes(p.id))
        : (plantOf(doc, selected) ? [plantOf(doc, selected)!] : []);

  /** Picks these plants: a group of two or more, or one. */
  function choose(ids: string[]) {
    const real = [...new Set(ids)].filter((id) => doc.plants.some((p) => p.id === id));
    if (real.length >= 2) {
      setSelectedOnly(null);
      setGroup(real);
    } else setSelected(real[0] ?? null);
  }

  /** Shift-click: a plant into the picked ones, or out of them. */
  function toggle(id: string) {
    const now = chosen.map((p) => p.id);
    choose(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]);
  }

  const chosenIds = new Set(chosen.map((p) => p.id));

  /** Turns the picked plants 45°: a lone plant where it stands, a group
   *  round its middle, as a cluster. */
  function turnChosen(by = -Math.PI / 4) {
    if (!chosen.length) return;
    const [cx, cz] = chosen.length > 1 ? centreOf(chosen) : [0, 0];
    // A yaw turned down is clockwise on the sheet, which is the positions'
    // angle turned up (z runs down the screen).
    const [c, s] = [Math.cos(-by), Math.sin(-by)];
    apply((d) => ({
      ...d,
      plants: d.plants.map((p) => {
        if (!chosenIds.has(p.id)) return p;
        const at = chosen.length > 1 ? { x: cx + (p.x - cx) * c - (p.z - cz) * s, z: cz + (p.x - cx) * s + (p.z - cz) * c } : {};
        return { ...p, ...at, rotation: turned(p.rotation, by) };
      }),
    }));
  }

  /** Copies of the picked plants — a lone one beside itself, a group
   *  beside the group — picked in their place. */
  function duplicateChosen() {
    if (!chosen.length) return;
    if (chosen.length === 1) {
      const copy = duplicate(doc, chosen[0].id);
      if (copy) {
        apply(() => copy.doc);
        setSelected(copy.id);
      }
      return;
    }
    let [x0, x1] = [Infinity, -Infinity];
    for (const p of chosen) {
      const r = sheetPlant(p) ? plantRadiusM(sheetPlant(p)!) : 0.5;
      [x0, x1] = [Math.min(x0, p.x - r), Math.max(x1, p.x + r)];
    }
    const step = x1 - x0 + 0.3;
    const copies = chosen.map((p) => ({ ...p, id: newId(), x: p.x + step }));
    apply((d) => ({ ...d, plants: [...d.plants, ...copies] }));
    // Not `choose`: the copies aren't in the doc until the next render.
    setSelectedOnly(null);
    setGroup(copies.map((p) => p.id));
  }

  function deleteChosen() {
    if (!chosen.length) return;
    apply((d) => ({ ...d, plants: d.plants.filter((p) => !chosenIds.has(p.id)) }));
    setSelected(null);
  }

  function changeChosen(next: Pick<PlanPlant, "key" | "size">) {
    apply((d) => ({ ...d, plants: d.plants.map((p) => (chosenIds.has(p.id) ? { ...p, ...next } : p)) }));
  }

  /* ── An uploaded plot plan ── */

  const fileRef = useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    if (uploading) return;
    setUploading(true);
    setDropping(false);
    try {
      const read = await readPlanFile(file);
      const ext = read.blob.type === "image/png" ? "png" : read.blob.type === "image/webp" ? "webp" : "jpg";
      const path = planImagePath(fixture ? "fixture" : userId, projectId, ext);
      const url = URL.createObjectURL(read.blob);
      if (!fixture) {
        const supabase = createClient();
        const { error } = await supabase.storage
          .from("project-media")
          .upload(path, read.blob, { contentType: read.blob.type || "image/png" });
        if (error) throw new Error(error.message);
      }
      const kept = { path, name: read.name, w: read.w, h: read.h, rotation: 0, opacity: 0.85, ...(read.ppi ? { ppi: read.ppi } : {}) };
      let next: PlanImage;
      if (origin) {
        // Until its scale is set, it covers most of the locked view.
        const f = frame ?? { cx: 0, cz: 0, halfWidth: 30, halfHeight: 30 };
        const scale = Math.min((f.halfWidth * 1.8) / read.w, (f.halfHeight * 1.8) / read.h);
        next = { ...kept, x: f.cx, z: f.cz, scale };
      } else {
        // Nothing under it: the drawing is the sheet, about 200 ft across
        // until its scale is set — where the one it replaces was, if any.
        next = { ...kept, x: planImage?.x ?? 0, z: planImage?.z ?? 0, scale: 60 / Math.max(read.w, read.h) };
        setPlanFirst(true);
        setFraming(false);
        setFrame(imageFrame(next));
        sheet.current?.fit(belowStepCard(imageFrame(next)));
      }
      setPlanImage(next);
      if (imageUrl?.startsWith("blob:")) URL.revokeObjectURL(imageUrl);
      setImageUrl(url);
      // Traced instead of the photo; the slider brings it back to line up against.
      setSiteOpacity(0);
      setTool("select");
      setPlacing(null);
      setSelected(null);
      setImageTool("scale");
      // A plan begun from this upload is walked through its setup.
      setGuided(!origin && empty);
    } catch (err) {
      say(err instanceof Error ? err.message : "The plan couldn't be uploaded.");
    } finally {
      setUploading(false);
    }
  }

  function removeImage() {
    dropImage();
    if (siteOpacity === 0) setSiteOpacity(1);
    // A plan begun from it with nothing traced yet goes back to the start.
    if (planFirst && !origin && empty) {
      setPlanFirst(false);
      setFrame(null);
      setFraming(true);
    }
  }

  function dropImage() {
    setPlanImage(null);
    setImageTool(null);
    setGuided(false);
    if (imageUrl?.startsWith("blob:")) URL.revokeObjectURL(imageUrl);
    setImageUrl(null);
  }

  /** The uploaded plan moved, sized or turned. A plan started from it has
   *  no photo to frame, so its sheet of paper is the drawing and follows
   *  it; and a new scale or north brings the whole drawing into view. */
  function changeImage(next: PlanImage) {
    const resized = next.scaled && next.scale !== planImage?.scale;
    // Nothing traced on it yet, a plan started from it keeps to the middle of
    // the sheet whatever size it comes out, well inside the sheet's reach.
    if (resized && planFirst && !origin && empty) next = { ...next, x: 0, z: 0 };
    const turned = next.north && next.rotation !== planImage?.rotation;
    setPlanImage(next);
    if (planFirst && !origin) setFrame(imageFrame(next));
    if (resized || turned) sheet.current?.fit(guided ? belowStepCard(imageFrame(next)) : imageFrame(next));
  }

  /** A step on the uploaded plan is done. Just uploaded, it walks on: the
   *  scale, then the north, then the house to trace first. */
  function imageDone(t: "scale" | "north") {
    if (!guided) return;
    if (t === "scale") {
      setGuided(true);
      setImageTool("north");
    } else if (empty) pick("House");
  }

  function changeImageTool(t: ImageTool | null) {
    setImageTool(t);
    if (!t) setGuided(false);
  }

  /** The photo dragged under a plan started from an upload: the map moves
   *  under the plan, never the plan over the map. */
  function movePhoto([dx, dz]: XZ) {
    if (origin) setOrigin(xzMetersToRing([[-dx, -dz]], origin)[0]);
  }

  /** An address added to a plan started from an upload. The photo comes in
   *  centred on the house, or the drawing, and is slid into place from there. */
  function addAddress(hit: { lat: number; lng: number }, label: string) {
    const main = mainHouse(doc);
    const at: XZ = main ? centroid(outlineOf(main)) : planImage ? [planImage.x, planImage.z] : [frame?.cx ?? 0, frame?.cz ?? 0];
    setOrigin(xzMetersToRing([[-at[0], -at[1]]], hit)[0]);
    setAddress(label);
    setSiteOpacity((o) => (o < 0.5 ? 0.7 : o));
    setTool("select");
    setPlacing(null);
    setSelected(null);
    setImageTool("photo");
  }

  function toggleImageTool(t: ImageTool) {
    setGuided(false);
    if (imageTool === t) return setImageTool(null);
    if (t === "photo") setSiteOpacity((o) => (o < 0.5 ? 0.7 : o));
    setTool("select");
    setPlacing(null);
    setSelected(null);
    if (planImage?.hidden) setPlanImage({ ...planImage, hidden: undefined });
    setImageTool(t);
  }

  /* ── The address check, on the main house ── */

  const house = mainHouse(doc);
  const houseRing = house && origin && house.shape === "area" ? xzMetersToRing(outlineOf(house), origin) : [];
  const check = useHouseAddress(houseRing, address);

  /* ── The plants the sheet draws but never picks ── */

  const otherPlants = useMemo(() => (fit ? others.map((o) => otherOnPlan(o, fit)) : []), [others, fit]);

  /* ── The 3D view: the design as the headset will build it ── */

  const [panelHidden,setPanelHidden] = useState(false);
  const previewID = pe.open?.tab === 4 ? pe.open.id : null;
  const project3d = useMemo(
    () => {
      if (view !== "3d" && !leaving3d && !warm3d) return null;
      const yard = staged ? { ...staged, houseLooks: doc.houseLooks } : sheetDesign(null, doc, projectName);
      if (!yard || !previewID) return yard;
      return {...yard, pools:yard.pools?.map(p=>p.id===previewID ? {...p,reached:null} : p)};
    },
    [view, leaving3d, warm3d, staged, doc, projectName, previewID]
  );

  const status = walked
    ? null
    : readOnly
      ? null
      : fixture
        ? "Sample plan — nothing is saved"
        : saveError
          ? null
          : !draft
            ? null
            : saving || dirty
              ? "Saving…"
              : "Saved";

  const banner = layer === "site" ? readOnly : designReadOnly;

  // The 3D view has no bars or panels round it: the yard runs edge to edge,
  // and the name, the list and what's picked float on it.
  const [viewBox, beyond] = useBeyond();
  const wide = useWide();
  const open = wide && !pe.panel && !banner;
  // Once the view's on its way in: till then it's the flat sheet there.
  const bare = open && layer === "design" && view === "3d" && themed;
  const floating = bare && in3d;
  const walking = walkRequested && floating && !leaving3d;
  const spread = open ? beyond : null;
  // The yard's in the middle of the page, as the bar is.
  const aside = open && themed ? beyond.right / 2 : 0;
  // A bar that's the page's whole width is there before the view is; any
  // other moves over as the panels go.
  const centred = barLook === "desert" ? bare : floating;
  const beside = useWider() && barLook !== "desert";

  /* ── The inventory bar, and designing in 3D ── */

  const armed = layer === "design" && (tool === "place" || (SURFACE_TOOLS.includes(tool) && styleOf(target) != null));

  // 1–7 arm the bar's slots, as the headset's sit under the hand; R turns
  // what's picked. A group's keys are all here, and in 3D Esc puts the bar
  // down and Delete takes the picked plant — on the plan, the sheet's own
  // keys look after one plant.
  useEffect(() => {
    if (layer !== "design" || (!designEditable && !walking)) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.defaultPrevented || document.querySelector("dialog[open], [role=dialog][aria-modal=true]")) return;
      if (walking && e.key === "Escape" && tool === "select" && !houseOn && !selected && !chosen.length) {
        setWalk(false);
        return;
      }
      if (!designEditable) return;
      const here = chosen.length > 0 && (group.length > 0 || view === "3d");
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d" && here) {
        e.preventDefault();
        duplicateChosen();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.toLowerCase() === "r" && chosen.length && tool === "select") {
        e.preventDefault();
        turnChosen(e.shiftKey ? Math.PI / 4 : -Math.PI / 4);
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && view === "3d" && openingOn != null) {
        e.preventDefault();
        removeOpening();
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && here) {
        e.preventDefault();
        deleteChosen();
        return;
      }
      const n = Number(e.key);
      // Not while a shape is being drawn: its lengths are typed in digits.
      if (Number.isInteger(n) && n >= 1 && n <= SLOT_COUNT && (tool === "select" || tool === "place")) {
        const slot = slots[n - 1];
        if (!slot) return;
        e.preventDefault();
        arm(n - 1, slot);
        return;
      }
      if (view !== "3d") return;
      // The plan's own keys stand down while it's hidden: these are 3D's.
      if (e.key === "Escape") {
        if (tool !== "select") onTool("select");
        else if (houseOn && (houseOn.adding || openingOn != null)) setHouseOn({ ...houseOn, adding: null, opening: null });
        else if (houseOn) setHouseOn(null);
        else setSelected(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* ── The picked house, in 3D ── */

  const houseShape = houseOn ? (doc.features.find((f) => f.id.toLowerCase() === houseOn.id && BUILDINGS.includes(f.type)) ?? null) : null;
  // One an undo took away isn't picked any more.
  const openingOn = houseOn?.opening != null && lookOf(doc.houseLooks, houseOn.id).openings[houseOn.opening] ? houseOn.opening : null;
  function changeHouse(id: string, change: (look: HouseLook) => HouseLook, merge?: string) {
    apply((d) => ({ ...d, houseLooks: { ...d.houseLooks, [id]: change(lookOf(d.houseLooks, id)) } }), merge && `${id}:${merge}`);
  }
  function removeOpening() {
    if (!houseOn || openingOn == null || !designEditable) return;
    const gone = openingOn;
    changeHouse(houseOn.id, (l) => ({ ...l, openings: l.openings.filter((_, i) => i !== gone) }));
    setHouseOn({ ...houseOn, opening: null });
  }

  const planting = tool === "place" && placing ? catalogOf(placing) : null;
  const designing3d = layer === "design" && designEditable;
  const designer3d = designing3d
    ? {
        placing: planting ? { model: planting.size.modelName, scale: planting.size.heightMultiplier } : null,
        onPlace: (x: number, z: number) => {
          if (!placing) return;
          const [px, pz] = fromLocal(x, z);
          const plant = { id: newId(), key: placing.key, size: placing.size, x: px, z: pz, rotation: Math.random() * Math.PI * 2 - Math.PI };
          apply((d) => ({ ...d, plants: [...d.plants, plant] }));
        },
        onMove: (moves: { id: string; x: number; z: number }[]) => {
          // A plant already in the yard isn't the design's to move: the
          // view puts it back.
          const to = new Map(moves.filter((m) => doc.plants.some((q) => q.id === m.id)).map((m) => [m.id, fromLocal(m.x, m.z)]));
          if (!to.size) return;
          apply((d) => ({
            ...d,
            plants: d.plants.map((q) => {
              const at = to.get(q.id);
              return at ? { ...q, x: at[0], z: at[1] } : q;
            }),
          }));
        },
        onAnchor: placeActions,
        surface: selected && doc.surfaces.some((x) => x.id === selected) ? selected : null,
        onSurface: (id: string) => {
          const x = doc.surfaces.find((q) => q.id.toLowerCase() === id.toLowerCase());
          setHouseOn(null);
          setSelected(x ? x.id : null);
        },
        houses: {
          picked: houseShape ? houseOn!.id : null,
          opening: houseShape ? openingOn : null,
          adding: houseShape ? houseOn!.adding : null,
          onLit: (lit: boolean) => {
            setHousesUp(lit);
            if (!lit) setHouseOn(null);
          },
          onPick: (id: string | null) => {
            setSelected(null);
            if (id && doc.features.some((f) => f.id.toLowerCase() === id)) setHouseOn({ id, opening: null, adding: null });
          },
          onOpening: (opening: number | null) => setHouseOn((h) => h && { ...h, opening }),
          onAdd: (id: string, o: { kind: OpeningKind; wall: number; at: number }) => {
            changeHouse(id, (l) => ({ ...l, openings: [...l.openings, o] }));
            // Another house's wall: it's the one being worked on now.
            setHouseOn((h) => h && { ...h, id, opening: null });
          },
          onSlide: (id: string, index: number, to: { wall: number; at: number }) => {
            changeHouse(id, (l) => ({ ...l, openings: l.openings.map((o, i) => (i === index ? { ...o, ...to } : o)) }));
            setHouseOn((h) => h && { ...h, id, opening: index });
          },
        },
      }
    : null;

  // The picked plants' buttons, by them in 3D. The view says where they are
  // on screen as it moves, and the row follows without a re-render.
  const anchorRef = useRef<HTMLDivElement>(null);
  function placeActions(at: { x0: number; y0: number; x1: number; y1: number } | null) {
    const el = anchorRef.current;
    const box = el?.parentElement;
    if (!el || !box) return;
    if (!at) {
      el.style.visibility = "hidden";
      return;
    }
    const h = el.offsetHeight || 104;
    const floor = box.clientHeight - barRoom;
    let top = at.y1 + 12;
    if (top + h > floor) top = at.y0 - 12 - h;
    el.style.left = `${Math.min(box.clientWidth - (spread?.right ?? 0) - 160, Math.max(160, (at.x0 + at.x1) / 2))}px`;
    el.style.top = `${Math.max(56 + (spread?.top ?? 0), Math.min(floor - h, top))}px`;
    el.style.visibility = "visible";
  }

  const pickedPool = selected && !pe.open ? (doc.pools.find((p) => p.id === selected) ?? null) : null;
  const actions = pickedPool ? (
    <PoolActions
      name={pe.nameOf(pickedPool.id)}
      shape={poolShapeName(pickedPool)}
      price={deskPoolPrice(pickedPool, prices)}
      finished={pickedPool.reached == null}
      editable={poolsEditable}
      onOpen={() => pe.openPool(pickedPool.id)}
      onDelete={() => {
        apply((d) => ({ ...d, pools: d.pools.filter((q) => q.id !== pickedPool.id) }));
        setSelected(null);
      }}
    />
  ) : chosen.length && designEditable ? (
      <PlantActions
        key={chosen.map((p) => p.id).join()}
        plants={chosen}
        prices={prices}
        onChange={changeChosen}
        onTurn={() => turnChosen()}
        onDuplicate={duplicateChosen}
        onDelete={deleteChosen}
      />
    ) : null;

  /* ── What the page is made of, round the view or floating on it ── */

  const tabs = (
    <Tabs
      value={layer}
      options={[
        { value: "site", label: "Blueprint" },
        { value: "design", label: "Design" },
      ]}
      onChange={switchLayer}
      disabled={framing}
    />
  );
  // There's no Blueprint in 3D: that's back in 2D. Its theme's there instead,
  // where the browser can draw one; and the bar that's on its way out as the
  // panels go is left as it was.
  const theme = themed && !night && <LookPicker look={look} onLook={setLook} inBar={!floating} />;
  const flat = layer !== "design" || view !== "3d" || (themed ? open : !in3d);
  const whereabouts =
    framing && empty ? (
      origin && (
        <AddressSearch
          initialQuery={address}
          onFound={(hit, query) => {
            setOrigin({ lat: hit.lat, lng: hit.lng });
            setAddress(addressFor(hit, query));
            sheet.current?.fit(AROUND_HOUSE);
          }}
        />
      )
    ) : planFirst && !origin && !readOnly ? (
      // Optional on a plan: it names the project's place, and brings
      // the photo in under the drawing.
      <AddressSearch
        initialQuery=""
        placeholder="Add the address (optional)"
        onFound={(hit, query) => addAddress(hit, addressFor(hit, query))}
      />
    ) : (
      <p className="truncate text-sm text-muted">{address || (initial?.provider === "headset" ? "Drawn on the headset" : "No address")}</p>
    );
  const savedLine = walked ? (
    <PublishBar
      changes={changes}
      published={published}
      publishing={publishing}
      canPublish={!designReadOnly}
      onPublish={() => void publish()}
      onDiscard={discard}
    />
  ) : (
    <span className="w-36 text-right text-xs">
      {saveError ? (
        <span className="text-clay" title={saveError}>
          Not saved: {saveError}
        </span>
      ) : (
        <span className="text-faint">{status}</span>
      )}
    </span>
  );
  // The house or the surface being worked on, with what it can be changed to.
  const onHouse = view === "3d" && houseOn && houseShape;
  const onSurface = selected != null && doc.surfaces.some((x) => x.id === selected);
  const picked = (onHouse || onSurface) && (
    <>
      {onHouse && (
        <HousePanel
          name={displayName(houseShape)}
          look={lookOf(doc.houseLooks, houseOn.id)}
          editable={designEditable}
          adding={houseOn.adding}
          opening={openingOn}
          onChange={(patch, merge) => changeHouse(houseOn.id, (l) => ({ ...l, ...patch }), merge)}
          onAdding={(adding) => {
            if (tool !== "select") onTool("select");
            setHouseOn({ ...houseOn, adding, opening: null });
          }}
          onRemove={removeOpening}
          onClose={() => setHouseOn(null)}
        />
      )}
      {onSurface && (
        <Selection
          doc={doc}
          selected={selected}
          editable={designEditable}
          apply={apply}
          onSelect={setSelected}
          say={say}
          prices={prices}
          poolCover={poolCover}
          onShape={() => {
            const id = selected;
            switchLayer("site");
            setSelected(id);
          }}
        />
      )}
    </>
  );
  const clear = confirmClear ? (
    <div className="flex items-center gap-3 text-sm">
      <span className="text-body">{empty ? "Start again from a plan or the photo?" : "Clear the whole plan?"}</span>
      <button type="button" onClick={() => void clearAll()} className="font-semibold text-clay">
        Clear
      </button>
      <button type="button" onClick={() => setConfirmClear(false)} className="font-semibold text-muted">
        Keep
      </button>
    </div>
  ) : (
    <button type="button" onClick={() => setConfirmClear(true)} className="text-sm font-semibold text-muted hover:text-clay">
      {empty ? "Start over" : "Clear plan"}
    </button>
  );
  /** What can be done in the 3D view. */
  const hint = planting
    ? `Click the ground to plant ${planting.plant.name} — again for each one. Esc when you're done.`
    : walking
      ? "WASD to move · Arrows or drag to look · Space to jump · Esc to exit"
    : !designing3d
      ? "Look around: drag to orbit, shift-drag to pan, scroll to zoom."
      : floating
        ? "Drag to orbit, right-drag to pan, scroll to zoom. Double-click a plant to focus or empty space to reset."
        : `Drag to orbit, shift-drag to pan, scroll to zoom. Click a plant to pick it, then drag it to move it; shift-click to pick several.${
            housesUp && doc.features.some((f) => BUILDINGS.includes(f.type)) ? " Click a building for its roof, doors and windows." : ""
          }`;
  const clearable = !readOnly && (frame != null || !empty);
  const schedule = (
    <Schedule
      plants={doc.plants}
      surfaces={doc.surfaces}
      pools={doc.pools}
      poolName={pe.nameOf}
      onOpenPool={poolsEditable ? (id) => pe.openPool(id) : undefined}
      others={others.length}
      prices={prices}
      poolCover={poolCover}
      selected={selected}
      floating={floating}
      onSelect={(id) => {
        setSelected(id);
        if (tool !== "select") onTool("select");
      }}
    >
      {floating && clearable && <div className="pt-2.5">{clear}</div>}
    </Schedule>
  );

  return (
    <div
      className={`${lettering.variable} vv-page fixed inset-0 z-[60] flex flex-col bg-paper text-ink`}
      data-look={pageLook === "light" ? undefined : pageLook}
      data-night={night && themed && view==="3d" || undefined}
      data-floating={floating || undefined}
      style={layer === "site" ? BLUEPRINT_INK : centred ? ({ ...marks, "--past": `${beyond.right}px` } as React.CSSProperties) : marks}
    >
      {/* ── Top bar, underlined in the tab's colour ── */}
      <header inert={floating} className="relative z-[25] flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule bg-[color-mix(in_srgb,var(--accent)_9%,var(--card))] px-4 py-2 shadow-[inset_0_-3px_0_var(--accent)]">
        <button
          type="button"
          onClick={() => void leave()}
          className="text-sm font-semibold text-muted transition hover:text-ink"
        >
          ← {projectName}
        </button>
        <span className="text-faint">/</span>
        {flat ? tabs : theme}

        <div className="min-w-[220px] max-w-[420px] flex-1">
          {whereabouts}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-3">
          {/* Hidden, not removed, in 3D: the bar keeps its height, so the
              2D/3D switch below it never jumps. */}
          <div className={`contents ${view === "3d" ? "invisible" : ""}`} inert={view === "3d"}>
            {origin && (
              <>
                <label className="flex items-center gap-2 text-xs text-muted">
                  Photo
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(opacity * 100)}
                    onChange={(e) => setOpacity(Number(e.target.value) / 100)}
                    className="w-24 accent-[var(--accent)]"
                    aria-label="Photo opacity"
                    title={layer === "design" ? "The photo's strength on the Design tab" : "The photo's strength on the Blueprint tab"}
                  />
                </label>
                <label className="flex items-center gap-1.5 text-xs text-muted">
                  <input type="checkbox" checked={lotLines} onChange={(e) => setLotLines(e.target.checked)} className="accent-[var(--accent)]" />
                  Lot lines
                </label>
                <span className="h-5 w-px bg-rule" aria-hidden />
              </>
            )}
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} className="accent-[var(--accent)]" />
              Grid
            </label>
            <label className={`flex items-center gap-1.5 text-xs text-muted ${grid ? "" : "opacity-40"}`}>
              <input
                type="checkbox"
                checked={grid && gridSnap}
                disabled={!grid}
                onChange={(e) => setGridSnap(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              Snap to grid
            </label>
          </div>
          {!readOnly && framing && origin && (
            <button
              type="button"
              disabled={!origin}
              onClick={lock}
              className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-40"
            >
              Lock view
            </button>
          )}
          {savedLine}
        </div>
      </header>

      {banner && <p className="border-b border-rule bg-gold/15 px-4 py-2 text-sm text-body">{banner}</p>}

      {/* Shared by the start, the Plot plan panel and its Replace. */}
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
          e.target.value = "";
        }}
      />

      <div className="relative flex min-h-0 flex-1">
        <svg width={0} height={0} className="absolute" aria-hidden>
          <PlanPatterns />
          <SurfacePatterns />
        </svg>

        {/* 2D or 3D, on the Design tab: centred on the window left of the
            list, and in 3D on the page, as all of it is there. */}
        {layer === "design" && !framing && frame != null && (!pe.open || previewID || view==="3d") && (
          <div className={`absolute top-3 z-20 flex -translate-x-1/2 items-center transition-[left] duration-[450ms] ease-[cubic-bezier(.4,0,.2,1)] motion-reduce:transition-none ${floating || (pe.open && panelHidden) ? "left-1/2":"left-[calc((100%-18rem)/2)]"}`}>
            <div role="tablist" aria-label="View" className="flex rounded-full border border-rule-strong bg-card/95 p-1 shadow-md">
              {(["plan", "3d"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  role="tab"
                  aria-selected={view === v}
                  onClick={() => {
                    clearTimeout(cool3d.current);
                    changeView(v);
                  }}
                  onPointerEnter={() => {
                    if (v !== "3d") return;
                    clearTimeout(cool3d.current);
                    if (view === "3d" || leaving3d || warm3d) return;
                    readyUp();
                    setWarm3d(true);
                  }}
                  onPointerLeave={() => {
                    if (v === "3d" && warm3d) cool3d.current = setTimeout(() => setWarm3d(false), 2500);
                  }}
                  className={`min-w-16 rounded-full px-5 py-1.5 text-sm font-semibold transition ${
                    view === v ? "bg-accent text-white" : "text-body hover:text-ink"
                  }`}
                >
                  {v === "plan" ? "2D" : "3D"}
                </button>
              ))}
            </div>
            {view==="3d" && themed && <div className="ml-2">
              <NightButton night={night} toggle={()=>setNight(!night)} />
            </div>}
            {floating && !pe.open && !leaving3d && (
              <button type="button" aria-pressed={walking}
                className="ml-2 flex h-10 items-center gap-2 whitespace-nowrap rounded-full border border-rule-strong bg-card/95 px-4 text-sm font-semibold text-ink shadow-md hover:bg-card-hover"
                onClick={() => setWalk(!walking)}>
                <svg width="17" height="19" viewBox="0 0 20 22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <circle cx="12" cy="3" r="1.7" />
                  <path d="M4 12l1-4 6-2 3 5 3 1M11 6l-2 7 4 3 1 5M9 13l-2 5-4 2" />
                </svg>
                {walking ? "Exit walk" : "Walk"}
              </button>
            )}
            {walking && (
              <button type="button" aria-label="Footstep sounds" aria-pressed={footsteps}
                title={footsteps ? "Mute footsteps" : "Enable footsteps"}
                onClick={() => setFootsteps(!footsteps)}
                className="ml-2 grid size-10 place-items-center rounded-full border border-rule-strong bg-card/95 text-ink shadow-md hover:bg-card-hover">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M3 9h4l5-5v16l-5-5H3z" />
                  <path d={footsteps ? "M16 8q4 4 0 8M19 5q7 7 0 14" : "M16 9l6 6m0-6-6 6"} />
                </svg>
              </button>
            )}
            {view === "3d" && !in3d && slow3d && (
              <p role="status" className="absolute left-1/2 top-full mt-2 -translate-x-1/2 whitespace-nowrap rounded-full bg-card/95 px-3 py-1 text-xs text-muted shadow">
                Getting the 3D view ready…
              </p>
            )}
          </div>
        )}

        {floating && (
          <Floating top={beyond.top} foot={beside ? 8 : barRoom} name={projectName} onLeave={() => void leave()} theme={theme} place={whereabouts} picked={picked} saving={savedLine} hint={picked ? null : hint} view={cam3d}>
            {schedule}
          </Floating>
        )}

        {/* ── Left: what to draw. The design plants from the bar instead. ── */}
        {layer === "site" && (
          <aside className="flex w-56 shrink-0 flex-col overflow-y-auto border-r border-rule bg-[color-mix(in_srgb,var(--accent)_4%,var(--card))]">
            {(planImage || (siteEditable && !walked)) && (
              <div className="border-b border-rule px-3 pb-3 pt-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-accent">Plot plan</p>
                {planImage && imageUrl ? (
                  <>
                    <div className="mt-1.5 flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm text-body" title={planImage.name}>
                        {planImage.name}
                      </span>
                      <label className="flex items-center gap-1 text-xs text-muted">
                        <input
                          type="checkbox"
                          checked={!planImage.hidden}
                          onChange={(e) => setPlanImage({ ...planImage, hidden: e.target.checked ? undefined : true })}
                          className="accent-[var(--accent)]"
                        />
                        Show
                      </label>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={Math.round(planImage.opacity * 100)}
                      disabled={!!planImage.hidden}
                      onChange={(e) => setPlanImage({ ...planImage, opacity: Number(e.target.value) / 100 })}
                      className="mt-1 w-full accent-[var(--accent)] disabled:opacity-40"
                      aria-label="Plot plan strength"
                    />
                    <p className={`text-[11px] ${planImage.scaled ? "text-muted" : "font-semibold text-clay"}`}>
                      {planImage.scaled
                        ? `Scale set — the drawing is ${feetAcross(planImage.w * planImage.scale)} × ${feetAcross(planImage.h * planImage.scale)}.`
                        : "Scale not set yet — set it before tracing."}
                    </p>
                    {siteEditable && (
                      <>
                        <div className="mt-2 flex flex-wrap gap-1">
                          <ToolButton on={imageTool === "scale"} onClick={() => toggleImageTool("scale")} title="Click both ends of a length you know, then type it">
                            Set scale
                          </ToolButton>
                          {/* Started from the plan, the photo is what's moved to agree. */}
                          {!planFirst && (
                            <ToolButton on={imageTool === "align"} onClick={() => toggleImageTool("align")} title="Move, size and turn it over the photo">
                              Line up
                            </ToolButton>
                          )}
                          <ToolButton on={imageTool === "north"} onClick={() => toggleImageTool("north")} title="Follow its north arrow, so north is up">
                            Set north
                          </ToolButton>
                          {planFirst && origin && (
                            <ToolButton on={imageTool === "photo"} onClick={() => toggleImageTool("photo")} title="Slide the photo under the plan">
                              Line up photo
                            </ToolButton>
                          )}
                        </div>
                        <div className="mt-2 flex gap-3 text-xs font-semibold">
                          <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className="text-muted hover:text-ink">
                            {uploading ? "Reading…" : "Replace"}
                          </button>
                          <button type="button" onClick={removeImage} className="text-muted hover:text-clay">
                            Remove
                          </button>
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={!siteEditable || uploading}
                      onClick={() => fileRef.current?.click()}
                      className="mt-1.5 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-rule-strong px-3 py-2 text-sm font-semibold text-body transition hover:border-accent hover:text-accent disabled:opacity-40"
                    >
                      <UploadIcon size={16} />
                      {uploading ? "Reading…" : "Upload a plot plan"}
                    </button>
                    <p className="mt-1.5 text-[11px] leading-snug text-faint">
                      A PDF or picture — a survey, a builder&apos;s plot plan, a sketch. Trace over it instead of the photo.
                    </p>
                  </>
                )}
              </div>
            )}
            <div className="flex gap-1 border-b border-rule p-2">
              <ToolButton on={tool === "select"} onClick={() => onTool("select")} title="Select (V)">
                Select
              </ToolButton>
              <ToolButton on={tool === "measure"} onClick={() => onTool("measure")} title="Measure (M)">
                Measure
              </ToolButton>
            </div>
            <p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-accent">Draw</p>
            {!canTrace && !readOnly && (
              <p className="px-3 pb-2 text-xs text-muted">
                {needsScale
                  ? "Set the plan's scale first."
                  : origin
                    ? "Lock the view to start tracing."
                    : "Start from a plan or the address first."}
              </p>
            )}
            <ul className={`pb-3 ${canTrace ? "" : "pointer-events-none opacity-40"}`}>
              {PALETTE.map(({ target: t, tools }) => {
                const on = canTrace && tool !== "select" && tool !== "measure" && target === t;
                return (
                  <li key={t}>
                    <button
                      type="button"
                      onClick={() => pick(t)}
                      className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm transition ${
                        on ? "bg-accent/10 font-semibold text-ink" : "text-body hover:bg-card-hover"
                      }`}
                    >
                      {t === "Boundary" ? <BoundarySwatch /> : <TypeSwatch type={t} />}
                      {targetName(t)}
                      {t === "Boundary" && doc.boundary.length >= 3 && <span className="ml-auto text-[10px] text-faint">redraw</span>}
                    </button>
                    {on && tools.length > 1 && (
                      <div className="flex gap-1 px-3 pb-2 pl-10">
                        {tools.map((x) => (
                          <button
                            key={x}
                            type="button"
                            onClick={() => {
                              setTool(x);
                              setToolFor((m) => ({ ...m, [t]: x }));
                            }}
                            className={`rounded px-1.5 py-0.5 text-[11px] font-semibold transition ${
                              tool === x ? "bg-accent text-white" : "text-muted hover:text-ink"
                            }`}
                          >
                            {TOOL_LABEL[x]}
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="mt-auto border-t border-rule px-3 py-3 text-[11px] leading-relaxed text-faint">
              Type a length while drawing (42, 42.5, 42&apos;6) and press Enter. Hold Option to turn snapping off.
              Space-drag pans.
            </p>
          </aside>
        )}

        {/* ── The sheet ── */}
        <main ref={viewBox} className="relative min-w-0 flex-1">
          <Sheet
            handle={sheet}
            doc={doc}
            apply={(change) => apply(change)}
            undo={() => dispatch({ type: "undo" })}
            redo={() => dispatch({ type: "redo" })}
            onTracing={setTracing}
            canUndo={past.length > 0}
            canRedo={future.length > 0}
            selected={selected}
            onSelect={setSelected}
            group={layer === "design" ? group : []}
            onToggle={designEditable ? toggle : undefined}
            onBox={designEditable ? (ids) => choose([...chosen.map((p) => p.id), ...ids]) : undefined}
            actions={actions}
            image={planImage && imageUrl ? { plan: planImage, url: imageUrl } : null}
            imageTool={imageTool}
            onImage={changeImage}
            onImageTool={changeImageTool}
            onImageDone={imageDone}
            frameFollowsImage={planFirst && !origin}
            guided={guided}
            onPhotoMoved={movePhoto}
            tool={tool}
            onTool={onTool}
            target={target}
            onDrawn={(id) => {
              setSelected(id);
              setTool("select");
            }}
            editable={editable}
            surfacesEditable={view === "plan" && designEditable}
            origin={origin}
            frame={framing ? null : frame}
            initialBox={frame}
            underlay={{ kind: "satellite", opacity }}
            lotLines={lotLines}
            mapOffset={initial?.mapOffset ?? null}
            framing={framing && origin != null}
            onFrame={setFrame}
            grid={grid}
            gridSnap={gridSnap}
            layer={layer}
            placing={placing}
            others={otherPlants}
            pools={fixedPools}
            chrome={layer === "design" ? "design" : "full"}
            poolArt={(S, ppm, all) => pe.art(S, ppm, all, layer === "site")}
            poolOver={pe.over}
            poolInput={layer === "design" && view === "plan" ? pe.input : null}
            onOpenPool={poolsEditable ? (id) => pe.openPool(id) : undefined}
            poolHint={layer === "design" ? pe.hint : null}
            cover={poolCover}
            quiet={pe.open != null}
          />
          {pe.cut && layer === "design" && view === "plan" && (
            <div
              className={`absolute z-[5] overflow-hidden rounded-[14px] border border-rule bg-card ${
                pe.open?.tab === 2 ? "inset-3" : "bottom-3 left-3 right-3 h-[176px]"
              }`}
            >
              {pe.cut}
            </div>
          )}
          {project3d && (
            <Fade3D key={opened3d} leaving={leaving3d} ready={in3d} beyond={spread}>
              <Blueprint3D
                openFrom={openFrom}
                onOpening={() => setIn3d(true)}
                onSlow={setSlow3d}
                hold={warm3d}
                cameraRef={cam3d}
                project={project3d}
                projectName={projectName}
                priceOverrides={prices}
                showPrices={false}
                embed
                interactive
                walking={walking}
                footsteps={footsteps}
                night={night}
                look={look}
                beyond={spread ?? undefined}
                shift={[aside, 72]}
                onLit={setThemed}
                editing={layer === "design" && !pe.open}
                selectedId={chosen.length === 1 ? chosen[0].id : null}
                selectedIds={chosen.length > 1 ? chosen.map((p) => p.id) : undefined}
                onSelectInstance={(id, add) => {
                  // Shift-click: another plant picked as well; on bare
                  // ground, nothing changes.
                  if (add && designEditable) {
                    if (id && doc.plants.some((q) => q.id === id)) toggle(id);
                    return;
                  }
                  setSelected(id && doc.plants.some((q) => q.id === id) ? id : null);
                }}
                designer={pe.open ? undefined : designer3d}
              />
              <div
                ref={anchorRef}
                className={`absolute z-10 -translate-x-1/2 ${leaving3d ? "hidden" : ""}`}
                style={{ left: 0, top: 0, visibility: "hidden" }}
              >
                {actions}
              </div>
              {!floating && (
                <p
                  style={{ bottom: barRoom }}
                  className={`pointer-events-none absolute left-3 rounded-md bg-card/90 px-2.5 py-1 text-xs text-muted shadow-sm ${leaving3d ? "hidden" : ""}`}
                >
                  {hint}
                </p>
              )}
            </Fade3D>
          )}
          {layer === "design" && !framing && frame != null && !pe.open && (
            <>
              {!designEditable && !designReadOnly && (
                <p className="absolute bottom-[112px] left-1/2 z-20 -translate-x-1/2 rounded-md bg-card/95 px-3 py-1.5 text-xs text-muted shadow">
                  {needsScale ? "Set the plan's scale on the Blueprint tab first." : "Lock the view on the Blueprint tab first."}
                </p>
              )}
              <InventoryBar
                slots={slots}
                onSlots={changeSlots}
                active={active}
                armed={armed}
                onArm={arm}
                onEdit={() => onTool("select")}
                measuring={view === "plan" ? tool === "measure" : null}
                onMeasure={() => onTool(tool === "measure" ? "select" : "measure")}
                surfaceTool={tool}
                onSurfaceTool={(x) => {
                  setTool(x);
                  setToolFor((m) => ({ ...m, [target]: x }));
                }}
                canUndo={past.length > 0 || (tracing && view === "plan")}
                canRedo={future.length > 0 && !tracing}
                tracing={tracing && view === "plan"}
                onUndo={() => (view === "plan" && sheet.current ? sheet.current.undoStep() : dispatch({ type: "undo" }))}
                onRedo={() => dispatch({ type: "redo" })}
                prices={prices}
                editable={designEditable}
                onPool={
                  poolsEditable
                    ? (pick) => {
                        onTool("select");
                        // Set down or traced on the plan, from 3D too.
                        changeView("plan");
                        if (pick === "trace") pe.startTracing();
                        else pe.startPlacing(pick);
                      }
                    : undefined
                }
                poolsNote={null}
                look={barLook}
              />
            </>
          )}
          {!origin && !planImage && empty && !readOnly && (
            <div className="absolute inset-0 flex items-start justify-center overflow-y-auto bg-paper/60 pt-[12vh]">
              <div className="w-[min(760px,92%)] rounded-xl border border-rule bg-card p-6 shadow-lg">
                <h2 className="font-serif text-2xl">Start the site plan</h2>
                <p className="mt-1 text-sm text-muted">
                  Trace what&apos;s already in the yard — the house, the lot, the pool, fences — then design on it.
                  Start from whichever you have.
                </p>
                {/* Both ways in work right here: upload a plan, or search the
                    address. Whichever's done first is the way the plan goes. */}
                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDropping(true);
                    }}
                    onDragLeave={() => setDropping(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      const file = e.dataTransfer.files?.[0];
                      if (file) void upload(file);
                      else setDropping(false);
                    }}
                    className={`flex flex-col items-start rounded-xl border p-5 text-left transition ${
                      dropping ? "border-accent bg-accent/10" : "border-rule-strong bg-card-hover hover:border-accent"
                    } disabled:opacity-60`}
                  >
                    <span className="text-accent">
                      <UploadIcon size={28} />
                    </span>
                    <span className="mt-3 font-serif text-xl text-ink">From a plan</span>
                    <span className="mt-1 text-sm text-muted">
                      A plot plan, survey or builder&apos;s drawing — a PDF or a picture. No address needed.
                    </span>
                    <span className="mt-4 rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-white">
                      {uploading ? "Reading…" : "Upload a plan"}
                    </span>
                    <span className="mt-1.5 text-[11px] text-faint">or drop it here</span>
                  </button>
                  <div className="flex flex-col items-start rounded-xl border border-rule-strong bg-card-hover p-5 text-left">
                    <span className="text-accent">
                      <AerialIcon size={28} />
                    </span>
                    <span className="mt-3 font-serif text-xl text-ink">From the satellite photo</span>
                    <span className="mt-1 text-sm text-muted">
                      Search the address and trace the yard from above. Best when there&apos;s no plan to hand.
                    </span>
                    <div className="mt-4 w-full">
                      <AddressSearch
                        initialQuery=""
                        placeholder="Search the address"
                        onFound={(hit, query) => {
                          setOrigin({ lat: hit.lat, lng: hit.lng });
                          setAddress(addressFor(hit, query));
                          sheet.current?.fit(AROUND_HOUSE);
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
          {notice && (
            <p className="absolute left-1/2 top-16 z-20 -translate-x-1/2 rounded-md bg-clay px-3 py-1.5 text-xs font-semibold text-white shadow">
              {notice}
            </p>
          )}
        </main>

        {layer==="design" && pe.panel && <button type="button" className="w-7 shrink-0 border-l border-rule bg-card text-accent hover:bg-card-hover"
          aria-expanded={!panelHidden} aria-label={panelHidden?"Show pool settings":"Hide pool settings"} onClick={()=>setPanelHidden(v=>!v)}>{panelHidden?"‹":"›"}</button>}
        {/* ── Right: what's on the plan ── */}
        <aside
          inert={floating}
          className={`relative flex shrink-0 flex-col border-l border-rule bg-[color-mix(in_srgb,var(--accent)_4%,var(--card))] ${
            layer === "design" && pe.panel ? (panelHidden?"hidden":"w-[min(360px,45vw)] overflow-hidden") : "w-72 overflow-y-auto"
          }`}
        >
          {layer === "design" && pe.panel ? (
            pe.panel
          ) : floating ? null : layer === "design" ? (
            <>
              {picked}
              {schedule}
            </>
          ) : (
            <>
              <Selection
                doc={doc}
                selected={selected}
                editable={doc.surfaces.some((x) => x.id === selected) ? designEditable : siteEditable}
                apply={apply}
                onSelect={setSelected}
                say={say}
                prices={prices}
                poolCover={poolCover}
              />
              <div className="px-4 pb-2 pt-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-accent">On this plan</p>
                {house && houseRing.length > 0 && <HouseCheckLine check={check} typed={address} compact />}
              </div>
              {doc.features.length === 0 && doc.boundary.length < 3 ? (
                <p className="px-4 text-sm text-muted">Nothing traced yet.</p>
              ) : (
                <ul className="pb-3">
                  {doc.boundary.length >= 3 && (
                    <ListRow
                      on={selected === BOUNDARY_ID}
                      swatch={<BoundarySwatch />}
                      name="Yard boundary"
                      size={sqFt(polygonArea(boundaryOutline(doc)))}
                      locked={!!doc.boundaryLocked}
                      onClick={() => setSelected(BOUNDARY_ID)}
                    />
                  )}
                  {doc.features.map((f) => (
                    <ListRow
                      key={f.id}
                      on={selected === f.id}
                      swatch={<TypeSwatch type={f.type} />}
                      name={displayName(f)}
                      badge={f === house && doc.features.filter((x) => x.type === "House").length > 1 ? "walked" : undefined}
                      size={sizeOf(f)}
                      locked={!!f.locked}
                      onClick={() => setSelected(f.id)}
                    />
                  ))}
                </ul>
              )}
            </>
          )}
          {clearable && !floating && (
            <div className="mt-auto border-t border-rule px-4 py-3">
              {clear}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

const turned = (r: number, by: number) => Math.atan2(Math.sin(r + by), Math.cos(r + by));
const centreOf = (ps: { x: number; z: number }[]): XZ => [
  ps.reduce((t, p) => t + p.x, 0) / ps.length,
  ps.reduce((t, p) => t + p.z, 0) / ps.length,
];

/* ── Publishing a placed design ──────────────────────────────────── */

function PublishBar({
  changes,
  published,
  publishing,
  canPublish,
  onPublish,
  onDiscard,
}: {
  /** What publishing would send, in a line; null when nothing would. */
  changes: string | null;
  published: string | null;
  publishing: boolean;
  canPublish: boolean;
  onPublish: () => void;
  onDiscard: () => void;
}) {
  if (!changes) {
    return (
      <span className="max-w-64 text-right text-xs text-faint">
        {published ?? (canPublish ? "Changes reach the headset when you publish them" : null)}
      </span>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <span className="max-w-56 truncate text-xs text-muted" title={changes}>
        {changes}
      </span>
      <button type="button" onClick={onDiscard} className="text-xs font-semibold text-muted transition hover:text-clay">
        Discard
      </button>
      <button
        type="button"
        onClick={onPublish}
        disabled={publishing || !canPublish}
        className="rounded-lg bg-accent px-3.5 py-1.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-40"
      >
        {publishing ? "Publishing…" : "Publish changes"}
      </button>
    </div>
  );
}

/* ── The selected shape ──────────────────────────────────────────── */

function Selection({
  doc,
  selected,
  editable,
  apply,
  onSelect,
  say,
  prices,
  poolCover = [],
  onShape,
}: {
  doc: Doc;
  selected: string | null;
  editable: boolean;
  apply: (change: (d: Doc) => Doc, merge?: string) => void;
  onSelect: (id: string | null) => void;
  say: (text: string) => void;
  prices: Record<string, number>;
  /** The ground pools built in the headset take: a surface is priced less it. */
  poolCover?: XZ[][];
  /** On the Design tab, where a surface has only its material: to its shape,
   *  on the Blueprint tab. */
  onShape?: () => void;
}) {
  if (!selected) return null;
  const shape = shapeOf(doc, selected);
  if (!shape) return null;
  const boundary = selected === BOUNDARY_ID;
  const f = shape.feature ?? null;
  const sf = shape.surface ?? null;
  const circle = (f ?? sf)?.shape === "circle";
  const radius = (f ?? sf)?.radius ?? 0;
  const { pts: points, closed, locked } = shape;
  const ring = withCurves(points, shape.smooth, closed);
  const smoothed = !!shape.smooth?.some(Boolean);
  const houses = doc.features.filter((x) => x.type === "House" && x.shape !== "line");

  const update = (change: (f: PlanFeature) => PlanFeature, merge?: string) =>
    apply((d) => ({ ...d, features: d.features.map((x) => (x.id === selected ? change(x) : x)) }), merge);
  const updateSurface = (change: (s: PlanSurface) => PlanSurface) =>
    apply((d) => ({ ...d, surfaces: d.surfaces.map((x) => (x.id === selected ? change(x) : x)) }));

  function square() {
    const next = squareUp(points, closed);
    if (crosses(withCurves(next, shape!.smooth, closed), closed)) return say("Squaring this one would make its edges cross.");
    apply((d) => withEdges(d, selected!, next, shape!.smooth));
  }

  function remove() {
    if (locked) return say(`The ${nameOf(doc, selected!)} is locked. Unlock it${onShape ? " on the Blueprint tab" : ""} to delete it.`);
    apply((d) => removeShape(d, selected!));
    onSelect(null);
  }

  // A shape changes type within its kind: a run stays a run.
  const types = f ? FEATURE_TYPES.filter((t) => isLineType(t) === (f.shape === "line")) : [];
  // A surface in a retired material keeps it until it's changed.
  const materials = sf
    ? [...OFFERED_SURFACES.map((x) => x.style), ...(OFFERED_SURFACES.some((x) => x.style === sf.style) ? [] : [sf.style])]
    : [];
  const area = circle ? Math.PI * radius ** 2 : closed ? polygonArea(ring) : 0;

  return (
    <section className="border-b border-rule px-4 py-4">
      <div className="flex items-center gap-2">
        {boundary ? <BoundarySwatch /> : sf ? <SurfaceSwatch style={sf.style} size={22} /> : <TypeSwatch type={f!.type} size={22} />}
        <h2 className="font-serif text-lg leading-tight">{boundary ? "Yard boundary" : sf ? sf.style : displayName(f!)}</h2>
      </div>

      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {circle ? (
          <>
            <dt className="text-muted">Across</dt>
            <dd>{feetInches(radius * 2)}</dd>
            <dt className="text-muted">Area</dt>
            <dd>{sqFt(area)}</dd>
          </>
        ) : closed ? (
          <>
            <dt className="text-muted">Area</dt>
            <dd>{sqFt(area)}</dd>
            <dt className="text-muted">Around</dt>
            <dd>{feetInches(pathLength(ring, true))}</dd>
            <dt className="text-muted">Corners</dt>
            <dd>{points.length}</dd>
          </>
        ) : (
          <>
            <dt className="text-muted">Length</dt>
            <dd>{feetInches(pathLength(ring, false))}</dd>
          </>
        )}
        {sf && (
          <>
            <dt className="text-muted">Price</dt>
            <dd>
              {surfaceRate(sf.style, prices) > 0 ? (
                <>
                  {money(Math.round(surfacePrice(sf, prices, poolCover)))}
                  <span className="text-xs text-muted"> at {money(surfaceRate(sf.style, prices))}/ft²</span>
                </>
              ) : (
                <span className="text-faint">Not priced</span>
              )}
            </dd>
          </>
        )}
      </dl>

      {editable && (
        <div className="mt-4 space-y-3">
          {f && (
            <label className="block text-xs font-semibold text-muted">
              Type
              <select
                value={f.type}
                onChange={(e) => {
                  const type = e.target.value as FeatureType;
                  update((x) => ({ ...x, type, ...(type === "Other" ? {} : { label: undefined }) }));
                }}
                className="mt-1 block w-full rounded-lg border border-rule-strong bg-card-hover px-2 py-1.5 text-sm font-normal text-ink"
              >
                {types.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
          )}
          {sf && onShape && (
            <label className="block text-xs font-semibold text-muted">
              Material
              <span className="mt-1.5 grid grid-cols-2 gap-2">
                {materials.map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={sf.style === m}
                    onClick={() => sf.style !== m && updateSurface((x) => ({ ...x, style: m, stoneID: undefined }))}
                    className="overflow-hidden rounded-lg border border-rule-strong bg-card text-left transition hover:border-accent aria-pressed:border-accent aria-pressed:ring-1 aria-pressed:ring-accent"
                  >
                    <span className="block h-14 bg-cover bg-center" style={{ backgroundImage: `url(/materials/yard_${pavingFor(m)?.key ?? "concrete"}.webp)` }} />
                    <span className="block truncate px-2 py-1.5 text-[11px] font-semibold text-body">{m}</span>
                  </button>
                ))}
              </span>
            </label>
          )}
          {sf && onShape && !locked && Array.from(new Set(doc.pools.map(p=>stoneFor(stoneOf(p.finish))?.name))).map(id=>id && (
            <button type="button" key={id} className="flex w-full items-center gap-2 rounded-xl border border-rule p-2 text-left text-xs hover:border-accent"
              onClick={()=>updateSurface(x=>({...x,style:"Travertine",stoneID:id}))}>
              <span className="h-12 w-16 rounded-lg bg-cover" style={{backgroundImage:`url(/materials/coping_${stoneFor(id)?.name}.webp)`}}/>
              <span>{stoneFor(sf.stoneID)?.name===id?"Matched":"Match pool coping"} · {stoneFor(id)?.label}</span>
            </button>
          ))}
          {f?.type === "Other" && (
            <label className="block text-xs font-semibold text-muted">
              Name
              <input
                value={f.label ?? ""}
                maxLength={60}
                autoFocus={!f.label}
                placeholder="What is it? (Planter, Pergola…)"
                onChange={(e) => update((x) => ({ ...x, label: e.target.value }), `label:${f.id}`)}
                className="mt-1 block w-full rounded-lg border border-rule-strong bg-card-hover px-2 py-1.5 text-sm font-normal text-ink placeholder:text-faint"
              />
            </label>
          )}
          {f?.type === "House" && houses.length > 1 && (
            <label className="flex items-start gap-2 text-sm text-body">
              <input
                type="checkbox"
                checked={mainHouse(doc)?.id === f.id}
                onChange={() => apply((d) => ({ ...d, mainHouseId: f.id }))}
                className="mt-1 accent-[var(--accent)]"
              />
              <span>
                The house walked on site
                <span className="block text-xs text-muted">The headset places the plan by two of its corners.</span>
              </span>
            </label>
          )}
          {onShape && (
            <div className="flex items-center justify-between gap-2">
              <button type="button" onClick={onShape} className="text-xs font-semibold text-accent underline-offset-2 hover:underline">
                Edit shape on Blueprint
              </button>
              <SmallButton onClick={remove} title="Delete (⌫)" danger>
                Delete
              </SmallButton>
            </div>
          )}
          {!onShape && (
            <>
              <div className="flex flex-wrap gap-2">
                <SmallButton
                  onClick={() => apply((d) => setLocked(d, selected!, !locked))}
                  title={locked ? "Unlock it to move or change it" : "Lock it so it can't be moved by accident"}
                  on={locked}
                >
                  <span className="flex items-center gap-1">
                    <LockIcon open={!locked} size={13} />
                    {locked ? "Unlock" : "Lock"}
                  </span>
                </SmallButton>
                {!circle && !locked && (
                  <SmallButton
                    onClick={() => {
                      const next = toggleSmooth(doc, selected!);
                      const t = shapeOf(next, selected!)!;
                      if (crosses(withCurves(t.pts, t.smooth, t.closed), t.closed)) return say("Smoothing this one would make its edges cross.");
                      apply(() => next);
                    }}
                    title={smoothed ? "Make every corner sharp again" : "Curve the outline smoothly through its corners"}
                    on={smoothed}
                  >
                    Smooth
                  </SmallButton>
                )}
                {!circle && points.length >= 3 && !locked && (
                  <SmallButton onClick={square} title="Turn nearly-square corners exactly square">
                    Square corners
                  </SmallButton>
                )}
                {(f || sf) && (
                  <SmallButton
                    onClick={() => {
                      const copy = duplicate(doc, selected!);
                      if (copy) {
                        apply(() => copy.doc);
                        onSelect(copy.id);
                      }
                    }}
                    title="Duplicate (⌘D)"
                  >
                    Duplicate
                  </SmallButton>
                )}
                <SmallButton onClick={remove} title="Delete (⌫)" danger>
                  Delete
                </SmallButton>
              </div>
              <p className="text-[11px] leading-relaxed text-faint">
                {locked
                  ? "Locked: it can't be moved, reshaped or deleted until it's unlocked."
                  : "Drag a corner to move it, a dot mid-edge to add one, the round handle to turn it. Smooth curves the outline through its corners — gentle ones; sharp turns stay sharp. Double-click a corner to switch it between smooth and sharp. Click a corner, then ⌫, to take it out."}
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}

/* ── Small parts ─────────────────────────────────────────────────── */

function sizeOf(f: PlanFeature): string {
  if (f.shape === "circle") return `${feetInches((f.radius ?? 0) * 2)} across`;
  if (f.shape === "line") return feetInches(pathLength(outlineOf(f), false));
  return sqFt(polygonArea(outlineOf(f)));
}

function ListRow({
  on,
  swatch,
  name,
  size,
  badge,
  locked,
  onClick,
}: {
  on: boolean;
  swatch: React.ReactNode;
  name: string;
  size: string;
  badge?: string;
  locked: boolean;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={`flex w-full items-center gap-2.5 px-4 py-1.5 text-left text-sm transition ${
          on ? "bg-accent/10 font-semibold text-ink" : "text-body hover:bg-card-hover"
        }`}
      >
        {swatch}
        <span className="min-w-0 flex-1 truncate">
          {name}
          {badge && <span className="ml-1.5 rounded bg-accent/15 px-1 py-px text-[10px] font-semibold text-accent">{badge}</span>}
        </span>
        {locked && (
          <span className="shrink-0 text-faint" title="Locked">
            <LockIcon size={13} />
          </span>
        )}
        <span className="shrink-0 text-xs text-muted" style={{ fontVariantNumeric: "tabular-nums" }}>
          {size}
        </span>
      </button>
    </li>
  );
}

function BoundarySwatch() {
  return (
    <svg width={18} height={18} viewBox="0 0 18 18" aria-hidden className="shrink-0">
      <rect x={2} y={2} width={14} height={14} fill="none" stroke="#1c2a21" strokeWidth={1.5} strokeDasharray="5 2 1.5 2" />
    </svg>
  );
}

/** Where an uploaded plot plan is kept in project-media: the uploader's
 *  folder, the project's, and a fresh name, so a replacement never
 *  overwrites the file a saved plan still points at. */
const planImagePath = (owner: string, projectId: string, ext: string) => `${owner}/${projectId}/site-plan-${Date.now()}.${ext}`;

/** The 3D view's box: fades in over the sheet when it opens, and out
 *  again — after it has tilted back up — when it's leaving for 2D. */
function Fade3D({ leaving, ready, beyond, children }: { leaving: boolean; ready: boolean; beyond: Beyond | null; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // The sheet stays until the 3D view can go straight in (or gives up).
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const a = leaving
      ? el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, delay: 950, fill: "forwards", easing: "ease-in-out" })
      : el.animate([{ opacity: 0 }, { opacity: ready ? 1 : 0 }], { duration: 240, fill: "forwards", easing: "ease-in-out" });
    return () => a.cancel();
  }, [leaving, ready]);
  return (
    <div
      ref={box}
      className={`absolute inset-0 bg-[#ebe0cb] ${leaving || !ready ? "pointer-events-none" : ""}`}
      style={beyond ? { top: -beyond.top, right: -beyond.right } : undefined}
    >
      {children}
    </div>
  );
}

/** The builder's two tabs: the yard as it is, and the design. */
function Tabs<T extends string>({
  value,
  options,
  onChange,
  disabled = false,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div role="tablist" className={`flex gap-1 ${disabled ? "pointer-events-none opacity-40" : ""}`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={`border-b-2 px-2 py-1 font-serif text-lg leading-tight transition ${
            value === o.value ? "border-accent text-accent" : "border-transparent text-muted hover:text-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function ToolButton({
  on,
  disabled = false,
  onClick,
  title,
  children,
}: {
  on: boolean;
  disabled?: boolean;
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-md px-2 py-1 text-xs font-semibold transition disabled:opacity-30 ${
        on ? "bg-accent text-white" : "text-body hover:bg-card-hover"
      }`}
    >
      {children}
    </button>
  );
}

function SmallButton({
  onClick,
  title,
  danger = false,
  on = false,
  children,
}: {
  onClick: () => void;
  title: string;
  danger?: boolean;
  on?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
        on
          ? "border-accent bg-accent/10 text-accent"
          : danger
            ? "border-rule-strong text-muted hover:border-clay hover:text-clay"
            : "border-rule-strong text-body hover:border-accent hover:text-accent"
      }`}
    >
      {children}
    </button>
  );
}
