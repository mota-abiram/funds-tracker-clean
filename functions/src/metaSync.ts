import { onSchedule } from "firebase-functions/v2/scheduler";
import * as admin from "firebase-admin";
import axios from "axios";
import { TAX_MULTIPLIER } from "./tax";
import {
  isSupabaseConfigured,
  getSupabaseActiveClients,
  getSupabaseClient,
  saveSupabaseSnapshot,
  updateSupabaseClient,
} from "./supabase";


interface MetaAccountInsights {
  spend?: string;
}

// Canonical action types only. Meta's `actions` array includes both a
// top-level type (e.g. "purchase", "lead") AND namespaced duplicates for the
// same event (e.g. "offsite_conversion.fb_pixel_purchase",
// "onsite_conversion.lead_grouped"). Matching on substrings like "conversion"
// or "lead" counts the same conversion multiple times, so we only match
// these exact keys.
const CONVERSION_ACTION_TYPES = new Set([
  "purchase",
  "omni_purchase",
  "lead",
  "complete_registration",
]);

// Follows Meta's `paging.next` cursor so campaign/insight lists longer than
// a single page (default ~25-100 rows) aren't silently truncated.
async function fetchAllPages(url: string, params: Record<string, any>): Promise<any[]> {
  const results: any[] = [];
  let nextUrl: string | null = url;
  let nextParams: Record<string, any> | undefined = params;
  let pageCount = 0;

  while (nextUrl && pageCount < 20) {
    const res: any = await axios.get(nextUrl, nextParams ? { params: nextParams } : undefined);
    results.push(...(res.data?.data || []));
    nextUrl = res.data?.paging?.next || null;
    nextParams = undefined; // paging.next is a fully-qualified URL already
    pageCount++;
  }

  return results;
}

