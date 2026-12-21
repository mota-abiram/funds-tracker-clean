import { createClient } from "@supabase/supabase-js";
import { Client, SpendSnapshot, ClientStatus } from "../hooks/useClients";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || "";

/**
 * Checks if Supabase credentials have been configured with a valid URL and key.
 */
export function isSupabaseConfigured(): boolean {
  return (
    Boolean(supabaseUrl) &&
    Boolean(supabaseAnonKey) &&
    !supabaseUrl.includes("your-project") &&
    !supabaseAnonKey.includes("your-supabase-anon-key")
  );
}

// Fallback dummy credentials when not yet set up to prevent initialization crashes
const validUrl = isSupabaseConfigured() ? supabaseUrl : "https://placeholder-domain.supabase.co";
const validKey = isSupabaseConfigured() ? supabaseAnonKey : "placeholder-anon-key";

export const supabase = createClient(validUrl, validKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});

export interface SupabasePayment {
  id: string;
  client_id: string;
  platform: "google" | "meta";
  amount: number;
  date: string;
  method?: string;
  notes?: string;
  created_at?: string;
  created_by?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Type Mappers (PostgreSQL snake_case <-> Application camelCase)
// ─────────────────────────────────────────────────────────────────────────────

export function mapClientFromSupabase(row: any): Client {
  const status: ClientStatus = row.status
    ? row.status
    : row.is_active === false
    ? "deactivated"
    : "active";

  return {
    id: row.id,
    name: row.name,
    slug: row.slug || row.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    googleAdsCustomerId: row.google_ads_customer_id || "",
    metaAdAccountIds: row.meta_ad_account_ids || [],
    metaAccessToken: row.meta_access_token || undefined,
    alertThresholdDays: Number(row.alert_threshold_days || 10),
    lowBalanceThreshold: row.low_balance_threshold ? Number(row.low_balance_threshold) : 5,
    isActive: status === "active",
    status,
    lastTopUpDate: row.last_top_up_date || undefined,
    googleAvailableFunds: row.google_available_funds !== null ? Number(row.google_available_funds) : undefined,
    googleBillingType: row.google_billing_type || undefined,
    metaAvailableFunds: row.meta_available_funds !== null ? Number(row.meta_available_funds) : undefined,
    metaBillingType: row.meta_billing_type || undefined,
    alertContacts: row.alert_contacts || {},
    alertPhoneNumbers: row.alert_phone_numbers || [],
    googleBudgetThreshold: row.google_budget_threshold == null ? undefined : Number(row.google_budget_threshold),
    metaBudgetThreshold: row.meta_budget_threshold == null ? undefined : Number(row.meta_budget_threshold),
    budgetWarnPercent: row.budget_warn_percent == null ? 90 : Number(row.budget_warn_percent),
    clientEmails: row.client_emails || (row.alert_contacts && row.alert_contacts.clientEmails) || [],
    // Provide a Firestore-compatible Timestamp shim so existing components work unchanged
    createdAt: {
      seconds: row.created_at ? Math.floor(new Date(row.created_at).getTime() / 1000) : Math.floor(Date.now() / 1000),
      nanoseconds: 0,
      toDate: () => new Date(row.created_at || Date.now()),
    } as any,
  };
}

export function mapClientToSupabase(client: Partial<Client>): Record<string, any> {
  const row: Record<string, any> = {};
  if (client.id !== undefined) row.id = client.id;
  if (client.name !== undefined) row.name = client.name;
  if (client.slug !== undefined) row.slug = client.slug;
  if (client.googleAdsCustomerId !== undefined) row.google_ads_customer_id = client.googleAdsCustomerId;
  if (client.metaAdAccountIds !== undefined) row.meta_ad_account_ids = client.metaAdAccountIds;
  if (client.metaAccessToken !== undefined) row.meta_access_token = client.metaAccessToken;
  if (client.alertThresholdDays !== undefined) row.alert_threshold_days = client.alertThresholdDays;
  if (client.lowBalanceThreshold !== undefined) row.low_balance_threshold = client.lowBalanceThreshold;
  if (client.isActive !== undefined) row.is_active = client.isActive;
  if (client.status !== undefined) row.status = client.status;
  if (client.lastTopUpDate !== undefined) row.last_top_up_date = client.lastTopUpDate;
  if (client.googleAvailableFunds !== undefined) row.google_available_funds = client.googleAvailableFunds;
  if (client.googleBillingType !== undefined) row.google_billing_type = client.googleBillingType;
  if (client.metaAvailableFunds !== undefined) row.meta_available_funds = client.metaAvailableFunds;
  if (client.metaBillingType !== undefined) row.meta_billing_type = client.metaBillingType;
  if (client.alertContacts !== undefined) row.alert_contacts = client.alertContacts;
  if (client.alertPhoneNumbers !== undefined) row.alert_phone_numbers = client.alertPhoneNumbers;
  if (client.clientEmails !== undefined) {
    row.alert_contacts = {
      ...(row.alert_contacts || client.alertContacts || {}),
      clientEmails: client.clientEmails,
    };
  }
  row.updated_at = new Date().toISOString();
  return row;
}

export function mapSnapshotFromSupabase(row: any): SpendSnapshot {
  return {
    id: row.id,
    clientId: row.client_id,
    platform: row.platform,
    date: row.date,
    availableFunds: Number(row.available_funds || 0),
    dailyBudget: Number(row.daily_budget || 0),
    effectiveDailyBurn: row.effective_daily_burn !== null ? Number(row.effective_daily_burn) : undefined,
    daysRemaining: row.days_remaining !== null ? Number(row.days_remaining) : null,
    monthlySpend: Number(row.monthly_spend || 0),
    todaySpend: row.today_spend !== null ? Number(row.today_spend) : undefined,
    accountType: row.account_type || "prepaid",
    syncInfo: row.sync_info || null,
    campaigns: row.campaigns || [],
    billing: row.billing || null,
    updatedAt: {
      seconds: row.updated_at ? Math.floor(new Date(row.updated_at).getTime() / 1000) : Math.floor(Date.now() / 1000),
      nanoseconds: 0,
      toDate: () => new Date(row.updated_at || Date.now()),
    } as any,
  };
}

export function mapSnapshotToSupabase(snap: Partial<SpendSnapshot>): Record<string, any> {
  const row: Record<string, any> = {};
  if (snap.id !== undefined) row.id = snap.id;
  if (snap.clientId !== undefined) row.client_id = snap.clientId;
  if (snap.platform !== undefined) row.platform = snap.platform;
  if (snap.date !== undefined) row.date = snap.date;
  if (snap.availableFunds !== undefined) row.available_funds = snap.availableFunds;
  if (snap.dailyBudget !== undefined) row.daily_budget = snap.dailyBudget;
  if (snap.effectiveDailyBurn !== undefined) row.effective_daily_burn = snap.effectiveDailyBurn;
  if (snap.daysRemaining !== undefined) row.days_remaining = snap.daysRemaining;
  if (snap.monthlySpend !== undefined) row.monthly_spend = snap.monthlySpend;
  if (snap.todaySpend !== undefined) row.today_spend = snap.todaySpend;
  if (snap.accountType !== undefined) row.account_type = snap.accountType;
  if (snap.campaigns !== undefined) row.campaigns = snap.campaigns;
  if (snap.billing !== undefined) row.billing = snap.billing;
  row.updated_at = new Date().toISOString();
  return row;
}

// ─────────────────────────────────────────────────────────────────────────────
// Real-time Supabase Service Methods
// ─────────────────────────────────────────────────────────────────────────────

export const isDuplicateOrDeprecatedClient = (c: { slug?: string; name?: string; id?: string }): boolean => {
  return (
    c.id === "tquepBzryPy1EMrdAtCD" ||
    (c.slug ? c.slug.includes("deprecated") : false) ||
    (c.name ? c.name.toLowerCase().includes("duplicate") : false)
  );
};

export async function getSupabaseClients(): Promise<Client[]> {
  const { data, error } = await supabase
    .from("clients")
    .select("*")
    .order("name", { ascending: true });

  if (error) throw error;
  return (data || []).map(mapClientFromSupabase).filter((c) => !isDuplicateOrDeprecatedClient(c));
}

export async function getSupabaseSnapshots(limitCount = 300): Promise<SpendSnapshot[]> {
  const { data, error } = await supabase
    .from("spend_snapshots")
    .select("*")
    .order("updated_at", { ascending: false })
    .limit(limitCount);

  if (error) throw error;
  return (data || []).map(mapSnapshotFromSupabase);
}

export async function getSupabaseClientSnapshots(clientId: string, limitCount = 60): Promise<SpendSnapshot[]> {
  const { data, error } = await supabase
    .from("spend_snapshots")
    .select("*")
    .eq("client_id", clientId)
    .order("updated_at", { ascending: false })
    .limit(limitCount);

  if (error) throw error;
  return (data || []).map(mapSnapshotFromSupabase).reverse();
}

export async function getSupabasePayments(clientId: string): Promise<any[]> {
  const { data, error } = await supabase
    .from("payments")
    .select("*")
    .eq("client_id", clientId)
    .order("date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data || []).map((row) => ({
    id: row.id,
    platform: row.platform,
    amount: Number(row.amount),
    date: row.date,
    method: row.method || "manual",
    notes: row.notes || "",
    createdBy: row.created_by || "",
  }));
}

