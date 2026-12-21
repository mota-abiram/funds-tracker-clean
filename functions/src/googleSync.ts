import { onSchedule } from "firebase-functions/v2/scheduler";
import * as admin from "firebase-admin";
import { GoogleAdsApi, enums } from "google-ads-api";
import { GoogleAdsCredentials, googleAdsSecrets, readGoogleAdsCredentials } from "./googleAdsSecrets";
import { TAX_MULTIPLIER } from "./tax";
import {
  isSupabaseConfigured,
  saveSupabaseSnapshot,
  updateSupabaseClient,
  getSupabaseActiveClients,
  getSupabaseClient,
} from "./supabase";

interface CampaignSummary {
  name: string;
  spent: number;
  clicks: number;
  impressions: number;
  ctr: number;
  conversions: number;
  cpc: number;
}

// Google returns date-times as "YYYY-MM-DD HH:mm:ss" in the account's own
// timezone (Asia/Kolkata here). Parsed naively that reads as UTC, which
// shifts boundaries by a few hours — harmless when deciding which order is
// active, since orders span weeks, and the "latest started" fallback below
// covers any brief gap at a month boundary.
function parseAdsDateTime(value?: string): number | null {
  if (!value) return null;
  const ms = Date.parse(value.replace(" ", "T") + "Z");
  return Number.isNaN(ms) ? null : ms;
}

// Reads the active budget order and derives the figure Google shows as
// "available funds".
//
// Accounts fall into three billing models, distinguished by the shape of the
// active order (verified against the Billing Summary for Amara, Neo Towers
// and ExampleClient, and consistent across all 31 accounts):
//
//  1. INFINITE limit — unlimited/postpaid. No balance to count down.
//
//  2. Open-ended order (no end date) — a PREPAID WALLET (manual payments /
//     NetBanking). Google sizes the order in PRE-TAX terms: the limit is
//     exactly (total payments ÷ 1.18). Amara's ₹11,01,694.91 × 1.18 =
//     ₹13,00,000, its actual payments; Neo Towers' × 1.18 = ₹3,98,728 =
//     ₹1,98,728 + ₹2,00,000. So the wallet balance Google displays is
//     remaining × 1.18. (Amara: ₹2,72,822 computed vs ₹2,73,055 shown.)
//
//  3. Month-bounded order (e.g. Aug 1 → Sep 1) — MONTHLY INVOICING. The limit
//     is the invoice budget cap, already stated in the same pre-tax terms as
//     amount_served, so remaining is used as-is. Grossing it up would
//     overstate by 18%. (ExampleClient: ₹12,00,000 − ₹1,59,916 = ₹10,40,084.)
//
// Note the tax factor cancels out of days-remaining — (rem×1.18)/(budget×1.18)
// — so runway must NOT be grossed up separately.
//
// Two subtleties in reading the orders themselves:
//  1. Accounts accumulate a history of budget orders. Old ones stay APPROVED
//     forever, so only the order in effect right now is meaningful. Several
//     accounts also have short-lived historical INFINITE orders; counting
//     those would permanently mislabel the account as unlimited.
//  2. This library returns protobuf enums as NUMBERS (status 3 = APPROVED,
//     spending_limit_type 2 = INFINITE), so they must be compared against
//     the `enums` constants, never against strings.
async function fetchBudgetState(customer: any): Promise<{
  accountType: "prepaid" | "postpaid";
  availableFunds: number | null;
  effectiveDailyBurnFactor: number;
}> {
  // Status is filtered server-side in GAQL, where the string enum name is
  // the correct form.
  const rows = await customer.query(`
    SELECT
      account_budget.status,
      account_budget.approved_spending_limit_micros,
      account_budget.approved_spending_limit_type,
      account_budget.amount_served_micros,
      account_budget.total_adjustments_micros,
      account_budget.approved_start_date_time,
      account_budget.approved_end_date_time
    FROM account_budget
    WHERE account_budget.status = 'APPROVED'
  `);

  // No budget order at all — manual payments with no order raised. Nothing
  // readable to base a balance on.
  if (rows.length === 0) {
    return { accountType: "prepaid", availableFunds: null, effectiveDailyBurnFactor: TAX_MULTIPLIER };
  }

  const now = Date.now();
  const withDates = rows.map((r: any) => ({
    ab: r.account_budget,
    start: parseAdsDateTime(r.account_budget?.approved_start_date_time),
    end: parseAdsDateTime(r.account_budget?.approved_end_date_time),
  }));

  let active = withDates.filter(
    (r: any) => (r.start === null || r.start <= now) && (r.end === null || r.end > now)
  );

  // Nothing in effect (e.g. between a lapsed order and its replacement):
  // fall back to the most recently started one.
  if (active.length === 0) {
    const latest = withDates.reduce((a: any, b: any) => ((b.start ?? 0) > (a.start ?? 0) ? b : a));
    active = [latest];
  }

  const hasInfinite = active.some(
    ({ ab }: any) => ab.approved_spending_limit_type === enums.SpendingLimitType.INFINITE
  );
  if (hasInfinite) {
    return { accountType: "postpaid", availableFunds: null, effectiveDailyBurnFactor: 1 };
  }

  // Open-ended order => prepaid wallet, whose limit is stated pre-tax and so
  // must be grossed up. Month-bounded order => monthly invoice cap, already in
  // the right terms.
  const isPrepaidWallet = active.every(({ ab }: any) => !ab.approved_end_date_time);
  const grossFactor = isPrepaidWallet ? TAX_MULTIPLIER : 1;

  let remaining = 0;
  for (const { ab } of active) {
    const limitMicros = Number(ab.approved_spending_limit_micros || 0);
    if (limitMicros <= 0) continue;
    const served = Number(ab.amount_served_micros || 0);
    const adjustments = Number(ab.total_adjustments_micros || 0);
    remaining += Math.max(0, (limitMicros + adjustments - served) / 1_000_000);
  }

  return {
    accountType: "prepaid",
    availableFunds: remaining * grossFactor,
    effectiveDailyBurnFactor: grossFactor,
  };
}

