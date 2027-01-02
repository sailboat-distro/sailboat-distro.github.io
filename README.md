# Sailboat

Music distribution website for independent artists and labels. A standalone Sailboat product.

Sailboat is a small Node server (no framework: `http`, `pg`) that serves the static site and a JSON API at `/api/*`. Accounts, sessions, releases and payouts live in **PostgreSQL (Neon)** through `DATABASE_URL`. It is ready to run on **Render's free web service** with a `render.yaml` blueprint.

> **Live product notes.** Accounts, releases, uploads, earnings and payouts are real records in Neon. Plan payments are confirmed by staff, store delivery is done by hand in the store dashboard, and monthly earnings are entered by staff. See *What is still manual* at the end.

**Live site:** <https://sailboat.us.ci/> (GitHub Pages custom domain, repo `sailboat-distro/sailboat-distro.github.io`). The GitHub Pages URL <https://sailboat-distro.github.io/> also works. API on Render: <https://sailboat-distro-backend-api.onrender.com/api/health>.
The front end sets the API base in `assets/js/config.js`: every host (including `sailboat.us.ci` and `*.github.io`) calls `CFG.apiBackend` (`https://sailboat-distro-backend-api.onrender.com`). Change `apiBackend` in that one place to move the backend. Local dev (`localhost` / `127.0.0.1`) uses the same origin. Override with `window.SAILBOAT_API = "https://..."` before loading `config.js`.

## How it is put together

| Path | What it does |
| --- | --- |
| `server/index.js` | Node HTTP server: static files, redirects for clean URLs, API routes, cookie sessions, password hashing (`scrypt`), server-side plan rules and payout checks. Listens on `PORT` (default `3000`). |
| `server/db.js`-style boot in `server/index.js` | Connects to `DATABASE_URL` with `pg` (SSL on for remote hosts), runs `server/schema.sql` on every boot, then removes any leftover sample rows from older builds. |
| `server/schema.sql` | Tables: `users` (with `is_staff`, `payout_details`, `plan_expires_at`, `plan_base_plan`, `nudge_sent_at`), `sessions`, `releases`, `payouts`, `payments`, `plan_requests`, `account_rewards`, `release_admin`, `release_store_delivery`, `admin_history` (with `payout_id`), `release_earnings`, `presaves` (with `sent_at`), `email_log` (with `queued_count`, `reply_to`), `email_schedules`, `email_sequence`, `email_templates`, `email_messages`, `email_events`, `email_suppression`, `email_once`, `email_queue`. Every statement is safe to run again on boot. |
| `server/plans.js` | Plan requests: artist upgrade requests, staff queue and activation (`/admin/plans/`). |
| `server/finance.js` | Payout requests and balances from monthly `release_earnings`, plus staff payout and earnings routes. |
| `server/presaves.js` | Smart link pre-saves: public email save and owner pre-save count. |
| `server/mail.js` | Mail sender. Main path: Brevo SMTP relay with STARTTLS on 587. Optional extra: Resend HTTPS API when `RESEND_API_KEY` is set (used first). With no transport set, mail is skipped and logged. Never throws. |
| `server/email.js` | Shared branded HTML email layout (white, ink black, red accent, `sailboat` logo text, plain-text fallback, one main button, support footer) and builders for welcome, plan limit nudge, plan request, plan approved, reward and staff custom emails (plain text with line breaks, never HTML). |
| `server/rewards.js` | Account rewards: free plan upgrade, bonus month or discount code. Handles plan expiry (drops back to the earlier plan), the 7-day plan limit nudge and staff reward routes. |
| `server/email.js` | Shared branded layout (now with optional cover image, Reply-To ready, and an unsubscribe footer line) plus the original message helpers. |
| `server/email-templates.js` | Editable automatic templates with built-in defaults, name tokens (`{{name}}`, `{{first_name}}`, `{{email}}`, `{{label}}`, `{{plan}}`, `{{release_title}}`, `{{dashboard_url}}`), sample data for previews, and custom-message rendering. |
| `server/email-center.js` | Email engine: small-batch queue with daily cap, drafts/schedules (`email_schedules`) with a one-minute tick, signup sequence (`email_sequence`), template overrides (`email_templates`), do-not-mail list (`email_suppression`), signed unsubscribe tokens (`/unsubscribe?t=`), Brevo webhook (`email_events`), presale out-now sends, staff alerts with 2-minute grouping, plan expiry warnings and win-back (`email_once`), and the related staff routes. |
| `server/email-admin.js` | Staff Email tab (`/admin/email/`): compose custom email, recipient picker (one account, all accounts, a plan or any typed email addresses), optional Reply-To, tokens, live preview, save draft/schedule, built-in template previews, edit and test sends, mail status (active sender, `MAIL_FROM` and Reply-To; never keys), and one `email_log` row per send. |
| `assets/js/media-check.js` | Browser checks for cover art and WAV/FLAC/MP3 audio files in the release wizard. |
| `assets/css/features.css` | Styles for pre-save countdown, media checks, payout and finance admin. |
| `server/storage.js` | One storage module for masters and covers: Neon Object Storage (S3-compatible) when `NEON_STORAGE_*` is set, local disk (`server/.data/storage`) in dev. Presigned PUT/GET, put/get/delete/stat. |
| `server/archive.js` | Archive pass (`npm run archive`, `POST /api/archive`): finds masters still stored as WAV, converts them to FLAC, drops the WAV and updates the release row. |
| `assets/js/config.js` | Prices, plans, stores, genres, countries, payout methods, support email. Shared by browser (`window.SAILBOAT`) and server (`require`). |
| `assets/js/plan-rules.js` | Plan rules shared by browser and server (`SailboatRules` / `require`). |
| `assets/js/report.js` | Royalty totals from real `release_earnings` rows (`SailboatReport`). No invented streams or earnings. |
| `assets/js/store.js` | Browser API client: `SB.init()` loads the session, the user's releases and payouts from `/api/bootstrap` into a small page cache; writes are `async` calls to the API. |
| `assets/js/ui.js`, `assets/js/pages/*.js` | Shared header/footer/UI and one script per page. `ui.js` also runs the motion layer: scroll reveal, count-up, nav indicator and hero drift. |
| `assets/css/motion.css` | Shared motion system: reveal, hover/press, hero waves, wizard progress and success, skeleton shimmer, smart link glow. Honors `prefers-reduced-motion`. |

