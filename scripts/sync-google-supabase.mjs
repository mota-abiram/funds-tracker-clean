import fs from "fs";
import { buildSyncInfo } from "./metaFunds.mjs";
import { adsErrorMessage, explainGoogleError, recordSyncFailure } from "./syncFailure.mjs";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
let GoogleAdsApi, enums;
try {
  ({ GoogleAdsApi, enums } = require("google-ads-api"));
} catch (_) {
  try {
    ({ GoogleAdsApi, enums } = require("../functions/node_modules/google-ads-api"));
  } catch (err) {
    console.warn("Notice: google-ads-api could not be required:", err.message);
  }
}

// Load local environment files if present
for (const envPath of [".env", "functions/.env", "frontend/.env"]) {
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
    try { process.loadEnvFile(envPath); } catch (_) {}
  }
}

// Supabase Configuration
const supabaseUrl = process.env.SUPABASE_URL || "https://your-project-ref.supabase.co";
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;

// Google Ads MCC Credentials
const clientId = process.env.GOOGLE_CLIENT_ID;
const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
const developerToken = process.env.GOOGLE_DEVELOPER_TOKEN;
const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;
const mccId = (process.env.GOOGLE_MCC_ID || "9999999999").replace(/-/g, "").trim();

if (!clientId || !clientSecret || !developerToken || !refreshToken) {
  console.error("❌ Missing required Google Ads credentials in environment variables (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_DEVELOPER_TOKEN, GOOGLE_REFRESH_TOKEN).");
  process.exit(1);
}

if (!supabaseUrl || !supabaseKey) {
  console.error("❌ Missing SUPABASE_URL or SUPABASE_KEY in environment variables.");
  process.exit(1);
}

const TAX_MULTIPLIER = 1.18;

function parseAdsDateTime(value) {
  if (!value) return null;
  const ms = Date.parse(value.replace(" ", "T") + "Z");
  return Number.isNaN(ms) ? null : ms;
}

async function fetchBudgetState(customer) {
  const rows = await customer.query(`
    SELECT
      account_budget.status,
      account_budget.approved_spending_limit_micros,
      account_budget.approved_spending_limit_type,
      account_budget.amount_served_micros,
      account_budget.total_adjustments_micros,
      account_budget.purchase_order_number,
      account_budget.approved_start_date_time,
      account_budget.approved_end_date_time
    FROM account_budget
    WHERE account_budget.status = 'APPROVED'
  `);

  if (rows.length === 0) {
    return { accountType: "prepaid", availableFunds: null, effectiveDailyBurnFactor: TAX_MULTIPLIER, billing: null };
  }

  const now = Date.now();
  const withDates = rows.map((r) => ({
    ab: r.account_budget,
    start: parseAdsDateTime(r.account_budget?.approved_start_date_time),
    end: parseAdsDateTime(r.account_budget?.approved_end_date_time),
  }));

  let active = withDates.filter(
    (r) => (r.start === null || r.start <= now) && (r.end === null || r.end > now)
  );

  if (active.length === 0) {
    const latest = withDates.reduce((a, b) => ((b.start ?? 0) > (a.start ?? 0) ? b : a));
    active = [latest];
  }

  const hasInfinite = active.some(
    ({ ab }) => ab.approved_spending_limit_type === enums.SpendingLimitType.INFINITE
  );

  if (hasInfinite) {
    return { accountType: "postpaid", availableFunds: 0, effectiveDailyBurnFactor: 1, billing: null };
  }

  const isPrepaidWallet = active.every(({ ab }) => !ab.approved_end_date_time);
  const grossFactor = isPrepaidWallet ? TAX_MULTIPLIER : 1;

  let remaining = 0;
  for (const { ab } of active) {
    const limitMicros = Number(ab.approved_spending_limit_micros || 0);
    if (limitMicros <= 0) continue;
    const served = Number(ab.amount_served_micros || 0);
    const adjustments = Number(ab.total_adjustments_micros || 0);
    remaining += Math.max(0, (limitMicros + adjustments - served) / 1_000_000);
  }

  const firstAb = active[0]?.ab;
  const billing = firstAb ? {
    poNumber: firstAb.purchase_order_number || "N/A",
    spendingLimit: Math.round(remaining),
    start: firstAb.approved_start_date_time || "N/A",
    end: firstAb.approved_end_date_time || "N/A",
  } : null;

  return {
    accountType: "prepaid",
    availableFunds: Math.round(remaining * grossFactor),
    effectiveDailyBurnFactor: grossFactor,
    billing,
  };
}

