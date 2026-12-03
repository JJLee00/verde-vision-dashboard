"use client";

import {
  POOL_EACH,
  POOL_PARTS,
  POOL_SQFT,
  POOL_WATER_KEY,
  poolPartKey,
} from "@/lib/pools";
import { RowPriceTable } from "./row-price-table";

type Props = {
  /** "plant_key|size" → price — the same plant_prices rows as the grid. */
  initial: Record<string, number>;
};

// Pools built in the headset: the water by the square foot, and each add-on
// by the piece (src/lib/pools.ts). Stored in plant_prices under "pool:water"
// and "pool:<part>".
export function PoolPrices({ initial }: Props) {
  return (
    <RowPriceTable
      heading="Pool"
      columns={["Price", "Labor"]}
      rows={[
        {
          key: POOL_WATER_KEY,
          label: "Pool, per ft² of water",
          sizes: [POOL_SQFT.price, POOL_SQFT.labor],
        },
        ...POOL_PARTS.map(({ part, title }) => ({
          key: poolPartKey(part),
          label: `${title}, each`,
          sizes: [POOL_EACH.price, POOL_EACH.labor],
        })),
      ]}
      initial={initial}
    />
  );
}
