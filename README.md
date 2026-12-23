# TECH24 Agency Finder

**TECH24 Agency Finder** is a private web portal for finding marketing agencies within a chosen radius anywhere in Malaysia. It:

- searches the **official Google Places API (New)**,
- visits each agency's website to find contact emails and LinkedIn, Facebook and Instagram links,
- checks each email domain for mail servers (MX),
- exports a clean, deduplicated lead list as **Excel (.xlsx)** or **CSV**.

It handles data only. There's no CRM and no email sending; you send the emails yourself from Gmail.

> by TECH24 · *Connecting to the world*

---

## What it does

| Page | Purpose |
| --- | --- |
| `/login` | Single-password sign-in (httpOnly signed cookie, 30 days, rate limited). |
| `/` Dashboard | Totals (agencies, with email, runs, requests this month vs cap), recent runs. |
| `/search/new` | Map centre (click or paste `3.1390, 101.6869`), radius 1–25 mi, keyword chips, options, and a **cost preview that blocks runs over the caps**. |
| `/search/[id]` | Live run: stepper (Grid → Searching → Cleaning → Scanning websites → Checking emails → Done), progress, counters, map and a results table that fills in as data arrives. |
| `/history` | All runs, with Excel and CSV re-download buttons. |
| `/settings` | Status of the Places key, database and session secret; current caps and usage; a **Test API key** button. |

**Results table:** sort, filter (has email, email type, min rating, distance, status) and search. You can select rows, click an email to copy it, and edit the status (New / Sent / Replied / Not interested), which is saved. Export everything, only the selected rows, or only rows with an email.

### Pipeline (server side)

1. **Grid.** The circle is covered with overlapping ~3 km sub-circles on a hex lattice. Only cells whose centre is inside the circle are kept.
2. **Text Search.** Each search is a `POST https://places.googleapis.com/v1/places:searchText` with a minimal field mask, `regionCode: "MY"`, a `locationBias.circle` for the cell, and `pageSize` 20. It follows `nextPageToken` up to the chosen page count (1–3) and retries 429/5xx errors with exponential backoff. **Every HTTP attempt is counted** against `MAX_REQUESTS_PER_RUN` and `MAX_REQUESTS_PER_MONTH`. When a cap is hit, searching stops cleanly and the run carries on with the results it already has.
3. **Clean.** Results are deduplicated by place id. `CLOSED_PERMANENTLY` places are dropped, a haversine distance check drops anything outside the radius, and place ids already seen in earlier runs are skipped (optional).
4. **Website scan.** For each site, the scanner reads the homepage plus likely contact pages: `/contact`, `/contact-us`, `/about`, `/about-us`, and same-site links that mention contact, about, hubungi, tentang or team.
   - Limits: at most 5 pages per site, an 8 s timeout per request, and 5 sites at a time. It follows redirects, sends a polite User-Agent, **respects robots.txt** and skips non-HTML pages.
   - Emails come from page text, `mailto:` links, HTML entities, `[at]`/`(dot)` obfuscation and Cloudflare-protected addresses.
   - A junk filter removes image names (`@2x.png`), example/test addresses, Sentry/Wix keys and vendor addresses.
   - Each email is classified as **same-domain**, **free-mail** or **other**.
5. **MX check.** `dns.promises.resolveMx` runs on each email domain. Domains with no mail server are flagged and shown struck through.

### Built for Vercel's time limits

A run is never processed in one request. `POST /api/runs` creates it, and the browser then calls `POST /api/runs/:id/step` in a loop. Each step does one small batch: 10 searches, 5 websites or 25 MX lookups, with a 40 s budget and `maxDuration = 60`. Each step takes a lock per run, so two tabs can't process the same batch. If you refresh the page, the run resumes where it stopped.

### Demo mode

If `GOOGLE_PLACES_API_KEY` is not set, a banner says so, and runs use ~25 made-up Kuala Lumpur agencies (on `.demo` domains). This lets you try the whole flow without spending anything.

---

## Tech stack

Next.js 16 (App Router, Route Handlers on Node.js, `proxy.ts` for auth) · TypeScript (strict) · Tailwind CSS v4 · shadcn-style components on Radix · Framer Motion · next-themes · lucide-react · Leaflet + OpenStreetMap · exceljs · zod · jose · Upstash Redis · Vitest.

