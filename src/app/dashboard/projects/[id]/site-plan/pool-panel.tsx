"use client";

// The pool builder's panel: four tabs — Shape, Depth, Features, Finish — any
// of them any time, and Done fills the pool. The same choices, steps and
// limits as the headset's drafting board (PoolBuilderView.swift); every
// change goes through the builder's one rule (lib/pool/edit.ts).

import { useState } from "react";
import {
  BORDER_RANGE,
  copingEdge,
  stoneOf,
  FEATURE_KINDS,
  FLOOR_RANGE,
  INCH,
  POOL_STEPS,
  SPILLWAY_WIDTHS,
  feet,
  inches,
  kindTitle,
  shapeTitle,
  type Border,
  type FeatureKind,
  type FeatureShape,
  type FloorProfile,
  type Pebble,
  type PoolFeature,
  type PoolRecipe,
  type PoolShape,
  type PoolStep,
  type Tile,
} from "@/lib/pool/design";
import { colors, stoneFor, stoneKey, treatments } from "@/lib/pool/stone";
import {
  borderPressed,
  deepened,
  featureDials,
  finished,
  nudged,
  poolStats,
  removeFeature,
  spillWidthPressed,
  swapEnds,
  tuned,
  withStepCount,
  type Edit,
} from "@/lib/pool/edit";
import { PoolPlacement } from "@/lib/pool/placement";
import { extent } from "@/lib/pool/recipe";
import { resized, reshaped, rotatedBy, SHAPE_TITLES, SIZE_RANGE, STARTING_SHAPES } from "@/lib/pool/shapes";
import { deskPoolLines } from "@/lib/site-plan/design";
import { money } from "./design-panels";
import { RedoIcon, UndoIcon } from "./icons";
import { BORDERS, FeatureIcon, FeatureShapeIcon, PEBBLES, TILES } from "./pool-art";

/** A feature picked to add: its kind, then its shape. */
export type Arm = { kind: FeatureKind; shape: FeatureShape | null };

export const poolShapeName = (pool: PoolRecipe) => SHAPE_TITLES[pool.shape ?? "freehand"];

export function poolSize(pool: PoolRecipe): string {
  const { size } = extent(pool);
  return `${feet(size[0])} × ${feet(size[1])}`;
}

