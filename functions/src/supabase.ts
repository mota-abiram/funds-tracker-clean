import { createClient, SupabaseClient } from "@supabase/supabase-js";

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;
  return Boolean(url && key && !url.includes("your-project"));
}

export function getSupabase(): SupabaseClient | null {
  if (cachedClient) return cachedClient;
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key || url.includes("your-project")) return null;

  cachedClient = createClient(url, key, {
    auth: { persistSession: false },
  });
  return cachedClient;
}

export interface SupabaseClientRecord {
  id: string;
  name: string;
  slug: string;
  google_ads_customer_id?: string;
  meta_ad_account_ids?: string[];
  meta_access_token?: string;
  alert_threshold_days?: number;
  low_balance_threshold?: number;
  google_available_funds?: number;
  google_billing_type?: string;
  meta_available_funds?: number;
  meta_billing_type?: string;
  alert_contacts?: any;
  alert_phone_numbers?: string[];
  is_active?: boolean;
  status?: "active" | "deactivated" | "paused";
  last_top_up_date?: string;
  account_manager_email?: string;
  pod_manager_email?: string;
  client_emails?: string[];
  created_at?: string;
  updated_at?: string;
}

export interface SupabaseSnapshotRecord {
  id: string;
  client_id: string;
  platform: "google" | "meta";
  date: string;
  available_funds: number | null;
  daily_budget: number;
  effective_daily_burn?: number | null;
  days_remaining?: number | null;
  monthly_spend: number;
  today_spend?: number;
  account_type: string;
  campaigns?: any[];
  billing?: any;
  updated_at?: string;
}

/**
 * Fetches all active clients from Supabase
 */
export async function getSupabaseActiveClients(): Promise<SupabaseClientRecord[]> {
  const sb = getSupabase();
  if (!sb) return [];
  const { data, error } = await sb
    .from("clients")
    .select("*")
    .eq("is_active", true);
  if (error) {
    console.error("Error fetching active clients from Supabase:", error.message);
    return [];
  }
  // Exclude clients that are explicitly deactivated or paused
  return (data || []).filter((c: any) => c.status !== "deactivated" && c.status !== "paused");
}

/**
 * Fetches a single client by ID from Supabase
 */
export async function getSupabaseClient(id: string): Promise<SupabaseClientRecord | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb
    .from("clients")
    .select("*")
    .eq("id", id)
    .single();
  if (error) {
    console.error(`Error fetching client ${id} from Supabase:`, error.message);
    return null;
  }
  return data;
}

/**
 * Saves a spend snapshot into Supabase
 */
export async function saveSupabaseSnapshot(snapshot: SupabaseSnapshotRecord): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return false;
  const { error } = await sb.from("spend_snapshots").upsert(snapshot, { onConflict: "id" });
  if (error) {
    console.error("Error saving spend snapshot to Supabase:", error.message);
    return false;
  }
  return true;
}

/**
 * Updates client fields in Supabase
 */
export async function updateSupabaseClient(id: string, updates: Partial<SupabaseClientRecord>): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return false;
  const { error } = await sb
    .from("clients")
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) {
    console.error(`Error updating client ${id} in Supabase:`, error.message);
    return false;
  }
  return true;
}

/**
 * Fetches all snapshots for a specific date from Supabase
 */
export async function getSupabaseSnapshotsForDate(date: string): Promise<SupabaseSnapshotRecord[]> {
  const sb = getSupabase();
  if (!sb) return [];
  const { data, error } = await sb
    .from("spend_snapshots")
    .select("*")
    .eq("date", date)
    .order("updated_at", { ascending: false });
  if (error) {
    console.error(`Error fetching snapshots for ${date} from Supabase:`, error.message);
    return [];
  }
  return data || [];
}

/**
 * Fetches the oldest positive snapshot before maxDate for untouched funds detection
 */
export async function getSupabaseOldestSnapshot(
  clientId: string,
  platform: string,
  maxDate: string
): Promise<SupabaseSnapshotRecord | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { data, error } = await sb
    .from("spend_snapshots")
    .select("*")
    .eq("client_id", clientId)
    .eq("platform", platform)
    .lte("date", maxDate)
    .gt("available_funds", 0)
    .order("date", { ascending: false })
    .limit(1);
  if (error || !data || data.length === 0) return null;
  return data[0];
}