```
app/
  (app)/            dashboard, search/new, search/[id], history, settings (+ template.tsx page transitions)
  login/            sign-in page
  api/              auth, status, runs (+ step / stop / export), leads/[placeId]/status, settings/test-key
components/         ui/* primitives, layout (header, footer, theme toggle, brand), map, results, runs, search, settings
lib/
  places/           geo (haversine, grid, estimate), google (Places client), demo data
  crawler/          extract (emails, junk filter, socials, classification), scan (fetch + robots), mx
  pipeline/         run state machine, clean / dedupe
  storage/          Store interface, Redis + in-memory implementations
  auth/             session (jose)
  export/           xlsx + csv
proxy.ts            protects every page and API route except /login
tests/              vitest: grid, haversine, dedupe, extraction, junk filter, crawler, caps
```

**Brand colours** are CSS variables at the top of `app/globals.css` (`--brand-primary`, `--brand-accent`, `--brand-accent-2`, `--brand-accent-strong`). Change them there and the whole app updates. **Logo:** drop a file at `public/tech24-logo.svg` and rebuild. Without it, a text wordmark is used.

---

## Local setup

```bash
npm install
cp .env.example .env.local    # then fill in at least PORTAL_PASSWORD and SESSION_SECRET
npm run dev                   # http://localhost:3000
```

Other scripts:

```bash
npm test          # vitest unit + integration tests
npm run lint
npm run build
```

Without a Places key you're in demo mode. Without Redis, data is kept in memory and is lost when the server restarts. Settings shows a warning when this is the case.

### Getting a Google Places API key

1. In the Google Cloud Console, create a project and **enable billing**.
2. Go to *APIs & Services → Library* and enable **Places API (New)**.
3. Go to *Credentials → Create credentials → API key*. Restrict it to **Places API (New)**. This key is only used server-side, so don't add HTTP-referrer restrictions.
4. Recommended: set a **budget alert** and **quota limits** (requests per day) in Cloud Console as a second safety net.

---

## Deploying

### 1. Push to GitHub

```bash
git init && git add -A && git commit -m "TECH24 Agency Finder"
gh repo create agency-finder --private --source=. --push
```

### 2. Import into Vercel

On vercel.com, choose *Add New → Project* and import the repo. The framework preset is Next.js, and no build settings need changing.

### 3. Environment variables (Project → Settings → Environment Variables)

| Variable | Required | Notes |
| --- | --- | --- |
| `PORTAL_PASSWORD` | yes | Your login password. |
| `SESSION_SECRET` | yes | 32+ random characters (`openssl rand -base64 32`). |
| `GOOGLE_PLACES_API_KEY` | for live data | Leave empty for demo mode. |
| `MAX_REQUESTS_PER_RUN` | optional | Default 400. |
| `MAX_REQUESTS_PER_MONTH` | optional | Default 1000. |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | for persistence | Or `KV_REST_API_URL` / `KV_REST_API_TOKEN`, which the Marketplace integration sets automatically. |
| `FREE_MONTHLY_REQUESTS` | optional | Free allowance shown in the cost preview (default 1000). |
| `PLACES_DATA_TTL_DAYS` | optional | Default 30. |
| `SERPER_API_KEY` | optional | Decision-maker names/titles from Google results for LinkedIn profiles. |
| `HUNTER_API_KEY` | optional | Hunter Email Finder / Domain Search. |
| `SNOV_CLIENT_ID` / `SNOV_CLIENT_SECRET` | optional | Snov.io email finder (OAuth client credentials). |
| `HUNTER_MONTHLY_LIMIT` / `SNOV_MONTHLY_LIMIT` / `SERPER_MONTHLY_LIMIT` | optional | Credits the app may spend per calendar month (defaults 50 / 50 / 300). |

Redeploy after you change any of these.

### 4. Connect Upstash Redis

In Vercel, go to *Storage → Marketplace → Upstash → Redis* and create a database (the free tier is fine), then connect it to the project. The env vars are added for you. Redeploy, and *Settings* should show **Upstash Redis connected**.