const API_KEY = import.meta.env.VITE_FUNDS_TRACKER_API_KEY ?? "";

async function apiRequest<T = any>(path: string, method: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: { "x-api-key": API_KEY, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Error("Could not reach the API server. Please try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data as T;
}

export interface BudgetStatusEntry {
  added: number;
  cap: number | null;
  level: "none" | "warn" | "exceeded";
}
export interface BudgetStatus {
  google: BudgetStatusEntry;
  meta: BudgetStatusEntry;
  combined: BudgetStatusEntry;
}
export interface PaymentWriteResult {
  id: string;
  availableFunds?: number;
  budget: BudgetStatus | null;
}

/** Payments are written through the API server (service role); the anon key is read-only under RLS. */
export async function addSupabasePayment(payment: {
  clientId: string;
  platform: "google" | "meta";
  amount: number;
  date: string;
  method?: string;
  notes?: string;
  /** Name of the staff member logging the payment. */
  createdBy?: string;
  /** Fallback balance when the client row has no stored funds yet. */
  fundsBase?: number;
}): Promise<PaymentWriteResult> {
  const data = await apiRequest("/api/v1/payments", "POST", {
    client_id: payment.clientId,
    platform: payment.platform,
    amount: payment.amount,
    date: payment.date,
    method: payment.method || "manual",
    notes: payment.notes || "",
    created_by: payment.createdBy,
    funds_base: payment.fundsBase,
  });
  return { id: data.payment.id, availableFunds: data.availableFunds, budget: data.budget ?? null };
}

export async function updateSupabasePayment(
  id: string,
  updates: {
    amount?: number;
    date?: string;
    method?: string;
    notes?: string;
    fundsBase?: number;
  }
): Promise<PaymentWriteResult> {
  const { fundsBase, ...rest } = updates;
  const data = await apiRequest(`/api/v1/payments/${encodeURIComponent(id)}`, "PUT", {
    ...rest,
    funds_base: fundsBase,
  });
  return { id, availableFunds: data.availableFunds, budget: data.budget ?? null };
}

export async function deleteSupabasePayment(id: string, fundsBase?: number): Promise<PaymentWriteResult> {
  const qs = fundsBase !== undefined ? `?funds_base=${encodeURIComponent(String(fundsBase))}` : "";
  const data = await apiRequest(`/api/v1/payments/${encodeURIComponent(id)}${qs}`, "DELETE");
  return { id, availableFunds: data.availableFunds, budget: data.budget ?? null };
}

export interface BudgetThresholdLog {
  id: string;
  platform: "google" | "meta";
  oldValue: number | null;
  newValue: number | null;
  changedBy: string;
  createdAt: string;
}

export async function getBudgetLogs(clientId: string): Promise<BudgetThresholdLog[]> {
  const data = await apiRequest(`/api/v1/clients/${encodeURIComponent(clientId)}/budget-logs`, "GET");
  return (data.logs || []).map((r: any) => ({
    id: r.id,
    platform: r.platform,
    oldValue: r.old_value == null ? null : Number(r.old_value),
    newValue: r.new_value == null ? null : Number(r.new_value),
    changedBy: r.changed_by || "staff",
    createdAt: r.created_at,
  }));
}

export async function saveBudgetThresholds(
  clientId: string,
  input: { google?: number | null; meta?: number | null; warnPercent?: number; changedBy?: string }
): Promise<void> {
  await apiRequest(`/api/v1/clients/${encodeURIComponent(clientId)}/budget-thresholds`, "PUT", input);
}

export async function saveSupabaseClient(client: Partial<Client>): Promise<string> {
  const payload = mapClientToSupabase(client);
  if (!payload.id) {
    payload.id = `cli_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    payload.created_at = new Date().toISOString();
  }

  // Ensure clientEmails are preserved inside alert_contacts JSONB
  if (client.clientEmails !== undefined) {
    payload.alert_contacts = {
      ...(payload.alert_contacts || {}),
      clientEmails: client.clientEmails,
    };
  }
  // Remove non-existent schema column
  delete payload.client_emails;

  const { error } = await supabase.from("clients").upsert(payload, { onConflict: "id" });
  if (error) {
    if (error.message?.includes("client_emails") || (error as any).code === "42703") {
      delete payload.client_emails;
      const retry = await supabase.from("clients").upsert(payload, { onConflict: "id" });
      if (retry.error) throw retry.error;
      return payload.id;
    }
    throw error;
  }
  return payload.id;
}

export async function updateSupabaseClient(id: string, updates: Partial<Client>): Promise<void> {
  const payload = mapClientToSupabase(updates);
  delete payload.id;

  // Dual-write clientEmails into alert_contacts JSONB as a seamless fallback
  if (updates.clientEmails !== undefined) {
    try {
      const { data: current } = await supabase.from("clients").select("alert_contacts").eq("id", id).maybeSingle();
      const existingContacts = current?.alert_contacts || {};
      payload.alert_contacts = { ...existingContacts, clientEmails: updates.clientEmails };
    } catch {}
  }
  delete payload.client_emails;

  const { error } = await supabase.from("clients").update(payload).eq("id", id);
  if (error) {
    // If client_emails column is not yet migrated in database, retry safely without that specific column
    if (error.message?.includes("client_emails") || (error as any).code === "42703") {
      delete payload.client_emails;
      const retry = await supabase.from("clients").update(payload).eq("id", id);
      if (retry.error) throw retry.error;
      return;
    }
    throw error;
  }
}

export async function deleteSupabaseClient(id: string): Promise<void> {
  try {
    await fetch(`/api/v1/clients/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { "x-api-key": import.meta.env.VITE_FUNDS_TRACKER_API_KEY ?? "" },
    });
  } catch {}

  try {
    await supabase.from("spend_snapshots").delete().eq("client_id", id);
    await supabase.from("payments").delete().eq("client_id", id);
    await supabase.from("alerts").delete().eq("client_id", id);
    await supabase.from("clients").delete().eq("id", id);
  } catch {}
}

