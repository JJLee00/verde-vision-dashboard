import { prepareCatalog } from "@/lib/design-catalog";
import { TerraDesign } from "@/app/terra-design";

export default async function DesignTemplate({children}:{children: React.ReactNode}) {
  const entries = await prepareCatalog();
  return <TerraDesign entries={entries}>{children}</TerraDesign>;
}
