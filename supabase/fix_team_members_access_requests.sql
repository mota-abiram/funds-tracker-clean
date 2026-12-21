-- =============================================================================
-- FIX ROW LEVEL SECURITY (RLS) FOR STAFF ACCESS REQUESTS & TEAM MEMBERS
-- Project: your-project-ref.supabase.co
-- Description:
--   Permits unauthenticated and newly signed-in staff to submit their access
--   requests (status = 'pending') directly to public.team_members.
--   Allows administrators to view all members (active, invited, pending) from the SPA.
-- =============================================================================

begin;

-- Ensure table has RLS enabled
alter table if exists public.team_members enable row level security;

-- 1. Allow any user (anon or authenticated) to submit a pending access request
drop policy if exists "team_members_anon_request_access" on public.team_members;
create policy "team_members_anon_request_access"
  on public.team_members
  for insert
  to anon, authenticated
  with check (status = 'pending');

-- 2. Allow anon & authenticated to read team members for access verification and settings management
drop policy if exists "team_members_anon_select" on public.team_members;
create policy "team_members_anon_select"
  on public.team_members
  for select
  to anon, authenticated
  using (true);

-- 3. Allow users to update their own pending request
drop policy if exists "team_members_anon_update_pending" on public.team_members;
create policy "team_members_anon_update_pending"
  on public.team_members
  for update
  to anon, authenticated
  using (status = 'pending')
  with check (status = 'pending');

-- 4. Allow authenticated users (staff & admins) full manage rights
drop policy if exists "team_members_authenticated_manage" on public.team_members;
create policy "team_members_authenticated_manage"
  on public.team_members
  for all
  to authenticated
  using (true)
  with check (true);

commit;