## Environment variables

| Name | Needed | Value |
| --- | --- | --- |
| `DATABASE_URL` | yes | Neon Postgres connection string. Use the **pooled** connection string (Neon dashboard → project → **Connect** → *Pooled connection*). |
| `PORT` | no | Set by Render automatically. Local default `3000`. |
| `DB_POOL_MAX` | no | Max Postgres pool connections. Default `5`. Use `1` only with single-connection test databases. |
| `CORS_ORIGINS` | no | Comma-separated origins allowed to call the API with cookies. Default `https://sailboat.us.ci,https://www.sailboat.us.ci,https://sailboat-distro.github.io,https://www.sailboat-distro.github.io,https://cyntron-records.github.io`. The Cyntron Records origin `https://cyntron-records.github.io` is always allowed, even when this variable is set. Cross-origin sessions use `SameSite=None; Secure`. |
| `SITE_URL` | no | Public site URL used in alerts and links. Default `https://sailboat.us.ci`. |
| `INGEST_API_KEY` | for ingest | Shared secret for `POST /api/ingest/releases` (Cyntron Records label ops). Sent in the `X-API-Key` header. If it is missing or empty, the route returns `503` and accepts no calls. |
| `NEON_STORAGE_ENDPOINT` | for storage | Neon Object Storage S3 endpoint URL (same Neon project). |
| `NEON_STORAGE_BUCKET` | for storage | Bucket name. |
| `NEON_STORAGE_KEY` | for storage | Access key id. |
| `NEON_STORAGE_SECRET` | for storage | Secret access key. |
| `NEON_STORAGE_REGION` | no | S3 region, default `us-east-1`. |
| `NEON_STORAGE_PUBLIC_URL` | no | Public base URL for the `covers/` prefix (CDN or public bucket). If unset, covers are served through `GET /api/files/cover?key=`. |
| `STORAGE_DIR` | no | Local disk fallback folder, default `server/.data/storage`. Used when `NEON_STORAGE_*` is empty. |
| `SMTP_HOST` | for email | Brevo SMTP relay host. Default `smtp-relay.brevo.com`. |
| `SMTP_PORT` | no | SMTP port. Default `587` (STARTTLS). Port `465` uses TLS. |
| `SMTP_USER` | for email | Brevo account login email (the login you use at Brevo). |
| `SMTP_PASS` | for email | Brevo SMTP key (create one in Brevo under SMTP & API). |
| `MAIL_FROM` | no | Sender address. Default and recommended value: `hello@sailboat.us.ci`. This address must be an allowed sender in Brevo. |
| `RESEND_API_KEY` | optional | Optional Resend API key. When set, email sends through the Resend HTTPS API first, before Brevo SMTP. Leave empty to use Brevo SMTP. |
| `REPLY_TO` | no | Reply-To header for every outgoing mail. When empty it uses `hello@sailboat.us.ci`. Custom compose can override it per email. |
| `BREVO_WEBHOOK_SECRET` | for stats | Shared secret for `POST /api/webhooks/brevo`. Send it as `?token=` or in the `X-Brevo-Secret` header. When empty the webhook returns `503`. Also used as the fallback signing secret for unsubscribe links. |
| `DISCORD_WEBHOOK_URL` | for alerts | Discord webhook for staff alerts (new release submitted, plan request, payout request, promo request, signup). Empty turns staff alerts off. Staff alerts post to Discord only; no alert email is sent. |
| `EMAIL_DAILY_CAP` | no | Max messages the email queue sends per day. Default `280` (under Brevo's free ~300 mails a day). |
| `UNSUBSCRIBE_SECRET` | no | Optional secret for signing unsubscribe links. When empty it falls back to `BREVO_WEBHOOK_SECRET`, then `SMTP_PASS`, then a built-in value. |

Copy `.env.example` to `.env` for local development. `.env` is ignored by git.

## Deploy on Render (free) + Neon (free)

1. **Create a Neon project** at <https://console.neon.tech/signup> (free plan). In the project, press **Connect**, pick the **Pooled connection** string and copy it (it looks like `postgresql://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require`). No manual SQL is needed: the server creates the tables on first boot.
2. **Push this repo to GitHub** (or use an existing copy).
3. In the **Render dashboard** → **New** → **Blueprint**, pick the repo. Render reads `render.yaml` and proposes a free web service named `sailboat-distro-backend-api` with these settings:

   | Setting | Value |
   | --- | --- |
   | Build command | `npm install --omit=dev` |
   | Start command | `npm start` |
   | Health check path | `/api/health` |
   | Node version | `22` (from `.node-version`; `wav2flac` needs Node 22.12 or newer) |

   The repo has a `package-lock.json`, a `build` script that is a no-op (exit 0) and a `start` script (`node server/index.js`). So `npm install --omit=dev`, `npm ci`, `npm run build` and `npm start` all succeed. If the Render service already exists, open **Settings → Build & Deploy** and set the build command to `npm install --omit=dev` and the start command to `npm start`.

   Render needs these environment variables (**Environment** tab): `DATABASE_URL` (Neon pooled connection string), `CORS_ORIGINS=https://sailboat.us.ci,https://www.sailboat.us.ci,https://sailboat-distro.github.io,https://www.sailboat-distro.github.io,https://cyntron-records.github.io`, and `NEON_STORAGE_ENDPOINT`, `NEON_STORAGE_BUCKET`, `NEON_STORAGE_KEY`, `NEON_STORAGE_SECRET` (plus `NEON_STORAGE_REGION` and `NEON_STORAGE_PUBLIC_URL` if you use them). For email notices set `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, `SMTP_USER` (Brevo account login email), `SMTP_PASS` (Brevo SMTP key) and `MAIL_FROM=hello@sailboat.us.ci`. The Brevo domain authentication is already handled in SpaceMedia, so no new DNS records are needed for now. `RESEND_API_KEY` is optional and is used first when set. Add `REPLY_TO=hello@sailboat.us.ci` (or your reply address), `BREVO_WEBHOOK_SECRET` (a long random string), optional `DISCORD_WEBHOOK_URL` (turns staff alerts on), plus optional `EMAIL_DAILY_CAP` (default 280). With no transport set, mail is skipped and logged and requests still work. For the Cyntron Records label ops ingest add `INGEST_API_KEY` (a long random string); the label ops site must send the same value in the `X-API-Key` header.
4. When Render asks for the `DATABASE_URL` environment variable, paste the Neon pooled connection string. Remove the old `SEED_DEMO` variable if it is still set.
5. **Deploy**. When the deploy is live, open the service URL. `/api/health` should show `{"ok":true,"db":"up"}`.

Notes about the free tiers:

- Render free web services **spin down after about 15 minutes without traffic**. The first visit after that takes a cold start (roughly 30–60 seconds). The database is not lost.
- Neon free projects **suspend after a few minutes idle** and wake on the next query. The first request after a pause is a little slower.
- Render forwards HTTPS and sets `x-forwarded-proto`. The session cookie gets the `Secure` flag only over HTTPS, so local `http://localhost` still works.
- Redeploys and restarts are safe: the schema statements are repeatable.
- On boot the server deletes leftover sample rows from older builds (`u_demo`, `demo@sailboat.fm`, its releases and earnings). Real accounts are not touched.

## GitHub Pages + Render

- **Static site:** push to `sailboat-distro/sailboat-distro.github.io` (branch `main`). GitHub Pages serves the repo root at `https://sailboat.us.ci/` (and `https://sailboat-distro.github.io/`), so all paths and the 404 page marker are `/` (no `/sailboat/` prefix). `404.html` is picked up by Pages automatically; `.nojekyll` keeps files starting with `_` from being ignored. Add `https://sailboat.us.ci` to the Render `CORS_ORIGINS` variable.
- **API:** the Render web service `sailboat-distro-backend-api` runs `server/index.js` from the same repo. Set `DATABASE_URL` (Neon pooled), `CORS_ORIGINS`, and the `NEON_STORAGE_*` values in the Render dashboard → Environment, then deploy. Check `https://sailboat-distro-backend-api.onrender.com/api/health`.
- The Pages origin calls the Render API cross-origin with `credentials: "include"`. The server answers `OPTIONS` preflight and allows the origin in `CORS_ORIGINS` with `Access-Control-Allow-Credentials: true` and `SameSite=None; Secure` cookies.
- **Neon Object Storage bucket CORS:** the browser uploads straight to the bucket with a presigned PUT URL, so the bucket needs a CORS rule allowing `PUT` (and `GET`, `HEAD`) from `https://sailboat.us.ci` and `https://sailboat-distro.github.io` with headers `*` (or at least `Content-Type`). Covers are read through the API, so `GET` is optional for the browser.

## File storage and compression (Neon Object Storage)

Audio masters and cover art are stored in an S3-compatible bucket in the same Neon project, not in git and not on Render's disk.

- **Bucket layout:** `masters/<user id>/<id>.flac` (private) and `covers/<user id>/<id>.webp` (public).
- **Upload flow:** the browser asks `POST /api/uploads/init` for a short-lived presigned `PUT` URL (10 minutes), uploads the file straight to the bucket, then calls `POST /api/uploads/complete`. Postgres keeps the key, owner, size and type on the release row (`audioKey`, `audioFormat`, `audioSize`, `coverKey` in `releases.data`).
- **Audio:** WAV masters are converted to **FLAC** (lossless, about half the size) on `complete` using `wav2flac` (WASM, runs on Node ≥ 22.12 in `server/index.js`). The FLAC is written to `masters/…/<id>.flac`, the raw WAV is deleted, and the row gets the FLAC key, size and format. FLAC, MP3, M4A, AAC and OGG are stored as uploaded (no re-encode).
- **Covers:** converted in the browser to **WebP, max 3000 × 3000 px** (square center crop) before upload. A small 600 × 600 JPEG preview stays in `coverDataUrl` for fast rendering in the dashboard.
- **Access:** masters are private. `GET /api/releases/:id/audio` (owner session only) answers `302` to a presigned URL valid for 5 minutes (or streams the file from disk in dev). Covers are public via `GET /api/files/cover?key=covers/...` (redirects to `NEON_STORAGE_PUBLIC_URL` if set, else a presigned GET, else disk).
- **Local dev:** without `NEON_STORAGE_*`, `server/storage.js` uses `server/.data/storage/` and short-lived one-time upload tokens (`PUT /api/uploads/put?token=`), so uploads work with no cloud account.

### Archive path (old or taken-down releases)

One archive function (`server/archive.js` → `archiveReleases`) re-checks stored masters and compresses anything still stored uncompressed (`.wav`), writes the FLAC, deletes the WAV and updates the row. It is safe to run again.

```bash
# By default: releases that are not live, or live for more than 30 days.
npm run archive                       # uses DATABASE_URL (and NEON_STORAGE_* if set)
npm run archive -- --all              # every release, any age
```

From the API, a signed-in user can run the same pass on their own old/taken-down releases:

```http
POST /api/archive
→ { "ok": true, "checked": 2, "converted": 1, "savedBytes": 154260, "files": [...] }
```

Run it after a bulk import, after taking releases down, or on a schedule (Render cron job or a local command) to keep old WAV masters from using extra space.

## Run locally

Needs Node 22 or newer (`wav2flac` needs 22.12+) and a PostgreSQL database (Neon works; any Postgres 14+ works).

```bash
cp .env.example .env     # then put your DATABASE_URL in .env
npm ci                   # or npm install
npm run dev              # node --env-file=.env server/index.js
```

`npm run build` is a no-op and exits 0 (the static site needs no build step). `npm start` runs `node server/index.js` on port `3000` by default (`PORT` changes it).

Open <http://localhost:3000/>. Clean URLs work without a build step: `/plans/`, `/dashboard/`, `/dashboard/new/` and `/listen/?r=<release-slug>`. `/plans` redirects to `/plans/`.


## API

JSON over the same origin (local dev) or the Render URL (Pages). The session cookie `sb_session` is `HttpOnly`, `SameSite=Lax` for same-origin calls and `SameSite=None; Secure` for allowed cross-origin calls (`CORS_ORIGINS`), valid for 30 days; the database stores only its SHA-256 hash. Mutations need a session and return `401` otherwise. Errors are `{ "error": "message" }`; plan-rule failures are `422` with `errors: [{ code, message }]`. Full docs page: `/docs/api/`.

| Method + path | What it does |
| --- | --- |
| `GET /api/health` | `{ ok, db }`; `503` when the database is down. |
| `GET /api/bootstrap` | Session user (or `null`), that user's releases and payouts. Anonymous visitors get `null` / empty lists. |
| `POST /api/auth/signup` | `{ name, email, password, plan, country }` → creates the user, hashes the password with `scrypt`, starts a session. `409` on duplicate email. |
| `POST /api/auth/login` | `{ email, password }` → starts a session. |
| `POST /api/auth/logout` | Deletes the session row and clears the cookie. |
| `PATCH /api/profile` | Updates name, legal name, email, country, payout method, payout email, `payoutDetails` (bank details), bio. |
| `POST /api/releases` | Creates or updates the user's **draft**, or submits it (`status: "in_review"`). Only drafts can be edited (`409` otherwise). On submit the server checks required fields and the plan rules (below), generates UPC/ISRC when empty, and sets `submittedAt`. Assigned ids, slugs, owner and timestamps are set by the server. |
| `DELETE /api/releases/:id` | Deletes the user's own draft (`409` for submitted releases, `404` for other users' releases). |
| `POST /api/releases/:id/action` | `{ action: "approve" \| "takedown" \| "relist" }` for the user's own release. |
| `POST /api/releases` (email) | A submitted release sends a plain-text “submitted for review” email to the account owner. |
| `POST /api/ingest/releases` | Server-to-server label ops ingest for Cyntron Records. Header `X-API-Key: <INGEST_API_KEY>` (no cookie, no CORS). `503` when `INGEST_API_KEY` is empty, `401` for a missing or wrong key. Body: `{ externalId, title, artist, label, genre, releaseDate, tracks: [{ title }], coverUrl, audioUrl, notes }`; `title` and `artist` are required. Creates a **draft** in the Softmap account (`softmapyt@gmail.com`, Label+) with `externalId`, `audioUrl` and distributor `Cyntron Label Ops`. Tries to copy a public `coverUrl`; on failure the cover stays empty and the reason is in `warnings`. Returns `201 { id, status: "draft", warnings }`. The same `externalId` updates the draft and returns `200` with the same `id`; non-draft releases are not changed. Never submits or sets live. |
| `GET /api/payouts/summary` | Signed-in user: available balance, pending balance, lifetime earnings, paid to date, minimum, payout method/details and payout history. Balances come from `release_earnings` rows. |
| `POST /api/payouts` | `{ amount, method }`. The server recomputes the available balance from monthly earnings, checks the $10 minimum and the balance, requires bank details for non-PayPal methods, and stores a `pending` payout. |
| `GET /api/public/release?slug=` | Public smart link data (no emails, splits or private fields). Drafts return `{ "release": null }`. Includes `coverKey` when a cover is stored and `presaveCount`. |
| `POST /api/public/presave` | `{ slug, email }`. Saves one pre-save per email and release while the release date is in the future; returns `{ ok, added, count }`. |
| `GET /api/releases/:id/presaves` | Owner only: `{ count }` of pre-saves for the release. |
| `POST /api/uploads/init` | `{ kind: "audio" \| "cover", filename, contentType, size }` → `{ key, mode, uploadUrl, method, headers, expiresIn }`. Presigned PUT to Neon storage, or a one-time disk URL in dev. |
| `PUT /api/uploads/put?token=` | Dev disk fallback only: raw body upload for the one-time token. |
| `POST /api/uploads/complete` | `{ key, kind, filename }` → converts WAV → FLAC (drops the WAV) and returns `{ file: { key, format, size, originalSize, converted, name } }`. |
| `GET /api/files/cover?key=covers/...` | Public cover: `302` to the public URL / presigned GET, or disk stream in dev. |
| `GET /api/releases/:id/audio` | Owner only: `302` to a 5-minute presigned master URL (or disk stream in dev). |
| `POST /api/archive` | Archive pass for the signed-in user's old/taken-down releases (`{ checked, converted, savedBytes, files }`). |
| `GET /api/admin/releases` | Staff only (`403` for everyone else): every release from every account, newest first, with account name and email, artist, title, format, track count, label, release date, plan and distribution status. |
| `GET /api/admin/releases/:id` | Staff only: full release, account info, admin status, internal notes, per-store delivery status and history. |
| `POST /api/admin/releases/:id/status` | Staff only: `{ status }` in `draft`, `submitted`, `in_review`, `approved`, `delivered`, `live`, `rejected`, `takedown`. Logs who changed it and when. Sends an email when the new status is `approved`, `live` or `rejected`. |
| `POST /api/admin/releases/:id/store` | Staff only: `{ store, status }` with `pending`, `delivered` or `failed`. Logs the change. |
| `POST /api/admin/releases/:id/notes` | Staff only: `{ notes }` internal notes (up to 10,000 characters). Logs the change. |
| `GET /api/admin/payouts` | Staff only: every payout request with account, amount, method, payout details, date and status, plus payout history. |
| `POST /api/admin/payouts/:id/status` | Staff only: `{ status: "paid" \| "rejected" }` for a pending payout. Logs to admin history and sends a payment email when paid. |
| `GET /api/admin/earnings` | Staff only: releases with IDs and all monthly `release_earnings` rows. |
| `POST /api/admin/earnings` | Staff only: `{ releaseId, month, amount }`. Saves or replaces one monthly artist earning figure and logs it in release history. |
| `POST /api/admin/earnings/import` | Staff only: `{ csv }` with rows `release_id,month,amount`. Returns `{ imported, skipped, errors }`. |
| `GET /api/admin/accounts` | Staff only: every account with plan, artist count, release count, joined date, staff flag, plan expiry and active reward. |
| `POST /api/admin/accounts/:id/staff` | Staff only: `{ isStaff }` to turn staff access on or off. Staff cannot remove their own access (`409`). |
| `POST /api/admin/accounts/:id/reward` | Staff only: grant a reward and email the artist. `{ type: "free_upgrade", plan, months, note }` sets a paid plan for 1–24 months and stores the earlier plan; `{ type: "bonus_month", note }` adds one month to the current paid plan; `{ type: "discount", code, plan, note }` stores a discount code text. On expiry the account drops back to the earlier plan (Free if none). |
| `POST /api/admin/accounts/:id/upgrade-offer` | Staff only: send the upgrade nudge email by hand to one account, with the next plan up and a button to `/dashboard/profile/`. |
| `GET /api/admin/email` | Staff only: mail status (active sender label and `MAIL_FROM`; no key values), accounts, plans, built-in templates and the last 100 `email_log` rows, newest first. |
| `POST /api/admin/email/preview` | Staff only: `{ mode: "custom", subject, preheader, body, buttonText, buttonUrl }` or `{ mode: "template", template }` renders the exact email with the shared layout. Custom bodies are plain text; line breaks only, never HTML. |
| `POST /api/admin/email/send` | Staff only: send a custom email or template to `{ recipientMode: "one", accountId }`, `{ recipientMode: "all" }`, `{ recipientMode: "plan", plan }` or `{ recipientMode: "emails", emails }` where `emails` is a string or array of plain addresses separated by commas, spaces or new lines. Email mode accepts any valid address, with or without an account, drops empty entries, invalid entries and duplicates, and uses the same limits (max 500 recipients per send). Refuses empty recipients and button links that do not start with `http://` or `https://`. Optional `replyTo`, tokens per recipient, unsubscribe footer, suppressed addresses skipped. Up to 10 recipients send inline; larger sends go through the queue in small batches. Logs one row per send. |
| `POST /api/admin/email/test` | Staff only: send a custom email or template only to the signed-in staff account's email. Logs a row with mode `test`. |
| `POST /api/admin/email/schedules` | Staff only: `{ action: "draft" \| "schedule", subject, preheader, body, buttonText, buttonUrl, replyTo, recipientMode, accountId/plan/emails, scheduledAt?, id? }`. Saves or updates a draft, or schedules it (`scheduledAt` is an ISO UTC time from the local-time picker). |
| `POST /api/admin/email/schedules/:id/cancel` | Staff only: cancels a draft or scheduled email (`409` when already sent or canceled). |
| `POST /api/admin/email/schedules/:id/send` | Staff only: sends a draft or scheduled email now. Receives the row once; suppressed addresses skipped. |
| `POST /api/admin/email/template/get` | Staff only: `{ key }` returns default fields, the staff override when set, and a sample preview. |
| `POST /api/admin/email/template/save` | Staff only: `{ key, subject, preheader, body, buttonText, buttonLink }` saves the override in `email_templates`. Tokens are allowed. Empty fields fall back to defaults; all empty resets. |
| `POST /api/admin/email/template/reset` | Staff only: `{ key }` deletes the override so the code default is used again. |
| `POST /api/admin/email/template/preview` | Staff only: `{ key, fields }` renders a template with sample values and unsaved editor fields. |
| `GET /api/admin/email/log/:id` | Staff only: one send with per-recipient delivery events (delivered, bounced, opened, clicked) and message IDs. |
| `POST /api/admin/email/alerts/save` | Staff only: `{ alerts: { release_submitted, plan_request, payout_request, promo_request, signup } }` turns each staff alert type on or off in `app_settings`. |
| `POST /api/admin/email/alerts/test` | Staff only: posts one test staff alert to `DISCORD_WEBHOOK_URL`. Reports when the webhook is not set. No email is sent. |
| `POST /api/admin/email/tick` | Staff only: runs the email tick by hand (queue batch, due schedules, optional `daily: true` for sequence, expiry and win-back checks). |
| `POST /api/webhooks/brevo` | Brevo transactional webhook. Needs `BREVO_WEBHOOK_SECRET` as `?token=` or `X-Brevo-Secret` (`401` when wrong, `503` when not configured). Accepts `delivered`, `hard_bounce`, `soft_bounce`, `blocked`, `opened`, `click`, `spam`, `unsubscribed` (single event or array). Stores events in `email_events` per message id and address; hard bounce, spam and unsubscribe add the address to `email_suppression`. |
| `POST /api/public/unsubscribe` | `{ token }` from an unsubscribe link. Adds the address to `email_suppression` with reason `unsubscribe`, stops the rest of the signup sequence, returns `{ ok, email }`. |
| `GET /api/admin/settings` | Staff only: `{ discordWebhook, messageMode, customMessage, configured, siteUrl }`. |
| `POST /api/admin/settings` | Staff only: `{ discordWebhook, messageMode, customMessage }`. `messageMode` is `default` (built-in alerts) or `custom` (posts `customMessage` instead). Saves or clears the Discord webhook URL. |
| `POST /api/admin/discord/test` | Staff only: sends a test message to the saved (or supplied) webhook, using the saved or supplied `messageMode` and `customMessage`. `502` if Discord rejects it. |
| `POST /api/releases/:id/promo` | Owner only: `{ type, note, budget }` with type `playlist pitch`, `sped-up edit`, `cover artwork` or `other`. Emails staff and sends a Discord alert. |
| `GET /api/admin/promo` | Staff only: all promo requests with account, release, type, note, budget and status. |
| `POST /api/admin/promo/:id` | Staff only: `{ status, staffNote }` with status `new`, `in_progress`, `done` or `rejected`. |

