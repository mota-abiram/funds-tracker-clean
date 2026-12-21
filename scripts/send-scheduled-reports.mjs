/**
 * =============================================================================
 * Example Agency Funds Tracker - Scheduled Email Report Dispatcher
 * =============================================================================
 * Dispatches:
 * 1. Daily Executive Digest (Critical & Warning accounts) to Internal Team
 * 2. Monthly Client Budget & Ad Spend Reports to Clients + Internal Team
 *
 * Runs 100% on Supabase & Zoho ZeptoMail. Zero Firebase dependencies.
 *
 * Usage:
 *   node scripts/send-scheduled-reports.mjs daily              # Dispatch morning executive digest
 *   node scripts/send-scheduled-reports.mjs monthly            # Force dispatch monthly reports now
 *   node scripts/send-scheduled-reports.mjs monthly-scheduled  # Dispatch only if today is fixed 30th (or Feb 28th strictly)
 */

import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { buildDailyDigestPdf, buildClientMonthlyPdf } from "../functions/lib/pdfReportBuilder.js";
import { sendLowBalanceWhatsAppAlert } from "./whatsappCloud.mjs";
import { evaluateAccount, evaluateClient } from "./budgetClassification.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load local environment files if present
for (const envPath of [".env", "functions/.env", "frontend/.env"]) {
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
    try { process.loadEnvFile(envPath); } catch (_) { }
  }
}

/**
 * Triggers a live ad spend sync across Google Ads & Meta Ads so that
 * all report metrics are 100% on-the-spot up-to-date rather than hours old.
 */
async function refreshLiveAdSpend() {
  if (process.argv.includes("--no-sync")) {
    console.log("⏩ Skipping live platform sync (--no-sync flag passed).");
    return;
  }
  console.log("⚡ [On-The-Spot Sync] Pulling live spend and balance data from Google Ads & Meta Ads...");
  return new Promise((resolve) => {
    const syncScript = path.join(__dirname, "sync-all-supabase.mjs");
    const child = spawn("node", [syncScript], {
      stdio: "inherit",
      env: process.env,
    });
    child.on("close", (code) => {
      if (code === 0) {
        console.log("✅ [On-The-Spot Sync] Fresh platform data loaded successfully into Supabase!");
      } else {
        console.warn(`⚠️ [On-The-Spot Sync] Sync finished with exit code ${code}. Proceeding with report dispatch.`);
      }
      resolve();
    });
    child.on("error", (err) => {
      console.warn("⚠️ [On-The-Spot Sync] Could not launch live sync:", err.message);
      resolve();
    });
  });
}

const supabaseUrl = process.env.SUPABASE_URL || "https://your-project-ref.supabase.co";
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;

const zeptoToken = process.env.ZEPTOMAIL_SEND_MAIL_TOKEN;
const senderEmail = process.env.ZEPTOMAIL_FROM_EMAIL || "user2@example.com";
const senderName = process.env.ZEPTOMAIL_FROM_NAME || "Example Agency Budget Alerts";

let logoDataUri = "";
try {
  const logoPath = fs.existsSync("frontend/public/logo-sm.jpg")
    ? "frontend/public/logo-sm.jpg"
    : "frontend/public/logo-black.png";
  if (fs.existsSync(logoPath)) {
    const mime = logoPath.endsWith(".jpg") ? "image/jpeg" : "image/png";
    logoDataUri = `data:${mime};base64,${fs.readFileSync(logoPath).toString("base64")}`;
  }
} catch (_) { }

if (!supabaseUrl || !supabaseKey) {
  console.error("❌ Missing SUPABASE_URL or SUPABASE_KEY in environment variables.");
  process.exit(1);
}

if (!zeptoToken) {
  console.error("❌ Missing ZEPTOMAIL_SEND_MAIL_TOKEN in environment variables.");
  process.exit(1);
}

async function sendZepto(toEmails, subject, htmlBody, attachments = []) {
  const recipients = toEmails.map(email => ({ email_address: { address: email.trim(), name: email.trim() } }));
  const payload = {
    from: { address: senderEmail, name: senderName },
    to: recipients,
    subject,
    htmlbody: htmlBody
  };
  if (attachments && attachments.length > 0) {
    payload.attachments = attachments;
  }
  const res = await fetch("https://api.zeptomail.com/v1.1/email", {
    method: "POST",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json",
      "Authorization": zeptoToken.startsWith("Zoho-enczapikey ") ? zeptoToken : `Zoho-enczapikey ${zeptoToken}`
    },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  return { ok: res.ok, status: res.status, data };
}

async function getInternalRecipients() {
  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/agency_settings?id=eq.notifications&select=settings`, {
      headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` }
    });
    const rows = await res.json();
    const emails = rows?.[0]?.settings?.reportEmails || [];
    if (emails.length > 0) return emails;
  } catch { }
  return ["user5@example.com", "user3@example.com", "user6@example.com", "user4@example.com", "user7@example.com"];
}

