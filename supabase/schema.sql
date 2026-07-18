-- ============ JOBS: the core table ============
create table jobs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz default now(),

  -- source tracking
  source text not null check (source in ('email','notion_watchlist','search','manual','hunter_ats','hunter_web','hunter_search')),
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
    check (status in ('pending','parsed_claiming','parsed','evaluated_claiming','evaluated','in_review',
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
-- Note: `active` cannot be a GENERATED column — current_date is not immutable in Postgres.
-- Use watchlist_companies_active view for reads, or filter: funded_date > current_date - interval '45 days'
create table watchlist_companies (
  id uuid primary key default gen_random_uuid(),
  notion_page_id text unique,
  company text not null,
  funded_date date,
  funding_round text,
  last_checked_at timestamptz
);

create view watchlist_companies_active as
select
  id,
  notion_page_id,
  company,
  funded_date,
  funding_round,
  last_checked_at,
  (funded_date is not null and funded_date > current_date - interval '45 days') as active
from watchlist_companies;

-- ============ PROFILE: your resume, parsed once ============
create table profile (
  id int primary key default 1 check (id = 1),   -- singleton row
  resume_raw text,
  resume_parsed jsonb,                   -- structured: skills, education, projects, cgpa, etc
  preferences jsonb,                     -- {"roles":["AI intern"],"locations":["Bengaluru"],"international":false,"min_score_default":60}
  updated_at timestamptz default now()
);

-- ============ API QUOTA: Tavily search budget (soft 30/day) ============
create table api_quota (
  id uuid primary key default gen_random_uuid(),
  called_at timestamptz default now(),
  kind text not null check (kind in ('auto','manual')),
  query text
);

-- ============ HUNT RUNS: Job Hunter step logs ============
create table hunt_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  target text not null,
  kind text not null check (kind in ('company', 'preferences')),
  steps jsonb not null default '[]'::jsonb,
  jobs_found int not null default 0,
  jobs_inserted int not null default 0,
  status text not null default 'ok' check (status in ('ok', 'partial', 'failed'))
);
create index idx_hunt_runs_started on hunt_runs (started_at desc);

-- ============ SOURCE RUNS: per-source heartbeat ============
create table source_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  ran_at timestamptz not null default now(),
  ingested int not null default 0,
  errors int not null default 0,
  note text
);
create index idx_source_runs_source_ran on source_runs (source, ran_at desc);
