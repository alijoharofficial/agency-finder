# Finder.io

**Finder.io** *by TECH24* — *Find the right people to contact.* (Formerly Resource Pitcher.)

A private web portal with three tools:

- **Agency Finder** finds marketing agencies within a chosen radius anywhere in Malaysia through the **official Google Places API (New)**. It scans their websites for emails and social links, checks mail servers (MX) and enriches decision-makers.
- **Job Finder** finds companies around Kuala Lumpur that are hiring for your skills, through **JSearch** (RapidAPI). It filters jobs by area, pay and relevance, groups them by company, finds who to contact and exports a lead sheet to pitch yourself as the resource.
- **Property Agent Finder** finds real estate agents and small teams around Phoenix, Arizona through the **official Google Places API (New)**, checks each agent's own website for a published email, scores them and tracks your outreach. See [Property Agent Finder](#property-agent-finder).

A shared **Do Not Contact** list (emails or domains, CSV import) is removed from every new export of all three tools.

It handles data only. There's no CRM and no email sending; you send the emails yourself from Gmail.

> The Vercel project, repository, environment variables and Redis keys keep their `agency-finder` names, so existing URLs, logins and saved data keep working.

---

## What it does

| Page | Purpose |
| --- | --- |
| `/login` | Single-password sign-in (httpOnly signed cookie, 30 days, rate limited). |
| `/` Dashboard | Welcome, stats for both tools, free-tier usage bars (Google Places, Hunter, Snov.io, JSearch), recent exports and a next-steps checklist. |
| `/agencies` | Agency Finder overview: totals and recent runs. |
| `/agencies/new` | Map centre (click or paste `3.1390, 101.6869`), radius 1–25 mi, keyword chips, options, and a **cost preview that blocks runs over the caps**. |
| `/agencies/[id]` | Live run: stepper (Grid → Searching → Cleaning → Scanning websites → Checking emails → Done), progress, counters, map and a results table that fills in as data arrives. |
| `/agencies/history` | All runs, with Excel and CSV re-download buttons. |
| `/jobs` | Job Finder: keywords, remote searches, date posted, and a request preview that **blocks runs over the JSearch monthly limit**. |
| `/jobs/[id]` | Live search with progress, then Companies / All jobs / Filtered out (with reasons) / Activity, enrichment and exports. |
| `/exports` | Every exported sheet from both tools. |
| `/settings` | Status of keys, database and session; caps and usage; provider and JSearch **Test** buttons; your **Job Finder profile**. |

The old `/search/new`, `/search/[id]` and `/history` links redirect permanently to their `/agencies/...` pages.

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

**Brand colours** are CSS variables at the top of `app/globals.css` (`--brand-primary`, `--brand-accent`, `--brand-accent-2`, `--brand-accent-strong`). Change them there and the whole app updates. **Logo:** the Finder.io mark is `public/favicon.svg` (also `app/favicon.ico`, `app/icon.png`, `app/apple-icon.png`); replace those files to change it. The "by TECH24" wordmark uses `public/tech24-logo.svg` if you add one, otherwise text.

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
git init && git add -A && git commit -m "Finder.io"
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
| `JSEARCH_API_KEY` | for live jobs | Your RapidAPI key for JSearch. Server-side only, never logged. Leave empty for demo jobs. |
| `JSEARCH_MONTHLY_LIMIT` | optional | JSearch requests allowed per calendar month (default 200, the free Basic plan). |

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

## Job Finder

Find companies hiring for your skills near Kuala Lumpur, then pitch yourself to them.

### 1. Search (JSearch on RapidAPI)

- One `GET https://jsearch.p.rapidapi.com/search` per keyword, in sequence: query `"<keyword> in Kuala Lumpur"`, `country=my`, `date_posted` (today / 3 days / week / month, default month) and **`num_pages=1` always**.
- Plus the remote searches ("digital marketing in Malaysia", "marketing automation in Malaysia") with `work_from_home=true`.
- The key is sent as `X-RapidAPI-Key` from the server only. It never reaches the browser and is never logged.
- **Every request is counted** in a monthly Redis counter (`jsearch:YYYY-MM`). The form shows how many requests a run will use and "X of 200 used", and blocks a run that would pass the limit.
- On 429 or 401/403 the run stops with a clear quota or key message and keeps what it already found.
- Like the agency pipeline, the browser drives the run one request per call (`POST /api/jobs/runs/:id/step`), so it never hits Vercel's time limit.