Static files are served from the repo root. `/server/`, `/node_modules/`, dotfiles, `package*.json`, `render.yaml` and `README.md` are blocked; unknown paths return `404.html` with status `404`.

## What the server enforces (from `plans[]` in `assets/js/config.js`)

The wizard and the release page check these first for quick feedback, but the **server checks them again** before a release can be submitted:

- **Tracks per release:** Free 3, Basic 10, Artist and higher unlimited. Message: "The Free plan allows up to 3 tracks per release. This release has M. Remove K track(s) or upgrade your plan."
- **Releases per 5 days:** Free 1, Basic 5, Artist and higher unlimited. Submitted releases (in review, live, taken down) count in a rolling 5-day window; the message names the next date you can submit.
- **Fixed label name:** Free and Basic always use `Sailboat` in the label line; free text label lines are rejected. On Artist and higher the label line follows the artist name.
- **Royalty splits:** only Artist and higher. Free and Basic releases with collaborators above 0% are rejected.
- **Release date:** today or later.
- **Payouts:** minimum $10, never more than the available balance, computed on the server from monthly `release_earnings` rows and the user's payouts. A non-PayPal payout needs bank details in the profile.

## Plans

| Plan | Price | Artist keeps | Tracks per release | Releases | Label name | Extra features |
| --- | --- | --- | --- | --- | --- | --- |
| Free | $0 / month | 50% | 3 | 2 every 7 days | Fixed to "sailboat" | Up to 10 artists on one account, smart link per release |
| Basic | $1 / month | 70% | 10 | 5 every 7 days | Fixed to "sailboat" | Up to 25 artists on one account, smart link per release |
| Artist | $5 / month | 80% | Unlimited | Unlimited | Custom | Unlimited artists, royalty splits, API access, smart link per release |
| Label | $10 / month | 90% | Unlimited | Unlimited | Custom | Unlimited artists, API access, priority review, 3 team seats, splits, smart links |
| Label+ | $20 / month | 100% | Unlimited | Unlimited | Custom | Everything in Label, plus API access, faster payouts, playlist pitching help, dedicated support line |

