# Phase 0 probe results (2026-07-17, final retest 11:37 IST)
- Endpoint base: `https://omniroute-daksh.fly.dev/v1/chat/completions`
- Model: `flash-medium`
- Basic completion: **PASS** (content=pong)
- `response_format` json_object: **PASS** (parsed `{"ok":true}`)
- tools / tool_calls: **FAIL** (HTTP 502 — provider returned empty content on tool request) → use **JSON-protocol chat fallback** (§7)
- vision / image_url: **FAIL** (HTTP 503 — all upstream accounts inactive) → **Apply Helper screenshot path deferred**; form URL + paste only

---

# NammaCareer — Personal AI Career Assistant
## Complete Build Specification (2-Day Demo Build)

> Working title "NammaCareer" (pairs with NammaJunior — rename freely).
> Stack: **Next.js 14 (App Router) + Supabase + Vercel + Gemini via custom OpenAI-compatible endpoint**
> Philosophy: demo that proves the vision. Raw-first ingestion, deterministic pipelines, LLM at the edges, human-in-the-loop approval.

---

# 0. Golden Rules (paste at top of every vibe-coding session)

1. Every external input (email, doc, search result) is saved RAW to the DB **before** any LLM touches it. LLM steps only update status + fields.
2. Every LLM output is validated with **Zod**. On parse failure: retry ONCE with the error appended to the prompt. On second failure: mark row `status='error'`, store error, move on. Never crash the pipeline.
3. Every background job processes **one item per invocation** (queue via DB status flags). No batch loops in serverless functions.
4. Dedupe on ingest: unique constraints on `gmail_message_id` and `source_url_hash`. Upserts, not inserts.
5. Deploy to Vercel at the END OF EVERY PHASE, not at the end of the project.
6. All secrets in env vars. Server-side only. Never in client components.

---

# 1. Environment Variables

```env
# .env.local  (mirror all of these in Vercel dashboard)
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=          # server-side only, bypasses RLS

LLM_BASE_URL=                        # your custom OpenAI-compatible endpoint
LLM_API_KEY=
LLM_MODEL=gemini-flash-3.5-medium    # exact model string your endpoint expects

GOOGLE_CLIENT_ID=                    # Gmail OAuth (personal gmail only)
GOOGLE_CLIENT_SECRET=
GOOGLE_REFRESH_TOKEN=                # obtained once via script, stored as env var

NOTION_TOKEN=                        # internal integration token
NOTION_FUNDED_DB_ID=

JSEARCH_API_KEY=                     # RapidAPI JSearch

CRON_SECRET=                         # random string; all /api/cron/* routes check this
```

**Simplification decision:** single-user app → **no auth system, no login page.** Protect the whole app with one middleware checking a cookie/`?key=` against `CRON_SECRET` if you want, or skip entirely for the demo. Do NOT build Supabase Auth — it costs hours and demos nothing.

**Gmail refresh token (one-time, Day 1):** create OAuth client (Desktop type) in Google Cloud Console → enable Gmail API → add yourself as test user → run a tiny local script using `googleapis` to do the consent flow with scope `gmail.readonly` + `access_type: 'offline'` → copy the refresh token into env. Server then mints access tokens on demand. **2-hour timebox.** If exceeded: skip, use manual paste ingestion, revisit only if time remains.

---

# 2. Database Schema (run in Supabase SQL editor)