// Some client accounts live under one MCC, some under another. Query each
// configured MCC's full account hierarchy once per run and build a
// customerId -> managing-MCC-id map, so each client is queried with the
// login-customer-id that actually manages it instead of guessing.
async function buildCustomerToMccMap(
  client: GoogleAdsApi,
  creds: GoogleAdsCredentials
): Promise<Map<string, string>> {
  const map = new Map<string, string>();

  for (const mccId of creds.mccIds) {
    try {
      const mccCustomer = client.Customer({
        customer_id: mccId,
        login_customer_id: mccId,
        refresh_token: creds.refreshToken,
      });
      const rows = await mccCustomer.query(`
        SELECT customer_client.id
        FROM customer_client
      `);
      for (const row of rows) {
        const childId = String(row.customer_client?.id ?? "");
        if (childId && !map.has(childId)) {
          map.set(childId, mccId);
        }
      }
    } catch (e: any) {
      console.error(`Failed to fetch account hierarchy for MCC ${mccId}: ${e.message || e}`);
    }
  }

  return map;
}

async function syncClient(
  client: GoogleAdsApi,
  creds: GoogleAdsCredentials,
  customerToMcc: Map<string, string>,
  db: admin.firestore.Firestore,
  clientDoc: any
): Promise<boolean> {
  const clientData = clientDoc.data();
  if (!clientData) return false;

  const googleAdsCustomerId = clientData.googleAdsCustomerId;
  if (!googleAdsCustomerId) return false;

  const normalizedCustomerId = String(googleAdsCustomerId).replace(/-/g, "").trim();
  if (!normalizedCustomerId) return false;

  const loginCustomerId = customerToMcc.get(normalizedCustomerId) || creds.mccIds[0];
  if (!loginCustomerId) return false;

  const customer = client.Customer({
    customer_id: normalizedCustomerId,
    login_customer_id: loginCustomerId,
    refresh_token: creds.refreshToken,
  });

  // Daily budget: sum the budget of every ENABLED campaign, deduped by
  // budget id (shared budgets would otherwise be double counted).
  const budgetRows = await customer.query(`
    SELECT campaign_budget.id, campaign_budget.amount_micros
    FROM campaign
    WHERE campaign.status = 'ENABLED'
  `);
  const seenBudgetIds = new Set<string>();
  let dailyBudget = 0;
  for (const row of budgetRows) {
    const budgetId = String(row.campaign_budget?.id ?? "");
    if (!budgetId || seenBudgetIds.has(budgetId)) continue;
    seenBudgetIds.add(budgetId);
    dailyBudget += Number(row.campaign_budget?.amount_micros || 0) / 1_000_000;
  }

  // Month-to-date cost, used to compute a spend delta against the last
  // snapshot (needed when availableFunds can't be read directly).
  const monthRows = await customer.query(`
    SELECT metrics.cost_micros
    FROM campaign
    WHERE segments.date DURING THIS_MONTH
  `);
  let totalSpentMicros = 0;
  for (const row of monthRows) {
    totalSpentMicros += Number(row.metrics?.cost_micros || 0);
  }
  const monthlySpend = totalSpentMicros / 1_000_000;

  // Today's per-campaign performance, shown on the client dashboard.
  const todayRows = await customer.query(`
    SELECT campaign.name, campaign.status, metrics.cost_micros, metrics.clicks,
      metrics.impressions, metrics.conversions
    FROM campaign
    WHERE segments.date DURING TODAY
  `);

  let campaigns: CampaignSummary[] = todayRows
    .map((row: any) => {
      const cost = Number(row.metrics?.cost_micros || 0) / 1_000_000;
      const clicks = Number(row.metrics?.clicks || 0);
      const impressions = Number(row.metrics?.impressions || 0);
      const conversions = Number(row.metrics?.conversions || 0);
      // campaign.status is a numeric enum here, not the string "ENABLED".
      const isRelevant = cost > 0 || clicks > 0 || row.campaign?.status === enums.CampaignStatus.ENABLED;
      return {
        isRelevant,
        summary: {
          name: row.campaign?.name || "Unnamed Campaign",
          spent: Math.round(cost),
          clicks,
          impressions,
          ctr: impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0,
          conversions: Math.round(conversions * 100) / 100,
          cpc: clicks > 0 ? Math.round((cost / clicks) * 100) / 100 : 0,
        },
      };
    })
    .filter((c: any) => c.isRelevant)
    .map((c: any) => c.summary);

  campaigns.sort((a, b) => b.spent - a.spent);
  campaigns = campaigns.slice(0, 15);

  const { accountType, availableFunds, effectiveDailyBurnFactor } = await fetchBudgetState(customer).catch((e) => {
    console.warn(`account_budget query blocked or failed for ${normalizedCustomerId}: ${e.message || e}`);
    return { accountType: "postpaid" as const, availableFunds: null, effectiveDailyBurnFactor: 1 };
  });

  const finalAvailableFunds = availableFunds;

  // Funds and daily burn are expressed in the same terms (both grossed up for
  // a prepaid wallet, both pre-tax for a monthly invoice cap), so the tax
  // factor cancels here — it must not be applied a second time.
  const effectiveDailyBurn = dailyBudget * effectiveDailyBurnFactor;
  let daysRemaining: number | null = null;
  if (effectiveDailyBurn > 0 && finalAvailableFunds !== null && finalAvailableFunds > 0) {
    daysRemaining = Math.round((finalAvailableFunds / effectiveDailyBurn) * 10) / 10;
  }

  const dateStr = new Date()
    .toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" })
    .split("/")
    .reverse()
    .join("-");

  try {
    await db.collection("spendSnapshots").add({
      clientId: clientDoc.id,
      platform: "google",
      date: dateStr,
      availableFunds: finalAvailableFunds === null ? null : Math.round(finalAvailableFunds),
      dailyBudget: Math.round(dailyBudget),
      // Daily budget in the same terms as availableFunds, so the UI can divide
      // the two directly without knowing the billing model.
      effectiveDailyBurn: Math.round(effectiveDailyBurn),
      daysRemaining,
      // Raw campaign spend, matching what Google Ads campaign reports show.
      // Google's billing "net cost" is this plus tax.
      monthlySpend: Math.round(monthlySpend),
      accountType,
      campaigns,
      source: "google_ads_api",
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  } catch (fsErr) {
    console.warn("Could not write Google snapshot to Firestore:", fsErr);
  }

  // Mirror to Supabase spend_snapshots table
  if (isSupabaseConfigured()) {
    try {
      const snapId = `snap_goog_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      await saveSupabaseSnapshot({
        id: snapId,
        client_id: clientDoc.id,
        platform: "google",
        date: dateStr,
        available_funds: finalAvailableFunds === null ? null : Math.round(finalAvailableFunds),
        daily_budget: Math.round(dailyBudget),
        effective_daily_burn: Math.round(effectiveDailyBurn),
        days_remaining: daysRemaining,
        monthly_spend: Math.round(monthlySpend),
        account_type: accountType,
        campaigns,
        updated_at: new Date().toISOString(),
      });
      if (finalAvailableFunds !== null) {
        await updateSupabaseClient(clientDoc.id, {
          google_available_funds: Math.round(finalAvailableFunds),
        });
      }
    } catch (sbErr) {
      console.warn("Could not mirror Google snapshot to Supabase:", sbErr);
    }
  }

  // Postpaid accounts have no wallet, so leave the stored balance untouched
  // rather than overwriting it with a meaningless number.
  const clientUpdate: admin.firestore.UpdateData<any> = {
    googleLastSyncStatus: "success",
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  if (finalAvailableFunds !== null) {
    clientUpdate.googleAvailableFunds = Math.round(finalAvailableFunds);
    clientUpdate.availableFunds = Math.round(finalAvailableFunds);
  }
  await clientDoc.ref.update(clientUpdate);

  console.log(`Saved Google Ads spendSnapshot for client ${clientData.name} via Google Ads API.`);
  return true;
}

export const runGoogleSync = async (
  specificClientId?: string
): Promise<{ success: boolean; error?: string; syncedCount?: number }> => {
  const db = admin.firestore();

  try {
    const docs: Array<{
      id: string;
      data: () => any;
      ref: { update: (data: any) => Promise<any> };
    }> = [];

    if (isSupabaseConfigured()) {
      try {
        if (specificClientId) {
          const sb = await getSupabaseClient(specificClientId);
          if (sb && sb.google_ads_customer_id) {
            docs.push({
              id: sb.id,
              data: () => ({
                name: sb.name,
                slug: sb.slug,
                googleAdsCustomerId: sb.google_ads_customer_id,
                alertThresholdDays: sb.alert_threshold_days,
                lowBalanceThreshold: sb.low_balance_threshold,
                alertContacts: sb.alert_contacts,
              }),
              ref: {
                update: async (u: any) => {
                  try {
                    await updateSupabaseClient(sb.id, {
                      google_available_funds: u.googleAvailableFunds,
                    });
                  } catch (e) {}
                  try {
                    await db.collection("clients").doc(sb.id).update(u);
                  } catch (e) {}
                },
              },
            });
          }
        } else {
          const sbClients = await getSupabaseActiveClients();
          for (const sb of sbClients) {
            if (sb.google_ads_customer_id) {
              docs.push({
                id: sb.id,
                data: () => ({
                  name: sb.name,
                  slug: sb.slug,
                  googleAdsCustomerId: sb.google_ads_customer_id,
                  alertThresholdDays: sb.alert_threshold_days,
                  lowBalanceThreshold: sb.low_balance_threshold,
                  alertContacts: sb.alert_contacts,
                }),
                ref: {
                  update: async (u: any) => {
                    try {
                      await updateSupabaseClient(sb.id, {
                        google_available_funds: u.googleAvailableFunds,
                      });
                    } catch (e) {}
                    try {
                      await db.collection("clients").doc(sb.id).update(u);
                    } catch (e) {}
                  },
                },
              });
            }
          }
        }
      } catch (err) {
        console.warn("Could not load Google clients from Supabase:", err);
      }
    }

    if (docs.length === 0) {
      if (specificClientId) {
        const clientDoc = await db.collection("clients").doc(specificClientId).get();
        if (clientDoc.exists) {
          docs.push(clientDoc as any);
        }
      } else {
        const activeClientsSnap = await db.collection("clients").where("isActive", "==", true).get();
        docs.push(...(activeClientsSnap.docs as any[]));
      }
    }

    if (docs.length === 0) {
      console.log("No active clients found for Google sync.");
      return { success: true, syncedCount: 0 };
    }

    const creds = readGoogleAdsCredentials();
    const client = new GoogleAdsApi({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      developer_token: creds.developerToken,
    });

    const customerToMcc = await buildCustomerToMccMap(client, creds);

    let syncedCount = 0;

    for (const clientDoc of docs) {
      const clientData = clientDoc.data();
      const googleAdsCustomerId = clientData?.googleAdsCustomerId;
      if (!googleAdsCustomerId) continue;

      const normalizedId = String(googleAdsCustomerId).replace(/-/g, "").trim();
      if (!customerToMcc.has(normalizedId)) {
        console.warn(
          `Google Ads customer ID ${googleAdsCustomerId} for client ${clientData?.name} was not found under any configured MCC (${creds.mccIds.join(", ")}).`
        );
      }

      try {
        const synced = await syncClient(client, creds, customerToMcc, db, clientDoc);
        if (synced) syncedCount++;
      } catch (err: any) {
        console.error(`Google Ads API sync failed for client ${clientData?.name} (${googleAdsCustomerId}):`, err.message || err);
        await clientDoc.ref.update({
          googleLastSyncStatus: "error",
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }

    return { success: true, syncedCount };
  } catch (err: any) {
    console.error("Error in runGoogleSync:", err);
    return { success: false, error: err.message };
  }
};

export const googleSync = onSchedule(
  {
    schedule: "*/30 * * * *",
    timeZone: "Asia/Kolkata",
    timeoutSeconds: 300,
    secrets: googleAdsSecrets,
  },
  async () => {
    await runGoogleSync();
  }
);