Change prices, limits or copy in `assets/js/config.js` (browser and server share the same file). `planMatrix[]` is the comparison table on `/plans/`. `teamSeats` and `fasterPayoutsNote` ("Payouts within 7 days") are placeholder business values that the site owner can change there. Sample royalty reports are not recalculated by plan.

## Pages

| Path | Page |
| --- | --- |
| `/` | Landing page: what Sailboat does, how it works, stores, plan preview, FAQ, sign-up call to action |
| `/plans/` | Plans and pricing with full feature comparison |
| `/signup/`, `/login/` | Sign-up and login (8+ character password; paid plans create a request for staff) |
| `/dashboard/` | Overview: stats, monthly royalties chart, recent releases, plan and payout summary |
| `/dashboard/releases/` | Releases list with filters (draft, in review, live, taken down) and search |
| `/dashboard/release/?id=...` | Release detail: metadata, stores, splits, lyrics, activity, smart link, review note, status actions |
| `/dashboard/new/` | New release flow (six steps). Also edits drafts with `?id=...`. Checks cover art and audio in the browser before upload; hard fails block submit, soft warnings only warn. |
| `/dashboard/royalties/` | Royalties by release and by month from staff-entered earnings |
| `/dashboard/payouts/` | Available balance, pending balance, payout method (PayPal email or bank details), $10 minimum, payout request form, history with pending/paid/rejected status |
| `/dashboard/profile/` | Artist profile, payout details, plan and pending plan requests, log out |
| `/dashboard/links/` | Smart link generator: copy or open the pre-save/listen page for each release |
| `/listen/?r=<slug>` | Public smart link page: countdown and pre-save form with email before release day; normal listen links after; loads from `/api/public/release` |
| `/tools/split-calculator/` | Royalty split calculator with "use these splits in a new release" |
| `/promo/` | Promo kit: 6-week pitch plan, checklist, curator tips, copyable pitch email template |
| `/docs/api/` | API documentation: base URL, auth, endpoints, plan limits and curl examples |
| `/admin/` | Staff only: every release from every account, with status counts, search, filters and sort |
| `/admin/release/?id=...` | Staff only: release detail with tracks, artwork, UPC/ISRC, YouTube credit, per-store delivery, internal notes and history |
| `/admin/payouts/` | Staff only: every payout request with account, amount, method, date and status; buttons to mark paid or rejected, plus payout history |
| `/admin/earnings/` | Staff only: enter or CSV-import a monthly earnings figure per release |
| `/admin/promo/` | Staff only: promo requests from artists with status and staff note |
| `/admin/email/` | Staff only: mail status box, Replies note, custom email composer (accounts, a plan or any email address) with tokens, Reply-To, live desktop/phone preview, Save draft, Schedule (local time, stored UTC), built-in template previews, editing and test sends, Scheduled and drafts list (edit, cancel, Send now), Staff alerts on/off and test, and the email send log (newest first) with delivery stats and per-send details |
| `/unsubscribe?t=<token>` | Public page linked from custom, sequence and marketing mail. Adds the address to the do-not-mail list and shows a short confirmation |
| `/admin/accounts/` | Staff only: every account with plan, artist count, release count, joined date and staff toggle |
| `/admin/plans/` | Staff only: plan requests queue; approve sets the plan, reject closes the request |
| `/terms/`, `/privacy/` | Simple legal pages |
| `/404.html` | Not found page (also used by the server for unknown paths) |