```sql
-- ============ JOBS: the core table ============
create table jobs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz default now(),

  -- source tracking
  source text not null check (source in ('email','notion_watchlist','search','manual')),
  source_ref text,                       -- gmail_message_id / notion page id / search result id
  source_url text,
  source_url_hash text unique,           -- md5(source_url) for dedupe; null allowed
  raw_content text,                      -- FULL raw email body / JD text / search JSON

  -- parsed fields (LLM-filled)
  company text,
  role text,
  location text,
  job_type text,                         -- internship / full-time / etc
  stipend_salary text,
  deadline text,
  eligibility_raw text,                  -- eligibility criteria as stated
  jd_summary text,                       -- 3-4 sentence summary
  apply_url text,
  apply_method text,                     -- 'google_form' / 'ms_form' / 'portal' / 'email' / 'unknown'

  -- evaluation (LLM-filled)
  match_score int,                       -- 0-100
  fit_reasons jsonb,                     -- ["reason1","reason2","reason3"]
  eligibility_check text,                -- 'eligible' / 'not_eligible' / 'unclear'
  eligibility_notes text,
  flags jsonb,                           -- ["deadline in 2 days", "requires 8+ CGPA"]

  -- workflow state machine
  status text not null default 'pending'
    check (status in ('pending','parsed','evaluated','in_review',
                      'approved','declined','applied','interview','offer','closed','error')),
  error_message text,

  -- pipeline fields
  applied_at timestamptz,
  interview_at timestamptz,
  notes text
);

create index idx_jobs_status on jobs(status);
create unique index idx_jobs_gmail on jobs(source_ref) where source = 'email';

-- ============ CHAT: per-job conversations ============
create table chat_messages (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references jobs(id) on delete cascade,
  created_at timestamptz default now(),
  role text not null check (role in ('user','assistant','tool')),
  content text not null,
  tool_name text                         -- set when role='tool'
);
create index idx_chat_job on chat_messages(job_id, created_at);

-- ============ FORM ANSWERS: apply helper ============
create table form_answers (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references jobs(id) on delete cascade,
  created_at timestamptz default now(),
  form_url text,
  questions jsonb not null               -- [{"question":"...","answer":"...","type":"text"}]
);

-- ============ WATCHLIST: funded startups cache ============
create table watchlist_companies (
  id uuid primary key default gen_random_uuid(),
  notion_page_id text unique,
  company text not null,
  funded_date date,
  funding_round text,
  last_checked_at timestamptz,
  active boolean generated always as
    (funded_date > current_date - interval '45 days') stored
);

-- ============ PROFILE: your resume, parsed once ============
create table profile (
  id int primary key default 1 check (id = 1),   -- singleton row
  resume_raw text,
  resume_parsed jsonb,                   -- structured: skills, education, projects, cgpa, etc
  preferences jsonb,                     -- {"roles":["AI intern"],"locations":["Bengaluru","Remote"]}
  updated_at timestamptz default now()
);
```

**RLS:** leave DISABLED (single user, all access via service-role key server-side). One sentence to say if asked: "single-user demo, all DB access is server-side with the service key; multi-user version would add Supabase Auth + RLS policies per user_id."

**Status state machine** (memorize — it IS your architecture):
```
pending → parsed → evaluated → in_review → approved → applied → interview → offer/closed
                                        ↘ declined
any step can → error (with error_message)
```

---

# 3. Folder Structure

```
app/
  layout.tsx                    # sidebar shell
  page.tsx                      # → redirect to /review
  review/page.tsx               # Screen 1: approval queue
  pipeline/page.tsx             # Screen 2: kanban + stats
  jobs/[id]/page.tsx            # Screen 3: tabs Overview/Apply/Chat
  sources/page.tsx              # Screen 4: settings + manual ingest
  api/
    ingest/manual/route.ts      # POST pasted email/JD/URL
    cron/email/route.ts         # poll gmail, ingest new placement mails
    cron/watchlist/route.ts     # sync notion + search jobs for active companies
    cron/search/route.ts        # JSearch by preferences
    cron/process/route.ts       # THE WORKER: advances one pending/parsed job
    jobs/[id]/route.ts          # GET / PATCH (status changes, notes, interview_at)
    jobs/[id]/chat/route.ts     # POST chat message → agent loop → response
    jobs/[id]/parse-form/route.ts  # POST form_url or screenshot → questions+answers
lib/
  supabase.ts                   # createClient with service role (server only)
  llm.ts                        # OpenAI SDK client w/ baseURL override + zodComplete()
  prompts.ts                    # ALL prompt templates in one file
  schemas.ts                    # ALL zod schemas in one file
  gmail.ts                      # fetch new messages
  notion.ts                     # query funded-startups DB
  jsearch.ts                    # job search wrapper
  gdocs.ts                      # fetch public google doc as text
  tools.ts                      # chat agent tool definitions + executors
components/
  JobCard.tsx  ReviewQueue.tsx  KanbanBoard.tsx  StatsStrip.tsx
  JobTabs.tsx  ApplyHelper.tsx  ChatPanel.tsx  Sidebar.tsx  SourceBadge.tsx
scripts/
  get-gmail-token.ts            # one-time OAuth consent flow
  seed.ts                       # insert 10 demo jobs (Section 9)
```

