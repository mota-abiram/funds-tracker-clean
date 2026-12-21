-- Budget thresholds: monthly cap on budget added (payments) per platform.
alter table public.clients add column if not exists google_budget_threshold numeric;
alter table public.clients add column if not exists meta_budget_threshold numeric;
alter table public.clients add column if not exists budget_warn_percent numeric default 90;
alter table public.clients add column if not exists budget_alert_state jsonb default '{}'::jsonb;

create table if not exists public.budget_threshold_logs (
  id text primary key,
  client_id text not null references public.clients(id) on delete cascade,
  platform text not null check (platform in ('google', 'meta')),
  old_value numeric,
  new_value numeric,
  changed_by text,
  created_at timestamptz default now()
);
create index if not exists idx_budget_logs_client on public.budget_threshold_logs (client_id, created_at desc);

alter table public.budget_threshold_logs enable row level security;
drop policy if exists "budget_logs_select" on public.budget_threshold_logs;
create policy "budget_logs_select" on public.budget_threshold_logs for select to anon, authenticated using (true);
-- Writes happen only through the API server (service role).
