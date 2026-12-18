import { createHash, randomBytes } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { canUseTerra } from "@/lib/terra-admin";
import { createClient } from "@/lib/supabase/server";
import { liveCatalog } from "@/lib/terra-catalog";

const fingerprint = "a79e48cca6d1583684c98cbefaeb0e6adc5257130863929a4875ada0a804cf86";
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
    template = gunzipSync(bytes).toString();
  }
  const catalog = await liveCatalog();
  const plants = catalog.plants.filter(p => ["Tree","Succulent","Groundcover","Shrub","Flower","Grass"].includes(p.category))
    .map(p => {
      const inline = p.thumbnail?.startsWith("data:image/webp;");
      return { id:inline ? p.key : p.thumbnail, name:p.name, latin:p.botanicalName, kind:p.category.toLowerCase(),
        photo:inline ? p.thumbnail : "/plants/"+p.thumbnail+".webp", version:"Catalog" };
    });
  const html = template.replace("__CATALOG__", () => JSON.stringify(plants).replaceAll("<","\\u003c"));
  const nonce = randomBytes(18).toString("base64");
  return new Response(html.replaceAll("__TERRA_NONCE__", nonce), { headers: {
    ...headers, "Content-Type":"text/html; charset=utf-8",
    "Content-Security-Policy": "default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
  } });
}