// Scheduled for daily at 8:00 AM IST (which is 2:30 AM UTC)
export const runMetaSync = async (specificClientId?: string) => {
  const db = admin.firestore();

  try {
    const docs: Array<{
      id: string;
      data: () => any;
      ref?: { update: (data: any) => Promise<any> };
    }> = [];

    if (isSupabaseConfigured()) {
      try {
        if (specificClientId) {
          const sbClient = await getSupabaseClient(specificClientId);
          if (sbClient) {
            docs.push({
              id: sbClient.id,
              data: () => ({
                name: sbClient.name,
                slug: sbClient.slug,
                metaAdAccountIds: sbClient.meta_ad_account_ids || [],
                metaAccessToken: sbClient.meta_access_token,
                isActive: sbClient.is_active,
              }),
              ref: {
                update: async (u: any) => {
                  try {
                    await updateSupabaseClient(sbClient.id, {
                      meta_available_funds: u.metaAvailableFunds,
                    });
                  } catch (e) {}
                  try {
                    await db.collection("clients").doc(sbClient.id).update(u);
                  } catch (e) {}
                },
              },
            });
          }
        } else {
          const sbClients = await getSupabaseActiveClients();
          for (const sbClient of sbClients) {
            docs.push({
              id: sbClient.id,
              data: () => ({
                name: sbClient.name,
                slug: sbClient.slug,
                metaAdAccountIds: sbClient.meta_ad_account_ids || [],
                metaAccessToken: sbClient.meta_access_token,
                isActive: sbClient.is_active,
              }),
              ref: {
                update: async (u: any) => {
                  try {
                    await updateSupabaseClient(sbClient.id, {
                      meta_available_funds: u.metaAvailableFunds,
                    });
                  } catch (e) {}
                  try {
                    await db.collection("clients").doc(sbClient.id).update(u);
                  } catch (e) {}
                },
              },
            });
          }
        }
      } catch (err) {
        console.warn("Could not load clients from Supabase for Meta sync:", err);
      }
    }

    if (docs.length === 0) {
      if (specificClientId) {
        const clientDoc = await db.collection("clients").doc(specificClientId).get();
        if (clientDoc.exists) {
          docs.push({
            id: clientDoc.id,
            data: () => clientDoc.data(),
            ref: clientDoc.ref,
          });
        }
      } else {
        const activeClientsSnap = await db
          .collection("clients")
          .where("isActive", "==", true)
          .get();
        for (const doc of activeClientsSnap.docs) {
          docs.push({
            id: doc.id,
            data: () => doc.data(),
            ref: doc.ref,
          });
        }
      }
    }

    if (docs.length === 0) {
      console.log("No active clients found for Meta sync.");
      return { success: true, message: "No active clients" };
    }

    let syncedCount = 0;

    for (const clientDoc of docs) {
      const clientData = clientDoc.data();
      if (!clientData) continue;
      const metaAdAccountIds: string[] = clientData.metaAdAccountIds || [];
      const clientMetaToken = clientData.metaAccessToken;

      if (metaAdAccountIds.length === 0) {
        continue;
      }

      if (!clientMetaToken) {
        console.log(`Skipping Meta sync for ${clientData.name}: No metaAccessToken provided.`);
        continue;
      }

      console.log(`Syncing Meta accounts for client ${clientData.name} (${clientDoc.id})...`);

      let totalDailySpend = 0;
      let totalMonthlySpend = 0;
      let totalAvailableFunds = 0;
      let totalDailyBudget = 0;
      let hasPrepaidAccount = false;
      let hasPostpaidAccount = false;
      const totalCampaigns: any[] = [];
      const failedAccountIds: string[] = [];
      let successCount = 0;

      for (const actId of metaAdAccountIds) {
        const cleanActId = actId.trim();
        if (!cleanActId) continue;
        const formattedActId = cleanActId.startsWith("act_") ? cleanActId : `act_${cleanActId}`;

        try {
          // 1. Get spend today
          const todayRes = await axios.get(
            `https://graph.facebook.com/v19.0/${formattedActId}/insights`,
            {
              params: {
                fields: "spend",
                date_preset: "today",
                level: "account",
                access_token: clientMetaToken,
              },
            }
          );

          // 2. Get spend this month
          const monthRes = await axios.get(
            `https://graph.facebook.com/v19.0/${formattedActId}/insights`,
            {
              params: {
                fields: "spend",
                date_preset: "this_month",
                level: "account",
                access_token: clientMetaToken,
              },
            }
          );

          // 3. Get basic account details (balance, amount_spent, etc.)
          const accountRes = await axios.get(
            `https://graph.facebook.com/v19.0/${formattedActId}`,
            {
              params: {
                fields: "amount_spent,balance,currency,spend_cap,funding_source_details,is_prepay_account",
                access_token: clientMetaToken,
              },
            }
          );

          // 4. Get active campaigns to calculate daily budget (paginated)
          let campaignsData: any[] = [];
          try {
            campaignsData = await fetchAllPages(
              `https://graph.facebook.com/v19.0/${formattedActId}/campaigns`,
              {
                fields: "id,name,daily_budget,lifetime_budget,effective_status",
                limit: 100,
                access_token: clientMetaToken,
              }
            );
          } catch (campaignErr: any) {
            console.error(`Error fetching campaigns for ${formattedActId}:`, campaignErr.response?.data || campaignErr.message);
          }

          // 5. Get campaign-level insights for today (paginated)
          let campaignInsightsData: any[] = [];
          try {
            campaignInsightsData = await fetchAllPages(
              `https://graph.facebook.com/v19.0/${formattedActId}/insights`,
              {
                level: "campaign",
                date_preset: "today",
                fields: "campaign_id,spend,clicks,impressions,ctr,cpc,actions",
                limit: 100,
                access_token: clientMetaToken,
              }
            );
          } catch (insightErr: any) {
            console.error(`Error fetching campaign insights for ${formattedActId}:`, insightErr.response?.data || insightErr.message);
          }

          const todayData: MetaAccountInsights[] = todayRes.data?.data || [];
          const monthData: MetaAccountInsights[] = monthRes.data?.data || [];
          const accDetails = accountRes.data || {};

          const spendToday = todayData.length > 0 ? parseFloat(todayData[0].spend || "0") : 0;
          const spendMonth = monthData.length > 0 ? parseFloat(monthData[0].spend || "0") : 0;

          totalDailySpend += spendToday;
          totalMonthlySpend += spendMonth;

          const rawSpendCap = accDetails.spend_cap ? parseFloat(accDetails.spend_cap) / 100 : 0;
          const rawAmountSpent = accDetails.amount_spent ? parseFloat(accDetails.amount_spent) / 100 : 0;

          // Meta's `balance` field is the amount currently OWED (postpaid
          // debt), not a spendable prepaid wallet — treating it as available
          // funds reported a client's debt as money they could still spend.
          // Only `is_prepay_account` + a parsed funding_source_details
          // display string (the actual prepaid card/wallet balance) counts
          // as available prepaid funds.
          let rawBalance = 0;
          let accountIsPrepaid = false;

          if (accDetails.is_prepay_account === true) {
            const fundingDetails = accDetails.funding_source_details;
            if (fundingDetails?.display_string) {
              const match = fundingDetails.display_string.match(/(?:[\$₹£€¥]|\w{3})\s*([\d,]+\.?\d*)/);
              if (match) {
                rawBalance = parseFloat(match[1].replace(/,/g, ""));
                accountIsPrepaid = true;
              }
            }
            if (!accountIsPrepaid && rawSpendCap > 0) {
              rawBalance = Math.max(0, rawSpendCap - rawAmountSpent);
              accountIsPrepaid = true;
            }
          }

          // Map campaign insights by campaign ID
          const campaignsMap = new Map<string, any>();
          for (const insight of campaignInsightsData) {
            campaignsMap.set(insight.campaign_id, insight);
          }

          // Sum up daily budget of active campaigns and format active campaign metrics
          let adAccDailyBudget = 0;
          for (const camp of campaignsData) {
            if (camp.effective_status === "ACTIVE") {
              if (camp.daily_budget) {
                adAccDailyBudget += parseFloat(camp.daily_budget) / 100;
              }

              const insight = campaignsMap.get(camp.id);
              const spent = insight ? parseFloat(insight.spend || "0") : 0;
              const clicks = insight ? parseInt(insight.clicks || "0") : 0;
              const impressions = insight ? parseInt(insight.impressions || "0") : 0;
              const ctr = insight ? parseFloat(insight.ctr || "0") : 0;
              const cpc = insight ? parseFloat(insight.cpc || "0") : 0;

              let conversions = 0;
              if (insight && insight.actions) {
                conversions = insight.actions
                  .filter((a: any) => CONVERSION_ACTION_TYPES.has(a.action_type))
                  .reduce((sum: number, a: any) => sum + parseInt(a.value || "0"), 0);
              }

              totalCampaigns.push({
                name: camp.name || "Unnamed Campaign",
                spent,
                clicks,
                impressions,
                ctr: Math.round(ctr * 100) / 100,
                cpc,
                conversions,
              });
            }
          }
          totalDailyBudget += adAccDailyBudget;

          if (accountIsPrepaid) {
            totalAvailableFunds += rawBalance;
            hasPrepaidAccount = true;
          } else if (rawSpendCap > 0) {
            const remainingCap = Math.max(0, rawSpendCap - rawAmountSpent);
            totalAvailableFunds += remainingCap;
            hasPostpaidAccount = true;
          } else {
            hasPostpaidAccount = true;
          }

          successCount++;
        } catch (err: any) {
          console.error(`Error fetching Meta API for account ${cleanActId}:`, err.response?.data || err.message);
          failedAccountIds.push(cleanActId);
        }
      }

      if (failedAccountIds.length > 0) {
        console.warn(`Meta sync had ${failedAccountIds.length} failed account(s) for ${clientData.name}: ${failedAccountIds.join(", ")}`);
      }

      // If every account failed, don't write a snapshot showing 0 funds —
      // that reads as "account ran out of money" instead of "API call failed".
      if (successCount === 0) {
        if (clientDoc.ref) {
          try {
            await clientDoc.ref.update({
              metaSyncErrors: failedAccountIds,
              metaLastSyncStatus: "error",
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          } catch (e) {}
        }
        console.error(`Skipping snapshot for ${clientData.name}: all Meta accounts failed to sync.`);
        continue;
      }

      syncedCount++;

      let accountType: "prepaid" | "postpaid" | "no_budget" = "no_budget";
      if (hasPrepaidAccount) {
        accountType = "prepaid";
      } else if (hasPostpaidAccount) {
        accountType = "postpaid";
      }

      let daysRemaining: number | null = null;
      // The balance read from Meta is the real wallet, already tax-inclusive,
      // but campaign daily budgets are pre-tax. Measured drawdown for Rubrick
      // Exit -14 was 1.1807x reported spend across 14 consecutive snapshots,
      // so runway must divide by the grossed-up burn or it overstates by ~18%.
      const effectiveDailyBurn = totalDailyBudget * TAX_MULTIPLIER;
      if (effectiveDailyBurn > 0 && totalAvailableFunds > 0) {
        daysRemaining = Math.round((totalAvailableFunds / effectiveDailyBurn) * 10) / 10;
      }

      const dateStr = new Date().toLocaleDateString("en-IN", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).split("/").reverse().join("-");

      // 1. Mirror to Supabase spend_snapshots table
      if (isSupabaseConfigured()) {
        try {
          const snapId = `snap_meta_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
          await saveSupabaseSnapshot({
            id: snapId,
            client_id: clientDoc.id,
            platform: "meta",
            date: dateStr,
            available_funds: Math.round(totalAvailableFunds),
            daily_budget: Math.round(totalDailyBudget),
            effective_daily_burn: Math.round(effectiveDailyBurn),
            today_spend: Math.round(totalDailySpend),
            days_remaining: daysRemaining,
            monthly_spend: Math.round(totalMonthlySpend),
            account_type: accountType,
            campaigns: totalCampaigns,
            updated_at: new Date().toISOString(),
          });
          await updateSupabaseClient(clientDoc.id, {
            meta_available_funds: Math.round(totalAvailableFunds),
          });
        } catch (sbErr) {
          console.warn("Could not mirror Meta snapshot to Supabase:", sbErr);
        }
      }

      // 2. Dual-write to Firestore for backward compatibility & Firestore triggers
      try {
        await db.collection("spendSnapshots").add({
          clientId: clientDoc.id,
          platform: "meta",
          date: dateStr,
          availableFunds: Math.round(totalAvailableFunds),
          dailyBudget: Math.round(totalDailyBudget),
          // Daily budget in the same terms as availableFunds, so the UI can
          // divide the two directly without knowing the tax treatment.
          effectiveDailyBurn: Math.round(effectiveDailyBurn),
          todaySpend: Math.round(totalDailySpend),
          daysRemaining: daysRemaining,
          monthlySpend: Math.round(totalMonthlySpend),
          accountType: accountType,
          campaigns: totalCampaigns,
          syncErrors: failedAccountIds.length > 0 ? failedAccountIds : null,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        // Update available funds in client document
        if (clientDoc.ref) {
          await clientDoc.ref.update({
            metaAvailableFunds: Math.round(totalAvailableFunds),
            metaSyncErrors: failedAccountIds.length > 0 ? failedAccountIds : admin.firestore.FieldValue.delete(),
            metaLastSyncStatus: failedAccountIds.length > 0 ? "partial" : "success",
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
      } catch (fsErr) {
        console.warn("Could not write Meta snapshot to Firestore:", fsErr);
      }

      console.log(`Saved spendSnapshot for Meta client ${clientData.name}. Spend Month: ₹${totalMonthlySpend}`);
    }

    return { success: true, syncedCount };
  } catch (error: any) {
    console.error("Meta Sync execution failed:", error);
    return { success: false, error: error.message };
  }
};

// 1. The scheduled cron job (runs automatically every 30 minutes)
export const metaSync = onSchedule(
  {
    schedule: "*/30 * * * *",
    timeZone: "Asia/Kolkata",
    timeoutSeconds: 300,
  },
  async (event) => {
    await runMetaSync();
  }
);
