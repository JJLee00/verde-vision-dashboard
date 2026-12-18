import "server-only";
import { createHash } from "node:crypto";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

// SHA-256 of "terra:v1:" and the approved Supabase UUID. This is a
// comparison value, never a bearer credential or a client-supplied claim.
const approved = "0303f9da081934ea5b38476b51a829f2ee868b8efb8354e6122a73a62223a7ab";

export const canUseTerra = cache(async () => {
  try {
    const supabase = await createClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user?.id || !user.email_confirmed_at || user.is_anonymous) return false;
    const override = process.env.TERRA_ADMIN_USER_ID?.trim();
    if (override) return user.id === override;
    return createHash("sha256").update("terra:v1:" + user.id).digest("hex") === approved;
  } catch {
    return false;
  }
});
