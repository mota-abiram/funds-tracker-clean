import { useState, useEffect } from "react";
import {
  getSupabaseClients,
  getSupabaseSnapshots,
  supabase,
} from "../lib/supabase";

export interface TimestampShim {
  seconds: number;
  nanoseconds: number;
  toDate: () => Date;
  toMillis?: () => number;
}

// WhatsApp alert recipients, one phone number per role. Every field is
// optional — a client may have only some roles filled in.
export interface AlertContacts {
  podManager?: string;
  accountManager?: string;
  performanceMarketer?: string;
  performanceTeamLead?: string;
}

export const ALERT_ROLES: { key: keyof AlertContacts; label: string }[] = [
  { key: "podManager", label: "Pod Manager" },
  { key: "accountManager", label: "Account Manager" },
  { key: "performanceMarketer", label: "Performance Marketer" },
  { key: "performanceTeamLead", label: "Performance Team Lead" },
];

export type ClientStatus = "active" | "deactivated" | "paused";

export interface Client {
  id: string;
  name: string;
  slug: string;
  googleAdsCustomerId: string;
  metaAdAccountIds: string[];
  metaAccessToken?: string;
  alertThresholdDays: number;
  isActive: boolean;
  status?: ClientStatus;
  lastTopUpDate?: string;
  alertContacts?: AlertContacts;
  /** Legacy flat recipient list, superseded by alertContacts. */
  alertPhoneNumbers?: string[];
  /** Days-remaining threshold below which a WhatsApp alert fires (default 5). */
  lowBalanceThreshold?: number;
  googleAvailableFunds?: number;
  googleBillingType?: "prepaid" | "postpaid";
  metaAvailableFunds?: number;
  metaBillingType?: "prepaid" | "postpaid";
  clientEmails?: string[];
  /** Monthly cap on budget added (payments) per platform, in INR. */
  googleBudgetThreshold?: number;
  metaBudgetThreshold?: number;
  /** Percent of cap at which a warning fires (default 90). */
  budgetWarnPercent?: number;
  createdAt: TimestampShim;
}

/** How trustworthy the last sync was (written by the sync scripts). */
export interface SyncInfo {
  status: "ok" | "partial" | "failed";
  errors: { account: string; message: string }[];
  issues: { account: string; status: number; label: string }[];
  amountDue: number | null; // card/invoice postpaid: owed to the platform, not funds
  checkedAt: string;
  neverSynced?: boolean; // failed before any figures were ever read
  fundsUnknown?: boolean; // platform reports no budget to read funds from
}

export interface SpendSnapshot {
  id: string;
  clientId: string;
  platform: "google" | "meta";
  date: string;
  availableFunds: number;
  dailyBudget: number;
  effectiveDailyBurn?: number;
  daysRemaining: number | null;
  monthlySpend: number;
  todaySpend?: number;
  accountType: "prepaid" | "postpaid" | "no_budget";
  syncInfo?: SyncInfo | null;
  campaigns?: {
    name: string;
    spent: number;
    clicks: number;
    impressions: number;
    ctr: number;
    conversions: number;
    cpc: number;
  }[];
  billing?: {
    billingAccountId: string;
    poNumber: string;
    spendingLimit: string | number;
    start: string;
    end: string;
  } | null;
  updatedAt: TimestampShim;
}

export const useClients = () => {
  const [clients, setClients] = useState<Client[]>([]);
  const [snapshots, setSnapshots] = useState<SpendSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    // ── Supabase Realtime Provider ──────────────────────────────────────────
    const loadSupabaseData = async () => {
      try {
        const [loadedClients, loadedSnapshots] = await Promise.all([
          getSupabaseClients(),
          getSupabaseSnapshots(1000),
        ]);
        setClients(loadedClients);
        setSnapshots(loadedSnapshots);
        setLoading(false);
      } catch (err: any) {
        console.error("Error loading Supabase clients/snapshots:", err);
        setError(err);
        setLoading(false);
      }
    };

    loadSupabaseData();

    // Realtime websocket subscription for public.clients and public.spend_snapshots
    const clientChannelId = `clients-realtime-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const clientChannel = supabase
      .channel(clientChannelId)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "clients" },
        async () => {
          try {
            const updated = await getSupabaseClients();
            setClients(updated);
          } catch (err) {
            console.error("Failed to refresh clients on Supabase update:", err);
          }
        }
      )
      .subscribe();

    const snapshotChannelId = `snapshots-realtime-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const snapshotChannel = supabase
      .channel(snapshotChannelId)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "spend_snapshots" },
        async () => {
          try {
            const updated = await getSupabaseSnapshots(1000);
            setSnapshots(updated);
          } catch (err) {
            console.error("Failed to refresh snapshots on Supabase update:", err);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(clientChannel);
      supabase.removeChannel(snapshotChannel);
    };
  }, []);

  // Compute latest snapshot lookup
  const getLatestSnapshot = (clientId: string, platform: "google" | "meta"): SpendSnapshot | undefined => {
    return snapshots.find((s) => s.clientId === clientId && s.platform === platform);
  };

  return { clients, snapshots, getLatestSnapshot, loading, error };
};