---

# 4. LLM Layer (build FIRST — everything depends on it)

## 4.1 Client (`lib/llm.ts`)

```ts
import OpenAI from "openai";
import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema"; // or hand-write schema text

export const llm = new OpenAI({
  baseURL: process.env.LLM_BASE_URL,
  apiKey: process.env.LLM_API_KEY,
});

const MODEL = process.env.LLM_MODEL!;

/** The workhorse: prompt in → validated object out. Retry once on invalid. */
export async function zodComplete<T>(opts: {
  system: string; user: string; schema: z.ZodType<T>; temperature?: number;
}): Promise<T> {
  const ask = async (extra = "") => {
    const res = await llm.chat.completions.create({
      model: MODEL,
      temperature: opts.temperature ?? 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: opts.system +
          "\nRespond ONLY with valid JSON matching the required shape. No markdown, no prose." },
        { role: "user", content: opts.user + extra },
      ],
    });
    return res.choices[0].message.content ?? "";
  };
  let text = await ask();
  try { return opts.schema.parse(JSON.parse(strip(text))); }
  catch (e) {
    text = await ask(`\n\nYour previous output failed validation: ${String(e).slice(0,500)}. Return corrected JSON only.`);
    return opts.schema.parse(JSON.parse(strip(text)));   // let it throw on 2nd failure — caller catches
  }
}
const strip = (s: string) => s.replace(/```json|```/g, "").trim();
```

**Constraint check before building anything else:** verify your custom endpoint actually supports `response_format: {type:"json_object"}`. Test with a curl on Day 1 hour 1. If it doesn't, remove that line — the "ONLY valid JSON" system suffix + strip() + retry is sufficient.

## 4.2 Zod Schemas (`lib/schemas.ts`)

```ts
export const EmailClassification = z.object({
  is_placement_related: z.boolean(),
  confidence: z.number().min(0).max(1),
  contains_job_posting: z.boolean(),
  doc_links: z.array(z.string()),        // google docs / drive links found in body
});

export const ParsedJob = z.object({
  company: z.string(), role: z.string(),
  location: z.string().nullable(), job_type: z.string().nullable(),
  stipend_salary: z.string().nullable(), deadline: z.string().nullable(),
  eligibility_raw: z.string().nullable(),
  jd_summary: z.string(),
  apply_url: z.string().nullable(),
  apply_method: z.enum(["google_form","ms_form","portal","email","unknown"]),
});

export const Evaluation = z.object({
  match_score: z.number().min(0).max(100),
  fit_reasons: z.array(z.string()).min(2).max(4),
  eligibility_check: z.enum(["eligible","not_eligible","unclear"]),
  eligibility_notes: z.string(),
  flags: z.array(z.string()),
});

export const FormQuestions = z.object({
  questions: z.array(z.object({
    question: z.string(),
    type: z.string(),                    // text / paragraph / mcq / file
    answer: z.string(),                  // drafted answer (empty for file uploads)
  })),
});

export const ResumeParsed = z.object({
  name: z.string(), skills: z.array(z.string()),
  education: z.array(z.object({ institute: z.string(), degree: z.string(),
    cgpa: z.string().nullable(), years: z.string().nullable() })),
  projects: z.array(z.object({ name: z.string(), summary: z.string(),
    tech: z.array(z.string()) })),
  experience: z.array(z.string()),
  achievements: z.array(z.string()),
});
```

