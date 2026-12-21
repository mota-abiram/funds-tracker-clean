-- ============================================================================
-- Example Agency FUNDS TRACKER: SUPABASE SCHEMA MIGRATION
-- ============================================================================
-- Run this script in the Supabase SQL Editor (Dashboard > SQL Editor > New query).
-- This schema maps 1:1 with existing Firestore collections to ensure zero data loss.
-- ============================================================================

-- 1. Clients Table
create table if not exists public.clients (
  id text primary key, -- Preserves original Firestore doc.id
  name text not null,
  slug text,
  google_ads_customer_id text,
  meta_ad_account_ids text[] default '{}'::text[],
  meta_access_token text,
  alert_threshold_days numeric default 10,
  low_balance_threshold numeric default 5,
  google_available_funds numeric,
  google_billing_type text check (google_billing_type in ('prepaid', 'postpaid')),
  meta_available_funds numeric,
  meta_billing_type text check (meta_billing_type in ('prepaid', 'postpaid')),
  alert_contacts jsonb default '{}'::jsonb,
  alert_phone_numbers text[] default '{}'::text[],
  is_active boolean default true,
  status text default 'active' check (status in ('active', 'deactivated', 'paused')),
  last_top_up_date text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Idempotent column additions for existing installations
alter table public.clients add column if not exists status text default 'active' check (status in ('active', 'deactivated', 'paused'));
alter table public.clients add column if not exists last_top_up_date text;
alter table public.clients add column if not exists client_emails text[] default '{}'::text[];

-- Index for client listing and search
create index if not exists idx_clients_name on public.clients (name asc);
create index if not exists idx_clients_slug on public.clients (slug);
create index if not exists idx_clients_is_active on public.clients (is_active);

-- 2. Client Payments Table (maps from Firestore subcollection clients/{id}/payments)
create table if not exists public.payments (
  id text primary key, -- Preserves Firestore payment doc.id
  client_id text not null references public.clients(id) on delete cascade,
  platform text not null check (platform in ('google', 'meta')),
  amount numeric not null default 0,
  date text not null,
  method text,
  notes text,
  created_at timestamptz default now()
);

-- Index for payment lookups by client
create index if not exists idx_payments_client_id on public.payments (client_id, date desc, created_at desc);

-- 3. Spend Snapshots Table (maps from Firestore spendSnapshots collection)
create table if not exists public.spend_snapshots (
  id text primary key, -- Preserves Firestore spendSnapshot doc.id
  client_id text not null references public.clients(id) on delete cascade,
  platform text not null check (platform in ('google', 'meta')),
  date text not null,
  available_funds numeric default 0,
  daily_budget numeric default 0,
  effective_daily_burn numeric,
  days_remaining numeric,
  monthly_spend numeric default 0,
  today_spend numeric default 0,
  account_type text default 'prepaid',
  campaigns jsonb default '[]'::jsonb,
  billing jsonb default null,
  updated_at timestamptz default now()
);

-- Index for real-time live feeds and latest snapshot queries
create index if not exists idx_spend_snapshots_updated on public.spend_snapshots (updated_at desc);
create index if not exists idx_spend_snapshots_client_platform on public.spend_snapshots (client_id, platform, updated_at desc);

-- 4. Alerts Table (maps from Firestore alerts collection)
create table if not exists public.alerts (
  id text primary key,
  client_id text references public.clients(id) on delete cascade,
  platform text,
  severity text check (severity in ('critical', 'warning', 'untouched', 'info')),
  message text not null,
  created_at timestamptz default now()
);

create index if not exists idx_alerts_created on public.alerts (created_at desc);

-- 5. Sync Triggers Table (maps from Firestore syncTriggers collection)
create table if not exists public.sync_triggers (
  id text primary key default gen_random_uuid()::text,
  client_id text,
  platform text,
  status text default 'pending',
  created_at timestamptz default now()
);

-- 6. Agency Settings Table (maps from Firestore agencySettings collection)
create table if not exists public.agency_settings (
  id text primary key, -- e.g. 'notifications'
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now()
);

-- 7. Authorized Team Members & Access Invites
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

create index if not exists idx_team_members_email on public.team_members (lower(email));
create index if not exists idx_team_members_status on public.team_members (status);

-- Seed Initial 3 Core Members
insert into public.team_members (name, email, role, status)
values
  ('Admin User', 'user5@example.com', 'Admin', 'active'),
  ('Management Team', 'user9@example.com', 'Management', 'active'),
  ('Accounts Team', 'user10@example.com', 'Account Manager', 'active')
on conflict (email) do update set status = 'active';

-- ============================================================================
-- 8. AUTH OTPS & 2-STEP VERIFICATION
-- ============================================================================
create table if not exists public.auth_otps (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  code text not null,
  expires_at timestamp with time zone not null,
  attempts integer not null default 0,
  created_at timestamp with time zone default now()
);

create index if not exists idx_auth_otps_email on public.auth_otps(lower(email));

-- ============================================================================
-- 9. USER PASSKEYS (WEBAUTHN / FIDO2)
-- ============================================================================
create table if not exists public.user_passkeys (
  id text primary key, -- Credential ID string
  email text not null,
  device_name text,
  public_key text not null,
  counter integer default 0,
  created_at timestamp with time zone default now(),
  last_used_at timestamp with time zone
);

create index if not exists idx_user_passkeys_email on public.user_passkeys(lower(email));

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================
-- Enable RLS on all tables
alter table public.clients enable row level security;
alter table public.payments enable row level security;
alter table public.spend_snapshots enable row level security;
alter table public.alerts enable row level security;
alter table public.sync_triggers enable row level security;
alter table public.agency_settings enable row level security;
alter table public.team_members enable row level security;
alter table public.auth_otps enable row level security;
alter table public.user_passkeys enable row level security;

-- 1. TEAM_MEMBERS: Only authenticated users can view or modify team records
create policy "team_members_authenticated_select" on public.team_members for select to authenticated using (true);
create policy "team_members_authenticated_manage" on public.team_members for all to authenticated using (true) with check (true);

-- 2. AGENCY_SETTINGS: Only authenticated users can access settings & credentials
create policy "agency_settings_authenticated_select" on public.agency_settings for select to authenticated using (true);
create policy "agency_settings_authenticated_manage" on public.agency_settings for all to authenticated using (true) with check (true);

-- 3. CLIENTS: Only authenticated users can access client accounts and budgets
create policy "clients_authenticated_select" on public.clients for select to authenticated using (true);
create policy "clients_authenticated_manage" on public.clients for all to authenticated using (true) with check (true);

-- 4. PAYMENTS: Only authenticated users can access top-up and payment history
create policy "payments_authenticated_select" on public.payments for select to authenticated using (true);
create policy "payments_authenticated_manage" on public.payments for all to authenticated using (true) with check (true);

-- 5. SPEND_SNAPSHOTS: Only authenticated users can access ad spend records
create policy "spend_snapshots_authenticated_select" on public.spend_snapshots for select to authenticated using (true);
create policy "spend_snapshots_authenticated_manage" on public.spend_snapshots for all to authenticated using (true) with check (true);

-- 6. ALERTS: Only authenticated users can view and acknowledge alerts
create policy "alerts_authenticated_select" on public.alerts for select to authenticated using (true);
create policy "alerts_authenticated_manage" on public.alerts for all to authenticated using (true) with check (true);

-- 7. SYNC_TRIGGERS: Only authenticated users can queue sync requests
create policy "sync_triggers_authenticated_select" on public.sync_triggers for select to authenticated using (true);
create policy "sync_triggers_authenticated_manage" on public.sync_triggers for all to authenticated using (true) with check (true);

-- 8. AUTH_OTPS: Allow anonymous insertion for OTP dispatch; deny anonymous selects (protect codes)
create policy "auth_otps_anon_insert" on public.auth_otps for insert to anon, authenticated with check (true);
create policy "auth_otps_authenticated_manage" on public.auth_otps for all to authenticated using (true) with check (true);

-- 9. USER_PASSKEYS: Only authenticated users can view/manage device passkeys
create policy "user_passkeys_authenticated_manage" on public.user_passkeys for all to authenticated using (true) with check (true);

-- ============================================================================
-- REALTIME SUBSCRIPTIONS
-- ============================================================================
-- Enable real-time websocket broadcasts on relevant tables
begin;
  -- Drop if already exists to prevent duplicate error
  drop publication if exists supabase_realtime;
  create publication supabase_realtime for table 
    public.clients, 
    public.spend_snapshots, 
    public.payments, 
    public.alerts,
    public.sync_triggers,
    public.team_members;
commit;

