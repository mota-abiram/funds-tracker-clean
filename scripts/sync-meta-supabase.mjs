import fs from "fs";
import { accountFunds, accountIssue, buildSyncInfo } from "./metaFunds.mjs";
import { recordSyncFailure } from "./syncFailure.mjs";

// Load local environment files if present
for (const envPath of [".env", "functions/.env", "frontend/.env"]) {
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
    try { process.loadEnvFile(envPath); } catch (_) {}
  }
}

const supabaseUrl = process.env.SUPABASE_URL || "https://your-project-ref.supabase.co";
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error("❌ Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY/SUPABASE_KEY in environment variables.");
  process.exit(1);
}

const TAX_MULTIPLIER = 1.18;

async function runMetaSyncDirect() {
  console.log("==================================================");
  console.log("🚀 STARTING DIRECT SUPABASE META SYNC");
  console.log("==================================================");

  // 1. Fetch active clients from Supabase
  const res = await fetch(`${supabaseUrl}/rest/v1/clients?is_active=eq.true&select=*`, {
    headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` }
  });
  const clients = await res.json();
  if (!res.ok || !Array.isArray(clients)) {
    console.error(`❌ Supabase query failed (HTTP ${res.status}):`, clients);
    process.exit(1);
  }
  console.log(`Found ${clients.length} active clients in Supabase.`);

  let synced = 0;

  const fail = (client, syncInfo) =>
    recordSyncFailure({
      url: supabaseUrl,
      key: supabaseKey,
      clientId: client.id,
      platform: "meta",
      today: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
      now: syncInfo.checkedAt,
      syncInfo,
    }).catch((e) => console.error(`  ❌ ${e.message}`));

  for (const client of clients) {
    const metaIds = client.meta_ad_account_ids || [];
    const token = client.meta_access_token;

    if (!Array.isArray(metaIds) || metaIds.length === 0) continue;
    if (!token) {
      console.log(`⏭️  Skipping ${client.name}: has Meta account IDs but no meta_access_token.`);
      const errors = [{ account: metaIds.join(", "), message: "No Meta access token saved for this client" }];
      await fail(client, buildSyncInfo({ errors, okAccounts: 0, issues: [], amountDue: null, now: new Date().toISOString() }));
      continue;
    }

    console.log(`\n🔄 Syncing Meta for "${client.name}" (${metaIds.join(", ")})...`);
    let totalDailySpend = 0;
    let totalMonthlySpend = 0;
    let totalAvailableFunds = 0;
    let totalDailyBudget = 0;
    let hasPrepaid = false;
    let hasPostpaid = false;
    const campaigns = [];
    const errors = [];
    const issues = [];
    let okAccounts = 0;
    let amountDue = 0;
    let hasDue = false;

    for (const actId of metaIds) {
      const cleanId = actId.trim();
      const formattedId = cleanId.startsWith("act_") ? cleanId : `act_${cleanId}`;
      try {
        // Query account details
        const accRes = await fetch(`https://graph.facebook.com/v19.0/${formattedId}?fields=id,name,account_status,amount_spent,balance,currency,spend_cap,is_prepay_account,funding_source_details&access_token=${token}`);
        const accData = await accRes.json();

        if (accData.error) {
          console.warn(`  ⚠️ Meta API error on ${formattedId}: ${accData.error.message}`);
          errors.push({ account: formattedId, message: String(accData.error.message).slice(0, 200) });
          continue;
        }

        // Query today spend
        let todaySpend = 0;
        try {
          const insRes = await fetch(`https://graph.facebook.com/v19.0/${formattedId}/insights?date_preset=today&fields=spend&access_token=${token}`);
          const insData = await insRes.json();
          if (insData.data?.[0]?.spend) {
            todaySpend = parseFloat(insData.data[0].spend);
          }
        } catch {}

        // Query month spend
        let monthSpend = 0;
        try {
          const mRes = await fetch(`https://graph.facebook.com/v19.0/${formattedId}/insights?date_preset=this_month&fields=spend&access_token=${token}`);
          const mData = await mRes.json();
          if (mData.data?.[0]?.spend) {
            monthSpend = parseFloat(mData.data[0].spend);
          }
        } catch {}

        // Query campaigns
        let accDailyBudget = 0;
        try {
          const cRes = await fetch(`https://graph.facebook.com/v19.0/${formattedId}/campaigns?fields=id,name,status,daily_budget,lifetime_budget,insights{spend,clicks,impressions,conversions}&limit=50&access_token=${token}`);
          const cData = await cRes.json();
          const campList = cData.data || [];
          for (const c of campList) {
            if (c.status === "ACTIVE") {
              const b = c.daily_budget ? parseFloat(c.daily_budget) / 100 : 0;
              accDailyBudget += b;
              const ins = c.insights?.data?.[0];
              campaigns.push({
                name: c.name,
                spent: ins?.spend ? Math.round(parseFloat(ins.spend)) : 0,
                clicks: ins?.clicks ? parseInt(ins.clicks) : 0,
                impressions: ins?.impressions ? parseInt(ins.impressions) : 0,
                conversions: ins?.conversions ? parseInt(ins.conversions) : 0,
              });
            }
          }
        } catch {}

        // Balance & available funds (see metaFunds.mjs for what each account type means)
        const f = accountFunds(accData);
        if (f.kind === "prepaid") hasPrepaid = true; else hasPostpaid = true;
        if (f.amountDue !== null) { hasDue = true; amountDue += f.amountDue; }
        const availableFunds = f.funds;
        const issue = accountIssue(accData);
        if (issue) issues.push({ account: formattedId, ...issue });
        okAccounts++;

        totalAvailableFunds += availableFunds;
        totalDailySpend += todaySpend;
        totalMonthlySpend += monthSpend;
        totalDailyBudget += accDailyBudget;
      } catch (err) {
        console.warn(`  ⚠️ Failed fetching ${formattedId}: ${err.message}`);
        errors.push({ account: formattedId, message: String(err.message).slice(0, 200) });
      }
    }

    const nowIso0 = new Date().toISOString();
    const syncInfo = buildSyncInfo({ errors, okAccounts, issues, amountDue: hasDue ? amountDue : null, now: nowIso0 });

    // Nothing answered (bad token, no permission): keep the last good figures instead of
    // saving 0, and just record why. updated_at is left alone so "Updated" stays honest.
    if (syncInfo.status === "failed") {
      console.warn(`  ❌ ${client.name}: every Meta account failed, keeping last known figures.`);
      await fail(client, syncInfo);
      continue;
    }

    const effectiveBurn = totalDailyBudget * TAX_MULTIPLIER;
    const daysRemaining = effectiveBurn > 0 && totalAvailableFunds > 0
      ? Math.round((totalAvailableFunds / effectiveBurn) * 10) / 10
      : null;

    const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // YYYY-MM-DD (IST)
    const snapId = `snap_meta_${client.id}_${todayStr}`;
    const nowIso = new Date().toISOString();

    console.log(`  ✅ Live Meta Data: Available Funds ₹${Math.round(totalAvailableFunds)}, Month Spend: ₹${Math.round(totalMonthlySpend)}, Days: ${daysRemaining ?? 'N/A'}`);

    // Upsert snapshot into Supabase spend_snapshots table
    const snapshot = {
      id: snapId,
      client_id: client.id,
      platform: "meta",
      date: todayStr,
      available_funds: Math.round(totalAvailableFunds),
      daily_budget: Math.round(totalDailyBudget),
      effective_daily_burn: Math.round(effectiveBurn),
      today_spend: Math.round(totalDailySpend),
      days_remaining: daysRemaining,
      monthly_spend: Math.round(totalMonthlySpend),
      account_type: hasPostpaid && !hasPrepaid ? "postpaid" : "prepaid",
      campaigns: campaigns.slice(0, 10),
      updated_at: nowIso,
      sync_info: syncInfo,
    };
    const saveSnapshot = (body) => fetch(`${supabaseUrl}/rest/v1/spend_snapshots`, {
      method: "POST",
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates"
      },
      body: JSON.stringify(body),
    });
    let snapRes = await saveSnapshot(snapshot);
    if (!snapRes.ok && (await snapRes.clone().text()).includes("sync_info")) {
      // supabase/snapshot_sync_info.sql has not been run yet: save without it
      const { sync_info, ...withoutSyncInfo } = snapshot;
      snapRes = await saveSnapshot(withoutSyncInfo);
    }

    // Update client in Supabase
    await fetch(`${supabaseUrl}/rest/v1/clients?id=eq.${client.id}`, {
      method: "PATCH",
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        meta_available_funds: Math.round(totalAvailableFunds),
        meta_billing_type: hasPostpaid && !hasPrepaid ? "postpaid" : "prepaid",
        updated_at: nowIso,
      })
    });

    console.log(`  💾 Saved Snapshot & Client to Supabase (Status: ${snapRes.status})`);
    synced++;
  }

  console.log(`\n==================================================`);
  console.log(`🎉 Finished Meta sync: ${synced} client(s) updated with real-time figures.`);
  console.log(`==================================================`);
}

runMetaSyncDirect();
