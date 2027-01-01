# Sailboat

Music distribution website for independent artists and labels. A standalone Sailboat product.

Sailboat is a small Node server (no framework: `http`, `pg`) that serves the static site and a JSON API at `/api/*`. Accounts, sessions, releases and payouts live in **PostgreSQL (Neon)** through `DATABASE_URL`. It is ready to run on **Render's free web service** with a `render.yaml` blueprint.

> **Demo build.** Releases, royalties, payouts and store delivery are simulated. No real payments move and nothing is sent to stores. Accounts, releases and uploaded files are saved in a shared demo database and storage bucket, so do not use a real password or personal data.

**Live site:** <https://sailboat.us.ci/> (GitHub Pages custom domain, repo `sailboat-distro/sailboat-distro.github.io`). The GitHub Pages URL <https://sailboat-distro.github.io/> also works. API on Render: <https://sailboat-distro-backend-api.onrender.com/api/health>.
The front end sets the API base in `assets/js/config.js`: every host (including `sailboat.us.ci` and `*.github.io`) calls `CFG.apiBackend` (`https://sailboat-distro-backend-api.onrender.com`). Change `apiBackend` in that one place to move the backend. Local dev (`localhost` / `127.0.0.1`) uses the same origin. Override with `window.SAILBOAT_API = "https://..."` before loading `config.js`.

## How it is put together

| Path | What it does |
| --- | --- |
| `server/index.js` | Node HTTP server: static files, redirects for clean URLs, API routes, cookie sessions, password hashing (`scrypt`), server-side plan rules and payout checks. Listens on `PORT` (default `3000`). |
| `server/db.js`-style boot in `server/index.js` | Connects to `DATABASE_URL` with `pg` (SSL on for remote hosts), runs `server/schema.sql` on every boot, then seeds the demo account if it is missing and `SEED_DEMO` is not `0`. |
| `server/schema.sql` | Tables: `users` (with `is_staff`, `payout_details`), `sessions`, `releases`, `payouts`, `payments`, `release_admin`, `release_store_delivery`, `admin_history` (with `payout_id`), `release_earnings`, `presaves`, `app_settings`, `promo_requests` (safe to run again). |
| `server/finance.js` | Payout requests and balances from monthly `release_earnings`, plus staff payout and earnings routes. |
| `server/presaves.js` | Smart link pre-saves: public email save and owner pre-save count. |
| `server/mail.js` | Small SMTP client (no dependencies) for release and payout emails. Skips and logs when SMTP env vars are missing. Never throws. |
| `server/discord.js` | Staff Discord webhook setting (`GET/POST /api/admin/settings`, `POST /api/admin/discord/test`) and alert sender. Skips and logs when no webhook is set. Never throws. |
| `server/promo.js` | Promo requests: artist create (`POST /api/releases/:id/promo`) and staff list/update (`GET /api/admin/promo`, `POST /api/admin/promo/:id`). |
| `assets/js/media-check.js` | Browser checks for cover art and WAV/FLAC/MP3 audio files in the release wizard. |
| `assets/css/features.css` | Styles for pre-save countdown, media checks, payout and finance admin, and promo requests. |
| `server/demo-data.js` | Demo artist *Mara Vell*, six sample releases and three payouts. Server only. |
| `server/storage.js` | One storage module for masters and covers: Neon Object Storage (S3-compatible) when `NEON_STORAGE_*` is set, local disk (`server/.data/storage`) in dev. Presigned PUT/GET, put/get/delete/stat. |
| `server/archive.js` | Archive pass (`npm run archive`, `POST /api/archive`): finds masters still stored as WAV, converts them to FLAC, drops the WAV and updates the release row. |
| `assets/js/config.js` | Prices, plans, stores, genres, countries, payout methods, demo copy. Shared by browser (`window.SAILBOAT`) and server (`require`). |
| `assets/js/plan-rules.js` | Plan rules shared by browser and server (`SailboatRules` / `require`). |
| `assets/js/report.js` | Sample royalty report for the Royalties page (`SailboatReport`). Payout balances now come from `release_earnings` rows entered by staff. |
| `assets/js/store.js` | Browser API client: `SB.init()` loads the session, the user's releases and payouts from `/api/bootstrap` into a small page cache; writes are `async` calls to the API. |
| `assets/js/ui.js`, `assets/js/pages/*.js` | Shared header/footer/UI and one script per page. |