## Earnings, review and delivery

- Royalties come only from monthly `release_earnings` rows that staff enter or CSV-import on `/admin/earnings/`. A release with no rows shows $0.00 and no invented stream numbers.
- Pending balance = earnings for the newest reported month. Available = lifetime earnings − pending balance − payouts that are pending, paid or processing, never below 0. Rejected payouts are not counted.
- Cover art you upload is converted to WebP (max 3000 × 3000) in the browser and uploaded to storage (`covers/...`); a 600 × 600 JPEG preview is kept in the release row for fast dashboard rendering. Audio masters are uploaded to storage (`masters/...`); WAV is converted to FLAC on save and the raw WAV is dropped. In local dev without `NEON_STORAGE_*`, files go to `server/.data/storage` (ignored by git).
- Release lifecycle: **draft → in review → approved → live**, with **changes requested** (the artist sees the staff note, edits and resubmits) and **taken down** (artist can relist; relist goes back to in review for staff). Staff set statuses on `/admin/release/`; each change is saved in history and emails/notifies the artist. Artists cannot approve their own releases.
- Store delivery is manual: staff deliver in the store dashboard and set per-store status on `/admin/release/`. The site does not claim automatic delivery.
- The public smart link page reads releases by slug from the database. Drafts, releases in review and releases with changes requested are hidden. Releases in review with a future date show a pre-save page with an email form and countdown. Taken-down releases show a "no longer available" message.
- Email notices are sent for release submitted, approved, live, changes requested, takedown and relist, for plan requests and plan activation, for signup (welcome email), for a paid payout, for plan limit nudges and for staff account rewards. Order: Resend HTTPS API when `RESEND_API_KEY` is set, else Brevo SMTP (STARTTLS on 587), else the server logs `[mail] skipped` and continues normally.
- Staff manage email on `/admin/email/`: the status box shows the active sender (Brevo SMTP, Resend or Not configured) and `MAIL_FROM` (never keys). The composer sends a custom plain-text email to one account, all accounts, all accounts on a plan or any email address (with or without a Sailboat account). In **Email addresses** mode staff type or paste addresses separated by commas, spaces or new lines; the page shows the clean list and count, drops empty entries and duplicates, marks bad entries, and refuses to send when no valid address remains. The send limit is 500 recipients per send. Custom mail has a live desktop/phone preview and a confirm step that names the exact recipient count. **Send test to me** sends only to the signed-in staff account. The Built-in templates list previews every automatic email with sample data and sends a test copy; automatic templates still use account emails. Every send and test writes one `email_log` row (time, staff user, subject, recipient count, mode custom/template, recipients list); log rows work for addresses with no account. Automatic sends, **Grant reward** and **Send upgrade offer** stay as they are; the last two remain on `/admin/accounts/`.
- **Drafts and scheduled sends:** **Save draft** and **Schedule** sit next to Send in the composer. The date and time picker shows the staff member's local time and the server stores UTC. The **Scheduled and drafts** list has Edit, Cancel and **Send now**. A small tick runs every minute with the server and on boot: it claims each due row once (status changes before sending, so the same schedule never sends twice), resolves recipients at send time, skips addresses that are now on the do-not-mail list, renders tokens per recipient, sends through the queue and writes an `email_log` row (mode `custom`).
- **Signup follow-up sequence:** a new artist on the Free plan gets three automatic mails: day 1 (upload a first release), day 3 (dashboard and smart links) and day 7 (plan nudge). Sent steps are stored in `email_sequence (user_id, step, sent_at)`. The daily tick sends due steps. The rest stops when the artist upgrades to any paid plan or unsubscribes; suppressed addresses and staff accounts are never sent to. The three mails are editable like every other template, and they include an unsubscribe link.
- **Editable automatic templates:** every built-in template has an **Edit** button. Staff can change subject, preheader, body, button text and button link with the same live preview (desktop/phone) and **Reset to default**. Overrides live in `email_templates`; an empty or missing row uses the built-in default from code. Automatic sends read the override, including the sequence, presale, warning and win-back mails. Only staff routes can save or reset. The Built-in templates list also covers release submitted, the three sequence mails, Presave out now, Plan ends soon and Win-back.
- **Reply handling:** every outgoing mail gets a `Reply-To` header: `REPLY_TO` when set on the server, else `hello@sailboat.us.ci`. The custom composer has an optional Reply-To field that defaults to that value. **Replies note on `/admin/email/` (also here):** forward `hello@` and `softmap@` on the domain to the owner's Gmail with ImprovMX — add two MX records, `mx1.improvmx.com` priority `10` and `mx2.improvmx.com` priority `20` — then in Gmail add the Brevo account as a "Send mail as" address and send with the Brevo SMTP key so replies leave from the same address. Sailboat does not add MX records itself.
- **Delivery stats and do-not-mail list:** `POST /api/webhooks/brevo` (secret `BREVO_WEBHOOK_SECRET` in `?token=` or the `X-Brevo-Secret` header; `503` when unset, `401` when wrong) accepts Brevo transactional events `delivered`, `hard_bounce`, `soft_bounce`, `blocked`, `opened`, `click`, `spam`, `unsubscribed`. Events are stored in `email_events` per message id and address, linked to the log row through `email_messages` (every outgoing mail carries its own Message-ID). Log rows show counted Delivered, Bounced, Opened and Clicked, and **Details** shows events per address. `email_suppression (email, reason, created_at)` holds hard bounces, spam complaints and unsubscribes. Every send path — custom, template, sequence, warning, presale and all automatic mail — skips suppressed addresses; the custom confirm names how many will be skipped. Every custom mail, sequence mail, presale out-now and win-back mail gets a footer line and a link to `/unsubscribe?t=token` with a signed token per address; that page adds the address to suppression and shows a short confirmation. Account and money mails (welcome, plan request/approved, payout paid, release status, reward, plan expiry warning) keep their reason line and have no unsubscribe link.
- **Presave "out now" mail:** when staff move a release from `approved` or `in_review` to `live` on `/admin/release/`, the server sends one "out now" mail to every pre-save email for that release: release title, artist, cover image, and a button to the release smart link (`/listen/?r=<slug>`). `presaves.sent_at` is set so it never sends twice. Suppressed addresses are skipped. Releases that were already live before this change are not mailed.
- **Staff alerts:** Discord only, through `DISCORD_WEBHOOK_URL`. When the webhook is set, each event posts one short Discord message with the event name, who or what, and a link to the admin page: new release submitted for review (`/admin/release/?id=...`), new plan request (`/admin/plans/`), new payout request (`/admin/payouts/`), new promo request (`/admin/promo/`), new account signup (`/admin/accounts/`). Bursts within 2 minutes group into one message. No alert email is sent. When `DISCORD_WEBHOOK_URL` is empty, staff alerts are off, and the **Staff alerts** section on `/admin/email/` says so. The section turns each type on or off (stored in `app_settings`) and has a **Send test alert** button that posts to Discord or says the webhook is not set. New alerts write no email log row; existing `alert` log rows stay readable.
- **Name tokens:** `{{name}}`, `{{first_name}}`, `{{email}}`, `{{label}}`, `{{plan}}`, `{{release_title}}` and `{{dashboard_url}}` work in subject, preheader and body for custom mail, templates and sequence mail. Each recipient gets their own values; values are escaped by the shared layout. Unknown tokens stay exactly as typed, and the preview shows sample values. A token help line sits under the message box in the composer and the template editor.
- **Expiry warnings and win-back:** the daily check sends one "Your plan ends soon" mail 3 days before `plan_expires_at` (paid plan or reward) with a button to `/plans/`. It skips renewed plans (the date moved) and never sends twice for the same end date: `email_once (user_id, kind, date)`. Win-back sends one mail 30 days after a Free artist's last release or signup when there is no paid plan, at most once every 90 days per user, skipping suppressed and staff accounts. Both are editable templates; win-back includes an unsubscribe link.
- **Queue and limits:** custom sends up to 10 recipients inline; larger sends (up to 500 per request) are queued in `email_queue` and the tick sends small batches (10 per tick) until the daily cap (`EMAIL_DAILY_CAP`, default 280) is reached. The log shows queued, sent, failed and skipped counts. Log modes: `custom`, `template`, `test`, `sequence`, `presale`, `warning`, `winback`, `alert` (the `alert` mode stays for older rows; new staff alerts post to Discord only and write no log row).
- New account emails use the shared branded layout in `server/email.js` (white, ink black, red accent, `sailboat` logo text, plain-text fallback, one main button, footer with `hello@sailboat.us.ci` and a reason line). Every link uses `SITE_URL`.
- Plan limit nudge: when a Free or Basic artist hits the track or release limit on submit, the server sends one nudge email that names the limit, shows the next plan up with its price and what it adds, and links to `/dashboard/profile/`. It sends at most one nudge per account in 7 days. A manual **Send upgrade offer** button on `/admin/accounts/` sends the same email to one artist by hand.
- Account rewards on `/admin/accounts/`: **Grant reward** can give a free plan upgrade for 1 month, 3 months, 6 months or 1 year, a bonus month on the current paid plan, or a discount code text for the next plan. The account row shows the reward and its end date. The artist gets an email with a dashboard button. When the gift ends, the account drops back to the plan it had before the gift (Free if none).
- Discord alerts are sent from the staff webhook set at `/admin/`. Alerts cover release submitted/approved/live/changes requested, plan requests, payout requests, new account signup and new promo requests. In the default state each alert posts its built-in message. In the custom message state every alert posts the staff custom message instead (up to 1000 characters). With no webhook, the server logs `[discord] skipped` and requests continue normally.
- Promo requests are saved from the release page (Request promo) and managed on `/admin/promo/`. New requests email every staff account and send a Discord alert.

