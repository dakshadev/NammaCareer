# NammaCareer

Personal AI career agent — the agent hunts and screens; the human decides.

`Next.js 14` · `Supabase` · `Vercel` · `Gemini` (OpenAI-compatible endpoint) · `GitHub Actions`

🔗 Live app: `{DEPLOY_URL}` · 🎥 Demo video: `{DEMO_VIDEO_URL}`

Opportunities land in college inboxes, freshly funded startups, and the open web — not one clean feed. Generic boards push listings that ignore your actual profile. NammaCareer ingests from those sources, screens each role against a parsed resume, and leaves approve / decline / apply to you.

---

## Screenshots

Drop files into [`docs/screenshots/`](docs/screenshots/) (create the folder if missing). Capture guidance is at the end of this README.

| | |
|:--|:--|
| ![Review split-pane](docs/screenshots/01-review-split.png) | ![Hunt narration](docs/screenshots/02-hunt-narration.png) |
| *Review — list + detail* | *Activity — live hunt status* |
| ![Pipeline + up-next rail](docs/screenshots/03-pipeline-rail.png) | ![Apply Helper](docs/screenshots/04-apply-helper.png) |
| *Pipeline — board + rail* | *Job detail — Apply Helper* |

---

## What it does

- **Four ingestion doors** — college Gmail polling, Notion public-page funded-startup watchlist, autonomous ATS/web hunter, and manual paste (email body / JD / URL).
- **LLM screening** — parse raw content, score fit against your resume + preferences, check eligibility, surface flags (deadlines, constraints).
- **Inbox-style review** — split-pane queue with keyboard triage (`j`/`k` move, `a` approve, `d` decline).
- **Pipeline** — move roles through `approved` → `applied` → `interview` → `offer` (plus `closed` / `declined`).
- **Apply Helper** — parse a public Google Form URL, pasted questions, or (when vision is enabled) a screenshot; draft answers you can copy or regenerate.
- **Per-job chat agent** — context-loaded assistant with tools for URL fetch, profile, and saved form answers (no job-search tool).
- **Urgency layer** — Today strip on Review/Pipeline; Up-next rail on Pipeline for interviews and soon deadlines.
- **Agent narration** — one human status line while hunting; full step logs behind **details**.

---

## Architecture

```
  SOURCES                         INGEST (raw-first)              WORKER (claim CAS)
 ┌─────────────────┐            ┌──────────────────┐           ┌─────────────────────────────┐
 │ Gmail (email)   │──insert──▶│ jobs.raw_content │──claim──▶│ pending ─▶ parsed_claiming   │
 │ Notion watchlist│            │ status=pending*  │           │          ─▶ parsed           │
 │ Hunter ATS/web  │            │ (*ATS may land   │           │ parsed ─▶ evaluated_claiming │
 │ Manual paste    │            │  already parsed) │           │          ─▶ in_review        │
 └─────────────────┘            └──────────────────┘           └─────────────────────────────┘
                                                                          │
                                                                          ▼
                                                               UI: Review → Pipeline
                                                               approved|declined|applied|
                                                               interview|offer|closed|error
```

`evaluated` exists in the schema check constraint but the worker writes **`in_review` directly** after evaluate — there is no durable `evaluated` dwell state in the running pipeline.

Cron tick + inline drains (`drainJobs` / `waitUntil`) share the same claim path so two processors cannot advance the same row.

### Key engineering decisions

**a. Raw-first ingestion** — WHAT: store the full email body / JD / page text in `raw_content` before any LLM step. WHY: nothing is lost if parse or evaluate fails; every stage is replayable from the row. → [`lib/worker.ts`](lib/worker.ts), [`lib/ingest.ts`](lib/ingest.ts)

**b. Claim-based processing (atomic CAS)** — WHAT: transition `pending→parsed_claiming` / `parsed→evaluated_claiming` with a compare-and-swap update; only the claim winner runs the stage. WHY: GitHub Actions cron and inline drains never double-process the same job. → [`lib/worker.ts`](lib/worker.ts)

**c. Zod-validated LLM boundaries with a single retry** — WHAT: ask for JSON, parse with Zod; on failure, one corrective prompt then re-parse. WHY: the LLM is an unreliable component — schema failure is handled, not trusted. → [`lib/llm.ts`](lib/llm.ts)

**d. Hunter strategy ladder** — WHAT: probe Greenhouse / Lever / Ashby public JSON first; on miss escalate to Tavily web search; skip hostile hosts (LinkedIn, Indeed, Naukri, Glassdoor, Instahyre); hard caps **8 fetches / 6 LLM calls / 50s wall** → `partial` results, never hang. WHY: ATS APIs are cheap and structured; search is a fallback under budget. → [`lib/hunter.ts`](lib/hunter.ts)