## Environment variables

| Name | Needed | Value |
| --- | --- | --- |
| `DATABASE_URL` | yes | Neon Postgres connection string. Use the **pooled** connection string (Neon dashboard → project → **Connect** → *Pooled connection*). |
| `SEED_DEMO` | no | `1` (default) seeds the demo artist on boot; `0` starts with an empty database. |
| `PORT` | no | Set by Render automatically. Local default `3000`. |
| `DB_POOL_MAX` | no | Max Postgres pool connections. Default `5`. Use `1` only with single-connection test databases. |
| `CORS_ORIGINS` | no | Comma-separated origins allowed to call the API with cookies. Default `https://sailboat.us.ci,https://www.sailboat.us.ci,https://sailboat-distro.github.io,https://www.sailboat-distro.github.io`. Cross-origin sessions use `SameSite=None; Secure`. |
| `SITE_URL` | no | Public site URL used in alerts and links. Default `https://sailboat.us.ci`. |
| `NEON_STORAGE_ENDPOINT` | for storage | Neon Object Storage S3 endpoint URL (same Neon project). |
| `NEON_STORAGE_BUCKET` | for storage | Bucket name. |
| `NEON_STORAGE_KEY` | for storage | Access key id. |
| `NEON_STORAGE_SECRET` | for storage | Secret access key. |
| `NEON_STORAGE_REGION` | no | S3 region, default `us-east-1`. |
| `NEON_STORAGE_PUBLIC_URL` | no | Public base URL for the `covers/` prefix (CDN or public bucket). If unset, covers are served through `GET /api/files/cover?key=`. |
| `STORAGE_DIR` | no | Local disk fallback folder, default `server/.data/storage`. Used when `NEON_STORAGE_*` is empty. |
| `SMTP_HOST` | for email | SMTP server host. If `SMTP_HOST`, `SMTP_USER` or `SMTP_PASS` is missing, email is skipped and logged. |
| `SMTP_PORT` | no | SMTP port. Default `587` (STARTTLS). Port `465` uses TLS. |
| `SMTP_USER` | for email | SMTP login name. |
| `SMTP_PASS` | for email | SMTP password or API key. |
| `MAIL_FROM` | no | Sender address. Default `hello@sailboat-distro.github.io`. |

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

   Render needs these environment variables (**Environment** tab): `DATABASE_URL` (Neon pooled connection string), `SEED_DEMO=1`, `CORS_ORIGINS=https://sailboat.us.ci,https://www.sailboat.us.ci,https://sailboat-distro.github.io,https://www.sailboat-distro.github.io`, `SITE_URL=https://sailboat.us.ci`, and `NEON_STORAGE_ENDPOINT`, `NEON_STORAGE_BUCKET`, `NEON_STORAGE_KEY`, `NEON_STORAGE_SECRET` (plus `NEON_STORAGE_REGION` and `NEON_STORAGE_PUBLIC_URL` if you use them). For email notices add `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` and optionally `SMTP_PORT` (default `587`) and `MAIL_FROM` (default `hello@sailboat-distro.github.io`). Without them, mail is skipped and logged and requests still work.
4. When Render asks for the `DATABASE_URL` environment variable, paste the Neon pooled connection string. Keep `SEED_DEMO=1` to get the demo artist.
5. **Deploy**. When the deploy is live, open the service URL. `/api/health` should show `{"ok":true,"db":"up"}`.

Notes about the free tiers:

- Render free web services **spin down after about 15 minutes without traffic**. The first visit after that takes a cold start (roughly 30–60 seconds). The database is not lost.
- Neon free projects **suspend after a few minutes idle** and wake on the next query. The first request after a pause is a little slower.
- Render forwards HTTPS and sets `x-forwarded-proto`. The session cookie gets the `Secure` flag only over HTTPS, so local `http://localhost` still works.
- Redeploys and restarts are safe: the schema statements are repeatable and the demo seed only inserts rows that are missing.
- To reset demo data, drop the Neon branch or run `TRUNCATE users, releases, payouts, sessions CASCADE;` and restart the service.

## GitHub Pages + Render

