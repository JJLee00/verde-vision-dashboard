import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  EMPTY_CHANGES,
  EMPTY_SURFACES,
  currentPublishedVersion,
  diffDesign,
  isEmptyChangeSet,
  summarize,
  versionAt,
  withoutPools,
} from "@/lib/versions";
import { EMPTY_POOLS, catchUpPools, diffPools, type PoolChanges } from "@/lib/pool/sync";

/**
 * What changed on a project since the revision the headset last saw.
 *
 * GET /api/project-changes?project_id={uuid}&since={revision}
 *     [&pools=1[&pools_since={revision}]]
 * Header: `x-api-key: <VISION_PRO_API_KEY>` — same key as /api/vision-pro,
 * matching how the app already fetches prices and custom plants.
 *
 * The app calls this when opening a project and applies the change set to
 * its local file. It deliberately does NOT re-download the whole design and
 * work out what moved: the diff lives here, in one language, because a
 * second implementation in Swift would drift and the two would end up
 * disagreeing about someone's yard.
 *
 * Response:
 *   {
 *     "revision": 7,            // current published revision
 *     "since": 5,               // what the caller said it had
 *     "source": "dashboard",    // who wrote the newest version
 *     "summary": "1 plant replaced, 1 plant removed",
 *     "upToDate": false,
 *     "full": false,            // true => `changes.added` is the WHOLE design
 *     "changes": {
 *       "removed": [...], "updated": [...], "added": [...],
 *       "surfaces": { "removed": [...], "updated": [...], "added": [...] }
 *     }
 *   }
 *
 * `surfaces` arrived in Nov 2026, with the Design tab; a headset from before
 * ignores it. With `full: true`, `surfaces.added` is every surface.
 *
 * `pools` (Dec 2026) is sent only when the caller asks with `&pools=1`, and
 * only then counts toward `summary` and `upToDate`: a headset that can't take
 * a pool mustn't be told "edited in the office — 1 pool changed" about one it
 * will never see. Pools change whole, from `pools_since` — the revision the
 * caller last took pools at, which an older build on the same headset may
 * have left behind its plants' `since`. Without it the caller has never
 * taken them, and is sent every pool the desk has touched (catchUpPools in
 * lib/pool/sync.ts). `pools.added` may name a pool it already has an older
 * copy of, and replaces it. With `full: true`, `pools.added` is every pool.
 *
 * `full: true` is the recovery path: the caller's base revision is gone (or
 * it never had one), so rather than guess, the whole current design comes
 * back and the app replaces its plant list outright.
 */
export async function GET(request: NextRequest) {
  const apiKey = request.headers.get("x-api-key");
  if (!apiKey || apiKey !== process.env.VISION_PRO_API_KEY) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const projectId = request.nextUrl.searchParams.get("project_id");
  if (!projectId) {
    return NextResponse.json({ error: "project_id is required" }, { status: 400 });
  }
  const takesPools = request.nextUrl.searchParams.get("pools") === "1";
  const since = revisionParam(request, "since");
  const poolsSince = revisionParam(request, "pools_since");
  if (since === undefined || poolsSince === undefined) {
    return NextResponse.json({ error: "since and pools_since must be revision numbers" }, { status: 400 });
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );

  const current = await currentPublishedVersion(supabase, projectId);
  if (!current) {
    // Either the project has never synced a design, or migration-016 hasn't
    // been run. Both mean the same thing to the app: nothing to apply.
    return NextResponse.json({
      revision: 0,
      since,
      source: null,
      summary: "No changes",
      upToDate: true,
      full: false,
      changes: EMPTY_CHANGES,
    });
  }

  // Pools still to come for one that takes them: every time until it has
  // taken them once, then whatever's newer than that.
  const poolsBehind = takesPools && (poolsSince == null || poolsSince < current.revision);
  if (since != null && since >= current.revision && !poolsBehind) {
    return NextResponse.json({
      revision: current.revision,
      since,
      source: current.source,
      summary: "No changes",
      upToDate: true,
      full: false,
      changes: EMPTY_CHANGES,
    });
  }

  const base =
    since == null ? null : since >= current.revision ? current : await versionAt(supabase, projectId, since);

  // No usable base: hand back the whole design rather than a change set the
  // app would be applying to something it can't be sure about.
  if (!base?.project_json) {
    return NextResponse.json({
      revision: current.revision,
      since,
      source: current.source,
      summary: current.summary ?? "Full design",
      upToDate: false,
      full: true,
      changes: {
        ...EMPTY_CHANGES,
        added: current.project_json?.placements ?? [],
        surfaces: { ...EMPTY_SURFACES, added: current.project_json?.hardscapeAreas ?? [] },
        ...(takesPools ? { pools: { ...EMPTY_POOLS, added: current.project_json?.pools ?? [] } } : {}),
      },
    });
  }

  const changes = withoutPools(diffDesign(base.project_json, current.project_json));
  if (takesPools) {
    let pools: PoolChanges;
    if (poolsSince == null) pools = catchUpPools(current.project_json);
    else if (poolsSince >= current.revision) pools = EMPTY_POOLS;
    else {
      const poolBase = poolsSince === since ? base : await versionAt(supabase, projectId, poolsSince);
      // Its version gone, it's sent what one that never took them would be.
      pools = poolBase?.project_json
        ? diffPools(poolBase.project_json, current.project_json)
        : catchUpPools(current.project_json);
    }
    changes.pools = pools;
  }
  return NextResponse.json({
    revision: current.revision,
    since,
    source: current.source,
    summary: summarize(changes),
    upToDate: isEmptyChangeSet(changes),
    full: false,
    changes,
  });
}

/** A revision number from the query: null when absent, undefined when it
 *  isn't one. */
function revisionParam(request: NextRequest, name: string): number | null | undefined {
  const raw = request.nextUrl.searchParams.get(name);
  if (raw == null) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : undefined;
}
