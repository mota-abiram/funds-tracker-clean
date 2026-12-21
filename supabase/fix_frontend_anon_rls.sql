-- =============================================================================
-- FIX FRONTEND RLS POLICY: ALLOW READ ACCESS FOR DASHBOARD CLIENTS & SPEND DATA
-- Project: your-project-ref.supabase.co
-- Description:
--   Commit 8d016331 restricted clients and spend_snapshots to 'to authenticated'.
--   Because the frontend SPA uses the public anon key and local storage session
--   for OTP login, Supabase was returning 0 rows, causing the dashboard to show 0s.
--   This migration restores SELECT access to anon & authenticated for read-only
--   dashboard views while keeping sensitive tables (agency_settings, team_members)
--   strictly guarded.
-- =============================================================================

begin;

-- 1. Table: CLIENTS (Read-only for dashboard view)
drop policy if exists "clients_authenticated_select" on public.clients;
drop policy if exists "clients_anon_select" on public.clients;

create policy "clients_anon_select"
  on public.clients
  for select
  to anon, authenticated
  using (true);

-- 2. Table: SPEND_SNAPSHOTS (Read-only for dashboard cards and charts)
drop policy if exists "spend_snapshots_authenticated_select" on public.spend_snapshots;
drop policy if exists "spend_snapshots_anon_select" on public.spend_snapshots;

create policy "spend_snapshots_anon_select"
  on public.spend_snapshots
  for select
  to anon, authenticated
  using (true);

-- 3. Table: PAYMENTS (Read-only for client payment history)
drop policy if exists "payments_authenticated_select" on public.payments;
drop policy if exists "payments_anon_select" on public.payments;

create policy "payments_anon_select"
  on public.payments
  for select
  to anon, authenticated
  using (true);

-- 4. Table: ALERTS (Read-only for alert banners)
drop policy if exists "alerts_authenticated_select" on public.alerts;
drop policy if exists "alerts_anon_select" on public.alerts;

create policy "alerts_anon_select"
  on public.alerts
  for select
  to anon, authenticated
  using (true);

commit;