## 4.3 Prompts (`lib/prompts.ts`) — keep each SMALL and single-purpose

```
CLASSIFY_EMAIL (system):
"You classify college emails for a placement-tracking assistant. Placement-related =
job postings, internship announcements, placement drives, company registrations,
interview schedules, offer communications. NOT placement-related = academic notices,
events, clubs, fees, general announcements. Extract any Google Docs/Drive/Forms links."

PARSE_JOB (system):
"Extract structured job posting data from the provided text (email body and/or JD document).
If a field is absent, use null. apply_method: detect from apply_url domain
(docs.google.com/forms → google_form, forms.office.com → ms_form, mailto → email,
other URL → portal, none → unknown). jd_summary: 3-4 sentences, factual."

EVALUATE_FIT (system):
"You are {name}'s personal career agent. Compare the candidate profile (JSON) against
the job posting (JSON). Score 0-100 for fit considering skills overlap, role alignment
with preferences, and eligibility. eligibility_check: compare stated criteria (CGPA
cutoffs, branch, degree, grad year) against the profile — 'unclear' if criteria absent
or ambiguous, never guess. fit_reasons: 2-4 SPECIFIC bullets referencing actual
skills/projects, e.g. 'Their YOLOv8+TensorRT project matches the CV requirements'.
flags: deadlines within 3 days, missing info, eligibility risks, unpaid roles."

PARSE_FORM (system):
"Extract every question from this application form (HTML JSON blob, pasted text, or
screenshot). For each, draft an answer AS the candidate using their profile JSON.
Short factual questions → exact answers (name, email, CGPA, phone from profile).
Essay questions → 60-120 word first-person drafts grounded ONLY in real profile facts.
Never invent facts. File-upload questions → type 'file', answer ''."

CHAT_SYSTEM (per-job, assembled at runtime):
"You are {name}'s personal career agent inside their job-tracking app. Current job
context: {job JSON}. Candidate profile: {profile JSON}. You help with: understanding
the JD, checking fit, drafting application answers, interview preparation for THIS
role, and questions about the company. Use tools when you need external content.
Be concise and concrete. Ground all personal claims in the profile."
```

---

# 5. Ingestion Channels

## 5.1 The Worker — `/api/cron/process` (the heart; build before any channel)

Runs every minute (or triggered after ingest). **One item per call:**

```
1. SELECT * FROM jobs WHERE status='pending' ORDER BY created_at LIMIT 1
   → if found: 
     a. if source='email': run CLASSIFY_EMAIL on raw_content
        - not placement-related → status='closed', return
        - has doc_links → fetch each via gdocs.ts, APPEND text to raw_content
     b. run PARSE_JOB on raw_content → update parsed fields, status='parsed'; return
2. else SELECT ... WHERE status='parsed' LIMIT 1
   → run EVALUATE_FIT(profile, parsed fields) → update eval fields, status='in_review'; return
3. else return {idle:true}
```

Wrap each branch in try/catch → on error: `status='error'`, `error_message=...`. The Review screen shows error rows in a collapsed "Needs attention" section with a **Retry** button (sets status back to `pending`). This makes every failure visible and recoverable in one click — your debugging story during the demo.

## 5.2 Email — `/api/cron/email`

Prerequisite (no code): **auto-forward both college inboxes → personal Gmail** (Gmail Settings → Forwarding). Optionally a Gmail filter labeling forwarded mail.

```
1. gmail.users.messages.list({ q: "newer_than:1d", maxResults: 20 })
2. for each id NOT already in jobs.source_ref:
     fetch full message → extract plaintext body (walk payload.parts,
     base64url-decode text/plain; fallback: strip tags from text/html)
     insert { source:'email', source_ref: messageId, raw_content, status:'pending' }
3. return { ingested: n }   // worker takes it from here
```

## 5.3 Google Doc fetch (`lib/gdocs.ts`)