## What the site owner needs to do next

1. **Create the Neon project and the Render service** (steps above) with `DATABASE_URL`.
2. **Check the plan values** in `assets/js/config.js`. Artists request a plan change under Profile → Plan & billing (optional payment link in `payments.links`); staff confirm payment and approve the request on `/admin/plans/`.
3. **Store delivery** is manual for now. To automate it later, connect a distributor API (for example SpaceMedia) and replace the manual per-store step.
4. **Add Neon Object Storage credentials** to Render: create/enable an object storage bucket in the Neon project, then in Render → `sailboat-distro-backend-api` → Environment add `NEON_STORAGE_ENDPOINT`, `NEON_STORAGE_BUCKET`, `NEON_STORAGE_KEY`, `NEON_STORAGE_SECRET` (optionally `NEON_STORAGE_REGION`, `NEON_STORAGE_PUBLIC_URL`) and add a bucket CORS rule for `https://sailboat-distro.github.io` (`PUT`, `GET`, `HEAD`). Until then Render uses its temporary disk, which is lost on redeploy.
5. **Connect payments and payouts** (checkout, provider, tax details) and store tax/payout details securely. Until real sales reports arrive, enter monthly artist earnings by hand or CSV on `/admin/earnings/`; balances and payout checks use those figures.
6. **Add `https://sailboat.us.ci` to `CORS_ORIGINS`** (and `SITE_URL=https://sailboat.us.ci`) on Render, and add a Neon storage bucket CORS rule for `https://sailboat.us.ci` so browser uploads work on the custom domain.
7. **Set the Discord webhook** at `/admin/` so staff alerts send, then press **Send test message**.
8. **Set email on Render**: add the Brevo SMTP variables `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, `SMTP_USER` (Brevo account login email), `SMTP_PASS` (Brevo SMTP key) and `MAIL_FROM=hello@sailboat.us.ci` so notices, welcome emails, plan nudges and reward emails send. Brevo domain authentication is already handled in SpaceMedia; no new DNS is needed for now. The sender address must be an allowed sender in Brevo. `RESEND_API_KEY` is optional and is used first when set. With no transport, email is skipped and logged.
9. **Set up replies, stats and alerts on Render:** add `REPLY_TO`, `BREVO_WEBHOOK_SECRET` (same value in the Brevo transactional webhook URL, for example `https://sailboat-distro-backend-api.onrender.com/api/webhooks/brevo?token=<secret>`) and `DISCORD_WEBHOOK_URL` (posting staff alerts to Discord; leave it empty to turn staff alerts off). To read replies, add the ImprovMX MX records `mx1.improvmx.com` priority `10` and `mx2.improvmx.com` priority `20` on the domain, forward `hello@` and `softmap@` to the owner Gmail, then send from Gmail with the Brevo SMTP key. The server does not add MX records by itself.
10. **Add rate limiting and password reset / email verification** before public launch; the site has neither yet.
11. **Update the legal pages** with the real company details and a lawyer's review before going live.
12. **Check contact details**: the support email is `hello@sailboat.us.ci` in `config.js` and `MAIL_FROM`.
13. **Make staff accounts**: staff access is the `is_staff` flag on a user. After the first staff deploy, open the Neon SQL editor and run `UPDATE users SET is_staff = true WHERE email = 'you@example.com';` for your own account. Sign in and open `/admin/`; from `/admin/accounts/` you can turn staff access on or off for other accounts. Staff never see the admin link and admin routes return `403` until the flag is set.

