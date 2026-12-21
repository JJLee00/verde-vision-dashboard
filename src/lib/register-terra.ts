import { addCatalogPlant, type CatalogPlant } from "./design-edit";
import { terraMeshes, type TerraPlant } from "./terra-models";
import { CATALOG, refreshPlantDimensions } from "./viewer/catalog";
import { SYMBOLS } from "./viewer/symbols";

export const installed = new Map<string,number>();
// Only versioned app catalog data goes into these registries.
// Organization rates and project data remain request-scoped.
export function registerTerra(entries: TerraPlant[]) {
  for (const {plant,models,image,revision=1} of entries) {
    if ((installed.get(plant.key) ?? 0) >= revision) continue;
    installed.set(plant.key, revision);
    if (!addCatalogPlant({...plant,thumbnail:"data:image/webp;base64,"+image} as CatalogPlant)) continue;
    const names = [...plant.sizes.map(s=>s.modelName),plant.matureModelName].filter((n): n is string=>!!n);
    refreshPlantDimensions(names,plant.matureWidthFt,plant.matureHeightFt);
    // A design shows mature growth. Keep the purchased model ID for
    // pricing, editing and export, but share one 3D body across pot sizes.
    const mature = plant.matureModelName;
    const body = mature && models[mature] ? {...models[mature], renderName:mature} : null;
    for (const [name,mesh] of Object.entries(models)) {
      terraMeshes.set(name,body ?? {...mesh, renderName:name});
      CATALOG[name] = mesh.meta;
      SYMBOLS[name] = mesh.symbol;
    }
  }
}
