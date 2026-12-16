"use client";

// The Design tab's panels: the row of buttons by the picked plant, and the
// schedule with its running total. The inventory bar picks what gets placed
// and the sheet places it; these say what it is and what it costs.

import { closestSize, PLANTS, plantForKey, SIZE_ORDER, thumbnailURL, type CatalogPlant } from "@/lib/design-edit";
import {
  deskPoolLines,
  plantPrice,
  surfacePrice,
  surfaceRate,
  surfaceSqFtOf,
  designTotal,
} from "@/lib/site-plan/design";
import type { PoolRecipe } from "@/lib/pool/design";
import { SHAPE_TITLES } from "@/lib/pool/shapes";
import { copingColor } from "@/lib/pool/swatches";
import { PEBBLES } from "./pool-art";
import type { PlanPlant, PlanSurface, XZ } from "@/lib/site-plan/plan";
import { useState } from "react";
import { SurfaceSwatch } from "./drawing";
import { Folding, useFolded } from "./floating";
import { BackIcon, CheckIcon, CopyIcon, SizeIcon, SwapIcon, TrashIcon, TurnIcon } from "./icons";
import type { Tool } from "./sheet";

export const money = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n % 1 ? 2 : 0 });

/** What a surface is drawn with, the usual way first. */
export const SURFACE_TOOLS: Tool[] = ["rect", "area", "circle"];

export function Thumb({ plant, size = 36 }: { plant: CatalogPlant; size?: number }) {
  const src = thumbnailURL(plant);
  if (!src) {
    return (
      <span
        className="flex shrink-0 items-center justify-center rounded-full border border-accent/40 font-mono text-[10px] text-accent"
        style={{ width: size, height: size }}
      >
        {plant.name.slice(0, 2).toUpperCase()}
      </span>
    );
  }
  return (
    // A plain <img>: local files under public/, drawn small.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      className="shrink-0 rounded-full border border-rule bg-card-hover object-cover"
      style={{ width: size, height: size }}
    />
  );
}

/* ── By the plant: what can be done to it ────────────────────────── */

type Pane = "main" | "size" | "swap";

/**
 * The picked plant's buttons, floating beside it on the plan or in 3D — the
 * headset's plant panel: change its size (with each size's price), swap it
 * for another of its kind, turn it, duplicate it, delete it. A group of
 * plants gets the same row; size and swap only when they're all one plant.
 * Re-key it on the selection, so it opens on its main row each time.
 */