**e. Quota governance** — WHAT: soft daily Tavily cap of **30** calls; `canCallTavily` then `reserveTavilyQuota` **before** the HTTP call. Chat deliberately has no search/hunt tool. WHY: a bug or chat loop cannot drain search credits. → [`lib/quota.ts`](lib/quota.ts), [`lib/tools.ts`](lib/tools.ts)

**f. Agentic vs deterministic** — WHAT: function-calling (or JSON tool protocol) only in per-job chat; parse → evaluate → hunt extraction stay fixed pipelines. WHY: open-ended Q&A needs a loop; reliability-critical stages need determinism. → [`app/api/jobs/[id]/chat/route.ts`](app/api/jobs/[id]/chat/route.ts), [`lib/worker.ts`](lib/worker.ts)

**g. Observability** — WHAT: [`/api/health`](app/api/health/route.ts) runs per-layer probes (env, Supabase R/W + RLS, Gmail, LLM, optional Tavily); `hunt_runs` stores step logs; `source_runs` heartbeats per source. WHY: post-deploy verification without reading Vercel function logs first. → [`app/api/health/route.ts`](app/api/health/route.ts), [`lib/hunter.ts`](lib/hunter.ts)

---

## Tech stack

| Component | Choice | Why |
|-----------|--------|-----|
| App | Next.js 14 App Router | Server routes + UI in one deployable unit on Vercel |
| Database | Supabase Postgres | Managed Postgres; service-role client for a single-user desk |
| LLM | OpenAI SDK → custom `LLM_BASE_URL` (Gemini-compatible) | Swap models/routers without rewriting call sites; Zod at the boundary |
| Web search | Tavily | Structured search for hunter fallback; quota-gated in app code |
| Funded watchlist | `notion-client` (public page scrape) | No Notion integration token; syncs a public funding page into `watchlist_companies` |
| Email | Gmail API (`googleapis`) | Read-only poll of placement-related mail |
| Scheduler | GitHub Actions | Cron without relying on Vercel Cron on hobby plans |
| Hosting | Vercel | `maxDuration=60`, `waitUntil` for deferred drains |

---

## Running locally

### Prerequisites

- Node.js 20+
- A Supabase project
- Gmail OAuth client (for email ingestion)
- LLM endpoint credentials (OpenAI-compatible)
- Tavily API key (for hunter search fallback)

### Environment

Copy [`.env.example`](.env.example) → `.env.local` and fill every required value. Optional flags:

- `LLM_VISION_SUPPORTED=true` — screenshot form parsing in Apply Helper
- `LLM_NATIVE_TOOLS_SUPPORTED=true` — native `tool_calls` in chat (otherwise JSON tool protocol)

> Note: this repo’s [`.gitignore`](.gitignore) includes `.env*`. Force-add the example if needed: `git add -f .env.example`.

### Database

Run the canonical schema in the Supabase SQL editor:

```text
supabase/schema.sql
```

(Migrations under `supabase/migrations/` exist for incremental changes; start from `schema.sql` on a fresh project.)

### Install & dev

```bash
npm install
npm run dev
```

