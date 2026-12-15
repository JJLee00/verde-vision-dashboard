"use client";

// The picked house, in the list's column in 3D: its roof, its colours, and
// the doors and windows to put on its walls.

import { OPENINGS, ROOF_COLORS, ROOFS, SIZES, WALL_COLORS, type HouseLook, type OpeningKind, type RoofKind } from "@/lib/house/look";

const ROOF_NAME: Record<RoofKind, string> = { flat: "Flat", gable: "Gable", hip: "Hip" };
const ROOF_ART: Record<RoofKind, string> = {
  flat: "M3 5h24v15H3zM3 9h24",
  gable: "M1.5 11 15 2.5 28.5 11M5 9v11h20V9",
  hip: "M1.5 11 9 3h12l7.5 8zM5 11v9h20v-9",
};
const OPENING_NAME: Record<OpeningKind, string> = { door: "Door", slider: "Sliding", garage: "Garage", wide: "Wide", tall: "Tall" };
const OPENING_ART: Record<OpeningKind, string> = {
  door: "M10 1.5h10v19H10zM17.2 11v1",
  slider: "M4 2.5h22v18H4zM15 2.5v18M11.5 10v3M18.5 10v3",
  garage: "M1.5 4.5h27v16h-27zM1.5 8.5h27M1.5 12.5h27M1.5 16.5h27",
  wide: "M3 5h24v12H3zM15 5v12",
  tall: "M9.5 2h11v18h-11zM15 2v18M9.5 11h11",
};

export function HousePanel({
  name,
  look,
  editable,
  adding,
  opening,
  onChange,
  onAdding,
  onRemove,
  onClose,
}: {
  name: string;
  look: HouseLook;
  editable: boolean;
  adding: OpeningKind | null;
  /** The picked door or window, by its place in the look. */
  opening: number | null;
  /** `merge`: a run of these is one step to undo. */
  onChange: (patch: Partial<HouseLook>, merge?: string) => void;
  onAdding: (kind: OpeningKind | null) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const picked = opening != null ? look.openings[opening] : undefined;
  return (
    <section className="border-b border-rule px-4 py-4" aria-label={`${name}: roof, colors, doors and windows`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-serif text-lg leading-tight">{name}</h2>
        <button type="button" onClick={onClose} className="text-sm font-semibold text-muted transition hover:text-ink">
          Done
        </button>
      </div>

      <fieldset disabled={!editable} className="mt-3 space-y-4">
        <Group name="Roof">
          <div className="grid grid-cols-3 gap-1.5">
            {ROOFS.map((r) => (
              <Tile key={r} on={look.roof === r} art={ROOF_ART[r]} label={ROOF_NAME[r]} onClick={() => look.roof !== r && onChange({ roof: r })} />
            ))}
          </div>
        </Group>
        <Colors name="Roof color" list={ROOF_COLORS} value={look.tile} onPick={(tile, merge) => onChange({ tile }, merge)} />
        <Colors name="Walls" list={WALL_COLORS} value={look.wall} onPick={(wall, merge) => onChange({ wall }, merge)} />
        <Group name="Doors and windows">
          <div className="grid grid-cols-3 gap-1.5">
            {OPENINGS.map((k) => (
              <Tile key={k} on={adding === k} art={OPENING_ART[k]} label={OPENING_NAME[k]} title={SIZES[k].name} onClick={() => onAdding(adding === k ? null : k)} />
            ))}
          </div>
          {picked && !adding ? (
            <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted">
              <span>{SIZES[picked.kind].name}: drag it along the wall.</span>
              <button type="button" onClick={onRemove} className="shrink-0 font-semibold text-clay transition hover:opacity-80">
                Remove
              </button>
            </div>
          ) : (
            <p className="mt-2 text-xs leading-relaxed text-muted" aria-live="polite">
              {adding
                ? `${SIZES[adding].name}: click a wall to put it there. Click again for another.`
                : look.openings.length
                  ? "Pick one, then click a wall. Click one on the house to move or remove it."
                  : "Pick one, then click a wall."}
            </p>
          )}
        </Group>
      </fieldset>
      <p className="mt-3 text-[11px] leading-relaxed text-faint">For this 3D view only. It isn&apos;t on the estimate or in the headset.</p>
    </section>
  );
}

function Group({ name, value, children }: { name: string; value?: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={name}>
      <p className="mb-1.5 text-xs font-semibold text-muted">
        {name}
        {value && <span className="ml-1.5 font-normal">{value}</span>}
      </p>
      {children}
    </div>
  );
}

function Tile({ on, art, label, title, onClick }: { on: boolean; art: string; label: string; title?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={title}
      onClick={onClick}
      className={`flex flex-col items-center gap-0.5 rounded-lg border px-1 pb-1 pt-1.5 text-xs font-semibold transition ${
        on ? "border-accent bg-accent text-white" : "border-rule-strong bg-card-hover text-body hover:border-accent"
      }`}
    >
      <svg viewBox="0 0 30 22" width={30} height={22} aria-hidden fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round">
        <path d={art} />
      </svg>
      {label}
    </button>
  );
}

function Colors({
  name,
  list,
  value,
  onPick,
}: {
  name: string;
  list: readonly (readonly [string, string])[];
  value: string;
  onPick: (hex: string, merge?: string) => void;
}) {
  const known = list.find(([, hex]) => hex === value)?.[0];
  return (
    <Group name={name} value={known ?? "Custom"}>
      <div className="flex flex-wrap gap-1.5">
        {list.map(([label, hex]) => (
          <button
            key={hex}
            type="button"
            title={label}
            aria-label={`${name}: ${label}`}
            aria-pressed={hex === value}
            onClick={() => hex !== value && onPick(hex)}
            className={`h-7 w-7 rounded-full border border-ink/20 transition ${hex === value ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : "hover:scale-110"}`}
            style={{ background: hex }}
          />
        ))}
        <label
          title="Your own color"
          className={`relative flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-dashed border-ink/40 text-sm text-muted focus-within:ring-2 focus-within:ring-accent ${
            known ? "hover:text-ink" : "ring-2 ring-accent ring-offset-2 ring-offset-card"
          }`}
          style={known ? undefined : { background: value }}
        >
          {known ? "+" : ""}
          <input
            type="color"
            value={value}
            aria-label={`${name}: your own color`}
            onChange={(e) => onPick(e.target.value, `color:${name}`)}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </label>
      </div>
    </Group>
  );
}