### 2. Filter (each removed job shows its reason in **Filtered out**)

- **Location:** kept if the city/state matches your area list (KL, PJ, Subang Jaya, Shah Alam, Cyberjaya, Putrajaya, Puchong, Cheras, Kajang, Klang, Ampang, Bangsar, Mont Kiara, Damansara, Sri Petaling, Bukit Jalil, Seri Kembangan), or the job is remote in Malaysia.
- **Role:** titles with intern(ship), engineer, developer, programmer, software, QA, trainer, procurement, sourcing, finance, investment, key account, foodservice or cloud are removed.
- **Language:** removed when the title or description requires Mandarin / Chinese, Cantonese, Thai, Japanese, Korean, Vietnamese or Bahasa Indonesia (fluent / native / speaker / required). "An advantage" is kept.
- **Pay:** converted to monthly (hour × 176, day × 22, week × 4.33, year ÷ 12). Uses the salary fields, else `job_salary_string` ("RM 4,000-5,000 a month", "MYR 60K a year"). Removed if below RM 3,000; jobs without a salary are kept.
- **Relevance:** Project Manager / Account Manager need a digital or marketing context. Construction, engineering, property, facilities and banking-sales roles are removed. Internships are removed unless your profile includes them.
- **Score 0–100:** title match (40), skill words (30), recency (15), salary given (15).

### 3. Group

Duplicate `job_id`s are removed. Jobs are grouped by normalised company name (Sdn Bhd / Bhd / (M) stripped); the top-scoring job is kept and the other roles counted. Labels: **Job board** (foundit, JobStreet, Jobstore, Maukerja, Hiredly — never enriched), **Recruiter**, **Big brand** (editable list in Settings — multinationals and 500+ staff firms such as Accenture, EY, Deloitte, PwC, KPMG, WPP, Nestle, Grab, Shopee, Maybank…; also any public-listed "Berhad" or a post that says multinational / Fortune 500 / 500+ employees / offices in N countries) or **SME**. New built-in brands are merged into a saved list once.

### 4. Enrich (per company, or "Enrich all SME + Recruiter")

Google Places Text Search `"<company> Kuala Lumpur"` (website, phone, address, Maps link; uses the same Google caps) → website scan → Hunter Domain Search → Snov.io. Inbox order: hr@ / careers@ / jobs@ / talent@, then named people, then hello@ / info@ / contact@, then sales@ / admin@; billing@ never. Contact order: marketing leads, then HR / talent, then founder / CEO / MD. Big brands are skipped unless you enrich one yourself. Every paid call goes through the same monthly credit ledger as Agency Finder.

**Matching rules** (so contacts belong to the right company):
- A website is kept only if it is the job post's `employer_website`, or its domain or page title matches the company name (≥ 70 % of the name's words). Otherwise it is left empty and marked **Needs check**; Hunter and Snov.io are not called for it.
- Emails are kept only on the website's domain (free-mail such as gmail only when found on that website).
- A decision maker is kept only with a company-domain email, a real first and last name (no "John Doe", "Job Opportunities", "Talent Acquisition"…) and a hiring title (no investor relations, PR, chairman, global/group president, or another company in the title).
- **Match confidence** High / Medium / Low. Low → tier Job C, status Hold.
- **Already in agency outreach:** before export, company domains and emails are compared with every Agency Finder run in Upstash; matches get the flag and status Hold.

**Re-process saved results** re-applies all of this to the saved JSearch responses (kept 7 days; older runs fall back to the stored jobs) and to the stored enrichment — no JSearch, Google, Hunter or Snov.io calls — and shows the tier counts before → after and how many companies changed.

