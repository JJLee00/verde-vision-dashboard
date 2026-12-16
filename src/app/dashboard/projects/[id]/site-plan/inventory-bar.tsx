"use client";

// The Design tab's inventory bar — the headset's, on the desk. Seven slots
// hold what is being planted: a plant at a size, or a surface. A click on a
// slot arms it, and the plan (or the 3D view) plants it at each click; a
// double-click opens its sizes. Edit puts the bar down, so a
// click only ever picks. Add opens the catalog, and what's chosen there
// lands in a slot. The slots belong to this browser and carry from project
// to project, the way the headset keeps its bar.

import "./inventory.css";
import { useEffect, useRef, useState } from "react";
import { PLANTS, plantForKey, thumbnailURL, type CatalogPlant } from "@/lib/design-edit";
import { OFFERED_SURFACES, plantPrice, surfaceRate } from "@/lib/site-plan/design";
import type { PlanPlant, PlanSurface } from "@/lib/site-plan/plan";
import { surfaceCase, SurfaceSwatch } from "./drawing";
import { DesertNiche } from "./desert-bar";
import { Niche, PencilStrip } from "./pencil-bar";
import type { ViewLook } from "@/lib/viewer/light/layer";
import { CursorIcon, PlusIcon, RedoIcon, RulerIcon, SearchIcon, UndoIcon } from "./icons";
import { money, SURFACE_TOOLS, Thumb } from "./design-panels";
import type { Tool } from "./sheet";
import type { PoolShape } from "@/lib/pool/design";
import { feet } from "@/lib/pool/design";
import { SHAPE_TITLES, STARTING_SHAPES, shapeSize } from "@/lib/pool/shapes";

/** A pool to set down: one of the starting shapes, or traced by hand. */
export type PoolPick = PoolShape | "trace";

export type Slot = { kind: "plant"; key: string; size: string } | { kind: "surface"; style: string } | null;

export const SLOT_COUNT = 7;

const CATEGORIES = ["Succulent", "Tree", "Shrub", "Groundcover", "Lighting", "Hardscape", "Pools"];
const TOOL_NAME: Partial<Record<Tool, string>> = { rect: "Rectangle", area: "Shape", circle: "Circle" };
const STORE = "vv.design-bar.v1";

/** A slot the catalog still offers, or null. */
function valid(x: unknown): Slot {
  if (!x || typeof x !== "object") return null;
  const s = x as Record<string, unknown>;
  if (s.kind === "plant" && typeof s.key === "string" && typeof s.size === "string") {
    return plantForKey(s.key)?.sizes.some((z) => z.size === s.size) ? { kind: "plant", key: s.key, size: s.size } : null;
  }
  if (s.kind === "surface" && typeof s.style === "string") {
    return OFFERED_SURFACES.some((o) => o.style === s.style) ? { kind: "surface", style: s.style } : null;
  }
  return null;
}

/** The bar this browser last left, if it kept one. */
export function savedSlots(): Slot[] | null {
  try {
    const raw = localStorage.getItem(STORE);
    const list = raw ? (JSON.parse(raw) as unknown) : null;
    if (!Array.isArray(list)) return null;
    const slots = Array.from({ length: SLOT_COUNT }, (_, i) => valid(list[i]));
    return slots.some(Boolean) ? slots : null;
  } catch {
    return null;
  }
}

export function keepSlots(slots: Slot[]) {
  try {
    localStorage.setItem(STORE, JSON.stringify(slots));
  } catch {
    // Private windows and blocked storage: the bar just starts fresh.
  }
}

/** A first bar for a browser that has none: what this design uses most. */
export function seedSlots(plants: PlanPlant[], surfaces: PlanSurface[]): Slot[] {
  const counts = new Map<string, { slot: Slot; n: number }>();
  for (const p of plants) {
    const k = `${p.key}|${p.size}`;
    const c = counts.get(k) ?? { slot: valid({ kind: "plant", key: p.key, size: p.size }), n: 0 };
    c.n++;
    counts.set(k, c);
  }
  const used = [...counts.values()].filter((c) => c.slot).sort((a, b) => b.n - a.n).map((c) => c.slot);
  for (const style of new Set(surfaces.map((s) => s.style))) used.push(valid({ kind: "surface", style }));
  const slots = used.filter(Boolean).slice(0, SLOT_COUNT);
  return [...slots, ...Array<Slot>(SLOT_COUNT - slots.length).fill(null)];
}