App: [http://localhost:3000](http://localhost:3000) (redirects to `/review`).

### One-time Gmail token

With `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` set:

```bash
npm run gmail-token
```

Opens a local OAuth callback on `http://localhost:3333/oauth2callback`, prints `GOOGLE_REFRESH_TOKEN=…` → paste into `.env.local`.

### Seed / unseed

```bash
npm run seed      # idempotent demo jobs + profile
npm run unseed    # remove seed-tagged rows
```

Production: pull env from Vercel, then run the same scripts (see headers in [`scripts/seed.ts`](scripts/seed.ts)).

---

## Deployment

### Vercel

1. Import the repo; set **all** vars from [`.env.example`](.env.example) in Project → Settings → Environment Variables (Production + Preview as needed).
2. Deploy.
3. **Gotcha:** changing env vars does not hot-reload serverless bundles — trigger a **redeploy** after any env change or the runtime still sees the old set.

### GitHub Actions

One workflow: [`.github/workflows/cron.yml`](.github/workflows/cron.yml) (`crons`), with **two jobs**:

| Job | Schedule | Calls |
|-----|----------|--------|
| `tick` | every 10 min (+ manual) | `GET /api/cron/email`, then 5× `GET /api/cron/process` |
| `daily` | 03:00 UTC (+ manual) | `/api/cron/watchlist`, `/api/cron/search?slot=company`, `/api/cron/search?slot=preferences` |

**Secrets:** `APP_URL` (deployed origin, no trailing slash), `CRON_SECRET` (same value as Vercel `CRON_SECRET`).

Requests send `Authorization: Bearer ${CRON_SECRET}`.

### Post-deploy check

```bash
curl -fsS -H "Authorization: Bearer $CRON_SECRET" \
  "$APP_URL/api/health"
```

Optional deeper search probe: `?probe_tavily=1`. Expect env presence + layer statuses (`ok` / clear errors) before trusting crons.

---

## Design notes

The UI is a **dim editorial** desk: warm espresso background, parchment ink, terracotta accent ([`app/globals.css`](app/globals.css)) — Fraunces for display, Inter for body, JetBrains Mono for status chrome. It is meant to feel like a working instrument, not a consumer job board.

**Status-line-over-logs:** live agent work surfaces as one narrated line ([`components/StatusLine.tsx`](components/StatusLine.tsx), [`lib/huntPhrases.ts`](lib/huntPhrases.ts)); raw steps stay behind **details**. Noise stays out of the default viewport.

**Human-in-the-loop is the product:** the agent hunts, parses, and scores; approve / decline / apply / interview dates stay human. That boundary is intentional, not a missing automation.

---

## Honest limitations + roadmap

- **Single-user by design.** No Supabase Auth, no per-user RLS on app traffic — the app uses the **service role** end-to-end. Multi-tenant means Auth + RLS per user and dropping service-role from the request path.
- **Most UI APIs are unauthenticated.** Cron and `/api/health` require `CRON_SECRET`; review/ingest/chat/profile routes do not. Treat the deploy URL as private.
- **Sign-in-required forms cannot be server-fetched.** Apply Helper reads public Google Form blobs (or pasted text / screenshot when vision is on). Auth walls return `form_not_public` with a screenshot hint. A browser extension is the clean long-term fix.
- **Inline drain, not a real queue.** `drainJobs` + cron process ticks are enough for one desk; at scale you want a proper job queue and workers.
- **Search budgets are rationed.** Soft 30 Tavily calls / rolling 24h; hunter caps abort with `partial` rather than overrun Vercel’s 60s limit.
- **`evaluated` status is unused in the worker path** — evaluate lands on `in_review`. Schema keeps the value for compatibility.
- **JSearch is unplugged** (`source='search'` remains legacy in the schema). Hunting uses ATS + Tavily paths (`hunter_ats` / `hunter_web` / `hunter_search`).
- **Notion sync is public-page scrape** (hardcoded page id in [`lib/notion.ts`](lib/notion.ts)) — not the official Notion Integration API. Manual watchlist adds are DB-only.
- **Vision / native tools are feature-flagged off by default** — Phase 0 probes against the configured endpoint failed; enable only after retest.
- **Gmail window is narrow** — `newer_than:1d`, max 20 messages per poll; Google Docs linked from mail must be fetchable without private Drive auth.
- **Pipeline page query omits `declined`** even though the board can represent that column — declined jobs may not appear on `/pipeline` until query/UI are aligned.

**Roadmap (not built):** multi-tenant auth + RLS; browser extension for authed apply portals; real queue behind the worker; optional second Gmail / multi-mailbox; re-enable vision/native tools when the LLM router supports them.

---

## Screenshot capture checklist

Create `docs/screenshots/` and save at **1440×900** (or 2× retina 2880×1800), dark theme, real data preferred over empty states.

| File | Page | State to show |
|------|------|----------------|
| `01-review-split.png` | `/review` | ≥3 `in_review` jobs in the left list; one selected with match score + fit reasons in the right pane; Today strip visible; optional `j/k · a · d` hint. |
| `02-hunt-narration.png` | `/sources` (Activity) | Mid-hunt or just-finished run: StatusLine narrating (e.g. ATS probe / fetch); expand **details** so step logs are readable; heartbeats/watchlist visible in frame if space allows. |
| `03-pipeline-rail.png` | `/pipeline` | Cards across Approved / Applied / Interview; **Up-next** rail open on the right (lg+ viewport); Today strip at top. |
| `04-apply-helper.png` | `/jobs/{id}?tab=apply` | Parsed form with several drafted answers; copy controls visible; not the empty “paste URL” state. |

---

Built by `{YOUR_NAME}` · `{LINKEDIN_OR_SITE}` · `{EMAIL}`

Built spec-first: architecture and acceptance criteria written before code; every phase verified on the deployed environment.
