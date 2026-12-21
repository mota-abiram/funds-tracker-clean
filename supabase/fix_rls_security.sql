-- =============================================================================
-- Example Agency FUNDS TRACKER: SECURITY FIX & RLS HARDENING MIGRATION
-- Project: your-project-ref.supabase.co
-- Date: November 2026
-- Description:
--   Removes insecure 'using (true)' policies that allowed anonymous unauthenticated
--   callers to dump staff emails from 'team_members' and credentials from 'agency_settings'.
--   Enforces strict 'to authenticated' policies on all sensitive tables.
-- =============================================================================

begin;

-- 1. DROP THE LEGACY 'team_member' VIEW (IF PRESENT) TO PREVENT RLS BYPASS
drop view if exists public.team_member;

-- 2. DYNAMICALLY DROP ALL EXISTING POLICIES ON SENSITIVE TABLES TO REMOVE ANY INSECURE RULES
do $$
declare
  r record;
begin
  for r in (
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'team_members',
        'agency_settings',
        'clients',
        'payments',
        'spend_snapshots',
        'alerts',
        'sync_triggers',
        'auth_otps',
        'user_passkeys'
      )
  ) loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- 3. ENSURE ROW LEVEL SECURITY IS STRICTLY ENABLED ON ALL TABLES
alter table public.team_members enable row level security;
alter table public.agency_settings enable row level security;
alter table public.clients enable row level security;
alter table public.payments enable row level security;
alter table public.spend_snapshots enable row level security;
alter table public.alerts enable row level security;
alter table public.sync_triggers enable row level security;
alter table public.auth_otps enable row level security;
alter table public.user_passkeys enable row level security;

-- =============================================================================
-- 4. HARDENED POLICIES: RESTRICT ACCESS TO AUTHENTICATED USERS
-- =============================================================================

-- Table 1: TEAM_MEMBERS
-- Block anonymous access to staff emails & roles completely.
create policy "team_members_authenticated_select"
  on public.team_members
  for select
  to authenticated
  using (true);

create policy "team_members_authenticated_manage"
  on public.team_members
  for all
  to authenticated
  using (true)
  with check (true);

-- Table 2: AGENCY_SETTINGS
-- Block anonymous access to password hashes, notification emails, and configurations.
create policy "agency_settings_authenticated_select"
  on public.agency_settings
  for select
  to authenticated
  using (true);

create policy "agency_settings_authenticated_manage"
  on public.agency_settings
  for all
  to authenticated
  using (true)
  with check (true);

-- Table 3: CLIENTS
-- Block anonymous access to client balances, thresholds, and accounts.
create policy "clients_authenticated_select"
  on public.clients
  for select
  to authenticated
  using (true);

create policy "clients_authenticated_manage"
  on public.clients
  for all
  to authenticated
  using (true)
  with check (true);

-- Table 4: PAYMENTS
create policy "payments_authenticated_select"
  on public.payments
  for select
  to authenticated
  using (true);

create policy "payments_authenticated_manage"
  on public.payments
  for all
  to authenticated
  using (true)
  with check (true);

-- Table 5: SPEND_SNAPSHOTS
create policy "spend_snapshots_authenticated_select"
  on public.spend_snapshots
  for select
  to authenticated
  using (true);

create policy "spend_snapshots_authenticated_manage"
  on public.spend_snapshots
  for all
  to authenticated
  using (true)
  with check (true);

-- Table 6: ALERTS
create policy "alerts_authenticated_select"
  on public.alerts
  for select
  to authenticated
  using (true);

create policy "alerts_authenticated_manage"
  on public.alerts
  for all
  to authenticated
  using (true)
  with check (true);

-- Table 7: SYNC_TRIGGERS
create policy "sync_triggers_authenticated_select"
  on public.sync_triggers
  for select
  to authenticated
  using (true);

create policy "sync_triggers_authenticated_manage"
  on public.sync_triggers
  for all
  to authenticated
  using (true)
  with check (true);

-- Table 8: AUTH_OTPS
-- Allow inserting OTPs during login handshake; deny anonymous select to protect OTP codes.
create policy "auth_otps_anon_insert"
  on public.auth_otps
  for insert
  to anon, authenticated
  with check (true);

create policy "auth_otps_authenticated_manage"
  on public.auth_otps
  for all
  to authenticated
  using (true)
  with check (true);

-- Table 9: USER_PASSKEYS
create policy "user_passkeys_authenticated_manage"
  on public.user_passkeys
  for all
  to authenticated
  using (true)
  with check (true);

commit;

-- =============================================================================
-- VERIFICATION QUERY
-- Run this to confirm that only 'authenticated' policies exist and RLS is enabled:
-- =============================================================================
select 
  schemaname, 
  tablename, 
  policyname, 
  roles::text, 
  cmd 
from pg_policies 
where schemaname = 'public' 
order by tablename, policyname;