## What is still manual or not connected

- **Store delivery** is done by hand. No distributor API is connected.
- **Plan payments** are confirmed by staff; no card is charged on the site. Staff activate plans on `/admin/plans/`.
- **Monthly earnings** are entered by staff (form or CSV); they are not pulled from store reports. Stream counts are not shown.
- **Payouts** are requests that staff mark `paid` or `rejected` on `/admin/payouts/`; no payment provider sends money automatically.
- **Email and Discord** need the Brevo `SMTP_*` variables (or the optional `RESEND_API_KEY`) and a saved Discord webhook. Without them, messages are logged and skipped.
- **Uploads** need `NEON_STORAGE_*` on Render; without them files go to temporary disk and are lost on redeploy.
- **Plan features that exist only as data:** multiple artist profiles, team seats, playlist pitching help and the dedicated support line. The API uses the same session cookie as the site; `/docs/api/` documents every endpoint.
- **No password reset or email verification yet.** Passwords use `scrypt`; session tokens are stored hashed.
- Email sends have no retries; if mail fails, the request still succeeds (or the queued row is marked failed) and the server logs `[mail] failed`. The schedule, sequence, queue and daily checks run on a one-minute timer inside the server process: while a free Render service is asleep nothing runs, and due work sends on the first tick after it wakes. Brevo delivery events need the webhook URL and secret set. Real Brevo SMTP, the Brevo webhook and a live Postgres/Neon connection were not tested from the build environment.
- Staff access is `users.is_staff`. All copy, store names and plan text are written fresh for Sailboat.
