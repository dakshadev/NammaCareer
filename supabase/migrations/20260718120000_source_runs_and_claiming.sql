-- Claiming statuses so cron + inline drains never double-process
alter table jobs drop constraint if exists jobs_status_check;
alter table jobs add constraint jobs_status_check check (status in (
  'pending',
  'parsed_claiming',
  'parsed',
  'evaluated_claiming',
  'evaluated',
  'in_review',
  'approved',
  'declined',
  'applied',
  'interview',
  'offer',
  'closed',
  'error'
));

-- Per-source heartbeat / run history
create table if not exists source_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  ran_at timestamptz not null default now(),
  ingested int not null default 0,
  errors int not null default 0,
  note text
);

create index if not exists idx_source_runs_source_ran
  on source_runs (source, ran_at desc);