The app works and deploys before the database is connected. In that case it uses in-memory storage, which isn't shared across serverless instances and resets on cold starts, so connect Redis for real use.

---

## Website email scan & decision-makers

On any finished run (including one that failed or was stopped), the run page has two tools.

- **Scan emails** visits each agency's website in batches of 5, never calling Google.
  - It checks the homepage, `/contact`, `/contact-us`, `/hubungi-kami`, `/about`, `/about-us`, `/team`, `/our-team` and any contact/about/team links it finds: up to 6 pages per site, 10 s each.
  - It sends real browser headers, tries the http/https and www/non-www versions of a site, and respects robots.txt.
  - Emails come from page text, `mailto:` links, Cloudflare email protection, JSON-LD, meta tags, and `[at]`/`(at)`/`%40` obfuscation.
  - When no email is found, the Email column says why: *no email on site*, *contact form only*, *blocked 403*, *timeout*, and so on.
  - The scan also records named people and their titles, personal emails, the company email pattern, and signals for the lead score.
- **Enrich decision-makers** works through the top N agencies by **lead score**, 5 per request. It runs this waterfall and stops as soon as it finds a verified decision-maker email:
  1. Website data: named founders/CEOs/directors, their published emails, and the inferred pattern (free).
  2. One Serper search, but only if the website named nobody. The query is `"<agency>" (founder OR CEO OR "managing director" OR director) site:linkedin.com/in`. Only results that mention the agency are accepted, and LinkedIn itself is never fetched.
  3. Hunter Email Finder with the person's name, or one filtered Domain Search when there's no name.
  4. Snov.io email finder.
  5. Pattern guess (`unverified_guess`).
  6. Best generic inbox plus LinkedIn.
- **How results are verified and paid for:**
  - Every email gets an MX check. Raw SMTP checks are never attempted, because port 25 is blocked on Vercel.
  - Credits are tracked per provider per month in Redis and checked before every paid call.
  - A 401/402/403/429 or "not on your plan" answer disables that provider until the month ends; the run carries on with the next provider.
  - Every lookup is cached, so the same domain or person is never paid for twice.
- **Lead score (0–100):**

  | Signal | Points |
  | --- | --- |
  | Working website | 20 |
  | 10–200 reviews | 20 |
  | Rating ≥ 4.3 | 10 |
  | Agency keywords on the site | 20 |
  | Careers/hiring page | 15 |
  | Within 5 km of the run centre | 15 |

## Cost & safety notes

- **Only successful Google requests count** toward both caps. Each attempt reserves a slot first, and the slot is given back if the attempt fails.
- If Google answers **429 (quota exceeded)**, searching stops at once with no retry loop. The run keeps what it found and continues with cleaning and scanning. Runs whose estimate (cells × keywords × pages) exceeds the per-run cap or the remaining monthly cap are **blocked before they start**.
- The field mask includes phone, website and rating, so Google bills these calls as **Text Search Enterprise**. At the time of writing, that SKU has about 1,000 free requests a month, which is why the monthly cap defaults to 1000 (the whole free allowance — no headroom). **Check current pricing in Google's docs** and adjust `MAX_REQUESTS_PER_MONTH` and `FREE_MONTHLY_REQUESTS` to match.
- The defaults (10 mi, 3 km cells, 8 keywords, 1 page) come to 37 × 8 = **296 requests**. To make searches cheaper, use bigger cells, fewer keywords or a smaller radius.
- The API key lives only in server env vars and is never sent to the browser. Google is called only from Route Handlers.
- The monthly counter lives in Redis. Without Redis it resets when the server restarts.

## Terms & compliance

- The app uses only the **official Google Places API (New)**. It never scrapes Google Maps.
- **Place ids are stored long-term**, which Google permits; they're used for "skip previous". Other Places fields for a run expire after `PLACES_DATA_TTL_DAYS` (30 by default). Running the search again fetches fresh data.
- Website scanning respects robots.txt, identifies itself, and fetches only a few public pages per site.
- **Malaysia PDPA:** the Excel export carries the note *"Contact businesses respectfully; remove anyone who asks (Malaysia PDPA)."* on the header cell and in a *Read me* sheet. CSV files have no place for a note, so keep that rule in mind there too. Mark people who opt out as **Not interested** and don't contact them again.