async function runGoogleSyncDirect() {
  console.log("==================================================");
  console.log("🚀 STARTING DIRECT SUPABASE GOOGLE ADS SYNC");
  console.log("==================================================");

  // 1. Fetch active clients from Supabase
  const res = await fetch(`${supabaseUrl}/rest/v1/clients?is_active=eq.true&google_ads_customer_id=not.is.null&select=*`, {
    headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` }
  });
  const clients = await res.json();
  if (!res.ok || !Array.isArray(clients)) {
    console.error(`❌ Supabase query failed (HTTP ${res.status}):`, clients);
    process.exit(1);
  }
  console.log(`Found ${clients.length} active clients with Google Ads IDs in Supabase.`);

  // 2. Initialize Google Ads API Client
  const googleApi = new GoogleAdsApi({
    client_id: clientId,
    client_secret: clientSecret,
    developer_token: developerToken,
  });

  // 3. Query MCC account hierarchy to map child IDs
  console.log(`\n🔍 Querying MCC hierarchy under Manager ID ${mccId}...`);
  const mccCustomer = googleApi.Customer({
    customer_id: mccId,
    login_customer_id: mccId,
    refresh_token: refreshToken,
  });

  const hierarchyRows = await mccCustomer.query(`
    SELECT customer_client.id, customer_client.descriptive_name, customer_client.status
    FROM customer_client
  `);

  const managedChildIds = new Set(hierarchyRows.map((r) => String(r.customer_client.id)));
  console.log(`Verified ${managedChildIds.size} child accounts under MCC.`);

  let synced = 0;

  const fail = async (client, reason) => {
    console.error(`  ❌ ${client.name}: ${reason}`);
    const now = new Date().toISOString();
    await recordSyncFailure({
      url: supabaseUrl,
      key: supabaseKey,
      clientId: client.id,
      platform: "google",
      today: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
      now,
      syncInfo: buildSyncInfo({ errors: [{ account: String(client.google_ads_customer_id), message: reason }], okAccounts: 0, issues: [], amountDue: null, now }),
    }).catch((e) => console.error(`  ❌ ${e.message}`));
  };

  for (const client of clients) {
    const rawCustomerId = client.google_ads_customer_id;
    if (!rawCustomerId) continue;

    const cleanCustomerId = String(rawCustomerId).replace(/\D/g, "");
    if (!managedChildIds.has(cleanCustomerId)) {
      await fail(client, `Google Ads account ${rawCustomerId} is not linked to the manager account (${mccId}) or the ID is wrong`);
      continue;
    }

    console.log(`\n🔄 Syncing Google Ads for "${client.name}" (${cleanCustomerId})...`);

    const customer = googleApi.Customer({
      customer_id: cleanCustomerId,
      login_customer_id: mccId,
      refresh_token: refreshToken,
    });

    try {
      // 1. Daily Budget
      let dailyBudget = 0;
      const budgetRows = await customer.query(`
        SELECT campaign_budget.id, campaign_budget.amount_micros
        FROM campaign
        WHERE campaign.status = 'ENABLED'
      `);
      const seenBudgetIds = new Set();
      for (const row of budgetRows) {
        const bId = String(row.campaign_budget?.id ?? "");
        if (!bId || seenBudgetIds.has(bId)) continue;
        seenBudgetIds.add(bId);
        dailyBudget += Number(row.campaign_budget?.amount_micros || 0) / 1_000_000;
      }

      // 2. Month-to-date spend
      let monthlySpend = 0;
      const monthRows = await customer.query(`
        SELECT metrics.cost_micros
        FROM campaign
        WHERE segments.date DURING THIS_MONTH
      `);
      let totalSpentMicros = 0;
      for (const row of monthRows) {
        totalSpentMicros += Number(row.metrics?.cost_micros || 0);
      }
      monthlySpend = totalSpentMicros / 1_000_000;

      // 3. Today's campaign performance
      let todaySpend = 0;
      const campaigns = [];
      const todayRows = await customer.query(`
        SELECT campaign.name, campaign.status, metrics.cost_micros, metrics.clicks,
          metrics.impressions, metrics.conversions
        FROM campaign
        WHERE segments.date DURING TODAY
      `);

      for (const row of todayRows) {
        const cost = Number(row.metrics?.cost_micros || 0) / 1_000_000;
        const clicks = Number(row.metrics?.clicks || 0);
        const impressions = Number(row.metrics?.impressions || 0);
        const conversions = Number(row.metrics?.conversions || 0);
        const isEnabled = row.campaign?.status === enums.CampaignStatus.ENABLED;

        todaySpend += cost;

        if (cost > 0 || clicks > 0 || isEnabled) {
          campaigns.push({
            name: row.campaign?.name || "Unnamed Campaign",
            spent: Math.round(cost),
            clicks,
            impressions,
            ctr: impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0,
            conversions: Math.round(conversions * 100) / 100,
            cpc: clicks > 0 ? Math.round((cost / clicks) * 100) / 100 : 0,
          });
        }
      }

      campaigns.sort((a, b) => b.spent - a.spent);

      // 4. Budget State & Available Funds
      const { accountType, availableFunds: budgetFunds, effectiveDailyBurnFactor, billing } = await fetchBudgetState(customer);

      // No account budget in Google: funds cannot be read. Keep the manually entered balance
      // untouched (subtracting today's spend here compounded on every 3-hourly run).
      const fundsUnknown = budgetFunds === null;
      const finalAvailableFunds = fundsUnknown ? client.google_available_funds ?? null : budgetFunds;
      const syncInfo = { ...buildSyncInfo({ errors: [], okAccounts: 1, issues: [], amountDue: null, now: new Date().toISOString() }), fundsUnknown };

      const effectiveDailyBurn = Math.round(dailyBudget * effectiveDailyBurnFactor);
      let daysRemaining = null;
      if (accountType === "prepaid" && effectiveDailyBurn > 0 && finalAvailableFunds > 0) {
        daysRemaining = Math.round((finalAvailableFunds / effectiveDailyBurn) * 10) / 10;
      }

      const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // YYYY-MM-DD (IST)
      const snapId = `snap_google_${client.id}_${todayStr}`;
      const nowIso = new Date().toISOString();

      console.log(`  ✅ Live Google Ads Data: Available ₹${finalAvailableFunds}, Daily Budget ₹${Math.round(dailyBudget)}, Today Spend ₹${Math.round(todaySpend)}, Month Spend ₹${Math.round(monthlySpend)}, Days: ${daysRemaining ?? 'N/A'}`);

      // Upsert snapshot into Supabase spend_snapshots
      const snapRes = await fetch(`${supabaseUrl}/rest/v1/spend_snapshots`, {
        method: "POST",
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates"
        },
        body: JSON.stringify({
          id: snapId,
          client_id: client.id,
          platform: "google",
          date: todayStr,
          available_funds: finalAvailableFunds,
          daily_budget: Math.round(dailyBudget),
          effective_daily_burn: effectiveDailyBurn,
          today_spend: Math.round(todaySpend),
          days_remaining: daysRemaining,
          monthly_spend: Math.round(monthlySpend),
          account_type: accountType,
          campaigns: campaigns.slice(0, 15),
          billing,
          sync_info: syncInfo,
          updated_at: nowIso,
        })
      });

      // Update client in Supabase
      await fetch(`${supabaseUrl}/rest/v1/clients?id=eq.${client.id}`, {
        method: "PATCH",
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          ...(fundsUnknown ? {} : { google_available_funds: finalAvailableFunds }),
          google_billing_type: accountType,
          updated_at: nowIso,
        })
      });

      console.log(`  💾 Saved Snapshot & Client to Supabase (Status: ${snapRes.status})`);
      synced++;
    } catch (err) {
      await fail(client, explainGoogleError(adsErrorMessage(err), mccId));
    }
  }

  console.log(`\n==================================================`);
  console.log(`🎉 Finished Google Ads sync: ${synced} client(s) updated with real-time figures.`);
  console.log(`==================================================`);
}

runGoogleSyncDirect();

