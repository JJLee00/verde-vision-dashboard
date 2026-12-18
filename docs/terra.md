# Terra

Open Internal tools → Terra at /dashboard/terra. The earlier queue URL redirects to the same workbench with Queue selected. The corner link returns to the dashboard.

The server checks the Supabase user on entry and on the private API routes. The wrapper rechecks access on focus and every minute. The database separately checks the approved account in terra_queue. Keep both aligned. Signed-out users should see login and receive 403 from the APIs.

The Mac companion binds only to loopback. Browsers with local network access can use it directly on the production dashboard. Other devices load the original studio from /api/terra/workspace with a limited adapter for the shared queue. No dashboard login tokens go to the local studio. Full chat, live camera and local asset tools remain on the Mac.

## Setup and releases

Apply migrations 026 through 028 in order. On a fresh install supply only the digest called for in 026. Keep the worker key on the production Mac. Use the private Terra repository's publish_workspace.py --publish to store the compiled client privately. Pin the returned SHA-256 in the workspace route before deploying. The server verifies that digest before unpacking the client. Keep prior packages available for rollbacks.

Add plant accepts a name, prompt, up to five compressed images and a top or back position. An offline Mac receives pending drafts when it reconnects. Only explicit start commands release jobs. The Mac verifies queue version, job eligibility and subscription sign-in. Commands have unique IDs and SQLite receipts to prevent duplicate execution. The worker publishes queue state and small thumbnails. The database clears completed command bodies upon acknowledgment.

Check both workbenches, add a waiting draft from the shared view, confirm it on the Mac and archive the test draft. Use the private repository's isolated tests for release and photo handoff without starting a real build.

## Voice activation

Use the dashboard Vercel project’s Production environment. After the credit grant is visible, create a dedicated project key under the linked API organization. Set TERRA_OPENAI_API_KEY as a sensitive server variable, redeploy Production, and reload Terra. Never use a public variable or paste the key into a chat. No Mac, worker or second device key is required. Leave auto recharge off and verify the organization has no purchased balance if avoiding paid usage. Removing the variable and redeploying restores local voice. Standalone Terra always stays local.

Apply migration 029 once after 026–028. The Next.js route checks the Terra account and uses a server WebSocket to GPT-Realtime-2.1 for each message. Microphone input starts on user action and is limited to 30 seconds per turn. The browser sends selected images, recent per-plant context, queue information and the current question. The server adds explicitly saved shared preferences. The ledger stores no audio or transcripts. Voice settings show the estimated total across both users. Usage is estimated at full uncached token rates plus a transcription allowance. A rolling 31-day $50 guard reserves $1 before each turn. Interrupted requests without a usage report keep that reservation. This guard is separate from OpenAI billing and cannot track other projects or the grant balance.

Run node scripts/check-terra-voice.mjs with Node 24 or newer for offline transport tests. After activation, open Voice settings to check the AI voice, hold Space and ask what’s next, verify playback and the usage estimate, then try an image and cancel a proposed change. Check the provider dashboard for actual usage and model permissions.
