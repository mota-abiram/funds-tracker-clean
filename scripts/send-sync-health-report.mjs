/**
 * =============================================================================
 * Example Agency Funds Tracker - Sync & Credential Health Audit Dispatcher
 * =============================================================================
 * Audits all active clients for:
 *   1. Expired / Invalid Meta Access Tokens
 *   2. Missing Meta Ad Account Permissions (ads_read / ads_management)
 *   3. Missing Meta Access Token (Pending setup)
 *   4. Google Ads Customer IDs not linked under MCC
 *   5. Pending Client Notification Emails or WhatsApp Alert Contacts
 *
 * Usage:
 *   node scripts/send-sync-health-report.mjs --dry-run
 *   node scripts/send-sync-health-report.mjs
 *   node scripts/send-sync-health-report.mjs --to=user11@example.com,user12@example.com
 * =============================================================================
 */

import fs from "fs";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
let GoogleAdsApi;
try {
  ({ GoogleAdsApi } = require("google-ads-api"));
} catch (_) {
  try {
    ({ GoogleAdsApi } = require("../functions/node_modules/google-ads-api"));
  } catch (_) {}
}

for (const envPath of [".env", "functions/.env", "frontend/.env"]) {
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
    try { process.loadEnvFile(envPath); } catch (_) {}
  }
}

const supabaseUrl = process.env.SUPABASE_URL || "https://your-project-ref.supabase.co";
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;
const zeptoToken = process.env.ZEPTOMAIL_SEND_MAIL_TOKEN;
const senderEmail = process.env.ZEPTOMAIL_FROM_EMAIL || "user2@example.com";
const senderName = process.env.ZEPTOMAIL_FROM_NAME || "Example Agency Budget Alerts";
const mccId = (process.env.GOOGLE_MCC_ID || "9999999999").replace(/-/g, "").trim();

const args = process.argv.slice(2);
const isDryRun = args.includes("--dry-run");
const toArg = args.find((a) => a.startsWith("--to="));

if (!supabaseUrl || !supabaseKey) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY/SUPABASE_KEY.");
  process.exit(1);
}

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