export async function addSupabaseSyncTrigger(platform?: string, clientId?: string): Promise<string> {
  const id = `trg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const { error } = await supabase.from("sync_triggers").insert({
    id,
    client_id: clientId || null,
    platform: platform || "all",
    status: "pending",
    created_at: new Date().toISOString(),
  });

  if (error) throw error;
  return id;
}

export async function triggerPlatformSync(platform = "all", clientId?: string): Promise<{ success: boolean; msg: string }> {
  // 1. Try local dev server endpoint (/api/trigger-sync) if running locally via Vite
  try {
    const res = await fetch("/api/trigger-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform, clientId }),
    });
    if (res.ok) {
      await res.json();
      return { success: true, msg: "Live sync completed! Platform figures updated." };
    }
  } catch (_) {}

  // 2. Queue into Supabase sync_triggers table
  await addSupabaseSyncTrigger(platform, clientId);
  return { success: true, msg: "Sync queued in Supabase." };
}

/**
 * Updates a client's status to 'active', 'deactivated', or 'paused'.
 * Synchronizes to both Supabase and Firestore with automatic fallback.
 */
export async function updateClientStatus(
  id: string,
  status: ClientStatus
): Promise<void> {
  const isActive = status === "active";
  const useSupabase = isSupabaseConfigured();

  if (useSupabase) {
    try {
      const { error } = await supabase
        .from("clients")
        .update({
          status,
          is_active: isActive,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id);

      if (error) {
        // Fallback if status column not yet added in Supabase PostgreSQL schema
        console.warn("Could not set status column in Supabase, updating is_active:", error.message);
        await supabase
          .from("clients")
          .update({
            is_active: isActive,
            updated_at: new Date().toISOString(),
          })
          .eq("id", id);
      }
    } catch (sbErr) {
      console.error("Supabase client status update failed:", sbErr);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Team Members & Access Permissions
// ─────────────────────────────────────────────────────────────────────────────

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: string;
  status: "active" | "invited" | "pending";
  invitedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export const INITIAL_ALLOWED_EMAILS: string[] = [
  "user5@example.com",
  "user3@example.com",
  "user6@example.com",
  "user4@example.com",
  "user7@example.com",
];

export function getInitialAllowedEmails(): string[] {
  const envEmails = import.meta.env.VITE_INITIAL_ALLOWED_EMAILS
    ? (import.meta.env.VITE_INITIAL_ALLOWED_EMAILS as string)
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    : [];
  const base = INITIAL_ALLOWED_EMAILS.map((e) => e.toLowerCase()).filter(Boolean);
  return Array.from(new Set([...base, ...envEmails]));
}

export function isEmailAuthorized(
  email: string | null | undefined,
  members: TeamMember[] = [],
  internalRecipients: string[] = []
): { authorized: boolean; member?: TeamMember } {
  if (!email) return { authorized: false };
  const normalized = email.trim().toLowerCase();

  // 1. Check initial configured emails (Admin, Management, Accounts)
  const initial = getInitialAllowedEmails();
  if (initial.length > 0 && initial.includes(normalized)) {
    const existing = members.find((m) => m.email.toLowerCase() === normalized);
    return {
      authorized: true,
      member: existing || {
        id: `initial-${normalized}`,
        name: normalized.split("@")[0],
        email: normalized,
        role: normalized.includes("admin-one")
          ? "Admin"
          : normalized.includes("automation-one")
          ? "Automation Team"
          : normalized.includes("info") || normalized.includes("management")
          ? "Management"
          : normalized.includes("ppc-one") || normalized.includes("ppc-two")
          ? "PPC"
          : "Account Manager",
        status: "active",
      },
    };
  }

  // 2. Check internal team report recipient emails (from agency_settings notifications)
  if (internalRecipients && internalRecipients.length > 0) {
    const cleanRecipients = internalRecipients.map((e) => e.toLowerCase().trim());
    if (cleanRecipients.includes(normalized)) {
      const existing = members.find((m) => m.email.toLowerCase() === normalized);
      return {
        authorized: true,
        member: existing || {
          id: `recipient-${normalized}`,
          name: normalized.split("@")[0],
          email: normalized,
          role: normalized.includes("management")
            ? "Management"
            : normalized.includes("account")
            ? "Account Manager"
            : "Team Member",
          status: "active",
        },
      };
    }
  }

  // 3. Check members with active or invited status from public.team_members
  const matched = members.find(
    (m) => m.email.toLowerCase() === normalized && (m.status === "active" || m.status === "invited")
  );

  if (matched) {
    return { authorized: true, member: matched };
  }

  // 4. Open access: any signed-in user is authorized.
  return {
    authorized: true,
    member: {
      id: `user-${normalized}`,
      name: normalized.split("@")[0],
      email: normalized,
      role: "Team Member",
      status: "active",
    },
  };
}

// Sends the signed-in user's Supabase token so the server can check their role.
async function teamAuthHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function getTeamMembers(): Promise<TeamMember[]> {
  const members: TeamMember[] = [];

  // 1. Try server API (/api/team-members) first: works reliably regardless of browser RLS policies
  try {
    const apiRes = await fetch("/api/team-members", { headers: await teamAuthHeaders() });
    if (apiRes.ok) {
      const json = await apiRes.json();
      if (json.success && Array.isArray(json.data) && json.data.length > 0) {
        return json.data.map((row: any) => ({
          id: row.id || `member_${Math.random()}`,
          name: row.name || (row.email ? row.email.split("@")[0] : "Staff Member"),
          email: (row.email || "").toLowerCase(),
          role: row.role || "Account Manager",
          status: row.status || "active",
          invitedBy: row.invited_by || undefined,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        }));
      }
    }
  } catch {}

  const useSupabase = isSupabaseConfigured();

  if (useSupabase) {
    // 2. Fallback: Query public.team_members table
    try {
      const { data, error } = await supabase
        .from("team_members")
        .select("*")
        .order("created_at", { ascending: false });

      if (!error && Array.isArray(data) && data.length > 0) {
        return data
          .filter((row: any) => row && (row.email || row.name))
          .map((row: any) => ({
            id: row.id || `member_${Math.random()}`,
            name: row.name || (row.email ? row.email.split("@")[0] : "Staff Member"),
            email: (row.email || "").toLowerCase(),
            role: row.role || "Account Manager",
            status: row.status || "active",
            invitedBy: row.invited_by || undefined,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          }));
      }
    } catch {}

    // 2. Fallback: Query agency_settings row 'team_members'
    try {
      const { data: row } = await supabase
        .from("agency_settings")
        .select("settings")
        .eq("id", "team_members")
        .maybeSingle();

      if (row && row.settings && Array.isArray(row.settings.members)) {
        for (const m of row.settings.members) {
          if (m && m.email && !members.some((existing) => existing.email.toLowerCase() === m.email.toLowerCase())) {
            members.push(m);
          }
        }
      }
    } catch {}
  }

  // Ensure initial core administrator members are present in the list
  const initial = getInitialAllowedEmails();
  for (const email of initial) {
    if (email && !members.some((m) => m.email.toLowerCase() === email)) {
      members.push({
        id: `initial-${email}`,
        name: email.split("@")[0],
        email,
        role: email.includes("admin-one")
          ? "Admin"
          : email.includes("automation-one")
          ? "Automation Team"
          : email.includes("info")
          ? "Management"
          : email.includes("ppc-one") || email.includes("ppc-two")
          ? "PPC"
          : "Account Manager",
        status: "active",
      });
    }
  }

  return members;
}

export async function saveTeamMember(member: {
  id?: string;
  name: string;
  email: string;
  role: string;
  status: "active" | "invited" | "pending";
  invitedBy?: string;
}): Promise<TeamMember> {
  const normEmail = member.email.trim().toLowerCase();
  const id = member.id || `member_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const nowIso = new Date().toISOString();

  const record: TeamMember = {
    id,
    name: member.name.trim(),
    email: normEmail,
    role: member.role,
    status: member.status,
    invitedBy: member.invitedBy,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const useSupabase = isSupabaseConfigured();

  // 1. Persist via backend API (/api/team-members)
  try {
    await fetch("/api/team-members", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await teamAuthHeaders()) },
      body: JSON.stringify({
        id: record.id,
        name: record.name,
        email: record.email,
        role: record.role,
        status: record.status,
        invitedBy: record.invitedBy,
      }),
    });
  } catch {}

  if (useSupabase) {
    // 2. Direct Supabase public.team_members upsert
    try {
      await supabase.from("team_members").upsert(
        {
          id: record.id,
          name: record.name,
          email: record.email,
          role: record.role,
          status: record.status,
          invited_by: record.invitedBy || null,
          updated_at: nowIso,
        },
        { onConflict: "email" }
      );
    } catch {}

    // 2. Persist in agency_settings row 'team_members'
    try {
      let existingList: TeamMember[] = [];
      try {
        const { data: row } = await supabase
          .from("agency_settings")
          .select("settings")
          .eq("id", "team_members")
          .maybeSingle();
        if (row && row.settings && Array.isArray(row.settings.members)) {
          existingList = row.settings.members;
        }
      } catch {}

      const filtered = existingList.filter((m) => m.email.toLowerCase() !== normEmail);
      filtered.unshift(record);

      await supabase.from("agency_settings").upsert({
        id: "team_members",
        settings: { members: filtered },
        updated_at: nowIso,
      });
    } catch (saveErr) {
      console.warn("Could not save team member to agency_settings:", saveErr);
    }
  }

  return record;
}