/**
 * Evaluates whether a client has zero funds on all configured platforms
 * and has reached the zero-funds threshold (> 10 days / thresholdDays).
 */
export function checkZeroFundsThreshold(
  client: Client,
  googleSnap?: SpendSnapshot,
  metaSnap?: SpendSnapshot,
  allSnapshots?: SpendSnapshot[],
  thresholdDays = 10
): {
  isZeroFunds: boolean;
  isZeroFundsThreshold: boolean;
  isZeroFundsOver10Days: boolean;
  isZeroFundsUnder10Days: boolean;
  isZeroFunds15Days: boolean;
  daysZero: number;
} {
  const isGoogleConfigured = !!client.googleAdsCustomerId;
  const isMetaConfigured = client.metaAdAccountIds && client.metaAdAccountIds.length > 0;

  if (!isGoogleConfigured && !isMetaConfigured) {
    return {
      isZeroFunds: false,
      isZeroFundsThreshold: false,
      isZeroFundsOver10Days: false,
      isZeroFundsUnder10Days: false,
      isZeroFunds15Days: false,
      daysZero: 0,
    };
  }

  const googleFunds =
    client.googleAvailableFunds !== undefined
      ? client.googleAvailableFunds
      : (googleSnap?.availableFunds ?? 0);
  const metaFunds =
    client.metaAvailableFunds !== undefined
      ? client.metaAvailableFunds
      : (metaSnap?.availableFunds ?? 0);

  const googleIsZero = !isGoogleConfigured || (googleFunds <= 0 && googleSnap?.accountType !== "postpaid");
  const metaIsZero = !isMetaConfigured || (metaFunds <= 0 && metaSnap?.accountType !== "postpaid");

  if (!googleIsZero || !metaIsZero) {
    return {
      isZeroFunds: false,
      isZeroFundsThreshold: false,
      isZeroFundsOver10Days: false,
      isZeroFundsUnder10Days: false,
      isZeroFunds15Days: false,
      daysZero: 0,
    };
  }

  const isZeroFunds = true;
  const now = Date.now();
  let daysZero = 0;

  if (client.lastTopUpDate) {
    const topUpMs = new Date(client.lastTopUpDate).getTime();
    if (!isNaN(topUpMs)) {
      daysZero = Math.floor((now - topUpMs) / 86400000);
    }
  } else if (allSnapshots && allSnapshots.length > 0) {
    const clientSnaps = allSnapshots.filter((s) => s.clientId === client.id && s.availableFunds > 0);
    if (clientSnaps.length > 0) {
      const latestPos = clientSnaps.sort((a, b) => {
        const da = new Date(a.date || 0).getTime();
        const db = new Date(b.date || 0).getTime();
        return db - da;
      })[0];
      const posMs = new Date(latestPos.date).getTime();
      if (!isNaN(posMs)) {
        daysZero = Math.floor((now - posMs) / 86400000);
      }
    } else {
      const createdMs = client.createdAt?.toDate
        ? client.createdAt.toDate().getTime()
        : client.createdAt
        ? new Date(client.createdAt as any).getTime()
        : now;
      daysZero = Math.floor((now - createdMs) / 86400000);
    }
  } else {
    const createdMs = client.createdAt?.toDate
      ? client.createdAt.toDate().getTime()
      : client.createdAt
      ? new Date(client.createdAt as any).getTime()
      : now;
    daysZero = Math.floor((now - createdMs) / 86400000);
  }

  daysZero = Math.max(0, daysZero);

  // Greater than 10 days threshold condition
  const isZeroFundsOver10Days = isZeroFunds && daysZero >= thresholdDays;
  const isZeroFundsUnder10Days = isZeroFunds && daysZero < thresholdDays;
  const isTriggered = isZeroFundsOver10Days;

  return {
    isZeroFunds,
    isZeroFundsThreshold: isTriggered,
    isZeroFundsOver10Days,
    isZeroFundsUnder10Days,
    isZeroFunds15Days: isTriggered, // backward-compatible alias
    daysZero,
  };
}

// Backward-compatible alias
export const checkZeroFundsOver15Days = checkZeroFundsThreshold;
