import { canUseTerra } from "@/lib/terra-admin";
import { createClient } from "@/lib/supabase/server";

const headers = { "Cache-Control": "private, no-store" };
const fail = (status: number) => new Response(null, { status, headers });

async function queue(request: Request) {
  if (!(await canUseTerra())) return fail(403);
  let op = "read";
  let input = {};
  if (request.method === "POST") {
    if (request.headers.get("origin") !== new URL(request.url).origin ||
        request.headers.get("content-type") !== "application/json") return fail(403);
    const body = await request.json().catch(() => null);
    if (!body || !["draft","start","first","remove"].includes(body.op) ||
        typeof body.id !== "string" || !/^[a-f0-9-]{36}$/.test(body.id)) return fail(400);
    op = body.op;
    if (op === "draft") {
      if (typeof body.name !== "string" || !body.name.trim() || body.name.length > 120 ||
          typeof body.brief !== "string" || body.brief.length > 4000) return fail(400);
      input = { id: body.id, name: body.name.trim(), brief: body.brief };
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