- **Static site:** push to `sailboat-distro/sailboat-distro.github.io` (branch `main`). GitHub Pages serves the repo root at `https://sailboat.us.ci/` (and `https://sailboat-distro.github.io/`), so all paths and the 404 page marker are `/` (no `/sailboat/` prefix). `404.html` is picked up by Pages automatically; `.nojekyll` keeps files starting with `_` from being ignored. Add `https://sailboat.us.ci` to the Render `CORS_ORIGINS` variable.
- **API:** the Render web service `sailboat-distro-backend-api` runs `server/index.js` from the same repo. Set `DATABASE_URL` (Neon pooled), `SEED_DEMO=1`, `CORS_ORIGINS`, `SITE_URL`, and the `NEON_STORAGE_*` values in the Render dashboard → Environment, then deploy. Check `https://sailboat-distro-backend-api.onrender.com/api/health`.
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

Open <http://localhost:3000/>. Clean URLs work without a build step: `/plans/`, `/dashboard/`, `/dashboard/new/` and `/listen/?r=mara-vell-night-ferry`. `/plans` redirects to `/plans/`.

## Demo account

| Field | Value |
| --- | --- |
| Email | `demo@sailboat.fm` |
| Password | `demo1234` |

The login page has a **Log in as the demo artist** button. The demo artist is *Mara Vell*, on the **Artist** plan, with three live releases, one release in review, one draft, one taken-down release, sample royalties and payout history. You can also create a new account on the sign-up page and pick any of the five plans (`/signup/?plan=free`, `basic`, `artist`, `label`, `label_plus`).

The demo account is a normal row in `users`: other visitors to the same demo database can see it and change its data. With `SEED_DEMO=0` the demo button shows an error and only sign-up works.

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
| `GET /api/payouts/summary` | Signed-in user: available balance, pending balance, lifetime earnings, paid to date, minimum, payout method/details and payout history. Balances come from `release_earnings` rows. |
| `POST /api/payouts` | `{ amount, method }`. The server recomputes the available balance from monthly earnings, checks the $10 minimum and the balance, requires bank details for non-PayPal methods, and stores a `pending` payout. |
| `GET /api/public/release?slug=` | Public smart link data (no emails, splits or private fields). Drafts return `{ "release": null }`. Includes `coverKey` when a cover is stored and `presaveCount`. |
| `POST /api/public/presave` | `{ slug, email }`. Saves one pre-save per email and release while the release date is in the future; returns `{ ok, added, count }`. |
| `GET /api/releases/:id/presaves` | Owner only: `{ count }` of pre-saves for the release. |
| `POST /api/releases/:id/promo` | Owner only: `{ type, note, budget }` with type `playlist pitch`, `sped-up edit`, `cover artwork` or `other`. Emails staff and sends a Discord alert. |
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
| `GET /api/admin/accounts` | Staff only: every account with plan, artist count, release count, joined date and staff flag. |
| `POST /api/admin/accounts/:id/staff` | Staff only: `{ isStaff }` to turn staff access on or off. Staff cannot remove their own access (`409`). |
| `GET /api/admin/settings` | Staff only: `{ discordWebhook, configured, siteUrl }`. |
| `POST /api/admin/settings` | Staff only: `{ discordWebhook }` saves or clears the Discord webhook URL. |
| `POST /api/admin/discord/test` | Staff only: sends a test message to the saved (or supplied) webhook. `502` if Discord rejects it. |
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
| Free | $0 / month | 50% | 3 | 1 every 5 days | Fixed to "sailboat" | Up to 10 artists on one account, smart link per release |
| Basic | $1 / month | 70% | 10 | 5 every 5 days | Fixed to "sailboat" | Up to 25 artists on one account, smart link per release |
| Artist | $5 / month | 80% | Unlimited | Unlimited | Custom | Unlimited artists, royalty splits, API access, smart link per release |
| Label | $10 / month | 90% | Unlimited | Unlimited | Custom | Unlimited artists, API access, priority review, 3 team seats, splits, smart links |
| Label+ | $20 / month | 100% | Unlimited | Unlimited | Custom | Everything in Label, plus API access, faster payouts, playlist pitching help, dedicated support line |

Change prices, limits or copy in `assets/js/config.js` (browser and server share the same file). `planMatrix[]` is the comparison table on `/plans/`. `teamSeats` and `fasterPayoutsNote` ("Payouts within 7 days") are placeholder business values that the site owner can change there. Sample royalty reports are not recalculated by plan.

## Pages

