import "server-only";
import { createHash } from "node:crypto";
import { createAdminClient } from "./supabase/admin";
import catalog from "./catalog.json";
import type { TerraPlant } from "./terra-models";
import type { CatalogPlant } from "./price-stats";

// A single immutable object commits the plant, model assignments, art and meshes together.
export const bucket = "terra-plants-v1";
export const sha = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
export const filename = (key: string, revision = 1) => sha(key) + (revision === 1 ? "" : ".v" + revision) + ".json";
const baked = new Set(catalog.plants.map(p => filename(p.key)));
const loaded = new Map<string, TerraPlant>();

export async function listImports() {
  const store = createAdminClient().storage.from(bucket);
  const latest = new Map<string, {revision:number; id:string}>();
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await store.list("", { limit: 500, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw error;
    for (const item of data) {
      const match = /^([a-f0-9]{64})(?:\.v([1-9]\d*))?\.json$/.exec(item.name);
      if (!match || baked.has(item.name)) continue;
      const revision = Number(match[2] ?? 1);
      if (revision > (latest.get(match[1])?.revision ?? 0)) {
        latest.set(match[1], {revision, id:item.name});
      }
    }
    if (data.length < 500) return Array.from(latest.values(), v=>v.id).sort();
  }
}

export async function readImports() {
  try {
    const ids = await listImports();
    const store = createAdminClient().storage.from(bucket);
    const entries = await Promise.all(ids.map(async id => {
      const key = id.slice(0,64);
      const known = loaded.get(key);
      if (known && filename(known.plant.key, known.revision) === id) return known;
      const {data,error} = await store.download(id);
      if (error) throw error;
      const entry: TerraPlant = JSON.parse(await data.text());
      if (filename(entry.plant.key, entry.revision) !== id) throw Error("Unexpected Terra plant");
      if ((known?.revision ?? 0) <= (entry.revision ?? 1)) loaded.set(key, entry);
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
    const index = plants.findIndex(p=>p.key===plant.key);
    plants[index < 0 ? plants.length : index] = {...plant, thumbnail: "data:image/webp;base64," + image};
    for (const {size} of plant.sizes) {
      if (!sizeOrder.includes(size)) sizeOrder.splice(sizeOrder.indexOf("Small"), 0, size);
    }
  }
  return {plants,sizeOrder,version};
}
