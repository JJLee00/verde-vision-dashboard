import { bucket, sha } from "@/lib/terra-catalog";
import { createAdminClient } from "@/lib/supabase/admin";

// A shared blueprint can fetch just its immutable geometry by content digest.
// No plant records, project information or directory listing are exposed.
export async function GET(request: Request) {
  const key = new URL(request.url).searchParams.get("key");
  if (!key || !/^[a-f0-9]{64}$/.test(key)) return new Response(null, { status: 400 });
  const { data, error } = await createAdminClient().storage.from(bucket).download("detail/" + key + ".json");
  if (error) return new Response(null, { status: 404 });
  const bytes = Buffer.from(await data.arrayBuffer());
  if (sha(bytes) !== key) return new Response(null, { status: 502 });
  return new Response(bytes, { headers: {
    "Content-Type": "application/json",
    "Cache-Control": "private, max-age=31536000, immutable",
  } });
}
