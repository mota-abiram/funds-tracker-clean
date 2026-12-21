/**
 * =============================================================================
 * Example Agency FUNDS TRACKER - GOOGLE ADS MCC SUPABASE SYNC SCRIPT
 * =============================================================================
 *
 * This script runs directly inside your Google Ads Manager Account (MCC):
 * 1. Fetches all active clients from your Supabase database via REST API.
 * 2. Matches child accounts under this MCC by their 10-digit Google Customer ID.
 * 3. Extracts real-time daily budget, today's spend, month-to-date spend, 
 *    and available wallet funds / billing limit.
 * 4. Writes live spend snapshots directly into Supabase (spend_snapshots table)
 *    and updates the client status in real time.
 *
 * ZERO FIREBASE DEPENDENCIES: 100% connected directly to Supabase.
 *
 * =============================================================================
 * STEP-BY-STEP SETUP IN GOOGLE ADS MCC:
 * =============================================================================
 * 1. Log in to your Google Ads Manager Account (MCC) (https://ads.google.com).
 * 2. In the top navigation bar, click "Tools and Settings" (wrench icon) > "Bulk Actions" > "Scripts".
 * 3. Click the blue "+" button to create a new script.
 * 4. Name the script: "Example Agency - Supabase Budget Sync".
 * 5. Replace any default code by pasting this ENTIRE file into the script editor.
 * 6. Click "Authorize" below the editor when Google prompts for script permissions.
 * 7. Click "Preview" or "Run" to test. Check the "Logs" tab to verify all accounts sync.
 * 8. Return to the Scripts dashboard, click the Frequency / Schedule column, and set
 *    it to run automatically every "Hourly" or "Every 6 hours".
 * =============================================================================
 */

// Supabase Configuration
var SUPABASE_URL = "https://your-project-ref.supabase.co";
var SUPABASE_KEY = "YOUR_SUPABASE_KEY";

// 18% GST Multiplier for Indian Ad Accounts
var TAX_MULTIPLIER = 1.18;

function main() {
  Logger.log("==================================================");
  Logger.log("🚀 STARTING GOOGLE ADS MCC SUPABASE SYNC");
  Logger.log("==================================================");

  // 1. Fetch active clients from Supabase who have a Google Ads Customer ID
  var clientsUrl = SUPABASE_URL + "/rest/v1/clients?is_active=eq.true&google_ads_customer_id=not.is.null&select=id,name,google_ads_customer_id,google_available_funds,google_billing_type";
  var clientsRes = UrlFetchApp.fetch(clientsUrl, {
    method: "get",
    headers: {
      "apikey": SUPABASE_KEY,
      "Authorization": "Bearer " + SUPABASE_KEY
    },
    muteHttpExceptions: true
  });

  if (clientsRes.getResponseCode() !== 200) {
    Logger.log("❌ Failed to fetch clients from Supabase. HTTP Code: " + clientsRes.getResponseCode() + " Body: " + clientsRes.getContentText());
    return;
  }

  var clients = JSON.parse(clientsRes.getContentText());
  Logger.log("Found " + clients.length + " client(s) with Google Ads Customer ID in Supabase.");

  // Map clients by normalized 10-digit customer ID (strip dashes and spaces)
  var clientMap = {};
  for (var i = 0; i < clients.length; i++) {
    var c = clients[i];
    if (c.google_ads_customer_id) {
      var clean = c.google_ads_customer_id.toString().replace(/-/g, "").trim();
      clientMap[clean] = c;
    }
  }

  // 2. Query all accounts managed under this MCC
  var accountIterator = AdsManagerApp.accounts().get();
  var syncedCount = 0;

  while (accountIterator.hasNext()) {
    var account = accountIterator.next();
    var rawId = account.getCustomerId();
    var cleanId = rawId.replace(/-/g, "").trim();

    // Check if this account belongs to an active client in FundsTracker
    var targetClient = clientMap[cleanId];
    if (!targetClient) {
      continue; // Skip accounts not registered in FundsTracker
    }

    Logger.log("\n🔄 Syncing Google Ads for '" + targetClient.name + "' (" + rawId + ")...");

    // Select the client account context to execute queries
    AdsManagerApp.select(account);

    try {
      syncSingleAccount(targetClient, cleanId);
      syncedCount++;
    } catch (e) {
      Logger.log("  ⚠️ Failed syncing account " + rawId + ": " + e.toString());
    }
  }

  Logger.log("\n==================================================");
  Logger.log("🎉 COMPLETED: Successfully synced " + syncedCount + " Google Ads account(s) to Supabase.");
  Logger.log("==================================================");
}