export function InventoryBar({
  addRef,
  slots,
  onSlots,
  active,
  armed,
  tracing,
  onArm,
  onEdit,
  measuring,
  onMeasure,
  surfaceTool,
  onSurfaceTool,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  prices,
  editable,
  onPool,
  poolsNote = null,
  look = "light",
}: {
  addRef?:React.RefObject<HTMLButtonElement|null>;
  slots: Slot[];
  /** The bar changed; `active` follows a slot that was moved. */
  onSlots: (slots: Slot[], active?: number) => void;
  active: number;
  /** The active slot is planting (or drawing), not put down for Edit. */
  armed: boolean;
  tracing: boolean;
  onArm: (index: number, slot: Slot) => void;
  onEdit: () => void;
  /** Null: no measuring here (the 3D view). */
  measuring: boolean | null;
  onMeasure: () => void;
  surfaceTool: Tool;
  onSurfaceTool: (t: Tool) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  prices: Record<string, number>;
  editable: boolean;
  /** A pool shape was picked, to set down (or trace). Absent: pools can't
   *  be built here, and `poolsNote` says why. */
  onPool?: (pick: PoolPick) => void;
  poolsNote?: string | null;
  /** The theme of the 3D view it's over. The plan's bar is always the
   *  plain one. */
  look?: ViewLook;
}) {
  const pencil = look === "pencil";
  const box = useRef<HTMLDivElement>(null);
  // The slot whose sizes are open, and the slot the catalog fills.
  const [pop, setPop] = useState<number | null>(null);
  const [browsing, setBrowsing] = useState<number | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [moving,setMoving]=useState<number|null>(null);
  const open = pop != null || browsing != null || moving!=null;
  const close = () => { setMoving(null); setPop(null); setBrowsing(null); };
  useEffect(()=>{
    if(!open)return;
    const key=(e:KeyboardEvent)=>{
      if(e.key==="Escape"){e.preventDefault(); e.stopImmediatePropagation(); close();}
    };
    window.addEventListener("keydown",key,true);
    return ()=>window.removeEventListener("keydown",key,true);
  },[open]);

  // A click anywhere else puts the popover and the catalog away.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) {
        close();
      }
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  // An empty slot can be picked too, as on the headset: it plants nothing,
  // and Add fills it.
  const [bare, setBare] = useState(false);
  const onBare = bare && !armed && measuring !== true && !slots[active];
  const editOn = !armed && measuring !== true && !onBare;
  const activeSlot = armed ? slots[active] : null;

  function put(index: number, slot: Slot) {
    const next = slots.slice();
    next[index] = slot;
    onSlots(next);
    if (slot) onArm(index, slot);
  }

  function click(i: number) {
    if (!editable) return;
    if(moving!=null){drop(i,moving);return;}
    if(pop!==i) setPop(null);
    if(browsing!=null){setBrowsing(i);return;}
    if(i===active && armed && slots[i]?.kind==="surface")return;
    if (!slots[i]) onEdit();
    setBare(!slots[i]);
    onArm(i,slots[i]);
  }

  function choose(slot: Slot) {
    if(browsing==null)return;
    put(browsing,slot);
  }

  function drop(to: number, from=dragFrom) {
    setDragFrom(null);
    setMoving(null);
    if (from == null || from === to) return;
    const next = slots.slice();
    [next[from], next[to]] = [next[to], next[from]];
    onSlots(next);
    if(armed && (from===active || to===active))onArm(active,next[active]);
  }

  return (
    <div
      ref={box}
      // Another one, not the same one moved: it would slide in from the edge.
      key={look === "desert" ? "foot" : "middle"}
      className={look === "desert" ? "vv-foot" : "vv-middle pointer-events-auto absolute bottom-3 z-20 flex -translate-x-1/2 flex-col items-center"}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {moving!=null && <div className="mb-2 rounded-lg bg-ink px-4 py-2 text-xs text-paper">Pick a slot to swap with {moving+1}. Pick the same slot to cancel.</div>}
      {browsing != null && (
        <Browser
          target={browsing}
          slots={slots}
          prices={prices}
          onChoose={choose}
          onClose={() => setBrowsing(null)}
          onPool={
            onPool
              ? (pick) => {
                  setBrowsing(null);
                  onPool(pick);
                }
              : undefined
          }
          poolsNote={poolsNote}
        />
      )}
      {pop != null && slots[pop] && (
        <SlotPopover
          slot={slots[pop]}
          prices={prices}
          surfaceTool={surfaceTool}
          onSurfaceTool={onSurfaceTool}
          onChange={(s) => put(pop, s)}
          onRemove={() => {
            const next = slots.slice();
            next[pop] = null;
            onSlots(next);
            setPop(null);
            if (pop === active && armed) onEdit();
          }}
          onDone={() => setPop(null)}
        />
      )}
      {pop == null && browsing == null && activeSlot?.kind === "surface" && (
        <div className="mb-2 flex items-center gap-1 rounded-xl border border-rule-strong bg-card/95 p-1 pl-3 text-xs shadow-md backdrop-blur">
          <span className="mr-1 text-muted">
            Drawing <span className="font-semibold text-ink">{activeSlot.style}</span> as a
          </span>
          {SURFACE_TOOLS.map((x) => (
            <button
              key={x}
              type="button"
              onClick={() => onSurfaceTool(x)}
              className={`rounded-md px-2 py-1 font-semibold transition ${
                surfaceTool === x ? "bg-accent text-white" : "text-muted hover:bg-card-hover hover:text-ink"
              }`}
            >
              {TOOL_NAME[x]}
            </button>
          ))}
        </div>
      )}

      <div className={look === "light" ? "vv-tools" : `vv-tools vv-${look}`} aria-label="Design inventory" role="group">
        {pencil && <PencilStrip />}
        <BarButton on={false} title="Undo (⌘Z)" disabled={!canUndo} onClick={onUndo}>
          <UndoIcon size={21} />{tracing?"Undo point":"Undo"}
        </BarButton>
        <BarButton on={false} title="Redo (⇧⌘Z)" disabled={!canRedo} onClick={onRedo}>
          <RedoIcon size={21} />Redo
        </BarButton>
        <BarButton on={editOn} title="Edit — clicks pick, never plant (V or Esc)" onClick={()=>{close(); setBare(false); if(onBare)return; if(editOn)onArm(active,slots[active]); else onEdit();}} disabled={!editable}>
          <CursorIcon />
          Edit
        </BarButton>
        <span data-divider className="mx-0.5 w-px self-stretch bg-rule" aria-hidden />
        {slots.map((slot, i) => (
          <SlotButton
            key={i}
            index={i}
            slot={slot}
            on={moving!=null?moving===i:browsing!=null?browsing===i:(armed || onBare) && i===active}
            open={pop === i || browsing === i}
            prices={prices}
            look={look}
            disabled={!editable}
            onClick={() => click(i)}
            onDoubleClick={() => {if(slot && browsing==null && moving==null) setPop(p=>p===i?null:i);}}
            onHold={()=>{setPop(null);setBrowsing(null);setMoving(i);}}
            onDragStart={() => setDragFrom(i)}
            onDrop={() => drop(i)}
          />
        ))}
        <span data-divider className="mx-0.5 w-px self-stretch bg-rule" aria-hidden />
        <BarButton
          buttonRef={addRef}
          on={browsing != null}
          title="Add from the catalog"
          disabled={!editable}
          onClick={() => {
            setPop(null);
            setMoving(null);
            if(browsing==null) { onEdit(); setBrowsing(active); }
            else { onArm(browsing,slots[browsing]); setBrowsing(null); }
          }}
        >
          <PlusIcon />
          {browsing != null ? "Close" : "Add"}
        </BarButton>
        {measuring != null && (
          <BarButton on={measuring} title="Measure (M)" onClick={onMeasure}>
            <RulerIcon />
            Measure
          </BarButton>
        )}
      </div>
    </div>
  );
}

