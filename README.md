# ur.coachguy — Coach 2.2 Beta

Personal endurance training planner for running, cycling, swimming and triathlon. Adaptive, local-first, no paid model API and no Intervals.icu.

## Test drive

- Open https://ur-chillguy.github.io/ur-coachguy/app/?coach=1 (GitHub Pages).
- In Coach 2.2, choose **Buat demo 7 hari**. The fictional high-fatigue check-in reduces the next interval to recovery. The original planner is unchanged.
- Review exact workout steps and the skipped sessions, then choose **Setujui rencana & target** and **Download FIT ZIP**.
- Extract only the .fit files from workouts/ and copy them to GARMIN/NewFiles on a compatible Garmin using USB. Safely eject and review Training / Workouts. Dates are labels, not calendar scheduling. FIT import and sport/device compatibility require physical testing.
- For your own plan, create a plan in the existing planner, make a check-in, then choose **Buat draft dari planner**.

## Garmin personal connection

Create a Garmin Personal API key in Garmin Connect Web. Enter it in the Coach dashboard, grant the on-screen consent, run **Test koneksi**, then **Sync 14 hari**. The key is in browser memory for the session and is sent via HTTPS to the project's Cloudflare Worker for token exchange; it is not stored in localStorage or D1. The adapter uses official Garmin Personal API routes, but a real key and live response schema still need testing. Manual JSON import is available. Confirm unique activity-to-session matches and optionally enter RPE. Garmin Personal API is intended for individual personal use, not a commercial multi-user integration.

Garmin docs: https://developer.garmin.com/gc-developer-program/personal/personal-api/
FIT docs: https://developer.garmin.com/fit/cookbook/encoding-workout-files/

## MCP (no AI API billing)

- Demo: https://ur-coachguy-api.westerndotvoice.workers.dev/mcp-demo — public, read-only, synthetic data only. Add it as a no-auth custom connector to test tool discovery in an eligible AI account.
- Private: https://ur-coachguy-api.westerndotvoice.workers.dev/mcp — requires an expiring token. Make a draft, explicitly consent to the shared snapshot, then publish it. Raw Garmin activity history, credentials and identity are excluded.
- Claude: add the private remote MCP URL with API key authentication (Authorization: Bearer), using the **MCP bearer key** from the dashboard. It is a key to the training snapshot, not an Anthropic model API key. Do not use shared organization credentials.
- ChatGPT: try custom MCP with OAuth / DCR in an eligible workspace. On the ur.coachguy consent page, enter the **owner pairing key**. OAuth PKCE and DCR are implemented but the actual provider login remains unverified.
- Ask the connected AI to read the shared training plan, explain readiness and propose a rest/recovery change. In the app select **Ambil usulan AI**, review, apply to the draft, then approve separately. The AI cannot apply workouts or increase training load.
- Revoke access and delete the cloud snapshot in the dashboard. Tokens expire within 24 hours; expired rows are cleaned in bounded batches on subsequent publish/registration requests, or immediately on explicit revocation. No AI provider credentials or inference API calls are used.

## Architecture and limitations

- Frontend: GitHub Pages PWA, existing planner retained, localStorage for training data and drafts.
- Core: `app/coach-core.mjs`; FIT/ZIP: `app/coach-fit.mjs`; dashboard: `app/coach-ui.mjs`.
- Backend: `server/coach-worker.mjs`, `server/coach-mcp.mjs`, `server/mcp-schema.sql`; Cloudflare Worker with rate limit and D1.
- No new paid subscription activated. Worker/D1 must remain within their included quotas; account billing status has not been verified. Model usage in ChatGPT/Claude remains subject to each user's own subscription limits.
- Live hosting, Garmin key, actual AI connector authentication and physical FIT import have not been confirmed from the development environment.
- No unattended Garmin sync, automatic Garmin calendar write, or autonomous AI invocation. Current mode requires user-triggered sync and approval.

## Development checks

- Fatigue and red-flag holds, session matching, sRPE load, safe proposal rules.
- FIT header/file CRC, ZIP entry CRC, central directory and offsets.
- UI flow tested using a simulated DOM: launch, demo, approval gate, ZIP download.
- MCP flow tested with simulated HTTP/D1/crypto: anonymous demo, private authorization, tenant isolation, proposal retrieval, OAuth PKCE/DCR, replay denial and revocation.
- Real browser/device/provider tests are still required before production use.

## Atribusi

Dibuat oleh [@ur.chillguy](https://instagram.com/ur.chillguy).
Foto gerakan latihan: [Free Exercise DB](https://github.com/yuhonas/free-exercise-db) oleh yuhonas, lisensi Unlicense (domain publik).