async function sendDailyDigest() {
  console.log("==================================================");
  console.log("📊 RUNNING DAILY EXECUTIVE DIGEST (SUPABASE)");
  console.log("==================================================");

  // Pull live on-the-spot numbers from Google Ads & Meta Ads first
  await refreshLiveAdSpend();

  const teamEmails = await getInternalRecipients();
  console.log("Internal recipients:", teamEmails.join(", "));

  // Fetch active clients and latest snapshots (high limit to ensure all accounts covered)
  const [cRes, sRes] = await Promise.all([
    fetch(`${supabaseUrl}/rest/v1/clients?is_active=eq.true&select=*`, {
      headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` }
    }),
    fetch(`${supabaseUrl}/rest/v1/spend_snapshots?order=updated_at.desc&limit=500`, {
      headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` }
    })
  ]);

  const clients = await cRes.json();
  const snapshots = await sRes.json();

  if (!cRes.ok || !Array.isArray(clients)) {
    console.error(`❌ Failed to fetch clients from Supabase (HTTP ${cRes.status}):`, clients);
    return;
  }

  // Build a Map of latest snapshot per client and platform
  const latestSnapshots = new Map();
  if (Array.isArray(snapshots)) {
    for (const snap of snapshots) {
      const key = `${snap.client_id}_${snap.platform}`;
      if (!latestSnapshots.has(key)) {
        latestSnapshots.set(key, snap);
      }
    }
  }

  const now = new Date();
  const criticalAccounts = [];
  const warningAccounts = [];
  const untouchedAccounts = [];

  for (const client of clients) {
    if (client.status === "paused" || client.status === "deactivated") continue;

    for (const platform of ["google", "meta"]) {
      const snap = latestSnapshots.get(`${client.id}_${platform}`);
      if (!snap) continue;

      const evalResult = evaluateAccount(client, platform, snap);
      if (!evalResult) continue;

      const item = {
        clientName: client.name,
        clientSlug: client.slug,
        platform,
        severity: evalResult.status,
        daysRemaining: evalResult.daysRemaining,
        availableFunds: evalResult.availableFunds,
        dailyBudget: evalResult.dailyBudget,
        monthlySpend: evalResult.monthlySpend,
        accountType: evalResult.accountType,
        alertContacts: client.alert_contacts || client.alertContacts || {},
      };

      if (evalResult.status === "critical") {
        criticalAccounts.push(item);
      } else if (evalResult.status === "warning") {
        warningAccounts.push(item);
      } else if (evalResult.status === "untouched") {
        untouchedAccounts.push({
          ...item,
          daysUntouched: 10,
        });
      }
    }
  }

  // Sort by lowest days remaining first (ascending)
  criticalAccounts.sort((a, b) => (a.daysRemaining ?? 999) - (b.daysRemaining ?? 999));
  warningAccounts.sort((a, b) => (a.daysRemaining ?? 999) - (b.daysRemaining ?? 999));
  untouchedAccounts.sort((a, b) => (b.availableFunds ?? 0) - (a.availableFunds ?? 0));

  console.log(`Evaluated: ${criticalAccounts.length} critical, ${warningAccounts.length} warning, ${untouchedAccounts.length} untouched accounts.`);

  const dateStr = now.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long" });
  const totalActionable = criticalAccounts.length + warningAccounts.length + untouchedAccounts.length;

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto; color: #111827; background: #ffffff;">
      <table style="width: 100%; background: #111827; border: 2px solid #111827; border-radius: 8px; margin-bottom: 20px; border-collapse: collapse;">
        <tr>
          ${logoDataUri ? `
          <td style="padding: 16px 0 16px 20px; vertical-align: middle; width: 56px;">
            <img src="${logoDataUri}" alt="Example Agency" width="46" height="46" style="border-radius: 6px; border: 1.5px solid #EAF937; background: #000000; object-fit: contain; display: block;" />
          </td>
          ` : ""}
          <td style="padding: 16px 20px 16px ${logoDataUri ? "14px" : "20px"}; vertical-align: middle;">
            <span style="display: inline-block; background-color: #EAF937; color: #111827; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px; padding: 3px 8px; border-radius: 4px; margin-bottom: 6px;">
              Executive Runway &amp; Budget Briefing
            </span>
            <h1 style="margin: 0; font-size: 18px; text-transform: uppercase; color: #ffffff; letter-spacing: 0.5px;">Example Agency Daily Runway Digest</h1>
            <p style="margin: 4px 0 0; font-size: 12px; color: #9CA3AF;">Date: <strong>${dateStr}</strong></p>
          </td>
        </tr>
      </table>

      <!-- Executive KPI Cards -->
      <table style="width: 100%; border-collapse: separate; border-spacing: 8px; margin-bottom: 20px;">
        <tr>
          <td style="background: #F9FAFB; border: 1.5px solid #111827; border-radius: 6px; padding: 12px; text-align: center; width: 25%;">
            <div style="font-size: 10px; font-weight: 700; color: #4B5563; text-transform: uppercase;">Total Actionable</div>
            <div style="font-size: 20px; font-weight: 800; color: #111827; margin-top: 4px;">${totalActionable}</div>
          </td>
          <td style="background: #FEF2F2; border: 1.5px solid #DC2626; border-radius: 6px; padding: 12px; text-align: center; width: 25%;">
            <div style="font-size: 10px; font-weight: 700; color: #DC2626; text-transform: uppercase;">Critical (&lt;5d)</div>
            <div style="font-size: 20px; font-weight: 800; color: #DC2626; margin-top: 4px;">${criticalAccounts.length}</div>
          </td>
          <td style="background: #FFFBEB; border: 1.5px solid #D97706; border-radius: 6px; padding: 12px; text-align: center; width: 25%;">
            <div style="font-size: 10px; font-weight: 700; color: #D97706; text-transform: uppercase;">Warning (5-10d)</div>
            <div style="font-size: 20px; font-weight: 800; color: #D97706; margin-top: 4px;">${warningAccounts.length}</div>
          </td>
          <td style="background: #F5F3FF; border: 1.5px solid #7C3AED; border-radius: 6px; padding: 12px; text-align: center; width: 25%;">
            <div style="font-size: 10px; font-weight: 700; color: #7C3AED; text-transform: uppercase;">Untouched</div>
            <div style="font-size: 20px; font-weight: 800; color: #7C3AED; margin-top: 4px;">${untouchedAccounts.length}</div>
          </td>
        </tr>
      </table>

      <!-- Critical Accounts Table -->
      <h2 style="font-size: 14px; color: #DC2626; text-transform: uppercase; margin: 18px 0 8px; font-weight: 800; letter-spacing: 0.5px;">
        🚨 Critical Runway (&lt; 5 Days) — ${criticalAccounts.length} Accounts
      </h2>
      ${criticalAccounts.length === 0 ? "<p style='font-size: 13px; color: #166534; margin: 0 0 16px;'>✅ No accounts in critical runway today.</p>" : `
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 12px; border: 1px solid #E5E7EB;">
          <tr style="background: #F3F4F6; text-align: left; font-size: 11px; text-transform: uppercase; color: #4B5563;">
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB;">Client Name</th>
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: center;">Channel</th>
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: center;">Runway</th>
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: right;">Available Funds</th>
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: right;">Daily Burn</th>
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB;">Accounts Lead</th>
          </tr>
          ${criticalAccounts.map((c, i) => `
            <tr style="background-color: ${i % 2 === 0 ? "#FFFFFF" : "#F9FAFB"}; border-bottom: 1px solid #E5E7EB;">
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; font-weight: 600; color: #111827;">${escapeHtml(c.clientName)}</td>
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: center;">
                <span style="display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 700; ${c.platform === "google" ? "background:#FFFBEB; color:#B45309;" : "background:#EFF6FF; color:#1D4ED8;"}">
                  ${c.platform === "google" ? "Google" : "Meta"}
                </span>
              </td>
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: center; color: #DC2626; font-weight: 800;">
                ${c.daysRemaining} Days
              </td>
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: right; font-weight: 600; color: #111827;">
                ${formatINR(c.availableFunds)}
              </td>
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: right; color: #6B7280;">
                ${formatINR(c.dailyBudget)}/d
              </td>
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; color: #4B5563;">
                ${escapeHtml(c.alertContacts?.accountManager || c.alertContacts?.podManager || "—")}
              </td>
            </tr>
          `).join("")}
        </table>
      `}

      <!-- Warning Accounts Table -->
      <h2 style="font-size: 14px; color: #D97706; text-transform: uppercase; margin: 18px 0 8px; font-weight: 800; letter-spacing: 0.5px;">
        ⚠️ Warning Runway (5-10 Days) — ${warningAccounts.length} Accounts
      </h2>
      ${warningAccounts.length === 0 ? "<p style='font-size: 13px; color: #166534; margin: 0 0 16px;'>✅ No accounts in warning runway today.</p>" : `
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 12px; border: 1px solid #E5E7EB;">
          <tr style="background: #F3F4F6; text-align: left; font-size: 11px; text-transform: uppercase; color: #4B5563;">
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB;">Client Name</th>
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: center;">Channel</th>
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: center;">Runway</th>
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: right;">Available Funds</th>
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: right;">Daily Burn</th>
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB;">Accounts Lead</th>
          </tr>
          ${warningAccounts.map((w, i) => `
            <tr style="background-color: ${i % 2 === 0 ? "#FFFFFF" : "#F9FAFB"}; border-bottom: 1px solid #E5E7EB;">
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; font-weight: 600; color: #111827;">${escapeHtml(w.clientName)}</td>
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: center;">
                <span style="display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 700; ${w.platform === "google" ? "background:#FFFBEB; color:#B45309;" : "background:#EFF6FF; color:#1D4ED8;"}">
                  ${w.platform === "google" ? "Google" : "Meta"}
                </span>
              </td>
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: center; color: #D97706; font-weight: 800;">
                ${w.daysRemaining} Days
              </td>
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: right; font-weight: 600; color: #111827;">
                ${formatINR(w.availableFunds)}
              </td>
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: right; color: #6B7280;">
                ${formatINR(w.dailyBudget)}/d
              </td>
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; color: #4B5563;">
                ${escapeHtml(w.alertContacts?.accountManager || w.alertContacts?.podManager || "—")}
              </td>
            </tr>
          `).join("")}
        </table>
      `}

      <!-- Untouched Funds Table (if any) -->
      ${untouchedAccounts.length > 0 ? `
        <h2 style="font-size: 14px; color: #7C3AED; text-transform: uppercase; margin: 18px 0 8px; font-weight: 800; letter-spacing: 0.5px;">
          🟣 Untouched Funds (&gt;10 Days Zero Spend) — ${untouchedAccounts.length} Accounts
        </h2>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 12px; border: 1px solid #E5E7EB;">
          <tr style="background: #F3F4F6; text-align: left; font-size: 11px; text-transform: uppercase; color: #4B5563;">
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB;">Client Name</th>
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: center;">Channel</th>
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: center;">Status</th>
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: right;">Idle Wallet</th>
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: right;">Daily Burn</th>
            <th style="padding: 8px 10px; border: 1px solid #E5E7EB;">Accounts Lead</th>
          </tr>
          ${untouchedAccounts.map((u, i) => `
            <tr style="background-color: ${i % 2 === 0 ? "#FFFFFF" : "#F9FAFB"}; border-bottom: 1px solid #E5E7EB;">
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; font-weight: 600; color: #111827;">${escapeHtml(u.clientName)}</td>
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: center;">
                <span style="display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 700; ${u.platform === "google" ? "background:#FFFBEB; color:#B45309;" : "background:#EFF6FF; color:#1D4ED8;"}">
                  ${u.platform === "google" ? "Google" : "Meta"}
                </span>
              </td>
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: center; color: #7C3AED; font-weight: 800;">
                Untouched
              </td>
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: right; font-weight: 600; color: #111827;">
                ${formatINR(u.availableFunds)}
              </td>
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; text-align: right; color: #6B7280;">
                INR 0/d
              </td>
              <td style="padding: 8px 10px; border: 1px solid #E5E7EB; color: #4B5563;">
                ${escapeHtml(u.alertContacts?.accountManager || u.alertContacts?.podManager || "—")}
              </td>
            </tr>
          `).join("")}
        </table>
      ` : ""}

      <p style="font-size: 11px; color: #6B7280; margin-top: 24px; text-align: center; line-height: 1.5;">
        📎 <strong>High-resolution vector PDF executive briefing attached</strong> with portfolio health distribution gauge and visual runway countdown ranking.<br />
        Example Agency Funds Tracker • Verified live on-the-spot ad spend synchronization.
      </p>
    </div>
  `;

  let attachments = [];
  try {
    const pdfBuf = buildDailyDigestPdf({
      dateStr,
      criticalClients: criticalAccounts,
      warningClients: warningAccounts,
      untouchedClients: untouchedAccounts,
    });
    const pdfName = `Example_Agency_Daily_Budget_Digest_${now.toISOString().slice(0, 10)}.pdf`;
    attachments.push({
      name: pdfName,
      mime_type: "application/pdf",
      content: pdfBuf.toString("base64"),
    });
    console.log(`📎 Generated daily digest vector PDF: ${pdfName} (${Math.round(pdfBuf.length / 1024)} KB)`);
  } catch (pdfErr) {
    console.warn("Could not generate daily digest PDF attachment:", pdfErr);
  }

  const isDryRun = process.argv.includes("--dry-run");
  if (isDryRun) {
    console.log("🔍 [DRY RUN] Daily digest generated successfully!");
    console.log(`📊 Subject: 📊 Example Agency Daily Digest — ${criticalAccounts.length} Critical / ${warningAccounts.length} Warning (${dateStr})`);
    console.log(`📄 Attachment: ${attachments.length > 0 ? attachments[0].name : "None"}`);
    console.log(`🚨 Critical accounts (${criticalAccounts.length}):\n` + criticalAccounts.map(c => `   • ${c.clientName} (${c.platform}): ${c.daysRemaining}d | ₹${c.availableFunds.toLocaleString("en-IN")} | ₹${c.dailyBudget.toLocaleString("en-IN")}/d`).join("\n"));
    console.log(`⚠️ Warning accounts (${warningAccounts.length}):\n` + warningAccounts.map(w => `   • ${w.clientName} (${w.platform}): ${w.daysRemaining}d | ₹${w.availableFunds.toLocaleString("en-IN")} | ₹${w.dailyBudget.toLocaleString("en-IN")}/d`).join("\n"));
    console.log(`🟣 Untouched accounts (${untouchedAccounts.length}):\n` + untouchedAccounts.map(u => `   • ${u.clientName} (${u.platform}): ₹${u.availableFunds.toLocaleString("en-IN")}`).join("\n"));
    return;
  }

  const result = await sendZepto(
    teamEmails,
    `📊 Example Agency Daily Digest — ${criticalAccounts.length} Critical / ${warningAccounts.length} Warning (${dateStr})`,
    html,
    attachments
  );
  console.log("ZeptoMail dispatch result:", result.ok ? "SUCCESS ✅" : "FAILED ❌", result.data);

  // Dispatch WhatsApp Cloud API alerts for critical accounts if configured
  if (process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && criticalAccounts.length > 0) {
    console.log(`📱 Sending WhatsApp Cloud API alerts for ${criticalAccounts.length} critical account(s)...`);
    for (const c of criticalAccounts) {
      const contacts = c.alertContacts || {};
      const phones = Object.values(contacts).filter((p) => typeof p === "string" && p.replace(/[^\d]/g, "").length >= 10);
      for (const phone of phones) {
        try {
          await sendLowBalanceWhatsAppAlert({
            phone,
            clientName: c.clientName,
            platform: c.platform === "google" ? "Google Ads" : "Meta Ads",
            availableFunds: c.availableFunds || 0,
            dailyBudget: c.dailyBudget || 0,
            daysRemaining: c.daysRemaining || 0,
            updatedAt: now,
          });
          console.log(`✅ WhatsApp alert sent to ${phone} for ${c.clientName} (${c.platform})`);
        } catch (wErr) {
          console.warn(`⚠️ WhatsApp alert failed for ${phone} (${c.clientName}):`, wErr.message);
        }
      }
    }
  }
}

function formatINR(val) {
  if (val === null || val === undefined || isNaN(val)) return "₹0";
  return "₹" + Math.round(val).toLocaleString("en-IN");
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

async function sendMonthlyClientReports(filterClientId) {
  console.log("==================================================");
  console.log("📈 RUNNING AUTOMATED MONTHLY PERFORMANCE REPORTS");
  console.log("==================================================");

  // Pull live on-the-spot numbers from Google Ads & Meta Ads first
  await refreshLiveAdSpend();

  let queryUrl = `${supabaseUrl}/rest/v1/clients?is_active=eq.true&select=*`;
  if (filterClientId) {
    queryUrl += `&id=eq.${filterClientId}`;
  }

  const [cRes, sRes, pRes] = await Promise.all([
    fetch(queryUrl, {
      headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` }
    }),
    fetch(`${supabaseUrl}/rest/v1/spend_snapshots?order=updated_at.desc&limit=250`, {
      headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` }
    }),
    fetch(`${supabaseUrl}/rest/v1/payments?order=date.desc&limit=150`, {
      headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` }
    })
  ]);

  const clients = await cRes.json();
  const snapshots = await sRes.json();
  const payments = await pRes.json();

  if (!cRes.ok || !Array.isArray(clients)) {
    console.error(`❌ Failed to fetch clients from Supabase (HTTP ${cRes.status}):`, clients);
    return;
  }

  const now = new Date();
  const monthName = now.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
  const dateStr = now.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long" });

  let sentCount = 0;
  let skippedCount = 0;

  for (const client of clients) {
    if (client.status === "paused" || client.status === "deactivated") {
      console.log(`⏩ Skipping [${client.name}]: Status is '${client.status}'.`);
      skippedCount++;
      continue;
    }

    const clientEmails = (client.client_emails || client.alert_contacts?.clientEmails || client.clientEmails || []).filter(e => e && e.includes("@"));
    if (clientEmails.length === 0) {
      console.log(`⚠️ Skipping [${client.name}]: No recipient emails configured in 'Automated Monthly Performance Reports'.`);
      skippedCount++;
      continue;
    }

    // Isolate data strictly for THIS CLIENT ONLY
    const gSnap = snapshots.find(s => s.client_id === client.id && s.platform === "google");
    const mSnap = snapshots.find(s => s.client_id === client.id && s.platform === "meta");
    const clientPayments = payments.filter(p => p.client_id === client.id).slice(0, 5);

    const gSpend = Number(gSnap?.monthly_spend || 0);
    const mSpend = Number(mSnap?.monthly_spend || 0);
    const totalSpend = gSpend + mSpend;

    const gFunds = Number(
      client.google_available_funds !== undefined && client.google_available_funds !== null
        ? client.google_available_funds
        : (gSnap?.available_funds || 0)
    );
    const mFunds = Number(
      client.meta_available_funds !== undefined && client.meta_available_funds !== null
        ? client.meta_available_funds
        : (mSnap?.available_funds || 0)
    );
    const totalFunds = gFunds + mFunds;

    const gBudget = Number(gSnap?.daily_budget || 0);
    const mBudget = Number(mSnap?.daily_budget || 0);
    const totalDailyBudget = gBudget + mBudget;

    const daysRemaining = Math.min(
      gSnap?.days_remaining ?? Infinity,
      mSnap?.days_remaining ?? Infinity
    );
    const displayDays = daysRemaining !== Infinity ? daysRemaining : null;

    const campaigns = [
      ...(gSnap?.campaigns || []).map(c => ({ ...c, platform: "Google Ads" })),
      ...(mSnap?.campaigns || []).map(c => ({ ...c, platform: "Meta Ads" }))
    ].sort((a, b) => (b.spent || 0) - (a.spent || 0)).slice(0, 8);

    const recommendedRefill = Math.max(0, totalDailyBudget * 30 - totalFunds);

    const campaignsRows = campaigns
      .map(
        (c, idx) => `
        <tr style="background-color: ${idx % 2 === 0 ? "#ffffff" : "#f9fafb"}; font-size: 12px; border-bottom: 1px solid #e5e7eb;">
          <td style="padding: 10px 12px; font-weight: 600; color: #111827;">${escapeHtml(c.name)}</td>
          <td style="padding: 10px 12px; text-align: center; color: #4b5563;">
            <span style="display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 10px; font-weight: 700; ${c.platform === "Google Ads"
            ? "background: #fef08a; color: #854d0e;"
            : "background: #dbeafe; color: #1e40af;"
          }">
              ${c.platform}
            </span>
          </td>
          <td style="padding: 10px 12px; text-align: right; font-weight: 700; color: #111827;">${formatINR(c.spent)}</td>
          <td style="padding: 10px 12px; text-align: right; color: #4b5563;">${(c.clicks || 0).toLocaleString("en-IN")}</td>
          <td style="padding: 10px 12px; text-align: right; font-weight: 700; color: #16a34a;">${(c.conversions || 0).toLocaleString("en-IN")}</td>
        </tr>
      `
      )
      .join("");

    const topUpsRows = clientPayments
      .map(
        (t, idx) => `
        <tr style="background-color: ${idx % 2 === 0 ? "#ffffff" : "#f9fafb"}; font-size: 12px; border-bottom: 1px solid #e5e7eb;">
          <td style="padding: 8px 12px; color: #4b5563;">${escapeHtml(t.date)}</td>
          <td style="padding: 8px 12px; font-weight: 700; color: #16a34a;">+${formatINR(t.amount)}</td>
          <td style="padding: 8px 12px; color: #4b5563;">${escapeHtml(t.platform || "Ad Spend")}</td>
          <td style="padding: 8px 12px; color: #6b7280;">${escapeHtml(t.method || "NetBanking")}</td>
        </tr>
      `
      )
      .join("");

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Monthly Performance Report — ${escapeHtml(client.name)}</title>
</head>
<body style="margin: 0; padding: 24px 12px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; color: #111827; line-height: 1.5;">
  <div style="max-width: 680px; margin: 0 auto; background-color: #ffffff; border: 2px solid #111827; border-radius: 8px; overflow: hidden; box-shadow: 4px 4px 0px #111827;">

    <!-- Header -->
    <table style="width: 100%; background-color: #111827; border-bottom: 3px solid #EAF937; border-collapse: collapse;">
      <tr>
        ${logoDataUri ? `
        <td style="padding: 20px 0 20px 24px; vertical-align: middle; width: 58px;">
          <img src="${logoDataUri}" alt="Example Agency" width="48" height="48" style="border-radius: 6px; border: 1.5px solid #EAF937; background: #000000; object-fit: contain; display: block;" />
        </td>
        ` : ""}
        <td style="padding: 20px 24px 20px ${logoDataUri ? "14px" : "24px"}; vertical-align: middle;">
          <span style="display: inline-block; background-color: #EAF937; color: #111827; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 1.5px; padding: 4px 10px; border-radius: 4px; margin-bottom: 8px;">
            Example Agency &bull; Executive Monthly Report
          </span>
          <h1 style="margin: 0; font-size: 22px; font-weight: 800; color: #ffffff;">
            ${escapeHtml(client.name)}
          </h1>
          <p style="margin: 4px 0 0 0; font-size: 13px; color: #d1d5db;">
            Monthly Performance &amp; Ad Spend Review &bull; <strong>${escapeHtml(monthName)}</strong>
          </p>
        </td>
      </tr>
    </table>

    <!-- Confidential Client Notice -->
    <div style="background-color: #f0fdf4; border-bottom: 1px solid #bbf7d0; padding: 12px 28px; font-size: 12px; color: #166534; display: flex; align-items: center; justify-content: space-between;">
      <span>🔒 <strong>Client Confidential:</strong> This performance report is generated exclusively for <strong>${escapeHtml(client.name)}</strong>.</span>
      <span style="font-size: 11px; color: #4b5563;">Date: ${escapeHtml(dateStr)}</span>
    </div>

    <div style="padding: 24px 28px;">
      <!-- KPI Cards -->
      <table style="width: 100%; border-collapse: separate; border-spacing: 10px 0; margin-bottom: 24px; margin-left: -10px; margin-right: -10px;">
        <tr>
          <td style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 14px 16px; width: 25%;">
            <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: #6b7280;">Month Ad Spend</div>
            <div style="font-size: 20px; font-weight: 900; color: #111827; margin-top: 4px;">${formatINR(totalSpend)}</div>
          </td>
          <td style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 14px 16px; width: 25%;">
            <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: #6b7280;">Available Balance</div>
            <div style="font-size: 20px; font-weight: 900; color: #16a34a; margin-top: 4px;">${formatINR(totalFunds)}</div>
          </td>
          <td style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 14px 16px; width: 25%;">
            <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: #6b7280;">Daily Ad Burn</div>
            <div style="font-size: 20px; font-weight: 900; color: #111827; margin-top: 4px;">${formatINR(totalDailyBudget)}/d</div>
          </td>
          <td style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 14px 16px; width: 25%;">
            <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: #6b7280;">Estimated Runway</div>
            <div style="font-size: 20px; font-weight: 900; color: ${displayDays === null
        ? "#6b7280"
        : displayDays < 5
          ? "#dc2626"
          : displayDays < 10
            ? "#d97706"
            : "#16a34a"
      }; margin-top: 4px;">
              ${displayDays !== null ? `${displayDays} Days` : "Idle / Safe"}
            </div>
          </td>
        </tr>
      </table>

      <!-- Platform Distribution -->
      <div style="margin-bottom: 24px;">
        <h3 style="margin: 0 0 10px 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: #111827;">
          Channel Budget &amp; Spend Distribution
        </h3>
        <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #111827; border-radius: 6px; overflow: hidden; font-size: 12px;">
          <thead>
            <tr style="background-color: #111827; color: #ffffff; text-transform: uppercase; font-size: 11px;">
              <th style="padding: 10px 12px; text-align: left;">Channel Platform</th>
              <th style="padding: 10px 12px; text-align: right;">Month Spend</th>
              <th style="padding: 10px 12px; text-align: right;">Available Balance</th>
              <th style="padding: 10px 12px; text-align: right;">Daily Burn Rate</th>
            </tr>
          </thead>
          <tbody>
            ${gSpend > 0 || gFunds > 0
        ? `
              <tr style="border-bottom: 1px solid #e5e7eb;">
                <td style="padding: 10px 12px; font-weight: 700;">Google Ads</td>
                <td style="padding: 10px 12px; text-align: right; font-weight: 600;">${formatINR(gSpend)}</td>
                <td style="padding: 10px 12px; text-align: right; color: #16a34a; font-weight: 600;">${formatINR(gFunds)}</td>
                <td style="padding: 10px 12px; text-align: right; color: #4b5563;">${formatINR(gBudget)}/d</td>
              </tr>
            `
        : ""
      }
            ${mSpend > 0 || mFunds > 0
        ? `
              <tr style="border-bottom: 1px solid #e5e7eb;">
                <td style="padding: 10px 12px; font-weight: 700;">Meta Ads</td>
                <td style="padding: 10px 12px; text-align: right; font-weight: 600;">${formatINR(mSpend)}</td>
                <td style="padding: 10px 12px; text-align: right; color: #16a34a; font-weight: 600;">${formatINR(mFunds)}</td>
                <td style="padding: 10px 12px; text-align: right; color: #4b5563;">${formatINR(mBudget)}/d</td>
              </tr>
            `
        : ""
      }
            <tr style="background-color: #f3f4f6; font-weight: 800;">
              <td style="padding: 10px 12px;">Combined Total</td>
              <td style="padding: 10px 12px; text-align: right;">${formatINR(totalSpend)}</td>
              <td style="padding: 10px 12px; text-align: right; color: #16a34a;">${formatINR(totalFunds)}</td>
              <td style="padding: 10px 12px; text-align: right;">${formatINR(totalDailyBudget)}/d</td>
            </tr>
          </tbody>
        </table>
      </div>

      ${campaignsRows
        ? `
      <!-- Top Campaigns -->
      <div style="margin-bottom: 24px;">
        <h3 style="margin: 0 0 10px 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: #111827;">
          Top Campaigns Performance
        </h3>
        <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #111827; border-radius: 6px; overflow: hidden;">
          <thead>
            <tr style="background-color: #111827; color: #ffffff; font-size: 11px; text-transform: uppercase;">
              <th style="padding: 10px 12px; text-align: left;">Campaign Name</th>
              <th style="padding: 10px 12px; text-align: center;">Platform</th>
              <th style="padding: 10px 12px; text-align: right;">Spend</th>
              <th style="padding: 10px 12px; text-align: right;">Clicks</th>
              <th style="padding: 10px 12px; text-align: right;">Conv</th>
            </tr>
          </thead>
          <tbody>
            ${campaignsRows}
          </tbody>
        </table>
      </div>
      `
        : ""
      }

      ${topUpsRows
        ? `
      <!-- Recent Top-Ups -->
      <div style="margin-bottom: 24px;">
        <h3 style="margin: 0 0 10px 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: #111827;">
          Recent Wallet Top-Ups Log
        </h3>
        <table style="width: 100%; border-collapse: collapse; border: 1px solid #e5e7eb; border-radius: 6px; overflow: hidden;">
          <thead>
            <tr style="background-color: #f3f4f6; color: #4b5563; font-size: 11px; text-transform: uppercase;">
              <th style="padding: 8px 12px; text-align: left;">Date</th>
              <th style="padding: 8px 12px; text-align: left;">Amount Added</th>
              <th style="padding: 8px 12px; text-align: left;">Platform</th>
              <th style="padding: 8px 12px; text-align: left;">Method</th>
            </tr>
          </thead>
          <tbody>
            ${topUpsRows}
          </tbody>
        </table>
      </div>
      `
        : ""
      }

      <!-- Next Month Wallet Planning -->
      <div style="background-color: #eff6ff; border-left: 4px solid #2563eb; padding: 16px 20px; border-radius: 0 6px 6px 0; margin-bottom: 24px;">
        <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; color: #1e40af; margin-bottom: 6px;">
          Next Month Wallet Planning &amp; Refill
        </div>
        <p style="margin: 0; font-size: 13px; color: #1e3a8a; line-height: 1.5;">
          ${recommendedRefill > 0
        ? `To maintain uninterrupted ad delivery across the upcoming 30 days, a wallet replenishment of <strong>${formatINR(
          recommendedRefill
        )}</strong> is recommended.`
        : `Current available wallet balance is fully sufficient to support upcoming ad delivery.`
      }
        </p>
      </div>

      <!-- Agency Contact -->
      <div style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 14px 18px; font-size: 12px; color: #374151;">
        <div style="font-weight: 700; color: #111827; text-transform: uppercase; margin-bottom: 4px;">Assigned Agency Team:</div>
        <div>Account Manager: <strong>${escapeHtml(client.alert_contacts?.accountManager || "Example Agency Client Services")}</strong></div>
        <div style="margin-top: 2px;">Need budget adjustments or strategic campaign reviews? Email <a href="mailto:user2@example.com" style="color: #111827; font-weight: 700;">user2@example.com</a>.</div>
      </div>
    </div>

    <!-- Footer -->
    <div style="background-color: #111827; color: #9ca3af; padding: 16px 28px; text-align: center; font-size: 11px;">
      <p style="margin: 0 0 4px 0; color: #ffffff; font-weight: 700;">Example Agency Performance Marketing &bull; Confidential Client Report</p>
      <p style="margin: 0;">Automated monthly dispatch via Zoho ZeptoMail. Exclusively delivered to authorized client contacts.</p>
    </div>
  </div>