| Path | Page |
| --- | --- |
| `/` | Landing page: what Sailboat does, how it works, stores, plan preview, FAQ, sign-up call to action |
| `/plans/` | Plans and pricing with full feature comparison |
| `/signup/`, `/login/` | Sign-up and login (server accounts, demo login shortcut) |
| `/dashboard/` | Overview: stats, monthly royalties chart, recent releases, plan and payout summary |
| `/dashboard/releases/` | Releases list with filters (draft, in review, live, taken down) and search |
| `/dashboard/release/?id=...` | Release detail: metadata, stores, splits, lyrics, activity, smart link, status actions |
| `/dashboard/new/` | New release flow (six steps). Also edits drafts with `?id=...`. Checks cover art and audio in the browser before upload; hard fails block submit, soft warnings only warn. |
| `/dashboard/royalties/` | Royalties by store, by release and by month, with a release filter |
| `/dashboard/payouts/` | Available balance, pending balance, payout method (PayPal email or bank details), $10 minimum, payout request form, history with pending/paid/rejected status |
| `/dashboard/profile/` | Artist profile, payout details, plan, log out |
| `/dashboard/links/` | Smart link generator: copy or open the pre-save/listen page for each release |
| `/listen/?r=<slug>` | Public smart link page: countdown and pre-save form with email before release day; normal listen links after; loads from `/api/public/release` |
| `/tools/split-calculator/` | Royalty split calculator with "use these splits in a new release" |
| `/promo/` | Promo kit: 6-week pitch plan, checklist, curator tips, copyable pitch email template |
| `/docs/api/` | API documentation: base URL, auth, endpoints, plan limits and curl examples |
| `/admin/` | Staff only: every release from every account, with status counts, search, filters and sort; also the Discord webhook setting and test button |
| `/admin/release/?id=...` | Staff only: release detail with tracks, artwork, UPC/ISRC, YouTube credit, per-store delivery, internal notes and history |
| `/admin/payouts/` | Staff only: every payout request with account, amount, method, date and status; buttons to mark paid or rejected, plus payout history |
| `/admin/earnings/` | Staff only: enter or CSV-import a monthly earnings figure per release |
| `/admin/promo/` | Staff only: promo requests from artists with status and staff note |
| `/admin/accounts/` | Staff only: every account with plan, artist count, release count, joined date and staff toggle |
| `/terms/`, `/privacy/` | Simple legal pages |
| `/404.html` | Not found page (also used by the server for unknown paths) |

## Demo data and sample royalties

- Sample royalties come from `assets/js/report.js`. They use the demo stream counts stored on the seeded releases, the store weights and rates from `config.js`, and monthly decay from each release month to December 2026 (the demo reporting month is fixed to `2026-12`).
- Releases you create show "awaiting report" after you approve them; they do not invent stream numbers.
- Pending balance = earnings for the newest reported month. Available = lifetime earnings − pending balance − payouts that are pending, paid or processing, never below 0. Rejected payouts are not counted.
- Demo earnings are seeded for the demo artist's releases from March to December 2026. Staff enter or CSV-import later monthly figures on `/admin/earnings/`.
- Cover art you upload is converted to WebP (max 3000 × 3000) in the browser and uploaded to storage (`covers/...`); a 600 × 600 JPEG preview is kept in the release row for fast dashboard rendering. Audio masters are uploaded to storage (`masters/...`); WAV is converted to FLAC on save and the raw WAV is dropped. In local dev without `NEON_STORAGE_*`, files go to `server/.data/storage` (ignored by git).
- The demo artist's seeded releases have no stored audio or cover files (they show generated art). New releases you create or edit store real files when you attach them.
- After you submit a release in the wizard it goes to **in review**. On the release page, **Simulate review → go live** marks it live. Live releases can be taken down and relisted; drafts can be edited or deleted.
- The public smart link page reads releases by slug from the database. Drafts are hidden. Releases in review with a future date show a pre-save page with an email form and countdown. Taken-down releases show a "no longer available" message.
- Email notices are sent for release submitted, approved, live or rejected, and for a paid payout. They are plain text and use the SMTP variables above. With no SMTP variables, the server logs `[mail] skipped` and continues normally.
- Discord alerts are sent from the staff webhook set at `/admin/`. Alerts cover release submitted/approved/live/rejected, payout requested, new account signup and new promo requests. With no webhook, the server logs `[discord] skipped` and requests continue normally.
- Promo requests are saved from the release page (Request promo) and managed on `/admin/promo/`. New requests email every staff account and send a Discord alert.

