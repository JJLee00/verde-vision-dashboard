import { createHash, randomBytes } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { canUseTerra } from "@/lib/terra-admin";
import { createClient } from "@/lib/supabase/server";
import catalog from "@/lib/catalog.json";

const fingerprint = "9fb869df46abb89f16db1efe2d3b7993b6932302b68ec931f2a710c350f5265f";
const headers = { "Cache-Control": "private, no-store" };
let template: string | undefined;

export async function GET() {
  if (!(await canUseTerra())) return new Response(null, { status:403, headers });
  if (!template) {
    const client = await createClient();
    const { data, error } = await client.rpc("terra_workspace_read", { fingerprint });
    const bytes = Buffer.from(typeof data === "string" ? data : "", "base64");
    if (error || createHash("sha256").update(bytes).digest("hex") !== fingerprint)
      return new Response("Terra could not load. Please reload.", { status:503, headers });
    const plants = catalog.plants.filter(p => ["Tree","Succulent","Groundcover","Shrub"].includes(p.category))
      .map(p => ({ id:p.thumbnail, name:p.name, latin:p.botanicalName, kind:p.category.toLowerCase(),
        photo:"/plants/"+p.thumbnail+".webp", version:"Catalog" }));
    template = gunzipSync(bytes).toString().replace("__CATALOG__", () => JSON.stringify(plants).replaceAll("<","\\u003c"));
  }
  const nonce = randomBytes(18).toString("base64");
  return new Response(template.replaceAll("__TERRA_NONCE__", nonce), { headers: {
    ...headers, "Content-Type":"text/html; charset=utf-8",
    "Content-Security-Policy": "default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
  } });
}
