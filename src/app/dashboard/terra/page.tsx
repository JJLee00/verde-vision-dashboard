import { notFound } from "next/navigation";
import { canUseTerra } from "@/lib/terra-admin";
import catalog from "@/lib/catalog.json";
import { Studio } from "./studio";

export const metadata = { title: "Terra · Verde Vision", robots: { index: false } };

export default async function TerraPage() {
  if (!(await canUseTerra())) notFound();
  const plants = catalog.plants
    .filter(p => ["Tree", "Succulent", "Groundcover", "Shrub"].includes(p.category))
    .map(({ key, name, botanicalName, thumbnail, category, matureHeightFt, matureWidthFt }) =>
      ({ key, name, botanicalName, thumbnail, category, matureHeightFt, matureWidthFt }));
  return <Studio plants={plants} />;
}