export function PlantActions({
  plants,
  prices,
  onChange,
  onTurn,
  onDuplicate,
  onDelete,
}: {
  plants: PlanPlant[];
  prices: Record<string, number>;
  /** Makes every picked plant this catalog plant at this size. */
  onChange: (next: Pick<PlanPlant, "key" | "size">) => void;
  onTurn: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const [pane, setPane] = useState<Pane>("main");
  // What the size row started from, so its back arrow can put it back.
  const [before, setBefore] = useState<string | null>(null);
  const first = plants[0];
  const plant = first ? plantForKey(first.key) : null;
  if (!first || !plant) return null;
  const one = plants.length === 1;
  const same = plants.every((p) => p.key === first.key);
  const sameSize = same && plants.every((p) => p.size === first.size);
  const others = same ? PLANTS.filter((x) => x.category === plant.category && x.key !== plant.key) : [];
  const total = plants.reduce((t, p) => t + plantPrice(p, prices), 0);

  const title = one ? plant.name : same ? `${plant.name} ×${plants.length}` : `${plants.length} plants`;
  const facts = [
    sameSize ? first.size : null,
    one && plant.matureWidthFt != null ? `${plant.matureWidthFt} ft wide` : null,
    total > 0 ? money(total) : one ? "Not priced" : null,
  ].filter(Boolean);

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="flex max-w-[280px] items-center gap-2 rounded-full bg-card/95 py-1 pl-1 pr-3 shadow-md ring-1 ring-rule-strong">
        {same ? <Thumb plant={plant} size={26} /> : <span className="h-[26px] w-1" />}
        <span className="min-w-0 truncate text-xs font-semibold text-ink">{title}</span>
        {facts.length > 0 && <span className="shrink-0 text-[11px] text-muted">{facts.join(" · ")}</span>}
      </div>

      <div className="flex items-start gap-1 rounded-2xl bg-card/95 p-1.5 shadow-lg ring-1 ring-rule-strong">
        {pane === "main" && (
          <>
            {same && plant.sizes.length > 1 && (
              <RoundButton
                label="Size"
                title="Change its size"
                onClick={() => {
                  setBefore(sameSize ? first.size : null);
                  setPane("size");
                }}
              >
                <SizeIcon />
              </RoundButton>
            )}
            {others.length > 0 && (
              <RoundButton label="Swap" title={`Swap for another ${plant.category.toLowerCase()}`} onClick={() => setPane("swap")}>
                <SwapIcon />
              </RoundButton>
            )}
            <RoundButton label="Turn" title="Turn 45° (R)" onClick={onTurn}>
              <TurnIcon />
            </RoundButton>
            <RoundButton label="Copy" title="Duplicate (⌘D)" onClick={onDuplicate}>
              <CopyIcon />
            </RoundButton>
            <RoundButton label="Delete" title="Delete (⌫)" onClick={onDelete} danger>
              <TrashIcon />
            </RoundButton>
          </>
        )}

        {pane === "size" && (
          <>
            <RoundButton
              label="Back"
              title="Back, as it was"
              onClick={() => {
                if (before && !(sameSize && first.size === before)) onChange({ key: first.key, size: before });
                setPane("main");
              }}
            >
              <BackIcon />
            </RoundButton>
            {plant.sizes.map((s) => {
              const on = sameSize && s.size === first.size;
              const price = plantPrice({ key: first.key, size: s.size }, prices);
              return (
                <button
                  key={s.size}
                  type="button"
                  onClick={() => onChange({ key: first.key, size: s.size })}
                  className={`flex h-[52px] min-w-[52px] flex-col items-center justify-center rounded-xl px-2 transition ${
                    on ? "bg-accent text-white" : "text-ink hover:bg-card-hover"
                  }`}
                >
                  <span className="text-xs font-semibold">{s.size}</span>
                  <span className={`text-[10px] ${on ? "text-white/80" : "text-muted"}`}>{price > 0 ? money(price) : "—"}</span>
                </button>
              );
            })}
            <RoundButton label="Done" title="Keep this size" onClick={() => setPane("main")} strong>
              <CheckIcon />
            </RoundButton>
          </>
        )}

        {pane === "swap" && (
          <>
            <RoundButton label="Back" title="Back" onClick={() => setPane("main")}>
              <BackIcon />
            </RoundButton>
            <div className="flex max-w-[360px] gap-1 overflow-x-auto">
              {others.map((x) => (
                <button
                  key={x.key}
                  type="button"
                  title={x.name}
                  onClick={() => {
                    const size = closestSize(x, first.size);
                    if (size) onChange({ key: x.key, size: size.size });
                    setPane("main");
                  }}
                  className="flex w-[64px] shrink-0 flex-col items-center gap-0.5 rounded-xl px-1 py-1 transition hover:bg-card-hover"
                >
                  <Thumb plant={x} size={30} />
                  <span className="w-full truncate text-center text-[10px] font-semibold text-body">{x.name}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function RoundButton({
  label,
  title,
  onClick,
  danger = false,
  strong = false,
  children,
}: {
  label: string;
  title: string;
  onClick: () => void;
  danger?: boolean;
  strong?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`group flex w-[52px] flex-col items-center gap-0.5 rounded-xl py-1 transition ${
        danger ? "text-body hover:text-clay" : "text-body hover:text-ink"
      }`}
    >
      <span
        className={`flex h-9 w-9 items-center justify-center rounded-full transition ${
          strong ? "bg-accent text-white group-hover:bg-accent-bright" : "bg-card-hover group-hover:bg-rule"
        }`}
      >
        {children}
      </span>
      <span className="text-[10px] font-semibold">{label}</span>
    </button>
  );
}

/* ── Right: the schedule ─────────────────────────────────────────── */

type Row = { key: string; size: string; plant: CatalogPlant; ids: string[] };

/** The plants grouped by catalog plant and size, the way the blueprint's
 *  schedule groups them. */
function scheduleOf(plants: PlanPlant[]): Row[] {
  const rows = new Map<string, Row>();
  for (const p of plants) {
    const plant = plantForKey(p.key);
    if (!plant) continue;
    const k = `${p.key}|${p.size}`;
    const row = rows.get(k) ?? { key: p.key, size: p.size, plant, ids: [] };
    row.ids.push(p.id);
    rows.set(k, row);
  }
  return [...rows.values()].sort(
    (a, b) => a.plant.name.localeCompare(b.plant.name) || SIZE_ORDER.indexOf(a.size) - SIZE_ORDER.indexOf(b.size)
  );
}

export function Schedule({
  plants,
  surfaces,
  pools = [],
  poolName = () => "Pool",
  onOpenPool,
  others,
  prices,
  selected,
  onSelect,
  poolCover = [],
  floating = false,
  children,
}: {
  plants: PlanPlant[];
  surfaces: PlanSurface[];
  /** Pools built here, each with its lines. */
  pools?: PoolRecipe[];
  poolName?: (id: string) => string;
  /** A pool's row opens it in the pool builder. */
  onOpenPool?: (id: string) => void;
  /** The ground pools built in the headset take: surfaces are priced less it. */
  poolCover?: XZ[][];
  /** Items placed on the headset the catalog can't name. */
  others: number;
  prices: Record<string, number>;
  selected: string | null;
  onSelect: (id: string) => void;
  /** Straight on the yard, with no panel (floating.tsx): how many there are
   *  goes under each name, and the total stays put while the rest scrolls. */
  floating?: boolean;
  /** Under the total. */
  children?: React.ReactNode;
}) {
  const [away, fold] = useFolded();
  const rows = scheduleOf(plants);
  const total = designTotal(plants, surfaces, prices, poolCover, pools);
  const poolRows = pools.map((p) => ({ pool: p, lines: deskPoolLines(p, prices) }));
  const unpriced =
    rows.some((r) => plantPrice(r, prices) === 0) ||
    surfaces.some((s) => surfaceRate(s.style, prices) === 0) ||
    poolRows.some((r) => r.lines.some((l) => l.price === 0));

  const side = floating ? "" : "px-4";
  const row = (on: boolean) =>
    `vv-row flex w-full items-center gap-2.5 text-left text-sm transition ${floating ? "" : "px-4 py-1.5"} ${
      on ? "bg-accent/10 font-semibold text-ink" : "text-body hover:bg-card-hover"
    }`;
  const list = (
        <ul>
          {rows.map((r) => {
            const each = plantPrice(r, prices);
            const on = selected != null && r.ids.includes(selected);
            return (
              <li key={`${r.key}|${r.size}`}>
                <button
                  type="button"
                  // Each click moves on to the next plant of the row.
                  onClick={() => onSelect(r.ids[(r.ids.indexOf(selected ?? "") + 1) % r.ids.length])}
                  className={row(on)}
                >
                  <Thumb plant={r.plant} size={floating ? 28 : 24} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{r.plant.name}</span>
                    <span className="block text-[11px] font-normal text-muted">
                      {r.size}
                      {floating && ` × ${r.ids.length}`}
                    </span>
                  </span>
                  {!floating && (
                    <span className="shrink-0 text-xs text-muted" style={{ fontVariantNumeric: "tabular-nums" }}>
                      ×{r.ids.length}
                    </span>
                  )}
                  <span className="w-16 shrink-0 text-right text-xs text-muted" style={{ fontVariantNumeric: "tabular-nums" }}>
                    {each > 0 ? money(each * r.ids.length) : "—"}
                  </span>
                </button>
              </li>
            );
          })}
          {surfaces.map((s) => {
            const price = surfacePrice(s, prices, poolCover);
            const area = `${Math.round(surfaceSqFtOf(s, poolCover)).toLocaleString()} ft²`;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => onSelect(s.id)}
                  className={row(selected === s.id)}
                >
                  <SurfaceSwatch style={s.style} size={floating ? 28 : 20} />
                  {floating ? (
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{s.style}</span>
                      <span className="block text-[11px] font-normal text-muted">{area}</span>
                    </span>
                  ) : (
                    <>
                      <span className="min-w-0 flex-1 truncate">{s.style}</span>
                      <span className="shrink-0 text-xs text-muted" style={{ fontVariantNumeric: "tabular-nums" }}>
                        {area}
                      </span>
                    </>
                  )}
                  <span className="w-16 shrink-0 text-right text-xs text-muted" style={{ fontVariantNumeric: "tabular-nums" }}>
                    {price > 0 ? money(Math.round(price)) : "—"}
                  </span>
                </button>
              </li>
            );
          })}
          {poolRows.map(({ pool, lines }) => {
            const price = lines.reduce((t, l) => t + l.quantity * l.price, 0);
            const water = PEBBLES[pool.finish?.pebble ?? "blueGrey"][1];
            const border = copingColor(pool);
            return (
              <li key={pool.id}>
                <button
                  type="button"
                  onClick={() => onSelect(pool.id)}
                  onDoubleClick={() => onOpenPool?.(pool.id)}
                  title={onOpenPool ? "Double-click to open it in the pool builder" : undefined}
                  className={row(selected === pool.id)}
                >
                  <span
                    className="mx-0.5 h-[15px] w-5 shrink-0 rounded-[5px]"
                    style={{
                      background: `linear-gradient(160deg, color-mix(in srgb, ${water} 65%, #fff), ${water})`,
                      boxShadow: `0 0 0 3px ${border}, 0 0 0 4px rgba(28,42,33,.3)`,
                    }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{poolName(pool.id)}</span>
                    <span className="block text-[11px] font-normal text-muted">
                      {SHAPE_TITLES[pool.shape ?? "freehand"]}
                      {pool.reached != null ? " · unfinished" : ""}
                    </span>
                  </span>
                  <span className="w-16 shrink-0 text-right text-xs text-muted" style={{ fontVariantNumeric: "tabular-nums" }}>
                    {price > 0 ? money(Math.round(price)) : "—"}
                  </span>
                </button>
                <ul className={floating ? "pb-1 pl-[38px]" : "pb-1 pl-[50px] pr-4"}>
                  {lines.map((l) => (
                    <li key={l.arKey} className="flex items-baseline gap-2 py-px text-[11.5px] text-muted">
                      <span className="min-w-0 flex-1 truncate">{l.description}</span>
                      <span className="shrink-0" style={{ fontVariantNumeric: "tabular-nums" }}>
                        {l.unit === "ft²" ? `${Math.round(l.quantity).toLocaleString()} ft²` : `×${l.quantity}`}
                      </span>
                      <span className="w-14 shrink-0 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>
                        {l.price > 0 ? money(Math.round(l.quantity * l.price)) : "—"}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
  );

  const notes = (
    <>
      {unpriced && (
        <p className={`${side} pt-1 text-[11px] leading-relaxed text-faint`}>
          A dash is a price the firm hasn&apos;t set yet — it counts as $0. Set prices on the Plant Prices, Hardscape
          Prices and Furniture Prices pages{pools.length ? " (pools are on Hardscape Prices)" : ""}.
        </p>
      )}
      {others > 0 && (
        <p className={`${side} pt-1 text-xs text-muted`}>
          {others === 1 ? "1 item" : `${others} items`} placed on the headset aren&apos;t in the catalog — shown, not
          counted.
        </p>
      )}
    </>
  );
  const empty = rows.length === 0 && surfaces.length === 0 && pools.length === 0;
  const folded = away && !empty;

  return (
    <div className={floating ? "flex min-h-0 flex-col" : "pb-3"}>
      {!floating && (
        <div className="px-4 pb-2 pt-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-accent">In this design</p>
        </div>
      )}
      {empty ? (
        <p className={`${side} text-sm text-muted`}>
          {floating
            ? "Nothing placed yet. Pick a plant below and click the ground to place it."
            : "Nothing placed yet. Pick a plant on the left and click the plan to place it."}
        </p>
      ) : floating ? (
        <>
          <button type="button" className="vv-fold" aria-expanded={!folded} onClick={() => fold(!folded)}>
            <span>In this design</span>
            <span>
              {folded ? "Show list" : "Hide list"}
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d={folded ? "M2 3.5 5 6.5 8 3.5" : "M2 6.5 5 3.5 8 6.5"} />
              </svg>
            </span>
          </button>
          <Folding folded={folded} grows>
            {list}
          </Folding>
        </>
      ) : (
        list
      )}
      <div className={`vv-total ${floating ? "" : "mx-4"} mt-3 flex items-baseline justify-between border-t border-rule pt-3`}>
        <span className="text-sm font-semibold">Materials</span>
        <span className="font-serif text-xl" style={{ fontVariantNumeric: "tabular-nums" }}>
          {money(total)}
        </span>
      </div>
      {floating ? (
        <Folding folded={folded}>
          {notes}
          {children}
        </Folding>
      ) : (
        notes
      )}
    </div>
  );
}
