import "server-only";
import { createHash } from "node:crypto";
import { createAdminClient } from "./supabase/admin";
import catalog from "./catalog.json";
import type { TerraPlant } from "./terra-models";
import type { CatalogPlant } from "./price-stats";

// A single immutable object commits the plant, model assignments, art and meshes together.
export const bucket = "terra-plants-v1";
export const sha = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
export const filename = (key: string) => sha(key) + ".json";
const baked = new Set(catalog.plants.map(p => filename(p.key)));
const loaded = new Map<string, TerraPlant>();

export async function listImports() {
  const store = createAdminClient().storage.from(bucket);
  const ids: string[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await store.list("", { limit: 500, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw error;
    for (const item of data) {
      if (/^[a-f0-9]{64}\.json$/.test(item.name) && !baked.has(item.name)) ids.push(item.name);
    }
    if (data.length < 500) return ids;
  }
}

export async function readImports() {
  try {
    const ids = await listImports();
    const store = createAdminClient().storage.from(bucket);
    const entries = await Promise.all(ids.map(async id => {
      const known = loaded.get(id);
      if (known) return known;
      const {data,error} = await store.download(id);
      if (error) throw error;
      const entry: TerraPlant = JSON.parse(await data.text());
      if (filename(entry.plant.key) !== id) throw Error("Unexpected Terra plant");
      loaded.set(id, entry);
      return entry;
    }));
    return { entries, version: sha(ids.join(",")) };
  } catch (error) {
    console.error("Could not refresh Terra plants", error);
    return { entries: [...loaded.values()], version: "offline" };
  }
}

export async function liveCatalog() {
  const {entries,version} = await readImports();
  const plants: CatalogPlant[] = [...catalog.plants];
  const sizeOrder = [...catalog.sizeOrder];
  for (const {plant,image} of entries) {
    plants.push({...plant, thumbnail: "data:image/webp;base64," + image});
    for (const {size} of plant.sizes) {
      if (!sizeOrder.includes(size)) sizeOrder.splice(sizeOrder.indexOf("Small"), 0, size);
    }
  }
  return {plants,sizeOrder,version};
}