</body>
</html>`;

    const subject = `📈 Example Agency Monthly Performance & Ad Spend Report — ${client.name} (${monthName})`;

    let attachments = [];
    try {
      const pdfBuf = buildClientMonthlyPdf({
        clientName: client.name,
        clientSlug: client.slug || client.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        monthName,
        periodStart: `01 ${monthName.slice(0, 3)} ${now.getFullYear()}`,
        periodEnd: `30 ${monthName.slice(0, 3)} ${now.getFullYear()}`,
        totalMonthlySpend: totalSpend,
        googleMonthlySpend: gSpend,
        metaMonthlySpend: mSpend,
        totalAvailableFunds: totalFunds,
        googleAvailableFunds: gFunds,
        metaAvailableFunds: mFunds,
        totalDailyBudget,
        googleDailyBudget: gBudget,
        metaDailyBudget: mBudget,
        effectiveDailyBurn: totalDailyBudget,
        estimatedDaysRemaining: displayDays,
        recommendedRefill,
        campaigns: [
          ...(gSnap?.campaigns || []).map((c) => ({ ...c, platform: "Google Ads" })),
          ...(mSnap?.campaigns || []).map((c) => ({ ...c, platform: "Meta Ads" })),
        ],
        recentTopUps: clientPayments.slice(0, 5).map((p) => ({
          date: p.date,
          amount: p.amount,
          platform: p.platform,
          method: p.method,
        })),
        accountManager: client.alert_contacts?.accountManager || "Accounts Lead",
        podManager: client.alert_contacts?.podManager || "Example Agency Pod",
        clientEmails,
      });

      const clientSlug = client.slug || client.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const pdfName = `ExampleAgency_${clientSlug}_Monthly_Report_${now.toISOString().slice(0, 7)}.pdf`;
      attachments.push({
        name: pdfName,
        mime_type: "application/pdf",
        content: pdfBuf.toString("base64"),
      });
      console.log(`📎 Generated monthly vector PDF for ${client.name}: ${pdfName} (${Math.round(pdfBuf.length / 1024)} KB)`);
    } catch (pdfErr) {
      console.warn(`Could not generate monthly PDF attachment for ${client.name}:`, pdfErr);
    }

    console.log(`📨 Dispatching [${client.name}] monthly report & PDF ONLY to client emails: ${clientEmails.join(", ")}...`);
    const result = await sendZepto(clientEmails, subject, html, attachments);
    if (result.ok) {
      console.log(`✅ [${client.name}] Report successfully delivered!`);
      sentCount++;
      try {
        await fetch(`${supabaseUrl}/rest/v1/clients?id=eq.${client.id}`, {
          method: "PATCH",
          headers: {
            apikey: supabaseKey,
            Authorization: `Bearer ${supabaseKey}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            updated_at: new Date().toISOString()
          })
        });
      } catch (_) { }
    } else {
      console.error(`❌ [${client.name}] Dispatch failed:`, result.data);
    }
  }

  console.log("\n==================================================");
  console.log(`🏁 MONTHLY DISPATCH COMPLETE: ${sentCount} sent, ${skippedCount} skipped.`);
  console.log("==================================================");
}