async function getRecipients() {
  if (toArg) {
    return toArg.replace("--to=", "").split(",").map((e) => e.trim()).filter((e) => e.includes("@"));
  }
  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/agency_settings?id=eq.notifications&select=settings`, {
      headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
    });
    const rows = await res.json();
    const s = rows?.[0]?.settings || {};
    const combined = [
      ...(s.reportEmails || []),
      ...(s.accountsEmails || []),
      ...(s.managementEmails || []),
    ].filter((e) => e && e.includes("@"));
    const unique = [...new Set(combined.map((e) => e.trim().toLowerCase()))];
    if (unique.length > 0) return unique;
  } catch (_) {}
  return ["user5@example.com", "user4@example.com", "user3@example.com"];
}

async function fetchMccChildIds() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const developerToken = process.env.GOOGLE_DEVELOPER_TOKEN;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;
  if (!GoogleAdsApi || !clientId || !clientSecret || !developerToken || !refreshToken) {
    return null;
  }
  try {
    const googleApi = new GoogleAdsApi({ client_id: clientId, client_secret: clientSecret, developer_token: developerToken });
    const mccCustomer = googleApi.Customer({ customer_id: mccId, login_customer_id: mccId, refresh_token: refreshToken });
    const rows = await mccCustomer.query(`
      SELECT customer_client.id, customer_client.status
      FROM customer_client
    `);
    const set = new Set();
    for (const r of rows) {
      if (r.customer_client?.id) set.add(String(r.customer_client.id).replace(/-/g, ""));
    }
    return set;
  } catch (err) {
    console.warn("Could not query Google Ads MCC hierarchy:", err.message);
    return null;
  }
}

async function auditClients() {
  const res = await fetch(`${supabaseUrl}/rest/v1/clients?is_active=eq.true&order=name.asc&select=*`, {
    headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
  });
  const clients = await res.json();
  if (!res.ok || !Array.isArray(clients)) {
    throw new Error(`Supabase query failed (HTTP ${res.status}): ${JSON.stringify(clients)}`);
  }

  const mccIds = await fetchMccChildIds();
  const syncBlockers = [];
  const pendingConfigs = [];

  for (const c of clients) {
    if (c.status === "paused" || c.status === "deactivated") continue;

    // 1. Audit Meta Ads
    const metaIds = Array.isArray(c.meta_ad_account_ids) ? c.meta_ad_account_ids.filter(Boolean) : [];
    const metaToken = (c.meta_access_token || "").trim();

    if (metaIds.length > 0 && !metaToken) {
      syncBlockers.push({
        clientName: c.name,
        clientSlug: c.slug,
        platform: "Meta Ads",
        accountId: metaIds.join(", "),
        issueType: "PENDING TOKEN",
        badgeColor: "#d97706",
        badgeBg: "#fffbeb",
        detail: "Meta Ad Account ID is configured, but the Meta Access Token is missing.",
        actionRequired: "Generate a System User Token in Meta Business Settings and paste it into Client Settings.",
      });
    } else if (metaIds.length > 0 && metaToken) {
      for (const rawActId of metaIds) {
        const cleanId = rawActId.trim();
        const formattedId = cleanId.startsWith("act_") ? cleanId : `act_${cleanId}`;
        try {
          const mRes = await fetch(
            `https://graph.facebook.com/v19.0/${formattedId}?fields=id,name,account_status&access_token=${encodeURIComponent(metaToken)}`
          );
          const mData = await mRes.json();
          if (mData.error) {
            const msg = mData.error.message || "Unknown Meta error";
            const code = mData.error.code;
            let issueType = "SYNC ERROR";
            let actionRequired = "Verify Meta Ad Account ID and System User access in Meta Business Settings.";

            if (code === 190 || msg.includes("OAuth") || msg.includes("expired") || msg.includes("Cannot parse access token")) {
              issueType = "EXPIRED / INVALID TOKEN";
              actionRequired = "Token has expired or is malformed. Generate a permanent System User Token and update it in SpendFlow.";
            } else if (code === 200 || msg.includes("ads_read") || msg.includes("ads_management")) {
              issueType = "PERMISSION PENDING";
              actionRequired = "Ask the client/admin to grant ads_read & ads_management permissions to the Example Agency System User.";
            } else if (code === 100 || msg.includes("does not exist")) {
              issueType = "ID / ACCESS PENDING";
              actionRequired = cleanId.startsWith("act_")
                ? "Confirm the System User is assigned to this Ad Account in Meta Business Settings."
                : "Account ID is missing the 'act_' prefix or System User lacks access. Update ID in SpendFlow.";
            }

            syncBlockers.push({
              clientName: c.name,
              clientSlug: c.slug,
              platform: "Meta Ads",
              accountId: cleanId,
              issueType,
              badgeColor: "#dc2626",
              badgeBg: "#fef2f2",
              detail: msg,
              actionRequired,
            });
          }
        } catch (err) {
          syncBlockers.push({
            clientName: c.name,
            clientSlug: c.slug,
            platform: "Meta Ads",
            accountId: cleanId,
            issueType: "NETWORK ERROR",
            badgeColor: "#dc2626",
            badgeBg: "#fef2f2",
            detail: err.message,
            actionRequired: "Retry sync or verify Meta Graph API reachability.",
          });
        }
      }
    }

    // 2. Audit Google Ads MCC Link
    const gId = (c.google_ads_customer_id || "").replace(/-/g, "").trim();
    if (gId && mccIds && !mccIds.has(gId)) {
      syncBlockers.push({
        clientName: c.name,
        clientSlug: c.slug,
        platform: "Google Ads",
        accountId: gId,
        issueType: "UNLINKED FROM MCC",
        badgeColor: "#dc2626",
        badgeBg: "#fef2f2",
        detail: `Customer ID ${gId} was not found under Example Agency MCC (${mccId}).`,
        actionRequired: `Send or accept the MCC link request under Manager ID ${mccId}, or correct the Customer ID in SpendFlow.`,
      });
    }

    // 3. Audit Pending Client Setup (Emails / Contacts)
    const emails = (c.client_emails || []).filter((e) => e && e.includes("@"));
    const contacts = c.alert_contacts || {};
    const hasPhone = Object.values(contacts).some((v) => typeof v === "string" && v.replace(/[^\d]/g, "").length >= 10);

    if (emails.length === 0 || !hasPhone) {
      const missing = [];
      if (emails.length === 0) missing.push("Monthly Report Emails");
      if (!hasPhone) missing.push("Alert Contact Numbers");
      pendingConfigs.push({
        clientName: c.name,
        clientSlug: c.slug,
        missingItems: missing.join(" & "),
        actionRequired: "Open Edit Client Info in SpendFlow and fill in the missing contact/email fields.",
      });
    }
  }

  return { totalChecked: clients.length, syncBlockers, pendingConfigs };
}

