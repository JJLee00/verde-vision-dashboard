# Terra

Open Internal tools → Terra at /dashboard/terra. The earlier queue URL redirects to the same workbench with Queue selected. The corner link returns to the dashboard.

The server checks the Supabase user on entry and on the private API routes. The wrapper rechecks access on focus and every minute. The database separately checks the approved account in terra_queue. Keep both aligned. Signed-out users should see login and receive 403 from the APIs.

The Mac companion binds only to loopback. Browsers with local network access can use it directly on the production dashboard. Other devices load the original studio from /api/terra/workspace with a limited adapter for the shared queue. No dashboard login tokens go to the local studio. Full chat, live camera and local asset tools remain on the Mac.

## Setup and releases

Apply migrations 026 through 028 in order. On a fresh install supply only the digest called for in 026. Keep the worker key on the production Mac. Use the private Terra repository's publish_workspace.py --publish to store the compiled client privately. Pin the returned SHA-256 in the workspace route before deploying. The server verifies that digest before unpacking the client. Keep prior packages available for rollbacks.

Add plant accepts a name, prompt, up to five compressed images and a top or back position. An offline Mac receives pending drafts when it reconnects. Only explicit start commands release jobs. The Mac verifies queue version, job eligibility and subscription sign-in. Commands have unique IDs and SQLite receipts to prevent duplicate execution. The worker publishes queue state and small thumbnails. The database clears completed command bodies upon acknowledgment.

Check both workbenches, add a waiting draft from the shared view, confirm it on the Mac and archive the test draft. Use the private repository's isolated tests for release and photo handoff without starting a real build.