## What the site owner needs to do next

1. **Create the Neon project and the Render service** (steps above) with `DATABASE_URL`.
2. **Check the plan values** in `assets/js/config.js`. Users can change plans in the dashboard under Profile → Plan & billing (demo checkout or payment links set in `payments.links`).
3. **Connect real store delivery** and replace the "Simulate review → go live" shortcut with real status updates.
4. **Add Neon Object Storage credentials** to Render: create/enable an object storage bucket in the Neon project, then in Render → `sailboat-distro-backend-api` → Environment add `NEON_STORAGE_ENDPOINT`, `NEON_STORAGE_BUCKET`, `NEON_STORAGE_KEY`, `NEON_STORAGE_SECRET` (optionally `NEON_STORAGE_REGION`, `NEON_STORAGE_PUBLIC_URL`) and add a bucket CORS rule for `https://sailboat.us.ci` and `https://sailboat-distro.github.io` (`PUT`, `GET`, `HEAD`). Until then Render uses its temporary disk, which is lost on redeploy.
5. **Connect payments and payouts** (checkout, provider, tax details) and store tax/payout details securely. Until real sales reports arrive, enter monthly artist earnings by hand or CSV on `/admin/earnings/`; balances and payout checks use those figures.
6. **Add `https://sailboat.us.ci` to `CORS_ORIGINS`** (and `SITE_URL=https://sailboat.us.ci`) on Render, and add a Neon storage bucket CORS rule for `https://sailboat.us.ci` so browser uploads work on the custom domain.
7. **Set the Discord webhook** at `/admin/` so staff alerts send, then press **Send test message**.
8. **Set SMTP variables on Render** (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, optional `SMTP_PORT` and `MAIL_FROM`) so release and payout notices send. Without them, email is skipped and logged.
9. **Add rate limiting and password reset / email verification** before any public launch; the demo has neither.
10. **Update the legal pages** with the real company details and a lawyer's review before going live.
11. **Replace demo contact details**: the support email in `config.js` (`hello@sailboat-distro.github.io`), and the demo wording on the smart link page if a real smart-link domain is used.
12. **Make staff accounts**: staff access is the `is_staff` flag on a user. After the first staff deploy, open the Neon SQL editor and run `UPDATE users SET is_staff = true WHERE email = 'you@example.com';` for your own account. Sign in and open `/admin/`; from `/admin/accounts/` you can turn staff access on or off for other accounts. Staff never see the admin link and admin routes return `403` until the flag is set.

## Known demo limits

- The demo database is shared by all visitors. The demo account is not private. Staff access is controlled by the `is_staff` flag.
- Passwords are hashed with `scrypt` and session tokens are stored hashed, but there is no password reset, email verification or plan switching.
- Without `NEON_STORAGE_*` on Render, uploaded files live on the service's temporary disk and are lost on redeploy/restart; set the Neon storage variables for real storage.
- Covers uploaded before the storage change (data URLs in old rows) still render; the Play master link is the only audio player.
- Plan features that exist only as data: multiple artist profiles, team seats, playlist pitching help and the dedicated support line. API access is shown as a feature on Artist, Label and Label+; the API itself uses the same session cookie as the site, and `/docs/api/` documents every endpoint.
- Payout requests are stored as `pending` and staff mark them `paid` or `rejected` by hand on `/admin/payouts/`. No payment provider is connected; no money moves. Old seeded `processing` rows show as pending.
- Covered in demo only: SMTP mail sends plain text with no retries; if mail fails, the request still succeeds and the server logs `[mail] failed`. No email is sent when a payout is rejected, and staff toggles are not in history. Payout history entries live in `admin_history` with `payout_id`.
- Staff access is one boolean flag (`users.is_staff`). Release status, per-store delivery and internal notes are kept in the sailboat database and do not call any store or distributor API; staff update them by hand after delivering in the store dashboard. Release changes, earnings entries and payout paid/rejected actions have a history list; staff toggles do not. Monthly earnings are manual figures, not real sales reports.
- Releases deleted or changed in the database by hand, or a demo database reset, are not tracked.
- All copy, store names and plan text are written fresh for Sailboat. No real company branding, logos or text is used.