### 5. Tiers and export

| Tier | Meaning |
| --- | --- |
| Job A | Verified decision-maker email |
| Job B | Unverified decision-maker, or an hr@ / careers@ inbox |
| Job C | Only info@ (or similar) or a phone number, or a Low match confidence |
| Recruiter | Recruitment agency |
| Big brand | Apply through the job link only |
| Job board | The poster is a job board, not the employer |

**Export .xlsx** (`finder-io-jobs-YYYY-MM-DD.xlsx`): **Summary** (counts per tier and job type), **Jobs** (all kept companies by score), **Filtered out** (job, company, reason) and **Leads** with exactly these columns:

`first_name, email, agency, personal_line, status, last_step, thread_id, last_sent, start_date, job_title, job_link, posted_date, job_type, work_setup, tier`

`status` is Active for Job A/B and Hold otherwise; `last_step` is 0; `first_name` falls back to "<Company> team". **Emails CSV** is a one-column `email` file for verification. Both appear in the Dashboard's recent exports.

Without `JSEARCH_API_KEY`, Job Finder uses about 20 made-up jobs (on `.demo` domains) so you can try the whole flow for free.

## Property Agent Finder

Page: `/property-agents`. Cities, search terms and the large-brokerage list are editable in **Settings → Property Agent Finder**. The defaults are Phoenix, Mesa, Gilbert, Chandler, Glendale, Peoria and Scottsdale (AZ), searched with "real estate agent", "realtor" and "real estate team".

1. **Search.** The search makes one Google Places (New) Text Search request per city × term, for example "real estate agent in Mesa, AZ". It uses `regionCode=US` and a minimal field mask. You choose a result limit of 5, 25 (default) or 50 agents. The search stops as soon as the limit is reached. Before anything is sent, a dialog shows the maximum number of requests and asks you to confirm. Zillow, Realtor.com and Google pages are never scraped.
2. **Website check.** The agent's own site is checked: the home page plus contact, about and team pages. robots.txt is respected. The check looks for a published business email, agent name, lead form and home-search/IDX widget. It costs no Google requests.
3. **Find email** (only on click, only when the website has no email). The app tries Hunter Domain Search first. Snov.io runs only if Hunter finds nothing and the website published an agent name. The dialog shows the credits first. Only emails on the agent's own domain are kept, and pattern guesses are never used. Each email records its source: Website, Hunter or Snov.io. Nothing is guessed: missing data stays blank.
4. **Dedupe** by Google place ID, website domain (or domain + path on shared brokerage/portal sites such as kw.com) and email.
5. **Score /100.** The points are: +30 business email (free-mail is not counted), +25 solo agent or small team, +20 home search or lead form, +15 working website, +10 office phone. Each line shows its reason. Large brokerage offices are marked **Review**.
6. **Track.** Licence checked and Listing seen are manual ticks (see the [AZRE public database](https://services.azre.gov/publicdatabase/)). The statuses are New, Reviewed, Ready, Contacted, Replied, Demo booked, Client and Not interested. You can filter by city, score, email and status, search, sort, and change status in bulk.
7. **Export** `finder-io-property-agents-YYYY-MM-DD.xlsx`. By default it includes only "Ready" agents; Do Not Contact matches are always removed. Columns: Agent, Brokerage, City, State, Email, Email source, Office phone, Website, Score, Licence checked, Listing seen, Status, Email 1, Email 2, Email 3, Reply, Do not contact, Notes, Timezone (America/Phoenix).

**Storage.** Google content is kept for `PLACES_DATA_TTL_DAYS` (30) in new `pa:*` keys. Your status, licence, listing and notes are kept permanently.

## Free tier limits

**Settings → Monthly limits** sets the limit for Google, JSearch, Hunter, Snov.io and Serper. Each one defaults to its environment variable. The dashboard warns at 80 %, and new searches are blocked at 95 %. Every Google request is counted by tool and type, including extra result pages and failed-then-refunded attempts. **Settings → Test connection** tests each service and shows its cost first.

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
