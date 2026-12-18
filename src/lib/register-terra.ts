import { addCatalogPlant, type CatalogPlant } from "./design-edit";
import { terraMeshes, type TerraPlant } from "./terra-models";
import { CATALOG } from "./viewer/catalog";
import { SYMBOLS } from "./viewer/symbols";

// Only global, append-only app catalog data goes into these registries.
// Organization rates and project data remain request-scoped.
export function registerTerra(entries: TerraPlant[]) {
  for (const {plant,models,image} of entries) {
    if (!addCatalogPlant({...plant,thumbnail:"data:image/webp;base64,"+image} as CatalogPlant)) continue;
    for (const [name,mesh] of Object.entries(models)) {
      terraMeshes.set(name,mesh);
      CATALOG[name] = mesh.meta;
      SYMBOLS[name] = mesh.symbol;
    }
  }
}