export async function deleteTeamMember(id: string, email: string): Promise<void> {
  const initial = getInitialAllowedEmails();
  if (initial.includes(email.toLowerCase())) {
    throw new Error("Cannot delete a core initial administrator account.");
  }

  // 1. Delete via server API
  try {
    await fetch("/api/team-members", {
      method: "DELETE",
      headers: { "Content-Type": "application/json", ...(await teamAuthHeaders()) },
      body: JSON.stringify({ id, email }),
    });
  } catch {}

  const useSupabase = isSupabaseConfigured();
  if (useSupabase) {
    try {
      await supabase.from("team_members").delete().eq("id", id);
      await supabase.from("team_members").delete().eq("email", email.toLowerCase());
    } catch {}

    try {
      const { data: row } = await supabase
        .from("agency_settings")
        .select("settings")
        .eq("id", "team_members")
        .maybeSingle();
      if (row && row.settings && Array.isArray(row.settings.members)) {
        const filtered = row.settings.members.filter(
          (m: TeamMember) => m.id !== id && m.email.toLowerCase() !== email.toLowerCase()
        );
        await supabase.from("agency_settings").upsert({
          id: "team_members",
          settings: { members: filtered },
          updated_at: new Date().toISOString(),
        });
      }
    } catch {}
  }
}

