"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { priceCell } from "@/lib/price-book";

/** One row of the table: a price key, its name, and the size under which
 *  each column's price is stored. */
export type PriceRow = {
  key: string;
  label: string;
  /** One size per column, in column order. */
  sizes: string[];
};

type Props = {
  /** The first column's heading, e.g. "Surface". */
  heading: string;
  columns: string[];
  rows: PriceRow[];
  /** "plant_key|size" → price — the same plant_prices rows as the grid. */
  initial: Record<string, number>;
};

// A small price table for things priced outside the plant grid — surfaces
// by the square foot, pools by the foot and the piece. Each cell is a
// plant_prices row (key, size), so the headset gets it from the same
// /api/prices read as every other price, saved on blur exactly like the grid.
// A blank is $0 on the estimate and in the headset; there is no built-in
// number behind it.
export function RowPriceTable({ heading, columns, rows, initial }: Props) {
  const seed = () =>
    Object.fromEntries(
      rows.flatMap((row) =>
        row.sizes.map((size) => {
          const key = priceCell(row.key, size);
          return [key, initial[key]?.toFixed(2) ?? ""];
        })
      )
    );

  const [draft, setDraft] = useState<Record<string, string>>(seed);
  const [saved, setSaved] = useState<Record<string, string>>(seed);
  const [washKey, setWashKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function commit(plantKey: string, size: string, input: HTMLInputElement) {
    const key = priceCell(plantKey, size);
    // Let the field handle keystrokes without rebuilding the entire grid.
    const value = input.value.trim();
    if (value !== (draft[key] ?? "")) setDraft((prev) => ({ ...prev, [key]: value }));
    if (value === (saved[key] ?? "")) return;
    setError(null);

    const supabase = createClient();
    try {
      if (value === "") {
        const { error: deleteError } = await supabase
          .from("plant_prices")
          .delete()
          .eq("plant_key", plantKey)
          .eq("size", size);
        if (deleteError) throw new Error(deleteError.message);
        setSaved((prev) => ({ ...prev, [key]: "" }));
      } else {
        const price = Number(value);
        if (Number.isNaN(price) || price < 0) {
          setError(`"${value}" isn't a valid price.`);
          return;
        }
        const { error: upsertError } = await supabase
          .from("plant_prices")
          .upsert(
            { plant_key: plantKey, size, price },
            { onConflict: "user_id,plant_key,size" }
          );
        if (upsertError) throw new Error(upsertError.message);
        setSaved((prev) => ({ ...prev, [key]: price.toFixed(2) }));
        const formatted = price.toFixed(2);
        if (input.value === value && document.activeElement !== input) input.value = formatted;
        setDraft((prev) => prev[key] === value ? { ...prev, [key]: formatted } : prev);
      }
      setWashKey(key);
      setTimeout(() => setWashKey((k) => (k === key ? null : k)), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save price.");
    }
  }

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] border-collapse text-left text-sm">
          <thead>
            <tr className="text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-on-clay">
              <th className="border border-ink/20 bg-clay px-2.5 py-2">{heading}</th>
              {columns.map((label) => (
                <th key={label} className="w-36 border border-ink/20 bg-clay px-2.5 py-2 text-right">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <td className="border border-ink/20 px-2.5 py-2 text-body">{row.label}</td>
                {row.sizes.map((size, i) => {
                  const key = priceCell(row.key, size);
                  const isSet = (saved[key] ?? "") !== "";
                  return (
                    <td key={size} className="border border-ink/20 p-0 text-right">
                      <span className="relative block">
                        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-faint">
                          $
                        </span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          defaultValue={draft[key] ?? ""}
                          onBlur={(e) => commit(row.key, size, e.currentTarget)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                          aria-label={`${row.label} ${columns[i] ?? size}`}
                          className={`no-spinner block h-9 w-full bg-transparent pl-6 pr-2.5 text-right text-sm tabular-nums outline-none focus:bg-card-hover focus:outline-2 focus:-outline-offset-2 focus:outline-accent ${
                            washKey === key ? "save-wash " : ""
                          }${isSet ? "font-semibold text-accent-dim" : "text-body"}`}
                        />
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && <p className="mt-3 text-sm text-clay">{error}</p>}
    </div>
  );
}
