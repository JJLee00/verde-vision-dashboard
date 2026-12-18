import { canUseTerra } from "@/lib/terra-admin";

export async function GET() {
  return new Response(null, {
    status: (await canUseTerra()) ? 204 : 403,
    headers: { "Cache-Control": "private, no-store" },
  });
}
