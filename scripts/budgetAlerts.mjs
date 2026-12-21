import { sumAddedInMonth, budgetLevel, currentMonthKey } from "./budgetThreshold.mjs";

const RANK = { none: 0, warn: 1, exceeded: 2 };
export const MAX_LOGS = 10;

/** Newest-first list, trimmed to `max`. */
export function pruneLogs(logs, max = MAX_LOGS) {
  return [...logs].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, max);
}

function mailFor(client, platform, level, added, cap, warnPercent, month) {
  const label = platform === "google" ? "Google Ads" : "Meta Ads";
  const exceeded = level === "exceeded";
  const subject = exceeded
    ? `🚨 Budget threshold exceeded: ${client.name} (${label})`
    : `⚠️ Budget nearing threshold: ${client.name} (${label})`;
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:20px;border:2px solid #111827;border-radius:8px">
      <h2 style="margin:0 0 12px">${exceeded ? "Threshold exceeded" : `Over ${warnPercent}% of threshold`}</h2>
      <p><strong>${client.name}</strong> — ${label}, ${month}</p>
      <p>Budget added this month: <strong>₹${Math.round(added).toLocaleString("en-IN")}</strong><br/>
         Monthly threshold: <strong>₹${Math.round(cap).toLocaleString("en-IN")}</strong></p>
      <p style="color:#6b7280;font-size:12px">SpendFlow budget threshold alert</p>
    </div>`;
  return { subject, html };
}

/**
 * Computes this month's usage vs thresholds, emails on newly reached warn/exceeded levels
 * (once per client/platform/month/level), persists dedupe state on the client row.
 * deps: { fetchSupabase, sendMail({subject, html}), month? }
 */
export async function evaluateBudgetAlerts(clientId, deps) {
  const { fetchSupabase, sendMail } = deps;
  const month = deps.month || currentMonthKey();

  const cRes = await fetchSupabase(`/clients?id=eq.${encodeURIComponent(clientId)}&select=*`);
  const client = (await cRes.json())[0];
  if (!client) throw new Error("Client not found");
  const pRes = await fetchSupabase(
    `/payments?client_id=eq.${encodeURIComponent(clientId)}&select=platform,amount,date`
  );
  const payments = await pRes.json();

  const warnPercent = Number(client.budget_warn_percent) || 90;
  const caps = {
    google: client.google_budget_threshold == null ? null : Number(client.google_budget_threshold),
    meta: client.meta_budget_threshold == null ? null : Number(client.meta_budget_threshold),
  };
  const state = { ...(client.budget_alert_state || {}) };
  const result = {};
  let stateChanged = false;

  for (const platform of ["google", "meta"]) {
    const added = sumAddedInMonth(payments, platform, month);
    const level = budgetLevel(added, caps[platform], warnPercent);
    result[platform] = { added, cap: caps[platform], level };

    const prev = state[platform];
    const alreadyAlerted = prev && prev.month === month ? RANK[prev.level] || 0 : 0;
    if (RANK[level] > alreadyAlerted) {
      const { subject, html } = mailFor(client, platform, level, added, caps[platform], warnPercent, month);
      try {
        await sendMail({ subject, html });
      } catch (err) {
        console.warn("[budgetAlerts] mail failed:", err.message);
      }
      state[platform] = { month, level };
      stateChanged = true;
    }
  }

  const capSum = (caps.google || 0) + (caps.meta || 0);
  const combinedAdded = result.google.added + result.meta.added;
  result.combined = {
    added: combinedAdded,
    cap: capSum > 0 ? capSum : null,
    level: budgetLevel(combinedAdded, capSum, warnPercent),
  };

  if (stateChanged) {
    await fetchSupabase(`/clients?id=eq.${encodeURIComponent(clientId)}`, {
      method: "PATCH",
      body: JSON.stringify({ budget_alert_state: state }),
    });
  }
  return result;
}
