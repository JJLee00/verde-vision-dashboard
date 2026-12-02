/**
 * Whether the site plan drawn at the desk is on the headset — the question a
 * designer has before driving out to a yard (Dec 1 2026: the plan had reached
 * the headset, and nothing on either side said so).
 *
 * The headset reports which plan it holds — the `blueprint_fetched_at` it
 * adopted — each time it adopts one, and once a session for one it already
 * had (migration 025). Comparing that with the plan's own time says whether
 * the CURRENT plan is there.
 */
export type HeadsetPlanState =
  | { kind: "on-headset"; seenAt: string | null }
  | { kind: "older-on-headset"; seenAt: string | null }
  | { kind: "unconfirmed" };

/** The headset's own slack: an adopted plan carries the office's timestamp
 *  and compares as "same" within a second. */
const SAME_PLAN_MS = 1000;

/**
 * @param savedAt      the plan's `blueprint_fetched_at`; null = no plan.
 * @param headsetAt    the plan the headset reported (`headset_plan_at`).
 * @param seenAt       when it reported (`headset_plan_seen_at`).
 * @param placed       the corner walk has placed the plan — past this
 *                     question, so nothing is shown.
 */
export function headsetPlanState(
  savedAt: string | null,
  headsetAt: string | null,
  seenAt: string | null,
  placed: boolean,
): HeadsetPlanState | null {
  if (!savedAt || placed) return null;
  const plan = Date.parse(savedAt);
  const held = headsetAt ? Date.parse(headsetAt) : NaN;
  if (Number.isNaN(plan) || Number.isNaN(held)) return { kind: "unconfirmed" };
  if (Math.abs(held - plan) <= SAME_PLAN_MS) return { kind: "on-headset", seenAt };
  // Older than the plan: saved again at the desk since the headset got it.
  // Newer can only mean the plan was cleared and drawn again before the
  // headset caught up — not this plan either way, so not confirmed.
  return held < plan ? { kind: "older-on-headset", seenAt } : { kind: "unconfirmed" };
}
