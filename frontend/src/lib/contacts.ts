import { supabase } from "./supabase";

export interface SavedContact {
  id: string;
  name: string;
  phone: string; // canonical +91XXXXXXXXXX
  role?: string; // AlertContacts key; unset = shown for every role
}

const ROW_ID = "alert_contacts"; // agency_settings row; no migration needed

export async function loadContacts(): Promise<SavedContact[] | null> {
  const { data, error } = await supabase.from("agency_settings").select("settings").eq("id", ROW_ID).maybeSingle();
  if (error) throw error;
  return Array.isArray(data?.settings?.contacts) ? data!.settings.contacts : null; // null = never saved
}

export async function saveContacts(contacts: SavedContact[]): Promise<void> {
  const { error } = await supabase
    .from("agency_settings")
    .upsert({ id: ROW_ID, settings: { contacts }, updated_at: new Date().toISOString() });
  if (error) throw error;
}
