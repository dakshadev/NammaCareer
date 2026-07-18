-- Paste into Supabase SQL Editor and Run.
-- Hunt runs + expand jobs.source for Job Hunter.

alter table jobs drop constraint if exists jobs_source_check;
alter table jobs add constraint jobs_source_check check (source in (
  'email',
  'notion_watchlist',
  'search',
  'manual',
  'hunter_ats',
  'hunter_web',
  'hunter_search'
));

create table if not exists hunt_runs (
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

create index if not exists idx_hunt_runs_started on hunt_runs (started_at desc);
