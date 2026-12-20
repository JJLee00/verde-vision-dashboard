import { verify } from "node:crypto";
import { bucket, filename, listImports, sha } from "@/lib/terra-catalog";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import catalog from "@/lib/catalog.json";
import type { TerraPlant } from "@/lib/terra-models";

const studio = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA+mzIQCA5aK0bLaoRTGRMmkZsyoEE6VXKO8Eyk7dCqlg=
-----END PUBLIC KEY-----`;

export async function GET() {
  const db = await createClient();
  if (!(await db.auth.getUser()).data.user) return new Response(null, {status:401});
  return Response.json({version:sha((await listImports()).join(","))}, {headers:{"Cache-Control":"no-store"}});
}

export async function POST(request: Request) {
  const signature = request.headers.get("x-terra-signature");
  if (!signature) return new Response(null,{status:401});
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length > 4000000) return new Response(null,{status:413});
  if (!verify(null,bytes,studio,Buffer.from(signature,"base64"))) return new Response(null,{status:403});
  const entry: TerraPlant = JSON.parse(bytes.toString());
  const {plant,models,image,revision=1,native} = entry;
  const names = new Set([...plant.sizes.map(s=>s.modelName),plant.matureModelName]);
  if (!Number.isSafeInteger(revision) || revision < 1 || !plant.key || !plant.name ||
      !plant.sizes.length || !image.startsWith("UklGR")) return new Response(null,{status:422});
  if (native) {
    // Pre-Terra plants already have their own renderers and plan symbols.
    const original = catalog.plants.find(p=>p.key===plant.key);
    const allowed = new Set(original?.sizes.map(s=>s.modelName));
    if (original?.matureModelName) allowed.add(original.matureModelName);
    if (!original || revision<2 || original.name!==plant.name || original.thumbnail!==plant.thumbnail ||
        Object.keys(models).length || [...names].some(n=>n!=null && !allowed.has(n))) return new Response(null,{status:422});
  } else if (names.size !== Object.keys(models).length || [...names].some(n => !n ||
        !/^[A-Za-z][A-Za-z0-9]+$/.test(n) || !Object.hasOwn(models,n) ||
        !models[n].vertices.length || !models[n].faces.length || !models[n].symbol ||
        models[n].meta.name !== plant.name)) return new Response(null,{status:422});

  const storage = createAdminClient().storage;
  if ((await storage.getBucket(bucket)).error) {
    const {error} = await storage.createBucket(bucket,{public:false, allowedMimeTypes:["application/json"]});
    if (error && (await storage.getBucket(bucket)).error) throw error;
  }
  const store = storage.from(bucket);
  const id = filename(plant.key,revision);
  const digest = sha(bytes);
  async function put(path: string, payload: Buffer) {
    const {error} = await store.upload(path,payload,{contentType:"application/json",upsert:false});
    if (!error) return true;
    // A lost acknowledgement is safe to retry. Never overwrite another revision.
    const result = await store.download(path);
    if (result.error) throw error;
    return payload.equals(Buffer.from(await result.data.arrayBuffer()));
  }

  // Store detail before committing the catalog. The lightweight record is
  // enough for prices, plans and distant plants. Old uploads remain byte exact.
  let split = false;
  for (const mesh of Object.values(models)) {
    if (!mesh.detail) continue;
    const payload = Buffer.from(JSON.stringify(mesh.detail));
    mesh.detailKey = sha(payload);
    if (!await put("detail/" + mesh.detailKey + ".json",payload)) return new Response(null,{status:409});
    delete mesh.detail;
    split = true;
  }
  if (!await put(id,split ? Buffer.from(JSON.stringify(entry)) : bytes)) return new Response(null,{status:409});
  return Response.json({digest});
}