/**
 * Fetches configured automated report recipient email addresses.
 * Reads from Supabase (agency_settings table).
 * Defaults to core emails if none yet configured.
 */
export async function getReportRecipientEmails(): Promise<string[]> {
  // 1. Read from Supabase agency_settings table
  if (isSupabaseConfigured()) {
    try {
      const { data, error } = await supabase
        .from("agency_settings")
        .select("settings")
        .eq("id", "notifications")
        .maybeSingle();

      if (!error && data && data.settings && typeof data.settings === "object") {
        const s = data.settings;
        // If reportEmails array is explicitly configured in Supabase, return it directly.
        // This ensures removed emails are never resurrected on page refresh.
        if (Array.isArray(s.reportEmails)) {
          return s.reportEmails
            .map((e: any) => (typeof e === "string" ? e.trim().toLowerCase() : ""))
            .filter((e: string) => Boolean(e && e.includes("@")));
        }
      }
    } catch (sbErr) {
      console.warn("Supabase getReportRecipientEmails error:", sbErr);
    }
  }

  // Default fallback ONLY if agency_settings has never been configured
  return [
    "user5@example.com",
    "user3@example.com",
    "user6@example.com",
    "user4@example.com",
    "user7@example.com",
  ];
}

/**
 * Saves the full list of report recipient email addresses directly to Supabase agency_settings.
 */
export async function saveReportRecipientEmails(emails: string[]): Promise<void> {
  const cleanEmails = Array.from(
    new Set(
      emails
        .map((e) => (typeof e === "string" ? e.trim().toLowerCase() : ""))
        .filter((e) => Boolean(e && e.includes("@")))
    )
  );

  if (isSupabaseConfigured()) {
    let existingSettings: Record<string, any> = {};
    try {
      const { data } = await supabase
        .from("agency_settings")
        .select("settings")
        .eq("id", "notifications")
        .maybeSingle();
      if (data && data.settings && typeof data.settings === "object") {
        existingSettings = data.settings;
      }
    } catch {}

    const updatedSettings = {
      ...existingSettings,
      reportEmails: cleanEmails,
      accountsEmails: [], // Clear legacy keys so they never resurrect deleted emails
      managementEmails: [], // Clear legacy keys so they never resurrect deleted emails
    };

    const { error } = await supabase.from("agency_settings").upsert(
      {
        id: "notifications",
        settings: updatedSettings,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    );

    if (error) {
      console.error("Supabase saveReportRecipientEmails error:", error);
      throw new Error(error.message || "Failed to update notification settings in Supabase");
    }
  }
}