```ts
// public "anyone with link" docs only — no auth needed
export async function fetchGdoc(url: string): Promise<string|null> {
  const id = url.match(/\/d\/([a-zA-Z0-9_-]+)/)?.[1];
  if (!id) return null;
  const r = await fetch(`https://docs.google.com/document/d/${id}/export?format=txt`,
                        { redirect: "follow" });
  return r.ok ? await r.text() : null;   // null → private doc → flag "JD doc is private, paste manually"
}
```

## 5.4 Notion watchlist — `/api/cron/watchlist` (daily)

```
1. notion.databases.query(NOTION_FUNDED_DB_ID) → upsert into watchlist_companies
   (map your actual property names for company/funded_date/round — CHECK YOUR DB'S
   PROPERTY NAMES on Day 1, this is a classic silent-failure spot)
2. SELECT active companies WHERE last_checked_at < now() - interval '20 hours' LIMIT 3
   (limit 3 per run to respect JSearch free-tier quota; cron catches up daily)
3. per company: jsearch(`${company} internship OR "AI engineer"`)
   → dedupe by source_url_hash → insert as { source:'notion_watchlist', status:'pending' }
4. update last_checked_at
```

## 5.5 Search — `/api/cron/search` (daily)

Read `profile.preferences.roles × locations` → up to 3 JSearch queries → same dedupe+insert. JSearch (RapidAPI): GET `https://jsearch.p.rapidapi.com/search?query=...&num_pages=1`, headers `X-RapidAPI-Key`. Map `job_apply_link → source_url`, full JSON → `raw_content`.

## 5.6 Manual — `/api/ingest/manual` (your demo insurance — build EARLY)

POST `{ type: 'email'|'jd'|'url', content }` → for `url`: try gdoc fetch, else fetch page text → insert `{source:'manual', status:'pending'}` → immediately call the worker twice so it appears in Review within seconds. **This is the flow you'll use in the live demo** — paste a real college placement email, watch it appear scored in the queue. Rehearse it.

---

# 6. UI Spec

**Shell:** left sidebar (icons + labels): Review (📥 + pending-count badge) / Pipeline (📊) / Sources (⚙️). Clean, generous whitespace. Tailwind. Job Detail opens as a page (`/jobs/[id]`) — simpler than a drawer, deep-linkable for the demo.

## Screen 1 — Review (`/review`) — the money screen
- Header: "Review Queue — {n} jobs waiting"
- Vertical stack of **JobCard**s (status `in_review`), newest first:
  - Row 1: **Company — Role** · SourceBadge (📧 Email / 🚀 Watchlist / 🔍 Search / ✍️ Manual)
  - Row 2: **match score** as a colored pill (≥75 green, 50-74 amber, <50 gray) + eligibility chip (✓ Eligible / ✗ Not eligible / ? Unclear)
  - Row 3: fit_reasons as 2-4 bullets; flags in amber text below
  - Row 4: location · stipend · deadline (red if within 3 days)
  - Actions: **[✓ Approve]** (→ status `approved`) **[✗ Decline]** (→ `declined`) **[Details →]**
- Collapsed section at bottom: "⚠ Needs attention ({n})" — error rows + Retry buttons
- Empty state: "Inbox zero 🎉 — new opportunities appear here automatically."

## Screen 2 — Pipeline (`/pipeline`)
- **StatsStrip**: Total approved · Applied · In interview · Applied this week (single SQL, counts by status)
- **Kanban**: columns Approved / Applied / Interview / Offer·Closed. Cards: company, role, score pill, days-in-column. Move via a status dropdown on the card (skip drag-drop libs — dropdown is 30 min safer and demos identically). Moving to Applied stamps `applied_at`; Interview reveals a datetime input for `interview_at`.
- Interview column cards show 📅 date; sort soonest-first.