export function PoolPanel({
  pool,
  name,
  tab,
  onTab,
  edit,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onClose,
  onDone,
  feature,
  onFeature,
  arm,
  onArm,
  prices,
}: {
  pool: PoolRecipe;
  name: string;
  tab: PoolStep;
  onTab: (t: PoolStep) => void;
  /** A change to the pool; false when it was refused (and said why). */
  edit: (change: (p: PoolRecipe) => PoolRecipe | Edit) => boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onClose: () => void;
  onDone: () => void;
  feature: string | null;
  onFeature: (id: string | null) => void;
  arm: Arm | null;
  onArm: (a: Arm | null) => void;
  prices: Record<string, number>;
}) {
  const [priceOpen, setPriceOpen] = useState(false);
  const lines = deskPoolLines(pool, prices);
  const total = lines.reduce((t, l) => t + l.quantity * l.price, 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-start justify-between gap-2.5 px-4 pb-2.5 pt-3.5">
        <div className="min-w-0">
          <h2 className="font-serif text-[26px] leading-none text-ink">{name}</h2>
          <p className="mt-1 text-xs text-muted">
            {poolShapeName(pool)} · {poolSize(pool)}
          </p>
        </div>
        <div className="flex gap-1.5">
          <IconBtn title="Undo (⌘Z)" disabled={!canUndo} onClick={onUndo}>
            <UndoIcon size={16} />
          </IconBtn>
          <IconBtn title="Redo (⇧⌘Z)" disabled={!canRedo} onClick={onRedo}>
            <RedoIcon size={16} />
          </IconBtn>
          <IconBtn title="Close the pool builder" onClick={onClose}>
            <span className="text-base leading-none">×</span>
          </IconBtn>
        </div>
      </div>
      <nav className="grid grid-cols-4 gap-1.5 border-b border-rule px-4 pb-3">
        {POOL_STEPS.map(({ step, title }) => (
          <button
            key={step}
            type="button"
            aria-current={tab === step ? "step" : undefined}
            onClick={() => onTab(step)}
            className={`h-11 rounded-[10px] border text-xs font-semibold transition ${
              tab === step ? "border-accent bg-accent text-white" : "border-rule text-body hover:border-accent/50"
            }`}
          >
            {title}
          </button>
        ))}
      </nav>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 pt-0.5">
        {tab === 1 && <ShapeTab pool={pool} edit={edit} />}
        {tab === 2 && <DepthTab pool={pool} edit={edit} />}
        {tab === 3 && <FeaturesTab pool={pool} edit={edit} feature={feature} onFeature={onFeature} arm={arm} onArm={onArm} />}
        {tab === 4 && <FinishTab pool={pool} edit={edit} />}
      </div>
      <div className="grid gap-2 border-t border-rule bg-[color-mix(in_srgb,var(--card)_70%,#fff)] px-4 pb-3.5 pt-2.5">
        <button
          type="button"
          onClick={() => setPriceOpen((o) => !o)}
          aria-expanded={priceOpen}
          className="flex w-full items-baseline justify-between py-0.5 text-left"
        >
          <span className="text-[13px] font-semibold text-ink">
            This pool <span className="ml-1 text-[11px] font-normal text-muted">{priceOpen ? "▴" : "▾"}</span>
          </span>
          <span className="font-serif text-[22px] text-ink" style={{ fontVariantNumeric: "tabular-nums" }}>
            {total > 0 ? money(Math.round(total)) : "—"}
          </span>
        </button>
        {priceOpen && <PoolLines lines={lines} />}
        <button
          type="button"
          onClick={onDone}
          className="h-[46px] w-full rounded-[11px] bg-accent text-[14.5px] font-semibold text-white transition hover:bg-[var(--accent-bright,var(--accent))]"
        >
          {pool.reached == null ? "Done" : "Done, fill it up"}
        </button>
      </div>
    </div>
  );
}

