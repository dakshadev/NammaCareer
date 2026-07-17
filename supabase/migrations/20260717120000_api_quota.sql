create table api_quota (
  id uuid primary key default gen_random_uuid(),
  called_at timestamptz default now(),
  kind text not null check (kind in ('auto','manual')),
  query text
);
