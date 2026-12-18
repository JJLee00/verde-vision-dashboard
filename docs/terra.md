# Terra

The Internal tools link at the bottom of the menu opens the workbench directly at /dashboard/terra. The optional Briefs view includes a searchable plant catalog and an in-memory brief editor. Copy or download a brief before leaving. It has no cloud queue, AI calls or plant generation endpoint.

The server verifies the Supabase user on the page and access endpoint. The initial allowlist compares a fingerprint of the approved UUID. A server-only TERRA_ADMIN_USER_ID setting replaces that entry. Set it to disabled to close access. Never use a client claim or a company owner role. Session checks run on entry, on focus and every minute.

The workbench and queue buttons connect only to the current machine. The companion Mac server binds to loopback and limits framing to the production dashboard and the original local dashboard. Keep it on localhost. If embedding is unavailable, use the direct link on the Mac. No login tokens are passed to the local studio.

Check that signed-out visitors reach login, a regular user sees no menu entry and gets 404 on the page and 403 at /api/terra/access, and the designated account can export a draft. Test the local queue with the Mac launcher running. Verify closing access in a second tab locks the page on focus.