function isMonthlyReportDay(now = new Date()) {
  const kolkataParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);

  let currentDay = 0;
  let currentMonth = 0;
  for (const part of kolkataParts) {
    if (part.type === "day") currentDay = parseInt(part.value, 10);
    if (part.type === "month") currentMonth = parseInt(part.value, 10);
  }

  // Fixed schedule rule: strictly 28th in February; strictly 30th in every other month
  return (currentMonth === 2 && currentDay === 28) || (currentMonth !== 2 && currentDay === 30);
}

const action = process.argv[2] || "daily";
const targetClientId = process.argv[3] || null;

if (action === "daily") {
  sendDailyDigest();
} else if (action === "monthly") {
  sendMonthlyClientReports(targetClientId);
} else if (action === "monthly-scheduled") {
  if (isMonthlyReportDay()) {
    console.log("🎯 Today matches scheduled date (30th of month or Feb 28th). Proceeding with monthly dispatch...");
    sendMonthlyClientReports(targetClientId);
  } else {
    const now = new Date();
    const kolkataStr = now.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" });
    console.log(`[Monthly Schedule] Today (${kolkataStr}) is not the designated monthly report date (fixed 30th of month, strictly 28th in Feb). Skipping dispatch.`);
  }
} else {
  console.log(`Unknown action "${action}". Supported: 'daily' | 'monthly [clientId]' | 'monthly-scheduled'`);
}

