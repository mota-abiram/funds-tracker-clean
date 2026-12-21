// Client-side HTML email report generator matching functions/src/reportTemplates.ts
// Generates the exact HTML transactional email rendered for Accounts & Management teams.

import { EXAMPLE_AGENCY_LOGO_DATA_URI } from "../assets/logoBase64";

export interface ClientEmailReportData {
  clientName: string;
  clientSlug?: string;
  platform: "google" | "meta";
  severity: "critical" | "warning" | "untouched" | "healthy";
  daysRemaining?: number | null;
  daysUntouched?: number;
  availableFunds: number | null;
  dailyBudget: number;
  monthlySpend: number;
  accountType: string;
  accountManager?: string;
  contacts?: string[];
  depletionDate?: string | null;
  recommendedRefill?: number;
  campaigns?: {
    name: string;
    spent: number;
    clicks: number;
    impressions: number;
    ctr: number;
    conversions: number;
    cpc: number;
  }[];
  date: string;
}

function escapeHtml(str: string): string {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatINR(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || isNaN(amount)) return "₹0";
  return "₹" + Math.round(amount).toLocaleString("en-IN");
}

export function buildClientAlertHtml(data: ClientEmailReportData): string {
  const isUntouched = data.severity === "untouched";
  const isCritical = data.severity === "critical";
  const isHealthy = data.severity === "healthy";

  const statusTitle = isUntouched
    ? "Untouched Wallet Funds Alert (> 10 Days Dormant)"
    : isCritical
    ? "Critical Budget Runway Alert (< 5 Days Remaining)"
    : isHealthy
    ? "Healthy Account Budget Briefing (Safe Runway)"
    : "Warning Budget Runway Alert (5–10 Days Remaining)";

  const statusBg = isUntouched
    ? "#f5f3ff"
    : isCritical
    ? "#fef2f2"
    : isHealthy
    ? "#f0fdf4"
    : "#fffbeb";

  const statusBorder = isUntouched
    ? "#7c3aed"
    : isCritical
    ? "#dc2626"
    : isHealthy
    ? "#15803d"
    : "#f59e0b";

  const statusColor = isUntouched
    ? "#7c3aed"
    : isCritical
    ? "#dc2626"
    : isHealthy
    ? "#15803d"
    : "#b45309";

  const platformName = data.platform === "google" ? "Google Ads" : "Meta Ads";
  const platformColor = data.platform === "google" ? "#eab308" : "#0866FF";

  const runwayPercent = isUntouched
    ? 100
    : Math.min(100, Math.max(8, Math.round(((data.daysRemaining ?? 0) / 10) * 100)));

  const maxCampaignSpend = (data.campaigns || []).reduce((max, c) => Math.max(max, c.spent), 0) || 1;
  const campaignsRows = (data.campaigns || []).slice(0, 8).map((c) => {
    const spendPct = Math.round((c.spent / maxCampaignSpend) * 100);
    return `
    <tr style="border-bottom: 1px solid #e5e7eb;">
      <td style="padding: 10px 12px; font-size: 13px; color: #111827; font-weight: 500;">${escapeHtml(c.name)}</td>
      <td style="padding: 10px 12px; font-size: 13px; color: #111827; text-align: right;">
        <div style="font-weight: 600;">${formatINR(c.spent)}</div>
        <div style="background-color: #e5e7eb; height: 4px; border-radius: 2px; width: 60px; margin-left: auto; margin-top: 4px; overflow: hidden;">
          <div style="background-color: #eab308; height: 100%; width: ${spendPct}%; border-radius: 2px;"></div>
        </div>
      </td>
      <td style="padding: 10px 12px; font-size: 13px; color: #4b5563; text-align: right;">${(c.clicks || 0).toLocaleString("en-IN")}</td>
      <td style="padding: 10px 12px; font-size: 13px; color: #4b5563; text-align: right;">${(c.impressions || 0).toLocaleString("en-IN")}</td>
      <td style="padding: 10px 12px; font-size: 13px; color: #4b5563; text-align: right;">${c.ctr || 0}%</td>
      <td style="padding: 10px 12px; font-size: 13px; color: #111827; text-align: right; font-weight: 600;">${c.conversions || 0}</td>
    </tr>
  `;
  }).join("");

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${statusTitle} - ${escapeHtml(data.clientName)}</title>
</head>
<body style="margin: 0; padding: 24px; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937;">
  <div style="max-width: 680px; margin: 0 auto; background-color: #ffffff; border-radius: 8px; border: 1.5px solid #111827; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
    
    <!-- Top Brand Bar -->
    <table style="width: 100%; background-color: #111827; border-collapse: collapse;">
      <tr>
        <td style="padding: 16px 0 16px 24px; vertical-align: middle; width: 56px;">
          <img src="${EXAMPLE_AGENCY_LOGO_DATA_URI}" alt="Example Agency" width="46" height="46" style="border-radius: 6px; border: 1.5px solid #EAF937; background: #000000; object-fit: contain; display: block;" />
        </td>
        <td style="padding: 16px 24px 16px 14px; vertical-align: middle;">
          <span style="background-color: #eab308; color: #111827; font-size: 11px; font-weight: 800; padding: 3px 8px; border-radius: 4px; text-transform: uppercase; letter-spacing: 1px;">DM FUNDS TRACKER</span>
          <h1 style="color: #ffffff; margin: 4px 0 0 0; font-size: 20px; font-weight: 700; letter-spacing: -0.5px;">Example Agency Agency Alerts</h1>
        </td>
        <td style="padding: 16px 24px; vertical-align: middle; text-align: right; color: #9ca3af; font-size: 12px; white-space: nowrap;">
          ${escapeHtml(data.date)}
        </td>
      </tr>
    </table>

    <!-- Alert Severity Banner -->
    <div style="background-color: ${statusBg}; border-bottom: 2px solid ${statusBorder}; padding: 16px 24px;">
      <div style="display: flex; align-items: center;">
        <span style="display: inline-block; background-color: ${statusColor}; color: #ffffff; font-size: 12px; font-weight: 700; padding: 4px 10px; border-radius: 4px; text-transform: uppercase; margin-right: 12px;">
          ${data.severity.toUpperCase()}
        </span>
        <span style="font-size: 15px; font-weight: 700; color: ${statusColor};">
          ${statusTitle}
        </span>
      </div>
      <p style="margin: 8px 0 0 0; font-size: 13px; color: #4b5563; line-height: 1.4;">
        This automated notification is routed to <strong>Accounts &amp; Management</strong>.
      </p>
    </div>

    <!-- Main Content Area -->
    <div style="padding: 24px;">

      <!-- Executive PDF Report Attachment Notice -->
      <div style="background-color: #fefce8; border: 1.5px solid #ca8a04; border-radius: 6px; padding: 12px 16px; margin-bottom: 20px;">
        <table style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="width: 24px; vertical-align: middle; font-size: 16px;">📎</td>
            <td style="padding-left: 8px; vertical-align: middle;">
              <span style="font-size: 11px; font-weight: 800; color: #854d0e; text-transform: uppercase; letter-spacing: 0.5px;">EXECUTIVE PDF REPORT ATTACHED</span>
              <div style="font-size: 12px; color: #a16207; margin-top: 2px;">
                A publication-quality vector PDF report with visual runway graphs, financial exposure bars, and accounting directives is attached to this email.
              </div>
            </td>
          </tr>
        </table>
      </div>

      <!-- Client Name & Platform Header -->
      <div style="margin-bottom: 20px; padding-bottom: 16px; border-bottom: 1px solid #e5e7eb;">
        <div style="display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap;">
          <div>
            <h2 style="margin: 0; font-size: 24px; font-weight: 800; color: #111827;">${escapeHtml(data.clientName)}</h2>
            <div style="margin-top: 6px;">
              <span style="display: inline-block; background-color: ${platformColor}; color: #ffffff; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 4px;">
                ${platformName}
              </span>
              <span style="margin-left: 8px; font-size: 12px; color: #6b7280; font-weight: 500;">
                Billing: <strong>${escapeHtml(data.accountType || "prepaid")}</strong>
              </span>
            </div>
          </div>
          <div style="text-align: right; margin-top: 8px;">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #6b7280; letter-spacing: 0.5px;">
              ${isUntouched ? "INACTIVE DURATION" : "ESTIMATED RUNWAY"}
            </div>
            <div style="font-size: 28px; font-weight: 800; color: ${statusColor}; line-height: 1.1;">
              ${isUntouched ? `${data.daysUntouched || 10} Days` : data.accountType === "postpaid" ? "Unlimited" : `${data.daysRemaining ?? 0} Days`}
            </div>
          </div>
        </div>
      </div>

      <!-- Visual Runway Meter -->
      <div style="margin-bottom: 24px; background-color: #ffffff; border: 1.5px solid #111827; border-radius: 6px; padding: 14px 18px;">
        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 11px; font-weight: 700; color: #4b5563; text-transform: uppercase; margin-bottom: 8px;">
          <span>0 Days (Exhaustion)</span>
          <span style="color: #dc2626;">5 Days (Critical)</span>
          <span style="color: #d97706;">10 Days (Warning)</span>
          <span style="color: #15803d;">10+ Days (Safe)</span>
        </div>
        <div style="background-color: #e5e7eb; height: 12px; border-radius: 6px; overflow: hidden; position: relative;">
          <div style="background-color: ${statusColor}; width: ${runwayPercent}%; height: 100%; border-radius: 6px;"></div>
        </div>
        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #374151; margin-top: 8px;">
          <div>Status: <strong style="color: ${statusColor};">${isUntouched ? `${data.daysUntouched}d Idle` : data.accountType === "postpaid" ? "Unlimited Invoiced" : `${data.daysRemaining} Days Runway`}</strong></div>
          ${data.depletionDate ? `<div>Projected Depletion: <strong>${escapeHtml(data.depletionDate)}</strong></div>` : ""}
          ${data.recommendedRefill ? `<div>Recommended 30d Refill: <strong style="color: #111827;">${formatINR(data.recommendedRefill)}</strong></div>` : ""}
        </div>
      </div>

      <!-- Financial KPI Metrics Box -->
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; overflow: hidden;">
        <tr>
          <td style="padding: 14px 16px; border-right: 1px solid #e5e7eb; width: 33.3%;">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #6b7280;">Available Funds</div>
            <div style="font-size: 18px; font-weight: 800; color: #111827; margin-top: 4px;">
              ${data.accountType === "postpaid" ? "Postpaid / Unlimited" : formatINR(data.availableFunds)}
            </div>
          </td>
          <td style="padding: 14px 16px; border-right: 1px solid #e5e7eb; width: 33.3%;">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #6b7280;">Daily Burn Rate</div>
            <div style="font-size: 18px; font-weight: 800; color: #111827; margin-top: 4px;">
              ${isUntouched ? "₹0/day (Stalled)" : `${formatINR(data.dailyBudget)}/day`}
            </div>
          </td>
          <td style="padding: 14px 16px; width: 33.3%;">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #6b7280;">Month Spend</div>
            <div style="font-size: 18px; font-weight: 800; color: #111827; margin-top: 4px;">
              ${formatINR(data.monthlySpend)}
            </div>
          </td>
        </tr>
      </table>

      ${campaignsRows ? `
      <!-- Active Campaigns Breakdown Table -->
      <div style="margin-bottom: 24px;">
        <h3 style="margin: 0 0 10px 0; font-size: 14px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #111827;">
          Top Campaigns Performance
        </h3>
        <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #111827; border-radius: 6px; overflow: hidden;">
          <thead>
            <tr style="background-color: #111827; color: #ffffff; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px;">
              <th style="padding: 10px 12px; text-align: left;">Campaign Name</th>
              <th style="padding: 10px 12px; text-align: right;">Spend</th>
              <th style="padding: 10px 12px; text-align: right;">Clicks</th>
              <th style="padding: 10px 12px; text-align: right;">Impr</th>
              <th style="padding: 10px 12px; text-align: right;">CTR</th>
              <th style="padding: 10px 12px; text-align: right;">Conv</th>
            </tr>
          </thead>
          <tbody>
            ${campaignsRows}
          </tbody>
        </table>
      </div>
      ` : ""}

      <!-- Action Required Section -->
      <div style="background-color: #f3f4f6; border-left: 4px solid #111827; padding: 14px 18px; margin-bottom: 24px; border-radius: 0 6px 6px 0;">
        <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; color: #111827; letter-spacing: 0.5px; margin-bottom: 6px;">
          Action Checklist for Accounts &amp; Management
        </div>
        <ul style="margin: 0; padding-left: 20px; font-size: 13px; color: #374151; line-height: 1.5;">
          ${isUntouched ? `
            <li><strong>Accounts Team:</strong> Reconcile client prepaid balance of ${formatINR(data.availableFunds)} and verify active contract.</li>
            <li><strong>Performance Team:</strong> Review reason for zero campaign spend for ${data.daysUntouched || 10} days; reach out to client to reactivate.</li>
          ` : isHealthy ? `
            <li><strong>Accounts Team:</strong> Account runway is healthy. No replenishment action needed at this time.</li>
            <li><strong>Performance Team:</strong> Continue normal pacing and weekly budget monitoring.</li>
          ` : `
            <li><strong>Accounts Team:</strong> Issue top-up replenishment invoice (suggested: ${formatINR(data.recommendedRefill)}) prior to exhaustion on ${escapeHtml(data.depletionDate || "upcoming days")}.</li>
            <li><strong>Performance Team:</strong> Monitor daily ad pacing to prevent abrupt campaign pause.</li>
          `}
        </ul>
      </div>

    </div>

    <!-- Footer -->
    <div style="background-color: #f9fafb; border-top: 1px solid #e5e7eb; padding: 16px 24px; text-align: center; font-size: 12px; color: #6b7280;">
      <p style="margin: 0 0 4px 0;">Example Agency Agency Funds Tracker &bull; Automated Real-Time Briefing</p>
      <p style="margin: 0;">Automated dispatch via Zoho ZeptoMail. Questions? Contact internal agency administration.</p>
    </div>

  </div>
</body>
</html>`;
}

export interface ClientMonthlyEmailReportData {
  clientName: string;
  clientSlug?: string;
  monthName: string;
  totalMonthlySpend: number;
  googleMonthlySpend: number;
  metaMonthlySpend: number;
  totalAvailableFunds: number;
  googleAvailableFunds: number;
  metaAvailableFunds: number;
  totalDailyBudget: number;
  estimatedDaysRemaining: number | null;
  depletionDate?: string | null;
  recommendedRefill?: number;
  campaigns?: {
    name: string;
    platform: string;
    spent: number;
    conversions: number;
    clicks: number;
  }[];
  recentTopUps?: {
    date: string;
    amount: number;
    platform?: string;
    method?: string;
  }[];
  accountManager?: string;
  generatedDate: string;
}

/**
 * Builds the official Monthly Performance & Budget Report HTML email for a single client.
 * Contains ONLY this client's performance metrics and ad accounts.
 */
export function buildClientMonthlyReportHtml(data: ClientMonthlyEmailReportData): string {
  const campaignsRows = (data.campaigns || [])
    .slice(0, 8)
    .map(
      (c, idx) => `
      <tr style="background-color: ${idx % 2 === 0 ? "#ffffff" : "#f9fafb"}; font-size: 12px; border-bottom: 1px solid #e5e7eb;">
        <td style="padding: 10px 12px; font-weight: 600; color: #111827;">${escapeHtml(c.name)}</td>
        <td style="padding: 10px 12px; text-align: center; color: #4b5563;">
          <span style="display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 10px; font-weight: 700; ${
            c.platform === "google" || c.platform === "Google Ads"
              ? "background: #fef08a; color: #854d0e;"
              : "background: #dbeafe; color: #1e40af;"
          }">
            ${c.platform === "google" || c.platform === "Google Ads" ? "Google Ads" : "Meta Ads"}
          </span>
        </td>
        <td style="padding: 10px 12px; text-align: right; font-weight: 700; color: #111827;">${formatINR(c.spent)}</td>
        <td style="padding: 10px 12px; text-align: right; color: #4b5563;">${c.clicks?.toLocaleString("en-IN") || 0}</td>
        <td style="padding: 10px 12px; text-align: right; font-weight: 700; color: #16a34a;">${c.conversions?.toLocaleString("en-IN") || 0}</td>
      </tr>
    `
    )
    .join("");

  const topUpsRows = (data.recentTopUps || [])
    .slice(0, 5)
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

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Monthly Performance Report — ${escapeHtml(data.clientName)}</title>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin: 0; padding: 24px 12px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f3f4f6; color: #111827; line-height: 1.5;">

  <div style="max-width: 680px; margin: 0 auto; background-color: #ffffff; border: 2px solid #111827; border-radius: 8px; overflow: hidden; box-shadow: 4px 4px 0px #111827;">

    <!-- Branded Header -->
    <table style="width: 100%; background-color: #111827; border-bottom: 3px solid #EAF937; border-collapse: collapse;">
      <tr>
        <td style="padding: 20px 0 20px 24px; vertical-align: middle; width: 58px;">
          <img src="${EXAMPLE_AGENCY_LOGO_DATA_URI}" alt="Example Agency" width="48" height="48" style="border-radius: 6px; border: 1.5px solid #EAF937; background: #000000; object-fit: contain; display: block;" />
        </td>
        <td style="padding: 20px 24px 20px 14px; vertical-align: middle;">
          <span style="display: inline-block; background-color: #EAF937; color: #111827; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 1.5px; padding: 3px 8px; border-radius: 4px; margin-bottom: 6px;">
            Example Agency &bull; Executive Monthly Report
          </span>
          <h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px; color: #ffffff;">
            ${escapeHtml(data.clientName)}
          </h1>
          <p style="margin: 4px 0 0 0; font-size: 13px; color: #d1d5db;">
            Monthly Performance &amp; Ad Spend Review &bull; <strong>${escapeHtml(data.monthName)}</strong>
          </p>
        </td>
      </tr>
    </table>

    <!-- Client Exclusivity Notice -->
    <div style="background-color: #f0fdf4; border-bottom: 1px solid #bbf7d0; padding: 12px 28px; font-size: 12px; color: #166534; display: flex; align-items: center; justify-content: space-between;">
      <span>🔒 <strong>Client Confidential:</strong> This report is customized exclusively for <strong>${escapeHtml(data.clientName)}</strong>.</span>
      <span style="font-size: 11px; color: #4b5563;">Date: ${escapeHtml(data.generatedDate)}</span>
    </div>

    <div style="padding: 24px 28px;">

      <!-- 4 Financial Summary KPI Cards -->
      <table style="width: 100%; border-collapse: separate; border-spacing: 10px 0; margin-bottom: 24px; margin-left: -10px; margin-right: -10px;">
        <tr>
          <td style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 14px 16px; width: 25%;">
            <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: #6b7280; letter-spacing: 0.5px;">Month Ad Spend</div>
            <div style="font-size: 20px; font-weight: 900; color: #111827; margin-top: 4px;">${formatINR(data.totalMonthlySpend)}</div>
          </td>
          <td style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 14px 16px; width: 25%;">
            <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: #6b7280; letter-spacing: 0.5px;">Available Balance</div>
            <div style="font-size: 20px; font-weight: 900; color: #16a34a; margin-top: 4px;">${formatINR(data.totalAvailableFunds)}</div>
          </td>
          <td style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 14px 16px; width: 25%;">
            <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: #6b7280; letter-spacing: 0.5px;">Daily Consumption</div>
            <div style="font-size: 20px; font-weight: 900; color: #111827; margin-top: 4px;">${formatINR(data.totalDailyBudget)}/d</div>
          </td>
          <td style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 14px 16px; width: 25%;">
            <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: #6b7280; letter-spacing: 0.5px;">Estimated Runway</div>
            <div style="font-size: 20px; font-weight: 900; color: ${
              data.estimatedDaysRemaining === null
                ? "#6b7280"
                : data.estimatedDaysRemaining < 5
                ? "#dc2626"
                : data.estimatedDaysRemaining < 10
                ? "#d97706"
                : "#16a34a"
            }; margin-top: 4px;">
              ${data.estimatedDaysRemaining !== null ? `${data.estimatedDaysRemaining} Days` : "Idle / Safe"}
            </div>
          </td>
        </tr>
      </table>

      <!-- Platform Distribution Breakdown -->
      <div style="margin-bottom: 24px;">
        <h3 style="margin: 0 0 10px 0; font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #111827;">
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
            ${
              data.googleMonthlySpend > 0 || data.googleAvailableFunds > 0
                ? `
              <tr style="border-bottom: 1px solid #e5e7eb;">
                <td style="padding: 10px 12px; font-weight: 700;">Google Ads</td>
                <td style="padding: 10px 12px; text-align: right; font-weight: 600;">${formatINR(data.googleMonthlySpend)}</td>
                <td style="padding: 10px 12px; text-align: right; color: #16a34a; font-weight: 600;">${formatINR(data.googleAvailableFunds)}</td>
                <td style="padding: 10px 12px; text-align: right; color: #4b5563;">${formatINR(data.totalDailyBudget > 0 ? data.googleMonthlySpend / 30 : 0)}/d</td>
              </tr>
            `
                : ""
            }
            ${
              data.metaMonthlySpend > 0 || data.metaAvailableFunds > 0
                ? `
              <tr style="border-bottom: 1px solid #e5e7eb;">
                <td style="padding: 10px 12px; font-weight: 700;">Meta Ads</td>
                <td style="padding: 10px 12px; text-align: right; font-weight: 600;">${formatINR(data.metaMonthlySpend)}</td>
                <td style="padding: 10px 12px; text-align: right; color: #16a34a; font-weight: 600;">${formatINR(data.metaAvailableFunds)}</td>
                <td style="padding: 10px 12px; text-align: right; color: #4b5563;">${formatINR(data.totalDailyBudget > 0 ? data.metaMonthlySpend / 30 : 0)}/d</td>
              </tr>
            `
                : ""
            }
            <tr style="background-color: #f3f4f6; font-weight: 800;">
              <td style="padding: 10px 12px;">Combined Total</td>
              <td style="padding: 10px 12px; text-align: right;">${formatINR(data.totalMonthlySpend)}</td>
              <td style="padding: 10px 12px; text-align: right; color: #16a34a;">${formatINR(data.totalAvailableFunds)}</td>
              <td style="padding: 10px 12px; text-align: right;">${formatINR(data.totalDailyBudget)}/d</td>
            </tr>
          </tbody>
        </table>
      </div>

      ${
        campaignsRows
          ? `
      <!-- Top Campaigns Table -->
      <div style="margin-bottom: 24px;">
        <h3 style="margin: 0 0 10px 0; font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #111827;">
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

      ${
        topUpsRows
          ? `
      <!-- Recent Payments & Top-Ups -->
      <div style="margin-bottom: 24px;">
        <h3 style="margin: 0 0 10px 0; font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #111827;">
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

      <!-- Next Month Invoicing & Refill Recommendation -->
      <div style="background-color: #eff6ff; border-left: 4px solid #2563eb; padding: 16px 20px; border-radius: 0 6px 6px 0; margin-bottom: 24px;">
        <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; color: #1e40af; letter-spacing: 0.5px; margin-bottom: 6px;">
          Next Month Wallet Planning &amp; Refill
        </div>
        <p style="margin: 0; font-size: 13px; color: #1e3a8a; line-height: 1.5;">
          ${
            data.recommendedRefill && data.recommendedRefill > 0
              ? `To maintain uninterrupted campaign pacing for the upcoming 30 days, a wallet replenishment of <strong>${formatINR(
                  data.recommendedRefill
                )}</strong> is recommended.`
              : `Current available wallet funds are sufficient to support upcoming advertising delivery.`
          }
          ${data.depletionDate ? ` Current balance is projected to run until <strong>${escapeHtml(data.depletionDate)}</strong>.` : ""}
        </p>
      </div>

      <!-- Account Manager Contact Box -->
      <div style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 14px 18px; font-size: 12px; color: #374151;">
        <div style="font-weight: 700; color: #111827; text-transform: uppercase; margin-bottom: 4px;">Assigned Agency Team:</div>
        <div>Account Manager: <strong>${escapeHtml(data.accountManager || "Example Agency Client Services")}</strong></div>
        <div style="margin-top: 2px;">Need budget adjustments or strategic campaign reviews? Reach out to your dedicated account manager or email <a href="mailto:user2@example.com" style="color: #111827; font-weight: 700;">user2@example.com</a>.</div>
      </div>

    </div>

    <!-- Branded Footer -->
    <div style="background-color: #111827; color: #9ca3af; padding: 16px 28px; text-align: center; font-size: 11px;">
      <p style="margin: 0 0 4px 0; color: #ffffff; font-weight: 700;">Example Agency Performance Marketing &bull; Confidential Client Report</p>
      <p style="margin: 0;">Automated monthly dispatch via Zoho ZeptoMail. Exclusively delivered to authorized client contacts.</p>
    </div>

  </div>
</body>
</html>`;
}