/** A pool's lines: the water, then each add-on. */
export function PoolLines({ lines, indent = false }: { lines: ReturnType<typeof deskPoolLines>; indent?: boolean }) {
  return (
    <ul className={indent ? "pl-[34px]" : ""}>
      {lines.map((l) => (
        <li key={l.arKey} className="flex items-baseline gap-2 py-px text-xs text-muted">
          <span className="min-w-0 flex-1 truncate">{l.description}</span>
          <span className="shrink-0" style={{ fontVariantNumeric: "tabular-nums" }}>
            {l.unit === "ft²" ? `${Math.round(l.quantity).toLocaleString()} ft²` : `×${l.quantity}`}
          </span>
          <span className="w-16 shrink-0 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>
            {l.price > 0 ? money(Math.round(l.quantity * l.price)) : "—"}
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ── Shape ─────────────────────────────────────────────────────────── */

function ShapeTab({ pool, edit }: { pool: PoolRecipe; edit: (c: (p: PoolRecipe) => PoolRecipe | Edit) => boolean }) {
  const { size } = extent(pool);
  const turn = (deg: number) => edit((p) => rotatedBy(p, (deg * Math.PI) / 180));
  return (
    <>
      <Label>Shape</Label>
      <div className="grid grid-cols-3 gap-1.5">
        {STARTING_SHAPES.map((k) => (
          <ShapeTile key={k} shape={k} on={pool.shape === k} onClick={() => pool.shape !== k && edit((p) => reshaped(p, k))} />
        ))}
      </div>
      <Label>Size</Label>
      <DialRow
        title="Length"
        value={feet(size[0])}
        less={size[0] > SIZE_RANGE[0] + 0.01 ? () => edit((p) => resized(p, false, -1)) : null}
        more={size[0] < SIZE_RANGE[1] - 0.01 ? () => edit((p) => resized(p, false, 1)) : null}
      />
      <DialRow
        title="Width"
        value={feet(size[1])}
        less={size[1] > SIZE_RANGE[0] + 0.01 ? () => edit((p) => resized(p, true, -1)) : null}
        more={size[1] < SIZE_RANGE[1] - 0.01 ? () => edit((p) => resized(p, true, 1)) : null}
      />
      <Label>Turn</Label>
      <div className="grid grid-cols-2 gap-1.5">
        <Btn onClick={() => turn(-5)}>↺ 5°</Btn>
        <Btn onClick={() => turn(5)}>↻ 5°</Btn>
      </div>
      <Label>Corners</Label>
      <Seg
        value={pool.edge ?? "smooth"}
        options={[
          ["sharp", "Sharp"],
          ["smooth", "Smooth"],
        ]}
        onChange={(v) => edit((p) => ({ ...p, edge: v }))}
      />
      <Note>
        Drag the pool to move it and a corner to reshape it. Drag a dot between corners to add one. Double-click a corner
        to curve it, or pick it and press Delete.
      </Note>
    </>
  );
}

export function ShapeTile({ shape, on, onClick }: { shape: PoolShape; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`grid justify-items-center gap-0.5 rounded-[11px] border px-1 pb-1.5 pt-1.5 text-[11.5px] font-medium leading-tight transition ${
        on ? "border-accent bg-white text-accent shadow-[inset_0_0_0_1px_var(--accent)]" : "border-rule bg-card hover:border-accent/50"
      }`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- local thumbnails under public/ */}
      <img src={`/pools/shape-${shape}.webp`} alt="" className="aspect-[900/423] w-full object-contain" />
      <span>{SHAPE_TITLES[shape]}</span>
    </button>
  );
}

/* ── Depth ─────────────────────────────────────────────────────────── */

function DepthTab({ pool, edit }: { pool: PoolRecipe; edit: (c: (p: PoolRecipe) => PoolRecipe | Edit) => boolean }) {
  const fl = pool.floor;
  const stats = poolStats(pool);
  if (!fl) return null;
  const flat = fl.profile === "flat";
  const middle = fl.profile === "middle";
  const [low, high] = FLOOR_RANGE;
  return (
    <>
      <Label>Floor</Label>
      <Seg<FloorProfile>
        value={fl.profile}
        options={[
          ["flat", "One depth"],
          ["slope", "One slope"],
          ["middle", "Deep middle"],
        ]}
        onChange={(v) => edit((p) => ({ ...p, floor: { ...p.floor!, profile: v } }))}
      />
      <Label>Depth</Label>
      <DialRow
        title={flat ? "Depth" : middle ? "Both ends" : "Shallow end"}
        value={feet(fl.shallow)}
        less={fl.shallow > low + 0.01 ? () => edit((p) => deepened(p, false, -1)) : null}
        more={fl.shallow < high - 0.01 ? () => edit((p) => deepened(p, false, 1)) : null}
      />
      {!flat && (
        <DialRow
          title={middle ? "Middle" : "Deep end"}
          value={feet(fl.deep)}
          less={fl.deep > low + 0.01 ? () => edit((p) => deepened(p, true, -1)) : null}
          more={fl.deep < high - 0.01 ? () => edit((p) => deepened(p, true, 1)) : null}
        />
      )}
      {stats && (
        <div className="mt-3.5 grid grid-cols-3 gap-1.5">
          <Fact big={Math.round(stats.squareFeet).toLocaleString()} small="ft² of water" />
          <Fact big={feet(flat ? fl.shallow : Math.max(fl.shallow, fl.deep))} small="deepest" />
          <Fact big={stats.gallons.toLocaleString()} small="gallons, about" />
        </div>
      )}
      <Note>
        {flat ? "The floor is one depth all over." : "Slide the two points in the side view to set where the drop starts and ends."}
      </Note>
      {fl.profile === "slope" && (
        <button
          type="button"
          onClick={() => edit(swapEnds)}
          className="mt-3.5 h-[42px] w-full rounded-[11px] border border-rule bg-card text-[13.5px] font-semibold text-clay transition hover:border-clay/50"
        >
          Swap the shallow and deep ends
        </button>
      )}
    </>
  );
}

/* ── Features ──────────────────────────────────────────────────────── */

function FeaturesTab({
  pool,
  edit,
  feature,
  onFeature,
  arm,
  onArm,
}: {
  pool: PoolRecipe;
  edit: (c: (p: PoolRecipe) => PoolRecipe | Edit) => boolean;
  feature: string | null;
  onFeature: (id: string | null) => void;
  arm: Arm | null;
  onArm: (a: Arm | null) => void;
}) {
  const placement = PoolPlacement.make(pool);
  const features = pool.features ?? [];
  const f = features.find((g) => g.id === feature) ?? null;
  if (f && placement) return <>
    <button type="button" className="mt-3 py-2 text-sm font-semibold text-accent" onClick={()=>onFeature(null)}>‹ All features</button>
    <FeatureDials pool={pool} f={f} placement={placement} edit={edit} onRemoved={() => onFeature(null)} />
  </>;
  return (
    <>
      <Label>Add a feature</Label>
      <div className="grid grid-cols-4 gap-1.5">
        {FEATURE_KINDS.map(({ kind, title }) => (
          <button
            key={kind}
            type="button"
            aria-pressed={arm?.kind === kind}
            onClick={() => onArm(arm?.kind === kind ? null : { kind, shape: null })}
            className={`grid justify-items-center gap-0.5 rounded-[11px] border px-0.5 py-2 text-[11.5px] font-medium leading-tight transition ${
              arm?.kind === kind ? "border-accent bg-white text-accent shadow-[inset_0_0_0_1px_var(--accent)]" : "border-rule bg-card hover:border-accent/50"
            }`}
          >
            <FeatureIcon kind={kind} />
            <span>{title}</span>
          </button>
        ))}
      </div>
      {arm && (
        <>
          <Label>Pick its shape first</Label>
          <div className="grid grid-cols-3 gap-1.5">
            {FEATURE_KINDS.find((k) => k.kind === arm.kind)!.shapes.map((shape) => (
              <button
                key={shape}
                type="button"
                aria-pressed={arm.shape === shape}
                onClick={() => onArm({ kind: arm.kind, shape })}
                className={`grid justify-items-center gap-0.5 rounded-[11px] border px-1 py-1.5 text-[11.5px] font-medium leading-tight transition ${
                  arm.shape === shape ? "border-accent bg-white text-accent shadow-[inset_0_0_0_1px_var(--accent)]" : "border-rule bg-card hover:border-accent/50"
                }`}
              >
                <FeatureShapeIcon kind={arm.kind} shape={shape} />
                <span>{shapeTitle(arm.kind, shape)}</span>
              </button>
            ))}
          </div>
          {arm.shape && (
            <p className="mt-3.5 rounded-[9px] bg-accent/10 px-2.5 py-2 text-[12.5px] leading-snug text-ink">
              Now click the inside of the wall where it goes.{" "}
              <button type="button" className="font-semibold text-accent underline underline-offset-2" onClick={() => onArm(null)}>
                Cancel
              </button>
            </p>
          )}
        </>
      )}
      <Label>On this pool</Label>
      {features.length === 0 ? (
        <p className="text-[12.5px] text-muted">Nothing on the wall yet. Pick a feature above.</p>
      ) : (
        features.map((g) => (
          <div
            key={g.id}
            className={`mb-1 grid grid-cols-[26px_minmax(0,1fr)_28px] items-center gap-2 rounded-[10px] border px-2 py-1.5 ${
              g.id === feature ? "border-accent bg-white" : "border-transparent hover:bg-accent/5"
            }`}
          >
            <button type="button" className="contents text-left" onClick={() => onFeature(g.id)}>
              <span className="text-body">
                <FeatureIcon kind={g.kind} size={24} />
              </span>
              <span className="min-w-0 text-[13px] text-ink">
                {kindTitle(g.kind)}
                <small className="block truncate text-[11px] text-muted">
                  {shapeTitle(g.kind, g.shape)}
                  {placement ? ` · ${placement.summary(g)}` : ""}
                </small>
              </span>
            </button>
            <button
              type="button"
              aria-label={`Remove the ${kindTitle(g.kind).toLowerCase()}`}
              onClick={() => {
                if (edit((p) => removeFeature(p, g.id)) && feature === g.id) onFeature(null);
              }}
              className="grid h-7 w-7 place-items-center rounded-md text-base text-muted hover:bg-clay/10 hover:text-clay"
            >
              ×
            </button>
          </div>
        ))
      )}

    </>
  );
}

function FeatureDials({
  pool,
  f,
  placement,
  edit,
  onRemoved,
}: {
  pool: PoolRecipe;
  f: PoolFeature;
  placement: PoolPlacement;
  edit: (c: (p: PoolRecipe) => PoolRecipe | Edit) => boolean;
  onRemoved: () => void;
}) {
  const tune = (change: (g: PoolFeature) => PoolFeature) => edit((p) => tuned(p, f.id, change));
  const steps = f.kind === "steps" ? placement.steps(f) : null;
  return (
    <>
      <Label>
        {kindTitle(f.kind)} · {shapeTitle(f.kind, f.shape)}
      </Label>
      {steps && (
        <DialRow
          title="How many"
          value={String(steps.count)}
          less={steps.count > 1 ? () => tune((g) => withStepCount(pool, g, steps.count - 1)) : null}
          more={steps.count < 9 ? () => tune((g) => withStepCount(pool, g, steps.count + 1)) : null}
        />
      )}
      {featureDials(f).map((d) => (
        <DialRow
          key={d.name}
          title={d.title}
          value={d.say(d.value)}
          less={d.value > d.range[0] + 1e-4 ? () => tune((g) => d.set(g, nudged(d.value, -d.step, d.range))) : null}
          more={d.value < d.range[1] - 1e-4 ? () => tune((g) => d.set(g, nudged(d.value, d.step, d.range))) : null}
        />
      ))}
      {f.kind === "baja" && (
        <DialRow
          title="Steps down"
          value={String(f.stepsDown)}
          less={f.stepsDown > 0 ? () => tune((g) => ({ ...g, stepsDown: g.stepsDown - 1 })) : null}
          more={f.stepsDown < 4 ? () => tune((g) => ({ ...g, stepsDown: g.stepsDown + 1 })) : null}
        />
      )}
      {steps && (
        <p className="mt-2 text-[12.5px] text-muted">
          {steps.count} step{steps.count > 1 ? "s" : ""} down to {feet(steps.depth)} of water. The count follows the depth
          where they stand.
        </p>
      )}
      {f.kind === "spa" && (
        <>
          <Label>Where it sits</Label>
          <Seg
            value={f.sits}
            options={[
              ["outside", "Outside"],
              ["edge", "On the edge"],
              ["inside", "Inside"],
            ]}
            onChange={(v) => tune((g) => ({ ...g, sits: v }))}
          />
          {f.raised > 0.1 ? (
            <>
              <Label>Spillway</Label>
              <Seg
                value={!f.spills ? "off" : (f.spillway ?? "sheet")}
                options={[
                  ["off", "Off"],
                  ["sheet", "One sheet"],
                  ["three", "Three"],
                  ["front", "Whole front"],
                ]}
                onChange={(v) => tune((g) => (v === "off" ? { ...g, spills: false } : { ...g, spills: true, spillway: v }))}
              />
              {f.spills && (f.spillway ?? "sheet") !== "front" && (
                <DialRow
                  title="Spillway width"
                  value={feet(f.spillWidth ?? SPILLWAY_WIDTHS[f.spillway ?? "sheet"].width)}
                  less={() => tune((g) => spillWidthPressed(g, -1))}
                  more={() => tune((g) => spillWidthPressed(g, 1))}
                />
              )}
              {f.spills && (
                <>
                  <Label>Flow</Label>
                  <Seg
                    value={f.flow ?? "full"}
                    options={[
                      ["trickle", "Trickle"],
                      ["full", "Full"],
                    ]}
                    onChange={(v) => tune((g) => ({ ...g, flow: v }))}
                  />
                </>
              )}
            </>
          ) : (
            <p className="mt-2 text-[12.5px] text-muted">Raise it 6&quot; or more for a spillway.</p>
          )}
        </>
      )}
      <Label>Edges</Label>
      <Seg
        value={f.edge ?? pool.edge ?? "smooth"}
        options={[
          ["sharp", "Sharp"],
          ["smooth", "Smooth"],
        ]}
        onChange={(v) => tune((g) => ({ ...g, edge: v }))}
      />
      <button
        type="button"
        onClick={() => {
          if (edit((p) => removeFeature(p, f.id))) onRemoved();
        }}
        className="mt-3.5 h-[42px] w-full rounded-[11px] border border-rule bg-card text-[13.5px] font-semibold text-clay transition hover:border-clay/50"
      >
        Remove {kindTitle(f.kind).toLowerCase()}
      </button>
    </>
  );
}

/* ── Finish ────────────────────────────────────────────────────────── */

function FinishTab({ pool, edit }: { pool: PoolRecipe; edit: (c: (p: PoolRecipe) => PoolRecipe | Edit) => boolean }) {
  const fin = pool.finish;
  const set = (change: Parameters<typeof finished>[1]) => edit((p) => finished(p, change));
  const width = fin?.borderWidth ?? 12 * INCH;
  const [part,setPart] = useState<"Interior" | "Waterline tile" | "Coping" | null>(null);
  const stone = stoneFor(stoneOf(fin));
  const cards = [
    ["Interior", PEBBLES[fin?.pebble ?? "blueGrey"][0], "pebble_"+(fin?.pebble ?? "blueGrey")],
    ["Waterline tile", TILES[fin?.tile ?? "cobalt"][0], "tile_"+(fin?.tile ?? "cobalt")],
    ["Coping", stone ? stone.label : BORDERS[fin?.border ?? "travertine"][0]+(fin?.copingID?" (legacy preview)":""), stone ? "coping_"+stone.name : "surface_travertine"]
  ] as const;
  return (
    <>
      {part && <button type="button" onClick={()=>setPart(null)} className="mt-3 py-2 text-sm font-semibold text-accent">‹ Finish</button>}
      <div className={part ? "grid grid-cols-3 gap-1" : "mt-4 grid gap-3"}>
        {cards.map(([key,title,img])=>(
          <button type="button" key={key} onClick={()=>setPart(key)} aria-pressed={part===key}
            className={`overflow-hidden rounded-xl border bg-card text-xs font-semibold ${part===key?"border-accent ring-1 ring-accent":"border-rule hover:border-accent"} ${part?"pb-2":"flex items-center gap-3 p-2 text-left"}`}>
            <span className={`block rounded-lg bg-cover bg-center ${part?"mb-2 h-10":"h-20 w-24"}`} style={{backgroundImage:`url(/materials/${img}.webp)`}}/>
            <span className="flex-1">{key}{!part && <span className="mt-1 block font-normal text-muted">{title}</span>}</span>
            {!part && <span className="pr-2 text-xl">›</span>}
          </button>
        ))}
      </div>
      {part==="Interior" && <>
        <Label>Pool interior</Label>
        <Swatches<Pebble> table={PEBBLES} value={fin?.pebble ?? "blueGrey"} onChange={(v) => set((f) => ({ ...f, pebble: v }))} />
      </>}
      {part==="Waterline tile" && <>
        <Label>Waterline tile</Label>
        <Swatches<Tile> table={TILES} value={fin?.tile ?? "cobalt"} onChange={(v) => set((f) => ({ ...f, tile: v }))} />
      <label className="mt-3.5 flex items-center gap-2 text-[13px]">
        <input
          type="checkbox"
          className="h-[18px] w-[18px] accent-[var(--accent)]"
          checked={fin?.tiledSteps !== false}
          onChange={(e) => set((f) => ({ ...f, tiledSteps: e.target.checked }))}
        />
        Tile the step edges
      </label>
      </>}
      {part==="Coping" && <>
        <Label>Travertine</Label>
        <div className="grid grid-cols-3 gap-2">
          {colors.map(({name:id})=><button type="button" key={id} aria-pressed={stone?.name===id}
            onClick={()=>set(f=>({...f,materialVersion:1,copingID:stoneKey(id,stone?.finish),border:"travertine"}))}
            className={`overflow-hidden rounded-xl border pb-2 text-sm font-semibold capitalize ${stone?.name===id?"border-accent ring-1 ring-accent":"border-rule"}`}>
            <span className="mb-2 block aspect-[1.57] bg-cover" style={{backgroundImage:`url(/materials/coping_${id}.webp)`}}/>{id}
          </button>)}
        </div>
        {stone && <label className="mt-3 flex items-center justify-between text-sm">Finish
          <select className="rounded-lg border border-rule bg-card p-2 capitalize" value={stone.finish}
            onChange={e=>{const id=stoneKey(stone.name,e.target.value);set(f=>({...f,copingID:id}));}}>
            {treatments.map(t=><option key={t} value={t}>{t[0].toUpperCase()+t.slice(1)}</option>)}
          </select>
        </label>}
        <details className="mt-3 text-xs"><summary className="mb-2 cursor-pointer text-muted">Classic finishes</summary>
          <Swatches<Border> table={BORDERS} value={fin?.copingID?undefined:fin?.border ?? "travertine"} onChange={(v)=>set(f=>({...f,border:v,materialVersion:1,copingID:undefined}))}/>
        </details>
        <label className="mt-4 flex items-center justify-between text-sm">Edge
          <select className="rounded-lg border border-rule bg-card p-2" value={copingEdge(pool)}
            onChange={e=>{const profile=e.target.value;set(f=>({...f,materialVersion:1,copingProfile:profile}));}}>
            <option value="eased">Eased</option><option value="bullnose">Bullnose</option>
          </select>
        </label>
      <DialRow
        title="Width"
        value={inches(width)}
        less={width > BORDER_RANGE[0] + 0.001 ? () => set((f) => borderPressed(f, -1)) : null}
        more={width < BORDER_RANGE[1] - 0.001 ? () => set((f) => borderPressed(f, 1)) : null}
      />
      </>}
    </>
  );
}

/* ── Bits ──────────────────────────────────────────────────────────── */

const Label = ({ children }: { children: React.ReactNode }) => (
  <p className="mb-[7px] mt-3.5 text-xs font-semibold text-ink">{children}</p>
);
const Note = ({ children }: { children: React.ReactNode }) => (
  <p className="mt-3.5 text-[12.5px] leading-relaxed text-muted">{children}</p>
);

function Btn({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-[42px] rounded-[11px] border border-rule bg-card text-[13.5px] font-semibold transition hover:border-accent/50"
    >
      {children}
    </button>
  );
}

function IconBtn({ children, title, disabled = false, onClick }: { children: React.ReactNode; title: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className="grid h-[34px] w-[34px] place-items-center rounded-[9px] border border-rule bg-card text-body transition hover:text-ink disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-[3px] rounded-[10px] bg-ink/[0.07] p-[3px]">
      {options.map(([v, title]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => value !== v && onChange(v)}
          className={`min-h-9 rounded-lg px-1 py-0.5 text-[12.5px] leading-tight transition ${
            value === v ? "bg-white font-semibold text-accent shadow-sm" : "font-medium text-body hover:text-ink"
          }`}
        >
          {title}
        </button>
      ))}
    </div>
  );
}

function DialRow({ title, value, less, more }: { title: string; value: string; less: (() => void) | null; more: (() => void) | null }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_38px_78px_38px] items-center gap-1.5 py-[3px]">
      <span className="text-[13px]">{title}</span>
      <button
        type="button"
        aria-label={`Less ${title.toLowerCase()}`}
        disabled={!less}
        onClick={() => less?.()}
        className="h-[38px] rounded-[9px] border border-rule bg-card text-lg leading-none disabled:opacity-40"
      >
        −
      </button>
      <output className="whitespace-nowrap text-center font-serif text-[17px] text-ink">{value}</output>
      <button
        type="button"
        aria-label={`More ${title.toLowerCase()}`}
        disabled={!more}
        onClick={() => more?.()}
        className="h-[38px] rounded-[9px] border border-rule bg-card text-lg leading-none disabled:opacity-40"
      >
        +
      </button>
    </div>
  );
}

function Fact({ big, small }: { big: string; small: string }) {
  return (
    <div className="rounded-[10px] border border-rule bg-card px-1 py-2 text-center">
      <b className="block whitespace-nowrap font-serif text-lg font-medium text-ink">{big}</b>
      <span className="text-[11px] text-muted">{small}</span>
    </div>
  );
}

function Swatches<T extends string>({ table, value, onChange }: { table: Record<T, [string, string]>; value: T | undefined; onChange: (v: T) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {(Object.entries(table) as [T, [string, string]][]).map(([k, [title, colour]]) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          onClick={() => value !== k && onChange(k)}
          className={`grid min-h-[54px] items-center gap-1 rounded-[10px] border px-1 py-1 text-center text-xs leading-tight transition ${
            value === k ? "border-accent bg-white shadow-[inset_0_0_0_1px_var(--accent)]" : "border-rule bg-card hover:border-accent/50"
          }`}
        >
          <i className="h-12 w-full rounded-md bg-cover bg-center" style={{ backgroundColor: colour, backgroundImage:table===BORDERS?undefined:`url(/materials/${table===TILES?"tile":"pebble"}_${k}.webp)` }} />
          <span>{title}</span>
        </button>
      ))}
    </div>
  );
}

/** A pool picked on the plan: what it is, and the way into the builder. */
export function PoolActions({
  name,
  shape,
  price,
  finished,
  editable,
  onOpen,
  onDelete,
}: {
  name: string;
  shape: string;
  price: number;
  finished: boolean;
  editable: boolean;
  onOpen: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-rule bg-card p-1.5 shadow-[0_6px_18px_rgba(28,42,33,.16)]">
      <span className="px-2 text-xs leading-tight text-muted">
        <b className="block text-[13px] font-semibold text-ink">{name}</b>
        {shape}
        {price > 0 ? ` · ${money(Math.round(price))}` : ""}
        {finished ? "" : " · unfinished"}
      </span>
      {editable && (
        <>
          <button
            type="button"
            onClick={onOpen}
            className="h-[34px] rounded-lg border border-accent bg-accent px-3 text-[13px] font-semibold text-white"
          >
            {finished ? "Open pool builder" : "Keep building"}
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="h-[34px] rounded-lg border border-rule bg-white px-3 text-[13px] font-semibold text-body hover:text-clay"
          >
            Delete
          </button>
        </>
      )}
    </div>
  );
}