function slotName(slot: NonNullable<Slot>): { name: string; sub: string; plant: CatalogPlant | null } {
  if (slot.kind === "surface") return { name: slot.style, sub: "Surface", plant: null };
  const plant = plantForKey(slot.key);
  return { name: plant?.name ?? slot.key, sub: slot.size, plant: plant ?? null };
}

function SlotButton({
  index,
  slot,
  on,
  open,
  prices,
  look,
  disabled,
  onClick,
  onDoubleClick,
  onHold,
  onDragStart,
  onDrop,
}: {
  index: number;
  slot: Slot;
  on: boolean;
  open: boolean;
  prices: Record<string, number>;
  look: ViewLook;
  disabled: boolean;
  onClick: () => void;
  onDoubleClick: () => void;
  onHold: () => void;
  onDragStart: () => void;
  onDrop: () => void;
}) {
  const [over, setOver] = useState(false);
  const hold=useRef<ReturnType<typeof setTimeout>|null>(null);
  const lifted=useRef(false);
  const clearHold=()=>{if(hold.current)clearTimeout(hold.current);};
  useEffect(()=>clearHold,[]);
  const info = slot ? slotName(slot) : null;
  const pictures = { plant: info?.plant ? thumbnailURL(info.plant) : null, surface: slot?.kind === "surface" ? surfaceCase(slot.style) : null };
  const price = !slot ? 0 : slot.kind === "plant" ? plantPrice(slot, prices) : surfaceRate(slot.style, prices);
  return (
    <button
      type="button"
      disabled={disabled}
      draggable={!!slot && !disabled}
      aria-pressed={on}
      aria-label={`Slot ${index+1} · ${info?info.name+" "+info.sub:"Empty"}`}
      onPointerDown={e=>{
        if(e.button!==0)return;
        clearHold();
        lifted.current=false;
        hold.current=setTimeout(()=>{lifted.current=true;onHold();},500);
      }}
      onPointerUp={clearHold} onPointerCancel={clearHold} onPointerLeave={clearHold}
      onClick={e=>{if(lifted.current){lifted.current=false;return;} if(e.detail===2)onDoubleClick();else onClick();}}
      onContextMenu={e=>{e.preventDefault();if(slot){onClick();onDoubleClick();}}}
      onDragStart={(e) => {
        clearHold();
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onDrop();
      }}
      title={
        info
          ? `${info.name} · ${info.sub}${price > 0 ? ` · ${money(price)}${slot?.kind === "surface" ? "/ft²" : ""}` : ""} — key ${index + 1}. Double-click to edit. Hold to swap.`
          : `Select slot ${index+1}, then choose Add`
      }
      className={"vv-slot"+(over || open?" vv-target":"")}
    >
      <span className="vv-index">{index+1}</span>
      {look === "pencil" ? (
        <Niche index={index} {...pictures} on={on} />
      ) : look === "desert" ? (
        <>
          <DesertNiche {...pictures} />
          <span className="vv-name">{info?.name ?? "Empty"}</span>
        </>
      ) : info?.plant ? <Thumb plant={info.plant} size={52}/> : slot?.kind==="surface" ?
        <span className="overflow-hidden rounded-lg"><SurfaceSwatch style={slot.style} size={50}/></span>:null}
    </button>
  );
}

