-- Migration 025: the dashboard can say whether the site plan is on the headset.
-- Run in the Supabase SQL editor AFTER migration-024. Safe to run before or
-- after deploying the build that uses it: until it runs, the headset's report
-- is dropped and the project page says "Not confirmed on the headset yet".
--
-- Dec 1 2026, first site test: a plan drawn at the desk had reached the
-- headset, but nothing on either side said so, and the designer drove out
-- not knowing. The headset now reports which version of the plan it holds
-- each time it adopts one (and once per session for a plan it already had),
-- and the project page shows it next to the plan.
--
--   headset_plan_at       Which plan the headset holds: the
--                         blueprint_fetched_at it adopted. Equal to the
--                         project's blueprint_fetched_at = the current plan is
--                         on the headset; earlier = an older one is.
--   headset_plan_seen_at  When the headset said so.
--
-- One pair per project, not per headset: it answers "has a headset got this
-- plan", which is the question a designer has before leaving for the site.
--
-- No policy work: the project update policies (009, 011) cover these
-- columns, and only the service-role ingest route writes them.

alter table public.projects
  add column if not exists headset_plan_at timestamptz,
  add column if not exists headset_plan_seen_at timestamptz;

comment on column public.projects.headset_plan_at is
  'The blueprint_fetched_at of the site plan the headset last reported holding.';
comment on column public.projects.headset_plan_seen_at is
  'When the headset last reported which site plan it holds.';

insert into public.migrations_applied (name)
values ('025-headset-plan')
on conflict do nothing;