## Screen 3 — Job Detail (`/jobs/[id]`) — three tabs
- **Overview**: full parsed fields, jd_summary, eligibility notes, fit reasons, flags, link to source (gmail link / doc / posting), notes textarea (PATCH on blur), status dropdown, interview datetime.
- **Apply Helper**: input for form URL **or** screenshot upload → POST `/parse-form` →
  - google_form URL: server fetches HTML, extracts `FB_PUBLIC_LOAD_DATA_` JSON blob, passes to PARSE_FORM
  - screenshot: base64 image → multimodal PARSE_FORM call
  - anything else (MS Forms/portals): show hint "Screenshot the form and upload it — works for any portal"
  - Renders question list; each answer in a copy-button box; "Copy all" at top. Essay answers get an inline "↻ Regenerate" (re-calls with "produce an alternative draft").
- **Chat**: message list + input. POST `/chat` → agent loop (Section 7). Suggested chips above input: "Prep me for this interview" · "Why am I a good fit?" · "Draft a cold email" · "Summarize the JD".

## Screen 4 — Sources (`/sources`)
- Manual ingest box (textarea + type selector + Ingest button) — top of page, it's demo-critical
- Connection status cards: Gmail (last poll time, count today) / Notion (active companies count) / Search (preferences editor: roles[], locations[] → saved to profile.preferences)
- Resume section: paste resume text → parse with ResumeParsed → stored in profile (do this ONCE, Day 1 — every evaluation depends on it)

---

# 7. Per-Job Chat Agent (`/api/jobs/[id]/chat`)

Simple function-calling loop, max 4 tool iterations:

```ts
const tools = [
  { name: "fetch_url",   desc: "Fetch text content of a URL (JD pages, company sites, public Google Docs)", params: { url: "string" } },
  { name: "parse_form",  desc: "Extract questions from an application form URL and draft answers", params: { url: "string" } },
  { name: "get_profile", desc: "Get the candidate's full parsed resume profile", params: {} },
  { name: "search_web",  desc: "Search recent info about a company via JSearch/company query", params: { query: "string" } },
];
// loop: send CHAT_SYSTEM + history + tools → if tool_calls: execute, append role:'tool'
// results, loop again → else return final text. Persist every message to chat_messages.
```

Constraint check: confirm your endpoint supports OpenAI-style `tools`/`tool_calls`. **If not** (test Day 1 with a 5-line script): fall back to JSON-protocol tooling — system prompt says `respond either {"action":"tool","tool":...,"args":...} or {"action":"final","text":...}`, parse and loop. 30 extra minutes, fully endpoint-agnostic.

---

# 8. Scheduling (GitHub Actions — free, reliable)

```yaml
# .github/workflows/cron.yml
name: crons
on:
  schedule:
    - cron: "*/10 * * * *"     # worker + email every 10 min
    - cron: "0 3 * * *"        # daily: watchlist + search (03:00 UTC)
  workflow_dispatch:            # manual trigger button — use this in the demo!
jobs:
  tick:
    runs-on: ubuntu-latest
    steps:
      - run: |
          curl -fsS -H "Authorization: Bearer ${{ secrets.CRON_SECRET }}" "$APP/api/cron/email"
          for i in 1 2 3 4 5; do
            curl -fsS -H "Authorization: Bearer ${{ secrets.CRON_SECRET }}" "$APP/api/cron/process"
          done
          if [ "$(date -u +%H%M)" -lt 0330 ]; then
            curl -fsS -H "Authorization: Bearer ${{ secrets.CRON_SECRET }}" "$APP/api/cron/watchlist"
            curl -fsS -H "Authorization: Bearer ${{ secrets.CRON_SECRET }}" "$APP/api/cron/search"
          fi
        env: { APP: https://your-app.vercel.app }
```
Every `/api/cron/*` route: reject unless `Authorization === Bearer ${CRON_SECRET}`.

---

# 9. Seed Data (`scripts/seed.ts`) — demo insurance, non-negotiable