function BarButton({
  buttonRef,
  on,
  title,
  disabled,
  onClick,
  children,
}: {
  buttonRef?:React.RefObject<HTMLButtonElement|null>;
  on: boolean;
  title: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      ref={buttonRef}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`flex w-[60px] flex-col items-center justify-center gap-1 rounded-xl border text-[11px] font-semibold transition disabled:opacity-40 ${
        on ? "vv-on border-accent/30 bg-accent/10 text-accent" : "border-transparent text-body hover:bg-card-hover hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

/* ── A slot's sizes ──────────────────────────────────────────────── */

function SlotPopover({
  slot,
  prices,
  surfaceTool,
  onSurfaceTool,
  onChange,
  onRemove,
  onDone,
}: {
  slot: NonNullable<Slot>;
  prices: Record<string, number>;
  surfaceTool: Tool;
  onSurfaceTool: (t: Tool) => void;
  onChange: (s: Slot) => void;
  onRemove: () => void;
  onDone: () => void;
}) {
  const info = slotName(slot);
  return (
    <div className="mb-2 w-[340px] rounded-xl border border-rule-strong bg-card p-3 shadow-lg">
      <div className="flex items-center gap-3">
        {info.plant ? (
          <Thumb plant={info.plant} size={44} />
        ) : (
          <span className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border border-rule">
            <SurfaceSwatch style={(slot as { style: string }).style} size={44} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink">{info.name}</p>
          <p className="truncate text-xs italic text-muted">{info.plant?.botanicalName ?? "Surface"}</p>
        </div>
      </div>
      {slot.kind === "plant" && info.plant ? (
        <>
          <p className="mt-3 text-[11px] font-semibold uppercase tracking-wider text-faint">Size</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {info.plant.sizes.map((s) => {
              const price = plantPrice({ key: slot.key, size: s.size }, prices);
              return (
                <button
                  key={s.size}
                  type="button"
                  onClick={() => onChange({ kind: "plant", key: slot.key, size: s.size })}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    s.size === slot.size ? "border-accent bg-accent text-white" : "border-rule-strong text-body hover:border-accent"
                  }`}
                >
                  {s.size}
                  <span className="ml-1.5 font-normal opacity-80">{price > 0 ? money(price) : "—"}</span>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <p className="mt-3 text-xs text-muted">
            {surfaceRate((slot as { style: string }).style, prices) > 0
              ? `${money(surfaceRate((slot as { style: string }).style, prices))} per ft²`
              : "Not priced on your grid"}
          </p>
          <div className="mt-2 flex gap-1.5">
            {SURFACE_TOOLS.map((x) => (
              <button
                key={x}
                type="button"
                onClick={() => onSurfaceTool(x)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  surfaceTool === x ? "border-accent bg-accent text-white" : "border-rule-strong text-body hover:border-accent"
                }`}
              >
                {TOOL_NAME[x]}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="mt-3 flex items-center justify-between border-t border-rule pt-2.5 text-xs font-semibold">
        <button type="button" onClick={onRemove} className="text-muted transition hover:text-clay">
          Take off the bar
        </button>
        <button type="button" onClick={onDone} className="text-accent transition hover:text-accent-bright">
          Done
        </button>
      </div>
    </div>
  );
}

/* ── The catalog ─────────────────────────────────────────────────── */

function Browser({
  target,
  slots,
  prices,
  onChoose,
  onClose,
  onPool,
  poolsNote,
}: {
  slots: Slot[];
  prices: Record<string, number>;
  onChoose: (s: Slot) => void;
  onClose: () => void;
  onPool?: (pick: PoolPick) => void;
  target: number;
  poolsNote: string | null;
}) {
  const [pending,setPending]=useState<CatalogPlant|null>(null);
  const [added,setAdded]=useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const q = query.trim().toLowerCase();
  const plants = PLANTS.filter(
    (p) =>
      category !== "Pools" &&
      (!category || p.category === category) &&
      (!q || p.name.toLowerCase().includes(q) || (p.botanicalName ?? "").toLowerCase().includes(q))
  );
  const surfaces = OFFERED_SURFACES.filter(
    ({ style }) => (!category || category === "Hardscape") && (!q || style.toLowerCase().includes(q))
  );
  const poolShapes =
    !category || category === "Pools"
      ? STARTING_SHAPES.filter((k) => !q || "pool".includes(q) || q.includes("pool") || SHAPE_TITLES[k].toLowerCase().includes(q))
      : [];
  // The size a plant goes on the bar in: the one already there, if it is.
  const sizeOf = (p: CatalogPlant) =>
    (slots.find((s) => s?.kind === "plant" && s.key === p.key) as { size: string } | undefined)?.size ?? p.sizes[0]?.size;

  return (
    <div
      className="relative mb-2 flex max-h-[min(62vh,560px)] w-[min(780px,calc(100vw-360px))] min-w-[520px] flex-col overflow-hidden rounded-2xl border border-rule-strong bg-card shadow-xl"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="flex items-center gap-2 border-b border-rule p-3">
        <span className="rounded-lg bg-accent/10 px-3 py-2 text-xs font-semibold text-accent">Slot {target+1} · {slots[target]?slotName(slots[target]!).name:"Empty"}</span>
        <label className="flex flex-1 items-center gap-2 rounded-lg border border-rule-strong bg-card-hover px-2.5 py-1.5 text-muted focus-within:border-accent">
          <SearchIcon size={15} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search the catalog"
            className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-faint"
          />
        </label>
        <button type="button" onClick={onClose} className="px-2 text-sm font-semibold text-muted hover:text-ink" title="Close (Esc)">
          ✕
        </button>
      </div>
      {pending && <div className="absolute inset-0 z-10 grid place-items-center bg-ink/20 backdrop-blur-sm" onClick={()=>setPending(null)}>
        <div role="dialog" aria-label="Choose size" onClick={e=>e.stopPropagation()} className="w-80 rounded-2xl border border-rule bg-card p-5 text-center shadow-xl">
          <div className="flex justify-center"><Thumb plant={pending} size={80}/></div>
          <h3 className="mt-2 font-serif text-xl">{pending.name}</h3>
          <p className="my-3 text-xs text-muted">Choose a size for slot {target+1}</p>
          <div className="flex flex-wrap justify-center gap-2">{pending.sizes.map(s=><button key={s.size} type="button" className="rounded-xl border border-rule-strong px-4 py-3 text-sm font-semibold hover:bg-accent hover:text-white" onClick={()=>{
            onChoose({kind:"plant",key:pending.key,size:s.size}); setAdded(pending.name+" · "+s.size+" added to slot "+(target+1));setPending(null);
          }}>{s.size}</button>)}</div>
          <button type="button" onClick={()=>setPending(null)} className="mt-4 text-xs text-muted">Cancel</button>
        </div>
      </div>}
      <div className="flex flex-wrap gap-1 border-b border-rule px-3 py-2">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategory((x) => (x === c ? null : c))}
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
              category === c ? "border-ink bg-ink text-paper" : "border-rule-strong text-muted hover:text-ink"
            }`}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {plants.length > 0 && (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
            {plants.map((p) => {
              const size = sizeOf(p);
              const onBar = slots.some((s) => s?.kind === "plant" && s.key === p.key);
              const price = size ? plantPrice({ key: p.key, size }, prices) : 0;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => size && setPending(p)}
                  className={`flex items-center gap-2.5 rounded-xl border p-2 text-left transition hover:border-accent hover:bg-accent/5 ${
                    onBar ? "border-accent/50" : "border-rule"
                  }`}
                >
                  <Thumb plant={p} size={42} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-[13px] leading-tight text-ink">{p.name}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-faint">
                      {size}
                      {price > 0 && ` · ${money(price)}`}
                      {onBar && " · on bar"}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {surfaces.length > 0 && (
          <>
            <p className="mb-2 mt-4 text-[11px] font-semibold uppercase tracking-wider text-faint">Surfaces</p>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
              {surfaces.map(({ style }) => {
                const rate = surfaceRate(style, prices);
                const onBar = slots.some((s) => s?.kind === "surface" && s.style === style);
                return (
                  <button
                    key={style}
                    type="button"
                    onClick={() => {onChoose({kind:"surface",style});setAdded(style+" added to slot "+(target+1));}}
                    className={`flex items-center gap-2.5 rounded-xl border p-2 text-left transition hover:border-accent hover:bg-accent/5 ${
                      onBar ? "border-accent/50" : "border-rule"
                    }`}
                  >
                    <span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center overflow-hidden rounded-full border border-rule">
                      <SurfaceSwatch style={style} size={42} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-[13px] leading-tight text-ink">{style}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-faint">
                        {rate > 0 ? `${money(rate)}/ft²` : "per ft²"}
                        {onBar && " · on bar"}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
        {poolShapes.length > 0 && (
          <>
            <p className="mb-2 mt-4 text-[11px] font-semibold uppercase tracking-wider text-faint first:mt-0">Pools</p>
            {onPool ? (
              <>
                <div className="grid grid-cols-3 gap-2">
                  {poolShapes.map((k) => {
                    const [l, w] = shapeSize(k);
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => onPool(k)}
                        className="grid gap-1.5 rounded-xl border border-rule bg-white p-2 pb-2.5 text-left transition hover:border-accent"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- local thumbnails under public/ */}
                        <img src={`/pools/shape-${k}.webp`} alt={`${SHAPE_TITLES[k]} pool`} className="aspect-[900/423] w-full object-contain" />
                        <span className="text-xs text-muted">
                          <b className="block text-sm font-semibold text-ink">{SHAPE_TITLES[k]}</b>
                          {feet(l)} × {feet(w)} to start
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                  <button
                    type="button"
                    onClick={() => onPool("trace")}
                    className="py-1.5 font-semibold text-accent underline underline-offset-[3px]"
                  >
                    Trace your own
                  </button>
                  <span>The same pictures as the headset&apos;s pool library.</span>
                </div>
              </>
            ) : (
              <p className="text-sm text-muted">{poolsNote ?? "Pools can't be built here."}</p>
            )}
          </>
        )}
        {plants.length === 0 && surfaces.length === 0 && poolShapes.length === 0 && (
          <p className="text-sm text-muted">Nothing matches “{query}”.</p>
        )}
      </div>
      <div role="status" className="border-t border-rule px-4 py-2 text-xs text-muted">{added || "Select a slot below, then a plant or surface."}　·　Close to return to the plan</div>
    </div>
  );
}
