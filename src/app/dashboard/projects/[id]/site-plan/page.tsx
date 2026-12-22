import { SkyPreview } from "./sky-preview";
import { prepareCatalog } from "@/lib/design-catalog";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMembership } from "@/lib/org";
import { FIXTURE_PROJECT, lightingFixture } from "@/lib/viewer/fixture";
import type { ProjectFileJSON } from "@/lib/viewer/types";
import { pricesFromRows } from "@/lib/price-book";
import { FIXTURE_DESERT, FIXTURE_DESIGNED, FIXTURE_FURNITURE, FIXTURE_MASSED, FIXTURE_PLAN, fixtureWalked } from "@/lib/site-plan/fixture";
import { readPlan } from "@/lib/site-plan/plan";
import { placedAt, placedPlan, walkFit, yardPlan } from "@/lib/site-plan/placed";
import { headsetDrew } from "@/lib/site-plan/sheet-design";
import { SitePlanBuilder, type Walked } from "./builder";

// The site plan builder, full screen. Its card on the project page links
// here.

export const metadata = { title: "Site plan — Verde Vision" };

const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/Phoenix" });

export default async function SitePlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [k: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;

  if (id === "fixture" && process.env.NODE_ENV === "development") {
    // ?design=1: with a design drawn on it. ?walked=1: after a corner walk.
    // ?yard=1: made on the headset. ?new=1: nothing yet, at the start.
    // ?full=1: planted in masses. ?furniture=1: every piece of furniture.
    const q = await searchParams;
    if (q.sky === "1") return <SkyPreview project={lightingFixture(12)} />;
    if (q.yard || q.lights) {
      const sample = q.lights ? lightingFixture(q.lights === "100" ? 100 : 12) : FIXTURE_PROJECT;
      const yard = yardPlan(sample);
      return (
        <SitePlanBuilder
          projectId="fixture"
          projectName={sample.projectName}
          initial={yard.plan}
          readOnly={YARD(true)}
          designReadOnly={null}
          walked={{ project: sample, fit: yard.fit }}
          prices={FIXTURE_PRICES}
          userId="fixture"
          planImageUrl={null}
          fixture
        />
      );
    }
    const walked = q.walked ? fixtureWalked() : null;
    const fit = walked && walkFit(walked.project);
    return (
      <SitePlanBuilder
        projectId="fixture"
        projectName={FIXTURE_PROJECT.projectName}
        initial={walked ? placedPlan(walked.plan, walked.project) : q.new ? null : q.desert ? FIXTURE_DESERT : q.furniture ? FIXTURE_FURNITURE : q.full ? FIXTURE_MASSED : q.design ? FIXTURE_DESIGNED : FIXTURE_PLAN}
        readOnly={walked ? PLACED("Nov 12", true) : null}
        designReadOnly={null}
        walked={walked && fit ? { project: walked.project, fit } : null}
        prices={FIXTURE_PRICES}
        userId="fixture"
        planImageUrl={null}
        fixture
      />
    );
  }

  await prepareCatalog();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // The plan's column in its own select, like the project page: a database
  // that hasn't run migration-020 must still answer the rest.
  const [baseRes, deletedRes, jsonRes, planRes, priceRes, membership] = await Promise.all([
    supabase.from("projects").select("id, name, client_id").eq("id", id).single(),
    // Its own select too: deleted_at is migration-018.
    supabase.from("projects").select("deleted_at").eq("id", id).single(),
    supabase.from("projects").select("project_json").eq("id", id).single(),
    supabase.from("projects").select("blueprint_payload").eq("id", id).single(),
    // The org's grid, as the viewer and the estimate read it; RLS keeps it
    // to the org.
    supabase.from("plant_prices").select("plant_key, size, price"),
    getMembership(supabase, user.id),
  ]);
  const base = baseRes.data;
  if (baseRes.error || !base) notFound();
  if (planRes.error) {
    return (
      <p className="mx-auto max-w-xl px-6 py-16 text-sm text-muted">
        Run migration-020 in Supabase and site plans can be drawn here.
      </p>
    );
  }

  const project = (jsonRes.data?.project_json as ProjectFileJSON | null) ?? null;
  const plan = readPlan(planRes.data?.blueprint_payload);
  const deleted = Boolean((deletedRes.data as { deleted_at?: string | null } | null)?.deleted_at);
  const canEdit = !deleted && (base.client_id === user.id || membership?.role === "owner");
  // ?trace=1: the site plan itself, on a project designed on the headset —
  // to trace it, or see it, before a corner walk brings the two together.
  const tracing = (await searchParams).trace != null;

  let initial = plan;
  let readOnly: string | null = null;
  let designReadOnly: string | null = null;
  let walked: Walked | null = null;
  const fit = walkFit(project);
  if (project?.outlinePlacement && plan && fit) {
    const at = placedAt(project);
    initial = placedPlan(plan, project) ?? plan;
    readOnly = PLACED(at ? day.format(at) : null, canEdit);
    walked = { project, fit };
  } else if (project && headsetDrew(project) && !tracing) {
    // Made on the headset, or walked before the walk's fit was kept: no fit
    // lays the design on a photo, so it's drawn in the yard's own frame.
    const yard = yardPlan(project);
    initial = yard.plan;
    readOnly = YARD(canEdit);
    walked = { project, fit: yard.fit };
  } else if (project?.outlinePlacement) {
    const at = placedAt(project);
    readOnly = PLACED(at ? day.format(at) : null, false) + (plan ? " This shows the plan as it was traced." : "");
    designReadOnly = "This design is on the headset. Open the designer from the project page to change it.";
  } else if (headsetDrew(project)) {
    designReadOnly = "This design was made on the headset. The corner walk lines this site plan up with it; until then, change the design from the project page.";
  }
  if (!canEdit) {
    const why = deleted
      ? "This project was deleted. Restore it to change anything here."
      : "Only the project's designer or the firm's owner can change this ";
    readOnly = deleted ? why : (readOnly ?? `${why}site plan.`);
    designReadOnly = deleted ? why : `${why}design.`;
  }

  // project-media is private: the uploaded plan is read through a signed
  // link, long enough for a working session.
  const imagePath = initial?.planImage?.path;
  const planImageUrl = imagePath
    ? ((await supabase.storage.from("project-media").createSignedUrl(imagePath, 60 * 60 * 8)).data?.signedUrl ?? null)
    : null;

  return (
    <SitePlanBuilder
      projectId={base.id}
      projectName={base.name}
      initial={initial}
      readOnly={readOnly}
      designReadOnly={designReadOnly}
      walked={walked}
      prices={pricesFromRows(priceRes.data)}
      userId={user.id}
      planImageUrl={planImageUrl}
      fixture={false}
    />
  );
}

const PLACED = (on: string | null, designHere: boolean) =>
  `Placed on site${on ? ` ${on}` : ""}. The headset holds the yard's shapes now — change them there.` +
  (designHere ? " The design still changes here, on the Design tab." : "");

const YARD = (designHere: boolean) =>
  "Drawn on the headset, which holds the yard's shapes — change them there." +
  (designHere ? " The design changes here, on the Design tab." : "");

/** Made-up prices for the fixture, so its totals read like a bid. */
const FIXTURE_PRICES: Record<string, number> = {
  'blue palo verde|24" Box': 265,
  'texas ebony|24" Box': 245,
  "red yucca|5g": 28,
  "golden barrel cactus|5g": 35,
  "desert spoon|15g": 75,
  "path light|Small": 140,
  'mulga|36" Box': 595,
  "texas sage|5g": 24,
  "surface:turf|sqft": 9.5,
  "surface:travertine|sqft": 14,
  "pool:water|sqft": 85,
  "pool:steps|each": 1800,
  "pool:bench|each": 1400,
  "pool:baja|each": 3200,
  "pool:spa|each": 14500,
  "pool:spillway|each": 1600,
};
