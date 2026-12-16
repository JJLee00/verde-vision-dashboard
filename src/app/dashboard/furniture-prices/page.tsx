import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { splitCatalog, aggregateUsage, coverage } from "@/lib/price-stats";
import { PricesScreen } from "../prices/prices-screen";
import { loadPricesData } from "../prices/load-data";

export default async function FurniturePricesPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { furnitureItems, furnitureSizes } = splitCatalog();
  const data = await loadPricesData(supabase);

  const usage = aggregateUsage(data.usageLists, furnitureItems, furnitureSizes);
  const cov = coverage(furnitureItems, Object.keys(data.plantPrices));

  return (
    <PricesScreen
      title="Furniture Prices"
      subtitle="Outdoor furniture, planters, fire pits, grills and pergolas — one price per piece. Estimates use these numbers automatically."
      laborNote="Per piece — delivering and setting up one item."
      tiles={[
        { label: "Favorite item", value: usage.favorite ?? "—" },
        { label: "Items priced", value: cov.itemsPriced },
      ]}
      usageNote={!usage.hasData}
      setupNote={data.setupNote}
      error={data.error}
      laborSizes={furnitureSizes}
      laborInitial={data.laborRates}
      plants={furnitureItems}
      sizes={furnitureSizes}
      pricesInitial={data.plantPrices}
    />
  );
}
