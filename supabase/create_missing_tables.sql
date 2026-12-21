-- =============================================================================
-- Example Agency FUNDS TRACKER: ADD MISSING PHYSICAL TABLES IN SUPABASE
-- Tables created: team_members, auth_otps, user_passkeys (and team_member view)
-- Completely ADDITIVE script (ZERO destructive DROP commands)
-- =============================================================================

-- Enable pgcrypto for UUID generation
create extension if not exists "pgcrypto";

-- =============================================================================
-- 1. TEAM MEMBERS TABLE (public.team_members)
-- =============================================================================
create table if not exists public.team_members (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  email text not null unique,
  role text not null default 'Account Manager',
  status text not null default 'active' check (status in ('active', 'invited', 'pending')),
  invited_by text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Indices
create index if not exists idx_team_members_email on public.team_members (lower(email));
create index if not exists idx_team_members_status on public.team_members (status);

-- Singular alias view 'team_member' for backward compatibility
create or replace view public.team_member as select * from public.team_members;

-- Seed Initial Team Members (Always Active)
insert into public.team_members (name, email, role, status)
values
  ('Admin User', 'user5@example.com', 'Admin', 'active'),
  ('Admin User', 'user5@example.com', 'Admin', 'active'),
  ('Management Team', 'user9@example.com', 'Management', 'active'),
  ('Accounts Team', 'user10@example.com', 'Account Manager', 'active')
on conflict (email) do update set status = 'active';

-- =============================================================================
-- 2. AUTH OTPS TABLE (public.auth_otps)
-- =============================================================================
create table if not exists public.auth_otps (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  code text not null,
  expires_at timestamp with time zone not null,
  attempts integer not null default 0,
  created_at timestamp with time zone default now()
);

-- Indices
create index if not exists idx_auth_otps_email on public.auth_otps (lower(email));
create index if not exists idx_auth_otps_expires on public.auth_otps (expires_at);

-- =============================================================================
-- 3. USER PASSKEYS TABLE (public.user_passkeys)
-- =============================================================================
create table if not exists public.user_passkeys (
  id text primary key, -- Base64URL Credential ID
  email text not null,
  device_name text,
  public_key text not null,
  counter integer default 0,
  created_at timestamp with time zone default now(),
  last_used_at timestamp with time zone
);

-- Indices
create index if not exists idx_user_passkeys_email on public.user_passkeys (lower(email));

-- =============================================================================
-- 4. ROW LEVEL SECURITY (RLS) POLICIES (Zero-Drop Additive)
-- =============================================================================
alter table public.team_members enable row level security;
alter table public.auth_otps enable row level security;
alter table public.user_passkeys enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'team_members' and policyname = 'team_members_public_access') then
    create policy team_members_public_access on public.team_members for all using (true) with check (true);
  end if;

  if not exists (select 1 from pg_policies where tablename = 'auth_otps' and policyname = 'auth_otps_public_access') then
    create policy auth_otps_public_access on public.auth_otps for all using (true) with check (true);
  end if;

  if not exists (select 1 from pg_policies where tablename = 'user_passkeys' and policyname = 'user_passkeys_public_access') then
    create policy user_passkeys_public_access on public.user_passkeys for all using (true) with check (true);
  end if;
end $$;

-- =============================================================================
-- 5. CLIENTS TABLE ENHANCEMENTS
-- =============================================================================
alter table public.clients add column if not exists client_emails text[] default '{}'::text[];

-- =============================================================================
-- 6. REALTIME PUBLICATION
-- =============================================================================
alter publication supabase_realtime add table public.team_members;