function buildHealthReportHtml({ dateStr, totalChecked, syncBlockers, pendingConfigs }) {
  const blockerRows = syncBlockers
    .map(
      (b, idx) => `
      <tr style="background-color:${idx % 2 === 0 ? "#ffffff" : "#f9fafb"};border-bottom:1px solid #e5e7eb;font-size:12px;">
        <td style="padding:10px 12px;font-weight:700;color:#111827;">${escapeHtml(b.clientName)}</td>
        <td style="padding:10px 12px;color:#374151;">
          <strong>${escapeHtml(b.platform)}</strong><br />
          <span style="font-family:monospace;font-size:11px;color:#6b7280;">${escapeHtml(b.accountId)}</span>
        </td>
        <td style="padding:10px 12px;">
          <span style="display:inline-block;background-color:${b.badgeBg};color:${b.badgeColor};border:1px solid ${b.badgeColor};border-radius:4px;padding:2px 6px;font-size:10px;font-weight:800;text-transform:uppercase;">
            ${escapeHtml(b.issueType)}
          </span>
        </td>
        <td style="padding:10px 12px;color:#374151;line-height:1.4;">
          <div style="color:#111827;font-weight:600;margin-bottom:3px;">${escapeHtml(b.actionRequired)}</div>
          <div style="font-size:11px;color:#6b7280;">Error: ${escapeHtml(b.detail)}</div>
        </td>
      </tr>`
    )
    .join("");

  const pendingRows = pendingConfigs
    .map(
      (p, idx) => `
      <tr style="background-color:${idx % 2 === 0 ? "#ffffff" : "#f9fafb"};border-bottom:1px solid #e5e7eb;font-size:12px;">
        <td style="padding:9px 12px;font-weight:700;color:#111827;">${escapeHtml(p.clientName)}</td>
        <td style="padding:9px 12px;">
          <span style="display:inline-block;background-color:#fffbeb;color:#b45309;border:1px solid #f59e0b;border-radius:4px;padding:2px 6px;font-size:10px;font-weight:700;">
            PENDING: ${escapeHtml(p.missingItems)}
          </span>
        </td>
        <td style="padding:9px 12px;color:#4b5563;">${escapeHtml(p.actionRequired)}</td>
      </tr>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SpendFlow Account Sync &amp; Credential Action Report</title>
</head>
<body style="margin:0;padding:24px 16px;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:720px;margin:0 auto;background-color:#ffffff;border:2px solid #111827;border-radius:8px;overflow:hidden;">
    <tr>
      <td style="background-color:#ffc61a;padding:20px 24px;border-bottom:2px solid #111827;">
        <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:1.2px;color:#111827;">Example Agency SPENDFLOW | ACCOUNT MANAGER ACTION REPORT</div>
        <h1 style="margin:4px 0 0 0;font-size:20px;font-weight:800;color:#111827;">Pending &amp; Expired Ad Account Credentials</h1>
        <div style="margin-top:4px;font-size:12px;color:#111827;">Audit Date: <strong>${escapeHtml(dateStr)}</strong> | Active Clients Checked: <strong>${totalChecked}</strong></div>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <p style="margin:0 0 18px 0;font-size:13px;color:#374151;line-height:1.5;">
          Hi Account Managers &amp; Team, the following client ad accounts could not sync live balances/spends or are missing required alert configuration in <a href="https://spendflow.example.com" style="color:#111827;font-weight:700;">SpendFlow</a>. Please review and resolve the items below:
        </p>

        <h2 style="margin:0 0 10px 0;font-size:14px;font-weight:800;text-transform:uppercase;color:#dc2626;">
          1. Sync Blockers: Expired Tokens, Missing Permissions &amp; Unlinked MCC (${syncBlockers.length})
        </h2>
        ${
          syncBlockers.length === 0
            ? `<p style="font-size:13px;color:#166534;background:#f0fdf4;border:1px solid #16a34a;padding:10px 14px;border-radius:6px;">All active Google &amp; Meta ad accounts synced cleanly with valid credentials.</p>`
            : `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;border:1.5px solid #111827;margin-bottom:24px;">
                <thead>
                  <tr style="background-color:#111827;color:#ffffff;font-size:11px;text-transform:uppercase;text-align:left;">
                    <th style="padding:10px 12px;">Client</th>
                    <th style="padding:10px 12px;">Platform / ID</th>
                    <th style="padding:10px 12px;">Status</th>
                    <th style="padding:10px 12px;">Action Required</th>
                  </tr>
                </thead>
                <tbody>${blockerRows}</tbody>
              </table>`
        }

        <h2 style="margin:0 0 10px 0;font-size:14px;font-weight:800;text-transform:uppercase;color:#b45309;">
          2. Pending Setup: Missing Report Emails or Alert Contacts (${pendingConfigs.length})
        </h2>
        ${
          pendingConfigs.length === 0
            ? `<p style="font-size:13px;color:#166534;background:#f0fdf4;border:1px solid #16a34a;padding:10px 14px;border-radius:6px;">All active clients have report emails and alert contacts configured.</p>`
            : `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;border:1.5px solid #111827;">
                <thead>
                  <tr style="background-color:#f3f4f6;color:#111827;font-size:11px;text-transform:uppercase;text-align:left;border-bottom:1.5px solid #111827;">
                    <th style="padding:9px 12px;">Client</th>
                    <th style="padding:9px 12px;">Pending Item(s)</th>
                    <th style="padding:9px 12px;">How to Fix</th>
                  </tr>
                </thead>
                <tbody>${pendingRows}</tbody>
              </table>`
        }
      </td>
    </tr>
    <tr>
      <td style="background-color:#f9fafb;padding:14px 24px;border-top:1.5px solid #e5e7eb;text-align:center;font-size:11px;color:#6b7280;">
        Example Agency SpendFlow | Automated Credential &amp; Sync Health Audit
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendZepto(toEmails, subject, htmlBody) {
  const res = await fetch("https://api.zeptomail.com/v1.1/email", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: zeptoToken.startsWith("Zoho-enczapikey ") ? zeptoToken : `Zoho-enczapikey ${zeptoToken}`,
    },
    body: JSON.stringify({
      from: { address: senderEmail, name: senderName },
      to: toEmails.map((e) => ({ email_address: { address: e.trim(), name: e.trim() } })),
      subject,
      htmlbody: htmlBody,
    }),
  });
  const data = await res.json();
  return { ok: res.ok, status: res.status, data };
}

(async () => {
  console.log("Running SpendFlow Sync & Credential Health Audit...");
  const audit = await auditClients();
  const recipients = await getRecipients();
  const dateStr = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long" });

  console.log(`Checked ${audit.totalChecked} active clients.`);
  console.log(`Sync Blockers: ${audit.syncBlockers.length}`);
  for (const b of audit.syncBlockers) {
    console.log(`  - [${b.issueType}] ${b.clientName} (${b.platform} ${b.accountId}): ${b.detail}`);
  }
  console.log(`Pending Configs: ${audit.pendingConfigs.length}`);
  for (const p of audit.pendingConfigs) {
    console.log(`  - [PENDING] ${p.clientName}: ${p.missingItems}`);
  }
  console.log(`Target Recipients: ${recipients.join(", ")}`);

  const html = buildHealthReportHtml({ dateStr, ...audit });

  if (isDryRun) {
    console.log("Dry run complete (no email sent).");
    return;
  }

  if (audit.syncBlockers.length === 0 && audit.pendingConfigs.length === 0) {
    console.log("No blockers or pending items found. Skipping email dispatch.");
    return;
  }

  if (!zeptoToken) {
    console.error("Missing ZEPTOMAIL_SEND_MAIL_TOKEN.");
    process.exit(1);
  }

  const subject = `Action Required: ${audit.syncBlockers.length} Expired/Blocked Sync & ${audit.pendingConfigs.length} Pending Client Setup (${dateStr})`;
  const res = await sendZepto(recipients, subject, html);
  console.log("ZeptoMail dispatch:", res.ok ? "SUCCESS" : "FAILED", res.data);
  if (!res.ok) process.exit(1);
})();
