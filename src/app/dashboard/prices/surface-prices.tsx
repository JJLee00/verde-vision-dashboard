"use client";

import {
  STYLES,
  SURFACE_LABOR_SIZE,
  SURFACE_PRICE_SIZE,
  surfacePriceKey,
} from "@/lib/surfaces";
import { RowPriceTable } from "./row-price-table";

type Props = {
  /** "plant_key|size" → price — the same plant_prices rows as the grid. */
  initial: Record<string, number>;
};

// Traced surfaces — pavers, turf, decomposed granite — priced per square
// foot, stored in plant_prices under "surface:<style>".
export function SurfacePrices({ initial }: Props) {
  return (
    <RowPriceTable
      heading="Surface"
      columns={["Material / ft²", "Labor / ft²"]}
      rows={STYLES.map((style) => ({
        key: surfacePriceKey(style),
        label: style.style,
        sizes: [SURFACE_PRICE_SIZE, SURFACE_LABOR_SIZE],
      }))}
      initial={initial}
    />
  );
}