Insert 10 realistic jobs spanning the whole product story:
- 4 × `in_review` (scores 88, 76, 62, 41 — one `not_eligible` with a CGPA-cutoff note, one with a "deadline in 2 days" flag) across all four sources
- 2 × `approved`, 2 × `applied`, 1 × `interview` (interview_at = demo day + 2), 1 × `closed`
- 1 × `error` ("JD document is private — paste manually") to show the recovery UX
- Pre-seed one chat exchange on the interview-stage job; pre-seed one form_answers row
Use plausible Indian startup/company names, Bengaluru/Remote locations, internship stipends.

---

# 10. Build Order — phases with acceptance criteria

**Phase 0 (Day 1, hour 1) — Constraint probes (do NOT skip):**
curl your LLM endpoint: basic completion ✓ · json_object mode ✓/✗ · tools ✓/✗ · vision/base64 image ✓/✗. Write results at the top of this file. Every fallback above is pre-planned — you just pick the branch.

**Phase 1 (Day 1 AM):** Supabase project + schema · Next.js scaffold + sidebar + empty pages · `lib/llm.ts` + `zodComplete` tested against a schema · **deploy to Vercel** · resume pasted + parsed into profile.
✅ *Deployed URL shows the shell; a test API route returns validated LLM JSON.*

**Phase 2 (Day 1 PM):** manual ingest + worker pipeline + Review screen end-to-end · seed script.
✅ *Paste a real college placement email on the DEPLOYED app → scored card in Review within ~10s → Approve moves it to approved.* This is your minimum viable demo — everything after is upside.

**Phase 3 (Day 1 eve):** Gmail (timeboxed 2h) → cron/email · Notion sync + watchlist · JSearch · GitHub Actions cron.
✅ *workflow_dispatch run ingests real data with zero duplicate rows on re-run.*

**Phase 4 (Day 2 AM):** Pipeline kanban + stats · Job Detail Overview · Apply Helper (google form parse + screenshot path).
✅ *A real Google Form URL yields copyable drafted answers.*

**Phase 5 (Day 2 PM):** per-job chat with tools · polish (badges, pills, empty states, red deadlines) · run seed on prod · rehearse demo twice · **freeze code 3 hours before the call.**

---

# 11. Demo Script (7 minutes)

1. **The vision (30s):** "Opportunities reach me through four doors — college email from two universities, my funded-startups watchlist, live search, manual. Everything lands in one place where I make one decision per job."
2. **Live ingest (2m):** paste a real placement email in Sources → jump to Review → card appears with score, eligibility check against my actual CGPA, fit reasons citing my real projects. *Point out:* "note it fetched the Google Doc JD from the link inside the mail."
3. **Review → Pipeline (1m):** approve two, decline one; show kanban + stats; show the interview-scheduled card.
4. **Apply Helper (1.5m):** open a job, paste a Google Form URL → drafted answers → copy. "For Microsoft Forms or any portal — screenshot upload, same result."
5. **Chat (1.5m):** on the interview-stage job: "Prep me for this interview" → contextual answer grounded in the JD + my profile.
6. **Architecture close (30s):** "Raw-first ingestion, deterministic pipeline with an LLM at each step, agentic chat only where the task is open-ended, everything idempotent and replayable — and it's built on Next.js + Supabase + Vercel, your stack."

---

# 12. Pre-empted Failure Modes

| Symptom | Cause | Fix |
|---|---|---|
| LLM returns prose around JSON | endpoint ignores json mode | strip() + retry already handles; tighten system suffix |
| Duplicate jobs after cron re-run | missing unique index | verify `source_url_hash` + gmail partial index exist |
| Gmail 403 / consent blocked | college domain or unverified app | forwarding + manual paste path; app in "testing" mode with yourself as test user |
| Google Doc fetch returns HTML login page | doc is private | fetchGdoc returns null → flag on card "paste JD manually" |
| Vercel function timeout | batch processing | one-item-per-invocation worker (already the design) |
| Notion sync silently empty | property names mismatch | log raw first page on Day 1; map exact names |
| Chat tools unsupported by endpoint | non-OpenAI tool spec | JSON-protocol fallback (§7) |
| Demo-day integration flake | live APIs are live APIs | seeded data + manual ingest path = full demo works offline of Gmail/Notion |