function syncSingleAccount(client, cleanCustomerId) {
  // 1. Calculate daily budget from ENABLED campaigns
  var dailyBudget = 0;
  var seenBudgetIds = {};

  try {
    var budgetIter = AdsApp.search(
      "SELECT campaign_budget.id, campaign_budget.amount_micros " +
      "FROM campaign WHERE campaign.status = 'ENABLED'"
    );
    while (budgetIter.hasNext()) {
      var bRow = budgetIter.next();
      if (bRow.campaignBudget && bRow.campaignBudget.amountMicros) {
        var bId = bRow.campaignBudget.id.toString();
        if (!seenBudgetIds[bId]) {
          seenBudgetIds[bId] = true;
          dailyBudget += parseFloat(bRow.campaignBudget.amountMicros) / 1000000;
        }
      }
    }
  } catch (err) {
    Logger.log("  ⚠️ Daily budget search notice: " + err.toString());
  }

  // 2. Calculate Month-to-date spend
  var totalSpentMicros = 0;
  try {
    var monthIter = AdsApp.search(
      "SELECT metrics.cost_micros " +
      "FROM campaign " +
      "WHERE segments.date DURING THIS_MONTH"
    );
    while (monthIter.hasNext()) {
      var mRow = monthIter.next();
      if (mRow.metrics && mRow.metrics.costMicros) {
        totalSpentMicros += parseFloat(mRow.metrics.costMicros);
      }
    }
  } catch (err) {
    try {
      var monthReport = AdsApp.report("SELECT Cost FROM CAMPAIGN_PERFORMANCE_REPORT DURING THIS_MONTH");
      var mRows = monthReport.rows();
      while (mRows.hasNext()) {
        var mCost = parseFloat((mRows.next()["Cost"] || "0").toString().replace(/,/g, ""));
        totalSpentMicros += (mCost * 1000000);
      }
    } catch (e2) {}
  }
  var monthlySpend = totalSpentMicros / 1000000;

  // 3. Calculate Today's spend and active campaigns breakdown
  var todayCost = 0;
  var campaigns = [];
  try {
    var todayIter = AdsApp.search(
      "SELECT campaign.name, campaign.status, metrics.cost_micros, " +
      "metrics.clicks, metrics.impressions, metrics.conversions " +
      "FROM campaign WHERE segments.date DURING TODAY"
    );
    while (todayIter.hasNext()) {
      var row = todayIter.next();
      var cost = (row.metrics && row.metrics.costMicros) ? parseFloat(row.metrics.costMicros) / 1000000 : 0;
      var clicks = (row.metrics && row.metrics.clicks) ? parseInt(row.metrics.clicks, 10) : 0;
      var impressions = (row.metrics && row.metrics.impressions) ? parseInt(row.metrics.impressions, 10) : 0;
      var conversions = (row.metrics && row.metrics.conversions) ? parseFloat(row.metrics.conversions) : 0;
      var campName = (row.campaign && row.campaign.name) ? row.campaign.name : "Unnamed Campaign";
      var campStatus = (row.campaign && row.campaign.status) ? row.campaign.status : "";

      todayCost += cost;

      if (cost > 0 || clicks > 0 || campStatus === "ENABLED") {
        campaigns.push({
          name: campName,
          spent: Math.round(cost),
          clicks: clicks,
          impressions: impressions,
          ctr: impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0,
          conversions: Math.round(conversions * 100) / 100,
          cpc: clicks > 0 ? Math.round((cost / clicks) * 100) / 100 : 0
        });
      }
    }
  } catch (err) {
    Logger.log("  ⚠️ Today campaigns search notice: " + err.toString());
  }

  campaigns.sort(function(a, b) { return b.spent - a.spent; });
  if (campaigns.length > 15) campaigns = campaigns.slice(0, 15);

  // 4. Determine Available Funds & Billing Model via account_budget
  var availableFunds = null;
  var accountType = "prepaid";
  var billing = null;

  try {
    var budgetIter = AdsApp.search(
      "SELECT account_budget.status, " +
      "account_budget.approved_spending_limit_micros, " +
      "account_budget.approved_spending_limit_type, " +
      "account_budget.amount_served_micros, " +
      "account_budget.total_adjustments_micros, " +
      "account_budget.purchase_order_number, " +
      "account_budget.approved_start_date_time, " +
      "account_budget.approved_end_date_time " +
      "FROM account_budget " +
      "WHERE account_budget.status = 'APPROVED'"
    );

    var approvedOrders = [];
    while (budgetIter.hasNext()) {
      approvedOrders.push(budgetIter.next().accountBudget);
    }

    if (approvedOrders.length > 0) {
      var isInfinite = false;
      var totalRemaining = 0;

      for (var o = 0; o < approvedOrders.length; o++) {
        var ord = approvedOrders[o];
        if (ord.approvedSpendingLimitType === "INFINITE") {
          isInfinite = true;
          break;
        }
        var limitMicros = parseFloat(ord.approvedSpendingLimitMicros || 0);
        if (limitMicros > 0) {
          var servedMicros = parseFloat(ord.amountServedMicros || 0);
          var adjustmentsMicros = parseFloat(ord.totalAdjustmentsMicros || 0);
          totalRemaining += Math.max(0, (limitMicros + adjustmentsMicros - servedMicros) / 1000000);
        }
      }

      if (isInfinite) {
        accountType = "postpaid";
        availableFunds = 0;
      } else {
        accountType = "prepaid";
        // Open-ended order => prepaid wallet (Google shows wallet balance with 18% GST included)
        var hasNoEndDate = approvedOrders.every(function(ord) { return !ord.approvedEndDateTime; });
        var grossFactor = hasNoEndDate ? TAX_MULTIPLIER : 1.0;
        availableFunds = Math.round(totalRemaining * grossFactor);
      }

      var firstOrd = approvedOrders[0];
      billing = {
        poNumber: firstOrd.purchaseOrderNumber || "N/A",
        spendingLimit: isInfinite ? "Unlimited" : Math.round(totalRemaining),
        start: firstOrd.approvedStartDateTime || "N/A",
        end: firstOrd.approvedEndDateTime || "N/A"
      };
    } else {
      // Manual payments wallet without active account_budget order
      accountType = (client.google_billing_type === "postpaid") ? "postpaid" : "prepaid";
      if (accountType === "postpaid") {
        availableFunds = 0;
      } else if (client.google_available_funds !== null && client.google_available_funds !== undefined) {
        availableFunds = Math.max(0, Math.round(client.google_available_funds - todayCost));
      } else {
        availableFunds = 0;
      }
    }
  } catch (bErr) {
    Logger.log("  ⚠️ account_budget notice: " + bErr.toString());
    accountType = client.google_billing_type || "prepaid";
    availableFunds = client.google_available_funds || 0;
  }

  // 5. Calculate Runway (Days Remaining)
  var effectiveDailyBurnFactor = (accountType === "postpaid") ? 1.0 : TAX_MULTIPLIER;
  var effectiveDailyBurn = Math.round(dailyBudget * effectiveDailyBurnFactor);
  var daysRemaining = null;

  if (accountType === "prepaid" && effectiveDailyBurn > 0 && availableFunds > 0) {
    daysRemaining = Math.round((availableFunds / effectiveDailyBurn) * 10) / 10;
  }

  // 6. Push real-time snapshot directly to Supabase
  var todayStr = Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd");
  var snapId = "snap_google_" + client.id + "_" + todayStr;
  var nowIso = new Date().toISOString();

  var snapshotBody = {
    id: snapId,
    client_id: client.id,
    platform: "google",
    date: todayStr,
    available_funds: Math.round(availableFunds || 0),
    daily_budget: Math.round(dailyBudget),
    effective_daily_burn: effectiveDailyBurn,
    today_spend: Math.round(todayCost),
    days_remaining: daysRemaining,
    monthly_spend: Math.round(monthlySpend),
    account_type: accountType,
    campaigns: campaigns,
    billing: billing,
    updated_at: nowIso
  };

  // Upsert into spend_snapshots
  var snapRes = UrlFetchApp.fetch(SUPABASE_URL + "/rest/v1/spend_snapshots", {
    method: "post",
    contentType: "application/json",
    headers: {
      "apikey": SUPABASE_KEY,
      "Authorization": "Bearer " + SUPABASE_KEY,
      "Prefer": "resolution=merge-duplicates"
    },
    payload: JSON.stringify(snapshotBody),
    muteHttpExceptions: true
  });

  // Update client google_available_funds & google_billing_type
  var clientUpdate = {
    google_available_funds: Math.round(availableFunds || 0),
    google_billing_type: accountType,
    updated_at: nowIso
  };

  var patchRes = UrlFetchApp.fetch(SUPABASE_URL + "/rest/v1/clients?id=eq." + client.id, {
    method: "patch",
    contentType: "application/json",
    headers: {
      "apikey": SUPABASE_KEY,
      "Authorization": "Bearer " + SUPABASE_KEY
    },
    payload: JSON.stringify(clientUpdate),
    muteHttpExceptions: true
  });

  Logger.log("  ✅ Synced: Available ₹" + Math.round(availableFunds || 0) + ", Today Spend ₹" + Math.round(todayCost) + ", Month Spend ₹" + Math.round(monthlySpend) + ", Days: " + (daysRemaining !== null ? daysRemaining : "N/A"));
  Logger.log("  💾 Supabase Snapshot HTTP " + snapRes.getResponseCode() + ", Client Update HTTP " + patchRes.getResponseCode());
}
