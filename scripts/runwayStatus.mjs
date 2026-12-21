// scripts/runwayStatus.mjs
//
// Public, read-only runway feed for the trackr (QC Sheet) dashboard, which
// turns a client's Google / Meta button red when ad funds are nearly out.
// Port of the old Firebase `runwayStatus` function onto SpendFlow's Supabase
// data, with the same response shape so trackr's useFundsRunway is unchanged.
//
// trackr's browser has no SpendFlow identity, so this endpoint is deliberately
// unauthenticated. It therefore exposes only ad-account IDs and days-remaining
// figures — never balances, spend, budgets, client names or contacts. Clients
// with no ad-account ID are joined on a SHA-256 of their normalised name, so
// the agency's client list is never disclosed.

import { createHash } from "crypto";

// Syncs run every 3 hours; a day's window still finds the newest snapshot of a
// client whose last sync or two failed, without scanning the whole table.
export const SNAPSHOT_LOOKBACK_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 1000; // PostgREST's default max rows per request
const MAX_PAGES = 20;

/** Must stay byte-identical to hashName() in trackr's useFundsRunway.ts. */
export const nameHash = (name) => {
  if (typeof name !== "string") return null;
  const normalised = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!normalised) return null;
  return createHash("sha256").update(normalised).digest("hex");
};

/** Digits only, so "157-383-1643", "act_123" and "123" compare as trackr does. */
const normaliseId = (value) => {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const digits = String(value).replace(/\D/g, "");
  return digits.length > 0 ? digits : null;
};

const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));

/** Mirrors frontend/src/lib/tax.ts computeDaysRemaining. */
const computeDaysRemaining = (availableFunds, dailyBudget, effectiveDailyBurn) => {
  if (availableFunds === null || availableFunds === undefined || Number.isNaN(availableFunds)) return null;
  const burn = effectiveDailyBurn && effectiveDailyBurn > 0 ? effectiveDailyBurn : dailyBudget;
  if (!burn || burn <= 0) return null;
  return Math.round((availableFunds / burn) * 10) / 10;
};

/**
 * Pure: Supabase rows in, feed out. `snapshots` must be newest-first.
 */
export const buildRunway = (clients, snapshots) => {
  // First row per client+platform wins — the input is newest-first.
  const latest = new Map();
  for (const s of snapshots) {
    const key = `${s.client_id}:${s.platform}`;
    if (!latest.has(key)) latest.set(key, s);
  }

  return clients
    .map((client) => {
      if (client.is_active === false || client.status === "deactivated") return null;

      const platforms = {};
      const days = [];

      for (const platform of ["google", "meta"]) {
        const snapshot = latest.get(`${client.id}:${platform}`);
        if (!snapshot) continue;

        // Postpaid bills against an unlimited order: no runway to report, so
        // the platform is left out rather than published with a meaningless 0.
        const billingType = platform === "google" ? client.google_billing_type : client.meta_billing_type;
        if (snapshot.account_type === "postpaid" || billingType === "postpaid") continue;

        // The manual balance on the client row supersedes the synced figure,
        // exactly as SpendFlow's own UI does.
        const override = num(platform === "google" ? client.google_available_funds : client.meta_available_funds);
        const availableFunds = override !== null ? override : num(snapshot.available_funds);

        const recomputed = computeDaysRemaining(
          availableFunds,
          num(snapshot.daily_budget),
          num(snapshot.effective_daily_burn)
        );
        const daysRemaining = recomputed !== null ? recomputed : num(snapshot.days_remaining);

        platforms[platform] = {
          daysRemaining,
          accountType: snapshot.account_type ?? null,
          updatedAt: snapshot.updated_at ?? null,
        };
        if (daysRemaining !== null) days.push(daysRemaining);
      }

      const googleAdsCustomerId = normaliseId(client.google_ads_customer_id);
      const metaAdAccountIds = (Array.isArray(client.meta_ad_account_ids) ? client.meta_ad_account_ids : [])
        .map(normaliseId)
        .filter((id) => id !== null);
      const clientNameHash = nameHash(client.name);

      if (!googleAdsCustomerId && metaAdAccountIds.length === 0 && !clientNameHash) return null;

      return {
        googleAdsCustomerId,
        metaAdAccountIds,
        nameHash: clientNameHash,
        platforms,
        minDaysRemaining: days.length > 0 ? Math.min(...days) : null,
      };
    })
    .filter((entry) => entry !== null);
};

/** Loads rows through the server's fetchSupabase and returns the feed. */
export const loadRunway = async (fetchSupabase, now = Date.now()) => {
  const clientsRes = await fetchSupabase(
    "/clients?select=id,name,google_ads_customer_id,meta_ad_account_ids,google_available_funds,meta_available_funds,google_billing_type,meta_billing_type,is_active,status"
  );
  if (!clientsRes.ok) throw new Error(`clients query failed: ${clientsRes.status}`);
  const clients = await clientsRes.json();

  const since = encodeURIComponent(new Date(now - SNAPSHOT_LOOKBACK_MS).toISOString());
  const snapshots = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetchSupabase(
      `/spend_snapshots?select=client_id,platform,available_funds,daily_budget,effective_daily_burn,days_remaining,account_type,updated_at` +
        `&updated_at=gte.${since}&order=updated_at.desc&limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`
    );
    if (!res.ok) throw new Error(`spend_snapshots query failed: ${res.status}`);
    const rows = await res.json();
    snapshots.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }

  return { generatedAt: new Date(now).toISOString(), clients: buildRunway(clients, snapshots) };
};
