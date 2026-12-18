import { canUseTerra } from "@/lib/terra-admin";
import { createClient } from "@/lib/supabase/server";

const headers = { "Cache-Control": "private, no-store" };
const fail = (status: number) => new Response(null, { status, headers });

async function queue(request: Request) {
  if (!(await canUseTerra())) return fail(403);
  let op = "read";
  let input = {};
  if (request.method === "POST") {
    // Next normalizes loopback addresses. Compare against the actual browser-facing host.
    const host = request.headers.get("host");
    const protocol = new URL(request.url).protocol;
    if (!host || request.headers.get("origin") !== protocol + "//" + host ||
        request.headers.get("content-type") !== "application/json") return fail(403);
    const body = await request.json().catch(() => null);
    if (!body || !["draft","edit","start","named","order","first","remove"].includes(body.op) ||
        typeof body.id !== "string" || !/^[a-f0-9-]{36}$/.test(body.id)) return fail(400);
    op = body.op;
    if (op === "draft" || op === "edit") {
      if (typeof body.name !== "string" || !body.name.trim() || body.name.length > 120 ||
          typeof body.brief !== "string" || body.brief.length > 4000) return fail(400);
      const photos = body.photos ?? [];
      if (!Array.isArray(photos) || photos.length > 5 || photos.some((photo: unknown) =>
        typeof photo === "string" ? (!photo.startsWith("data:image/jpeg;base64,") || photo.length > 480000)
        : !(op === "edit" && typeof photo === "number" && Number.isInteger(photo) && photo >= 0 && photo < 5)
      )) return fail(400);
      if (op === "edit" && (typeof body.target !== "string" || typeof body.version !== "string")) return fail(400);
      input = { id: body.id, name: body.name.trim(), latin: typeof body.latin === "string" ? body.latin.slice(0,140) : "", brief: body.brief, photos, front: body.front === true,
        ...(op === "edit" ? { target: body.target, version: body.version } : {}) };
    } else {
      if (typeof body.target !== "string" || typeof body.version !== "string") return fail(400);
      input = { id: body.id, target: body.target, version: body.version };
    }
  }
  const client = await createClient();
  const known = new URL(request.url).searchParams.get("known")?.slice(0,64) ?? "";
  const { data, error } = await client.rpc("terra_queue", { op, input, known });
  if (error) return fail(error.code === "42501" ? 403 : error.code === "P0001" ? 409 : 503);
  return Response.json(data, { headers });
}

export { queue as GET, queue as POST };
