import { EXAMPLE_AGENCY_LOGO_DATA_URI } from "./logoBase64";

export interface ClientReportData {
  clientName: string;
  clientSlug?: string;
  platform: "google" | "meta";
  severity: "critical" | "warning";
  daysRemaining: number;
  availableFunds: number | null;
  dailyBudget: number;
  monthlySpend: number;
  accountType: string;
  alertContacts?: {
    podManager?: string;
    accountManager?: string;
    performanceMarketer?: string;
    performanceTeamLead?: string;
  };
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
  portalUrl?: string;
}

export interface UntouchedFundsReportData {
  clientName: string;
  clientSlug?: string;
  platform: "google" | "meta";
  daysUntouched: number;
  availableFunds: number;
  dailyBudget: number;
  monthlySpend: number;
  accountType: string;
  alertContacts?: {
    podManager?: string;
    accountManager?: string;
    performanceMarketer?: string;
    performanceTeamLead?: string;
  };
  date: string;
  portalUrl?: string;
}

export interface DigestReportData {
  dateStr: string;
  criticalClients: ClientReportData[];
  warningClients: ClientReportData[];
  untouchedClients?: UntouchedFundsReportData[];
  portalUrl?: string;
}

export interface ClientMonthlyReportData {
  clientName: string;
  clientSlug: string;
  monthName: string; // e.g. "October 2026"
  periodStart: string; // e.g. "01 Oct 2026"
  periodEnd: string; // e.g. "31 Oct 2026"
  googleAdsCustomerId?: string;
  metaAdAccountIds?: string[];
  totalMonthlySpend: number;
  googleMonthlySpend: number;
  metaMonthlySpend: number;
  googleAvailableFunds: number;
  metaAvailableFunds: number;
  totalAvailableFunds: number;
  googleDailyBudget: number;
  metaDailyBudget: number;
  totalDailyBudget: number;
  effectiveDailyBurn: number;
  estimatedDaysRemaining: number | null;
  status: "active" | "paused" | "deactivated";
  accountType: "prepaid" | "postpaid" | "mixed";
  campaignCount: number;
  topCampaigns?: Array<{
    name: string;
    platform: "google" | "meta";
    spent: number;
    clicks: number;
    impressions: number;
    ctr: number;
    conversions: number;
  }>;
  recentTopUps?: Array<{
    date: string;
    amount: number;
    platform: string;
    method?: string;
  }>;
  totalTopUps?: number;
  accountManager?: string;
  podManager?: string;
  clientEmails?: string[];
  generatedDate: string;
}

export function formatINR(val: number | null | undefined): string {
  if (val === null || val === undefined) return "₹0";
  return "₹" + Math.round(val).toLocaleString("en-IN");
}

export function buildClientAlertReportHtml(data: ClientReportData): string {
  const isCritical = data.severity === "critical";
  const statusColor = isCritical ? "#dc2626" : "#d97706";
  const statusBg = isCritical ? "#fef2f2" : "#fffbeb";
  const statusBorder = isCritical ? "#f87171" : "#fcd34d";
  const statusTitle = isCritical
    ? "CRITICAL BUDGET ALERT: RUNWAY DEPLETION IMMINENT"
    : "BUDGET WARNING: LOW RUNWAY DETECTED";

  const platformName = data.platform === "google" ? "Google Ads" : "Meta Ads";
  const platformColor = data.platform === "google" ? "#4285F4" : "#0866FF";

  const depletionDate = new Date(Date.now() + data.daysRemaining * 86400000).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const recommendedRefill = data.accountType === "postpaid"
    ? null
    : Math.max(0, data.dailyBudget * 30 - (data.availableFunds || 0));
  const runwayPercent = Math.min(100, Math.max(8, Math.round((data.daysRemaining / 10) * 100)));

  const maxCampaignSpend = (data.campaigns || []).reduce((max, c) => Math.max(max, c.spent), 0) || 1;
  const campaignsRows = (data.campaigns || []).slice(0, 10).map((c) => {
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
      <td style="padding: 10px 12px; font-size: 13px; color: #4b5563; text-align: right;">${c.clicks.toLocaleString("en-IN")}</td>
      <td style="padding: 10px 12px; font-size: 13px; color: #4b5563; text-align: right;">${c.impressions.toLocaleString("en-IN")}</td>
      <td style="padding: 10px 12px; font-size: 13px; color: #4b5563; text-align: right;">${c.ctr}%</td>
      <td style="padding: 10px 12px; font-size: 13px; color: #111827; text-align: right; font-weight: 600;">${c.conversions}</td>
    </tr>
  `}).join("");

  const contacts = data.alertContacts || {};
  const contactEntries = [
    { label: "Account Manager", val: contacts.accountManager },
    { label: "Pod Manager", val: contacts.podManager },
    { label: "Performance Marketer", val: contacts.performanceMarketer },
    { label: "Performance Team Lead", val: contacts.performanceTeamLead },
  ].filter((c) => !!c.val);

  return `
<!DOCTYPE html>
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
        This automated notification is routed to <strong>Accounts & Management</strong>. The client account has reached critical threshold and requires immediate attention to avoid campaign stalls.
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
                Billing Model: <strong>${escapeHtml(data.accountType || "prepaid")}</strong>
              </span>
            </div>
          </div>
          <div style="text-align: right; margin-top: 8px;">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #6b7280; letter-spacing: 0.5px;">ESTIMATED RUNWAY</div>
            <div style="font-size: 28px; font-weight: 800; color: ${statusColor}; line-height: 1.1;">
              ${data.daysRemaining} <span style="font-size: 16px; font-weight: 600;">Days</span>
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
          <div>Runway: <strong style="color: ${statusColor};">${data.daysRemaining} Days</strong></div>
          <div>Projected Run-Out Date: <strong>${depletionDate}</strong></div>
          ${recommendedRefill !== null ? `<div>Recommended 30d Refill: <strong style="color: #111827;">${formatINR(recommendedRefill)}</strong></div>` : ""}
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
              ${formatINR(data.dailyBudget)}<span style="font-size: 12px; font-weight: 500; color: #6b7280;">/day</span>
            </div>
          </td>
          <td style="padding: 14px 16px; width: 33.3%;">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #6b7280;">Current Month Spend</div>
            <div style="font-size: 18px; font-weight: 800; color: #111827; margin-top: 4px;">
              ${formatINR(data.monthlySpend)}
            </div>
          </td>
        </tr>
      </table>

      <!-- Visual Capital Exposure & 30-Day Top-Up Graph -->
      <div style="margin-bottom: 24px; background-color: #fafaf9; border: 1.5px solid #111827; border-radius: 6px; padding: 16px 20px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
          <h4 style="margin: 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: #111827; letter-spacing: 0.5px;">
            📊 Capital Balance vs 30-Day Refill Graph
          </h4>
          <span style="font-size: 11px; font-weight: 600; color: #6b7280;">
            Accounts Visual Projection
          </span>
        </div>
        <table style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="width: 32%; font-size: 12px; font-weight: 700; color: #111827; padding: 6px 0;">Available Wallet</td>
            <td style="width: 48%; padding: 6px 10px;">
              <div style="background-color: #e5e7eb; height: 12px; border-radius: 6px; overflow: hidden; border: 1px solid rgba(0,0,0,0.15);">
                <div style="background-color: ${data.platform === "google" ? "#ffc61a" : "#0866FF"}; width: ${Math.min(100, Math.max(10, Math.round(((data.availableFunds || 0) / Math.max(data.availableFunds || 0, recommendedRefill || 1, 1)) * 100)))}%; height: 100%; border-radius: 6px;"></div>
              </div>
            </td>
            <td style="width: 20%; font-size: 12px; font-weight: 800; text-align: right; color: #111827;">${formatINR(data.availableFunds)}</td>
          </tr>
          ${recommendedRefill !== null && recommendedRefill > 0 ? `
          <tr>
            <td style="width: 32%; font-size: 12px; font-weight: 700; color: #dc2626; padding: 6px 0;">30d Refill Needed</td>
            <td style="width: 48%; padding: 6px 10px;">
              <div style="background-color: #fee2e2; height: 12px; border-radius: 6px; overflow: hidden; border: 1px solid #f87171;">
                <div style="background-color: #dc2626; width: ${Math.min(100, Math.max(10, Math.round((recommendedRefill / Math.max(data.availableFunds || 0, recommendedRefill, 1)) * 100)))}%; height: 100%; border-radius: 6px;"></div>
              </div>
            </td>
            <td style="width: 20%; font-size: 12px; font-weight: 800; text-align: right; color: #dc2626;">${formatINR(recommendedRefill)}</td>
          </tr>
          ` : ""}
          <tr>
            <td style="width: 32%; font-size: 12px; font-weight: 700; color: #6b7280; padding: 6px 0;">Daily Burn Rate</td>
            <td style="width: 48%; padding: 6px 10px;">
              <div style="background-color: #e5e7eb; height: 12px; border-radius: 6px; overflow: hidden; border: 1px solid rgba(0,0,0,0.15);">
                <div style="background-color: #111827; width: ${Math.min(100, Math.max(10, Math.round(((data.dailyBudget * 10) / Math.max(data.availableFunds || 0, recommendedRefill || 1, 1)) * 100)))}%; height: 100%; border-radius: 6px;"></div>
              </div>
            </td>
            <td style="width: 20%; font-size: 12px; font-weight: 800; text-align: right; color: #111827;">${formatINR(data.dailyBudget)}/d</td>
          </tr>
        </table>
      </div>

      <!-- Team Contacts Section -->
      ${contactEntries.length > 0 ? `
      <div style="margin-bottom: 24px; background-color: #ffffff; border: 1px solid #e5e7eb; border-radius: 6px; padding: 14px 16px;">
        <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; color: #111827; margin-bottom: 8px; letter-spacing: 0.5px;">Assigned Account Team Contacts:</div>
        <div style="display: flex; flex-wrap: wrap; gap: 12px;">
          ${contactEntries.map((c) => `
            <div style="font-size: 13px; color: #374151; background: #f3f4f6; padding: 6px 12px; border-radius: 4px;">
              <strong>${c.label}:</strong> ${escapeHtml(c.val || "")}
            </div>
          `).join("")}
        </div>
      </div>
      ` : ""}

      <!-- Campaign Breakdown Table (if available) -->
      ${campaignsRows ? `
      <div style="margin-bottom: 24px;">
        <h3 style="font-size: 14px; font-weight: 700; text-transform: uppercase; color: #111827; margin: 0 0 10px 0; letter-spacing: 0.5px;">
          Active Campaign Spend Breakdown
        </h3>
        <table style="width: 100%; border-collapse: collapse; border: 1px solid #e5e7eb; border-radius: 6px; overflow: hidden;">
          <thead>
            <tr style="background-color: #f3f4f6; border-bottom: 1.5px solid #d1d5db;">
              <th style="padding: 8px 12px; font-size: 11px; font-weight: 700; text-align: left; color: #4b5563; text-transform: uppercase;">Campaign</th>
              <th style="padding: 8px 12px; font-size: 11px; font-weight: 700; text-align: right; color: #4b5563; text-transform: uppercase;">Spend</th>
              <th style="padding: 8px 12px; font-size: 11px; font-weight: 700; text-align: right; color: #4b5563; text-transform: uppercase;">Clicks</th>
              <th style="padding: 8px 12px; font-size: 11px; font-weight: 700; text-align: right; color: #4b5563; text-transform: uppercase;">Impr</th>
              <th style="padding: 8px 12px; font-size: 11px; font-weight: 700; text-align: right; color: #4b5563; text-transform: uppercase;">CTR</th>
              <th style="padding: 8px 12px; font-size: 11px; font-weight: 700; text-align: right; color: #4b5563; text-transform: uppercase;">Conv</th>
            </tr>
          </thead>
          <tbody>
            ${campaignsRows}
          </tbody>
        </table>
      </div>
      ` : ""}

      <!-- Recommended Action Box -->
      <div style="background-color: #f8fafc; border-left: 4px solid #111827; padding: 14px 16px; margin-bottom: 24px; border-radius: 0 6px 6px 0;">
        <div style="font-size: 13px; font-weight: 700; color: #111827; margin-bottom: 4px;">Recommended Next Steps:</div>
        <ul style="margin: 0; padding-left: 20px; font-size: 13px; color: #4b5563; line-height: 1.5;">
          <li><strong>Accounts Team:</strong> Review client wallet balance and initiate payment request / invoice top-up.</li>
          <li><strong>Performance Team:</strong> Monitor ad pacing to ensure ads do not abruptly stop due to zero balance.</li>
        </ul>
      </div>

    </div>

    <!-- Footer -->
    <div style="background-color: #f9fafb; border-top: 1px solid #e5e7eb; padding: 16px 24px; text-align: center; font-size: 12px; color: #9ca3af;">
      This automated report was generated by <strong>Example Agency Budget Tracker</strong>.<br>
      Automated dispatch via Zoho ZeptoMail.
    </div>

  </div>
</body>
</html>
  `.trim();
}

/**
 * Builds HTML email report specifically for Untouched / Idle funds (> 15 days).
 */
export function buildUntouchedFundsReportHtml(data: UntouchedFundsReportData): string {
  const platformName = data.platform === "google" ? "Google Ads" : "Meta Ads";
  const platformColor = data.platform === "google" ? "#4285F4" : "#0866FF";

  const contacts = data.alertContacts || {};
  const contactEntries = [
    { label: "Account Manager", val: contacts.accountManager },
    { label: "Pod Manager", val: contacts.podManager },
    { label: "Performance Marketer", val: contacts.performanceMarketer },
    { label: "Performance Team Lead", val: contacts.performanceTeamLead },
  ].filter((c) => !!c.val);

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Untouched Funds Alert - ${escapeHtml(data.clientName)}</title>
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
          <h1 style="color: #ffffff; margin: 4px 0 0 0; font-size: 20px; font-weight: 700; letter-spacing: -0.5px;">Untouched Funds Briefing</h1>
        </td>
        <td style="padding: 16px 24px; vertical-align: middle; text-align: right; color: #9ca3af; font-size: 12px; white-space: nowrap;">
          ${escapeHtml(data.date)}
        </td>
      </tr>
    </table>

    <!-- Alert Severity Banner -->
    <div style="background-color: #fff7ed; border-bottom: 2px solid #fdba74; padding: 16px 24px;">
      <div style="display: flex; align-items: center;">
        <span style="display: inline-block; background-color: #ea580c; color: #ffffff; font-size: 12px; font-weight: 700; padding: 4px 10px; border-radius: 4px; text-transform: uppercase; margin-right: 12px;">
          UNTOUCHED FUNDS (${data.daysUntouched}+ DAYS)
        </span>
        <span style="font-size: 15px; font-weight: 700; color: #ea580c;">
          CLIENT FUNDS DORMANT &amp; UNUTILIZED
        </span>
      </div>
      <p style="margin: 8px 0 0 0; font-size: 13px; color: #4b5563; line-height: 1.4;">
        This automated notification is routed to <strong>Accounts &amp; Management</strong>. Available funds for this account have remained untouched with zero active burn for <strong>${data.daysUntouched} consecutive days</strong>.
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
                Billing Model: <strong>${escapeHtml(data.accountType || "prepaid")}</strong>
              </span>
            </div>
          </div>
          <div style="text-align: right; margin-top: 8px;">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #6b7280; letter-spacing: 0.5px;">IDLE DURATION</div>
            <div style="font-size: 28px; font-weight: 800; color: #ea580c; line-height: 1.1;">
              ${data.daysUntouched} <span style="font-size: 16px; font-weight: 600;">Days</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Visual Idle Duration Timeline -->
      <div style="margin-bottom: 24px; background-color: #ffffff; border: 1.5px solid #111827; border-radius: 6px; padding: 14px 18px;">
        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 11px; font-weight: 700; color: #6b7280; text-transform: uppercase; margin-bottom: 8px;">
          <span>Day 0 (Active Spend)</span>
          <span style="color: #ea580c;">Day 10 (Threshold Reached)</span>
          <span style="color: #ea580c;">Day ${data.daysUntouched} (Current Status)</span>
        </div>
        <div style="background-color: #fed7aa; height: 12px; border-radius: 6px; overflow: hidden; position: relative;">
          <div style="background-color: #ea580c; width: 100%; height: 100%; border-radius: 6px;"></div>
        </div>
        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #374151; margin-top: 8px;">
          <div>Status: <strong style="color: #ea580c;">Zero Ad Spend for ${data.daysUntouched} Days</strong></div>
          <div>Idle Wallet Balance: <strong style="color: #111827;">${formatINR(data.availableFunds)}</strong></div>
        </div>
      </div>

      <!-- Financial KPI Metrics Box -->
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px; background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; overflow: hidden;">
        <tr>
          <td style="padding: 14px 16px; border-right: 1px solid #e5e7eb; width: 33.3%;">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #6b7280;">Idle Available Funds</div>
            <div style="font-size: 20px; font-weight: 800; color: #111827; margin-top: 4px;">
              ${formatINR(data.availableFunds)}
            </div>
          </td>
          <td style="padding: 14px 16px; border-right: 1px solid #e5e7eb; width: 33.3%;">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #6b7280;">Current Daily Burn</div>
            <div style="font-size: 20px; font-weight: 800; color: #ea580c; margin-top: 4px;">
              ${formatINR(data.dailyBudget)}/d
            </div>
          </td>
          <td style="padding: 14px 16px; width: 33.3%;">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #6b7280;">Current Month Spend</div>
            <div style="font-size: 20px; font-weight: 800; color: #111827; margin-top: 4px;">
              ${formatINR(data.monthlySpend)}
            </div>
          </td>
        </tr>
      </table>

      <!-- Visual Dormant Capital Inactivity Graph -->
      <div style="margin-bottom: 24px; background-color: #fafaf9; border: 1.5px solid #111827; border-radius: 6px; padding: 16px 20px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
          <h4 style="margin: 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: #111827; letter-spacing: 0.5px;">
            📊 Dormant Capital Inactivity Graph
          </h4>
          <span style="font-size: 11px; font-weight: 600; color: #ea580c;">
            ${data.daysUntouched} Days Zero Ad Burn
          </span>
        </div>
        <table style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="width: 32%; font-size: 12px; font-weight: 700; color: #ea580c; padding: 6px 0;">Untouched Funds</td>
            <td style="width: 48%; padding: 6px 10px;">
              <div style="background-color: #fed7aa; height: 12px; border-radius: 6px; overflow: hidden; border: 1px solid #fdba74;">
                <div style="background-color: #ea580c; width: 100%; height: 100%; border-radius: 6px;"></div>
              </div>
            </td>
            <td style="width: 20%; font-size: 12px; font-weight: 800; text-align: right; color: #ea580c;">${formatINR(data.availableFunds)}</td>
          </tr>
          <tr>
            <td style="width: 32%; font-size: 12px; font-weight: 700; color: #6b7280; padding: 6px 0;">Current Daily Burn</td>
            <td style="width: 48%; padding: 6px 10px;">
              <div style="background-color: #e5e7eb; height: 12px; border-radius: 6px; overflow: hidden; border: 1px solid rgba(0,0,0,0.15);">
                <div style="background-color: #9ca3af; width: 5%; height: 100%; border-radius: 6px;"></div>
              </div>
            </td>
            <td style="width: 20%; font-size: 12px; font-weight: 800; text-align: right; color: #6b7280;">₹0/day (Idle)</td>
          </tr>
          <tr>
            <td style="width: 32%; font-size: 12px; font-weight: 700; color: #111827; padding: 6px 0;">Month Total Spend</td>
            <td style="width: 48%; padding: 6px 10px;">
              <div style="background-color: #e5e7eb; height: 12px; border-radius: 6px; overflow: hidden; border: 1px solid rgba(0,0,0,0.15);">
                <div style="background-color: #111827; width: ${Math.min(100, Math.max(6, Math.round(((data.monthlySpend || 0) / Math.max(data.availableFunds, data.monthlySpend || 1, 1)) * 100)))}%; height: 100%; border-radius: 6px;"></div>
              </div>
            </td>
            <td style="width: 20%; font-size: 12px; font-weight: 800; text-align: right; color: #111827;">${formatINR(data.monthlySpend)}</td>
          </tr>
        </table>
      </div>

      <!-- Team Contacts Section -->
      ${contactEntries.length > 0 ? `
      <div style="margin-bottom: 24px; background-color: #ffffff; border: 1px solid #e5e7eb; border-radius: 6px; padding: 14px 16px;">
        <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; color: #111827; margin-bottom: 8px; letter-spacing: 0.5px;">Assigned Account Team Contacts:</div>
        <div style="display: flex; flex-wrap: wrap; gap: 12px;">
          ${contactEntries.map((c) => `
            <div style="font-size: 13px; color: #374151; background: #f3f4f6; padding: 6px 12px; border-radius: 4px;">
              <strong>${c.label}:</strong> ${escapeHtml(c.val || "")}
            </div>
          `).join("")}
        </div>
      </div>
      ` : ""}

      <!-- Recommended Action Box -->
      <div style="background-color: #f8fafc; border-left: 4px solid #111827; padding: 14px 16px; margin-bottom: 24px; border-radius: 0 6px 6px 0;">
        <div style="font-size: 13px; font-weight: 700; color: #111827; margin-bottom: 4px;">Recommended Next Steps:</div>
        <ul style="margin: 0; padding-left: 20px; font-size: 13px; color: #4b5563; line-height: 1.5;">
          <li><strong>Accounts Team:</strong> Check client contract, prepaid wallet records, and confirm validity of funds deposit.</li>
          <li><strong>Performance Team:</strong> Check why ad campaigns are paused or spending zero. Reach out to the client to reactivate campaigns.</li>
        </ul>
      </div>

    </div>

    <!-- Footer -->
    <div style="background-color: #f9fafb; border-top: 1px solid #e5e7eb; padding: 16px 24px; text-align: center; font-size: 12px; color: #9ca3af;">
      This automated report was generated by <strong>Example Agency Budget Tracker</strong>.<br>
      Automated dispatch via Zoho ZeptoMail.
    </div>

  </div>
</body>
</html>
  `.trim();
}

export function buildDailyDigestReportHtml(data: DigestReportData): string {
  const totalCritical = data.criticalClients.length;
  const totalWarning = data.warningClients.length;
  const totalUntouched = (data.untouchedClients || []).length;
  const totalAffected = totalCritical + totalWarning + totalUntouched;

  const critPct = totalAffected > 0 ? Math.round((totalCritical / totalAffected) * 100) : 0;
  const warnPct = totalAffected > 0 ? Math.round((totalWarning / totalAffected) * 100) : 0;
  const untouchedPct = totalAffected > 0 ? 100 - critPct - warnPct : 0;

  // Top at-risk accounts for visual runway countdown graph
  const topAtRisk = [...data.criticalClients, ...data.warningClients]
    .sort((a, b) => a.daysRemaining - b.daysRemaining)
    .slice(0, 5);

  const renderClientRow = (c: ClientReportData) => {
    const isCrit = c.severity === "critical";
    const badgeColor = isCrit ? "#dc2626" : "#d97706";
    const badgeBg = isCrit ? "#fef2f2" : "#fffbeb";
    const platformLabel = c.platform === "google" ? "Google" : "Meta";
    const platformTagBg = c.platform === "google" ? "#ffc61a" : "#0866FF";
    const platformTagColor = c.platform === "google" ? "#111827" : "#ffffff";
    const am = c.alertContacts?.accountManager || c.alertContacts?.podManager || "—";
    const runwayPct = Math.min(100, Math.max(10, Math.round((c.daysRemaining / 10) * 100)));

    return `
      <tr style="border-bottom: 1px solid #e5e7eb;">
        <td style="padding: 10px 12px; font-size: 13px; font-weight: 600; color: #111827;">
          ${escapeHtml(c.clientName)}
        </td>
        <td style="padding: 10px 12px; font-size: 12px; color: #4b5563;">
          <span style="display: inline-block; background-color: ${platformTagBg}; color: ${platformTagColor}; font-weight: 700; padding: 2px 6px; border-radius: 3px; font-size: 10px; border: 1px solid #111827;">${platformLabel}</span>
          <span style="font-size: 11px; color: #6b7280; margin-left: 4px;">(${escapeHtml(c.accountType || "prepaid")})</span>
        </td>
        <td style="padding: 10px 12px; text-align: center;">
          <div style="background-color: #e5e7eb; height: 5px; width: 64px; border-radius: 3px; margin: 0 auto 4px auto; overflow: hidden; border: 1px solid rgba(0,0,0,0.1);">
            <div style="background-color: ${badgeColor}; height: 100%; width: ${runwayPct}%; border-radius: 3px;"></div>
          </div>
          <span style="background-color: ${badgeBg}; color: ${badgeColor}; border: 1px solid ${badgeColor}; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: 800;">
            ${c.daysRemaining} Days
          </span>
        </td>
        <td style="padding: 10px 12px; font-size: 13px; text-align: right; font-weight: 600; color: #111827;">
          ${c.accountType === "postpaid" ? "Unlimited" : formatINR(c.availableFunds)}
        </td>
        <td style="padding: 10px 12px; font-size: 13px; text-align: right; color: #4b5563;">
          ${formatINR(c.dailyBudget)}/d
        </td>
        <td style="padding: 10px 12px; font-size: 13px; text-align: right; color: #4b5563;">
          ${formatINR(c.monthlySpend)}
        </td>
        <td style="padding: 10px 12px; font-size: 12px; color: #6b7280;">
          ${escapeHtml(am)}
        </td>
      </tr>
    `;
  };

  const renderUntouchedRow = (c: UntouchedFundsReportData) => {
    const platformLabel = c.platform === "google" ? "Google" : "Meta";
    const platformTagBg = c.platform === "google" ? "#ffc61a" : "#0866FF";
    const platformTagColor = c.platform === "google" ? "#111827" : "#ffffff";
    const am = c.alertContacts?.accountManager || c.alertContacts?.podManager || "—";

    return `
      <tr style="border-bottom: 1px solid #e5e7eb;">
        <td style="padding: 10px 12px; font-size: 13px; font-weight: 600; color: #111827;">
          ${escapeHtml(c.clientName)}
        </td>
        <td style="padding: 10px 12px; font-size: 12px; color: #4b5563;">
          <span style="display: inline-block; background-color: ${platformTagBg}; color: ${platformTagColor}; font-weight: 700; padding: 2px 6px; border-radius: 3px; font-size: 10px; border: 1px solid #111827;">${platformLabel}</span>
          <span style="font-size: 11px; color: #6b7280; margin-left: 4px;">(${escapeHtml(c.accountType || "prepaid")})</span>
        </td>
        <td style="padding: 10px 12px; text-align: center;">
          <div style="background-color: #fed7aa; height: 5px; width: 64px; border-radius: 3px; margin: 0 auto 4px auto; overflow: hidden; border: 1px solid #fdba74;">
            <div style="background-color: #ea580c; height: 100%; width: 100%; border-radius: 3px;"></div>
          </div>
          <span style="background-color: #fff7ed; color: #ea580c; border: 1px solid #fdba74; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: 800;">
            ${c.daysUntouched}d Idle
          </span>
        </td>
        <td style="padding: 10px 12px; font-size: 13px; text-align: right; font-weight: 700; color: #111827;">
          ${formatINR(c.availableFunds)}
        </td>
        <td style="padding: 10px 12px; font-size: 13px; text-align: right; color: #6b7280;">
          ${formatINR(c.dailyBudget)}/d
        </td>
        <td style="padding: 10px 12px; font-size: 13px; text-align: right; color: #6b7280;">
          ${formatINR(c.monthlySpend)}
        </td>
        <td style="padding: 10px 12px; font-size: 12px; color: #6b7280;">
          ${escapeHtml(am)}
        </td>
      </tr>
    `;
  };

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Daily Budget & Runway Digest - ${escapeHtml(data.dateStr)}</title>
</head>
<body style="margin: 0; padding: 24px; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937;">
  <div style="max-width: 800px; margin: 0 auto; background-color: #ffffff; border-radius: 8px; border: 1.5px solid #111827; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
    
    <!-- Top Brand Header -->
    <table style="width: 100%; background-color: #111827; border-collapse: collapse;">
      <tr>
        <td style="padding: 18px 0 18px 28px; vertical-align: middle; width: 56px;">
          <img src="${EXAMPLE_AGENCY_LOGO_DATA_URI}" alt="Example Agency" width="48" height="48" style="border-radius: 6px; border: 1.5px solid #EAF937; background: #000000; object-fit: contain; display: block;" />
        </td>
        <td style="padding: 18px 28px 18px 14px; vertical-align: middle;">
          <span style="background-color: #eab308; color: #111827; font-size: 11px; font-weight: 800; padding: 3px 8px; border-radius: 4px; text-transform: uppercase; letter-spacing: 1px;">MANAGEMENT &amp; ACCOUNTS DIGEST</span>
          <h1 style="color: #ffffff; margin: 4px 0 0 0; font-size: 22px; font-weight: 700; letter-spacing: -0.5px;">Daily Budget &amp; Runway Briefing</h1>
        </td>
        <td style="padding: 18px 28px; vertical-align: middle; text-align: right; color: #9ca3af; font-size: 13px; white-space: nowrap;">
          ${escapeHtml(data.dateStr)}
        </td>
      </tr>
    </table>

    <!-- KPI Summary Row -->
    <div style="padding: 24px 28px; background-color: #fafaf9; border-bottom: 1.5px solid #e5e7eb;">
      <table style="width: 100%; border-collapse: collapse;">
        <tr>
          <td style="padding: 12px 16px; background-color: #ffffff; border: 1px solid #e5e7eb; border-radius: 6px; width: ${totalUntouched > 0 ? "25%" : "33.3%"};">
            <div style="font-size: 11px; font-weight: 700; color: #6b7280; text-transform: uppercase;">Total Actionable</div>
            <div style="font-size: 24px; font-weight: 800; color: #111827; margin-top: 4px;">${totalAffected}</div>
          </td>
          <td style="width: 12px;"></td>
          <td style="padding: 12px 16px; background-color: #fef2f2; border: 1.5px solid #f87171; border-radius: 6px; width: ${totalUntouched > 0 ? "25%" : "33.3%"};">
            <div style="font-size: 11px; font-weight: 700; color: #dc2626; text-transform: uppercase;">Critical (&lt; 5 Days)</div>
            <div style="font-size: 24px; font-weight: 800; color: #dc2626; margin-top: 4px;">${totalCritical}</div>
          </td>
          <td style="width: 12px;"></td>
          <td style="padding: 12px 16px; background-color: #fffbeb; border: 1.5px solid #fcd34d; border-radius: 6px; width: ${totalUntouched > 0 ? "25%" : "33.3%"};">
            <div style="font-size: 11px; font-weight: 700; color: #d97706; text-transform: uppercase;">Warning (5–10 Days)</div>
            <div style="font-size: 24px; font-weight: 800; color: #d97706; margin-top: 4px;">${totalWarning}</div>
          </td>
          ${totalUntouched > 0 ? `
          <td style="width: 12px;"></td>
          <td style="padding: 12px 16px; background-color: #fff7ed; border: 1.5px solid #fdba74; border-radius: 6px; width: 25%;">
            <div style="font-size: 11px; font-weight: 700; color: #ea580c; text-transform: uppercase;">Untouched (&gt; 10 Days)</div>
            <div style="font-size: 24px; font-weight: 800; color: #ea580c; margin-top: 4px;">${totalUntouched}</div>
          </td>
          ` : ""}
        </tr>
      </table>
    </div>

    <!-- Content Tables -->
    <div style="padding: 28px;">

      <!-- Executive PDF Report Attachment Notice -->
      <div style="background-color: #fefce8; border: 1.5px solid #ca8a04; border-radius: 6px; padding: 12px 16px; margin-bottom: 24px;">
        <table style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="width: 24px; vertical-align: middle; font-size: 16px;">📎</td>
            <td style="padding-left: 8px; vertical-align: middle;">
              <span style="font-size: 11px; font-weight: 800; color: #854d0e; text-transform: uppercase; letter-spacing: 0.5px;">EXECUTIVE PDF REPORT ATTACHED</span>
              <div style="font-size: 12px; color: #a16207; margin-top: 2px;">
                A comprehensive portfolio PDF report with visual runway charts, capital allocation bars, and account management tables is attached to this digest email.
              </div>
            </td>
          </tr>
        </table>
      </div>

      <!-- Visual Executive Runway Distribution Graph -->
      ${totalAffected > 0 ? `
      <div style="margin-bottom: 24px; background-color: #ffffff; border: 1.5px solid #111827; border-radius: 6px; padding: 16px 20px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
          <span style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: #111827; letter-spacing: 0.5px;">
            📊 Portfolio Visual Alert Distribution
          </span>
          <span style="font-size: 11px; font-weight: 600; color: #6b7280;">
            ${totalAffected} Accounts Requiring Action
          </span>
        </div>
        <div style="height: 12px; background-color: #e5e7eb; border-radius: 6px; overflow: hidden; display: flex; border: 1px solid #111827; margin-bottom: 10px;">
          ${critPct > 0 ? `<div style="background-color: #dc2626; width: ${critPct}%; height: 100%; border-right: 1px solid #111827;"></div>` : ""}
          ${warnPct > 0 ? `<div style="background-color: #d97706; width: ${warnPct}%; height: 100%; border-right: 1px solid #111827;"></div>` : ""}
          ${untouchedPct > 0 ? `<div style="background-color: #ea580c; width: ${untouchedPct}%; height: 100%;"></div>` : ""}
        </div>
        <div style="display: flex; justify-content: space-between; font-size: 11px; font-weight: 700;">
          <span style="color: #dc2626;">■ Critical: ${totalCritical} (${critPct}%)</span>
          <span style="color: #d97706;">■ Warning: ${totalWarning} (${warnPct}%)</span>
          ${totalUntouched > 0 ? `<span style="color: #ea580c;">■ Untouched: ${totalUntouched} (${untouchedPct}%)</span>` : ""}
        </div>
      </div>
      ` : ""}

      <!-- Visual Top At-Risk Runway Ranking Bar Chart (Visual Graph rather than reading numbers) -->
      ${topAtRisk.length > 0 ? `
      <div style="margin-bottom: 28px; background-color: #fafaf9; border: 1.5px solid #111827; border-radius: 6px; padding: 18px 20px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px;">
          <h3 style="margin: 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: #111827; letter-spacing: 0.5px;">
            ⏱️ Most Urgent Runway Countdown (Visual Ranking)
          </h3>
          <span style="font-size: 11px; font-weight: 600; color: #6b7280;">
            Top ${topAtRisk.length} Exhaustion Trajectories
          </span>
        </div>
        <table style="width: 100%; border-collapse: collapse;">
          ${topAtRisk.map((c) => {
            const isCrit = c.severity === "critical";
            const barColor = isCrit ? "#dc2626" : "#d97706";
            const barWidth = Math.min(100, Math.max(12, Math.round((c.daysRemaining / 10) * 100)));
            const platformTagBg = c.platform === "google" ? "#ffc61a" : "#0866FF";
            const platformTagColor = c.platform === "google" ? "#111827" : "#ffffff";

            return `
            <tr style="border-bottom: 1px solid #e5e7eb;">
              <td style="padding: 8px 0; width: 35%; font-size: 12px; font-weight: 700; color: #111827;">
                ${escapeHtml(c.clientName)}
                <span style="display: inline-block; background-color: ${platformTagBg}; color: ${platformTagColor}; font-weight: 700; padding: 1px 5px; border-radius: 3px; font-size: 9px; margin-left: 4px; border: 1px solid #111827;">${c.platform === "google" ? "Google" : "Meta"}</span>
              </td>
              <td style="padding: 8px 12px; width: 45%;">
                <div style="background-color: #e5e7eb; height: 12px; border-radius: 6px; overflow: hidden; border: 1px solid rgba(0,0,0,0.15);">
                  <div style="background-color: ${barColor}; width: ${barWidth}%; height: 100%; border-radius: 6px;"></div>
                </div>
              </td>
              <td style="padding: 8px 0; width: 20%; text-align: right; font-size: 12px; font-weight: 800; color: ${barColor};">
                ${c.daysRemaining} Days
              </td>
            </tr>
            `;
          }).join("")}
        </table>
      </div>
      ` : ""}

      ${totalCritical > 0 ? `
      <!-- Critical Clients Table -->
      <div style="margin-bottom: 32px;">
        <div style="display: flex; align-items: center; margin-bottom: 12px;">
          <span style="background-color: #dc2626; color: #ffffff; font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 4px; text-transform: uppercase; margin-right: 8px;">ACTION REQUIRED</span>
          <h2 style="margin: 0; font-size: 16px; font-weight: 700; color: #111827;">Critical Runway Clients (&lt; 5 Days Remaining)</h2>
        </div>
        <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #111827; border-radius: 6px; overflow: hidden;">
          <thead>
            <tr style="background-color: #111827; color: #ffffff;">
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: left; text-transform: uppercase;">Client Name</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: left; text-transform: uppercase;">Platform</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: center; text-transform: uppercase;">Runway</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: right; text-transform: uppercase;">Available</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: right; text-transform: uppercase;">Daily Budget</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: right; text-transform: uppercase;">Month Spend</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: left; text-transform: uppercase;">Account Manager</th>
            </tr>
          </thead>
          <tbody>
            ${data.criticalClients.map(renderClientRow).join("")}
          </tbody>
        </table>
      </div>
      ` : ""}

      ${totalWarning > 0 ? `
      <!-- Warning Clients Table -->
      <div style="margin-bottom: 32px;">
        <div style="display: flex; align-items: center; margin-bottom: 12px;">
          <span style="background-color: #d97706; color: #ffffff; font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 4px; text-transform: uppercase; margin-right: 8px;">WATCHLIST</span>
          <h2 style="margin: 0; font-size: 16px; font-weight: 700; color: #111827;">Warning Runway Clients (5–10 Days Remaining)</h2>
        </div>
        <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #e5e7eb; border-radius: 6px; overflow: hidden;">
          <thead>
            <tr style="background-color: #f3f4f6;">
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: left; text-transform: uppercase; color: #374151;">Client Name</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: left; text-transform: uppercase; color: #374151;">Platform</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: center; text-transform: uppercase; color: #374151;">Runway</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: right; text-transform: uppercase; color: #374151;">Available</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: right; text-transform: uppercase; color: #374151;">Daily Budget</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: right; text-transform: uppercase; color: #374151;">Month Spend</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: left; text-transform: uppercase; color: #374151;">Account Manager</th>
            </tr>
          </thead>
          <tbody>
            ${data.warningClients.map(renderClientRow).join("")}
          </tbody>
        </table>
      </div>
      ` : ""}

      ${totalUntouched > 0 && data.untouchedClients ? `
      <!-- Untouched Funds Table -->
      <div style="margin-bottom: 24px;">
        <div style="display: flex; align-items: center; margin-bottom: 12px;">
          <span style="background-color: #ea580c; color: #ffffff; font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 4px; text-transform: uppercase; margin-right: 8px;">DORMANT FUNDS</span>
          <h2 style="margin: 0; font-size: 16px; font-weight: 700; color: #111827;">Untouched &amp; Stagnant Funds (&gt; 10 Days Without Spend)</h2>
        </div>
        <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #fdba74; border-radius: 6px; overflow: hidden;">
          <thead>
            <tr style="background-color: #fff7ed; color: #9a3412;">
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: left; text-transform: uppercase;">Client Name</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: left; text-transform: uppercase;">Platform</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: center; text-transform: uppercase;">Idle Duration</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: right; text-transform: uppercase;">Unutilized Balance</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: right; text-transform: uppercase;">Daily Budget</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: right; text-transform: uppercase;">Month Spend</th>
              <th style="padding: 10px 12px; font-size: 11px; font-weight: 700; text-align: left; text-transform: uppercase;">Account Manager</th>
            </tr>
          </thead>
          <tbody>
            ${data.untouchedClients.map(renderUntouchedRow).join("")}
          </tbody>
        </table>
      </div>
      ` : ""}

      ${totalAffected === 0 ? `
      <div style="text-align: center; padding: 40px 20px; background-color: #f0fdf4; border: 1.5px solid #86efac; border-radius: 6px;">
        <div style="font-size: 20px; font-weight: 700; color: #166534;">All client ad budgets are healthy!</div>
        <p style="margin: 8px 0 0 0; font-size: 14px; color: #15803d;">No active accounts currently fall below the 10-day runway alert threshold or have untouched funds over 10 days.</p>
      </div>
      ` : ""}

    </div>

    <!-- Footer -->
    <div style="background-color: #f9fafb; border-top: 1px solid #e5e7eb; padding: 18px 28px; text-align: center; font-size: 12px; color: #9ca3af;">
      Example Agency Agency Funds Tracker &copy; ${new Date().getFullYear()}. Automated Briefing via Zoho ZeptoMail.
    </div>

  </div>
</body>
</html>
  `.trim();
}

export function buildClientMonthlyReportHtml(data: ClientMonthlyReportData): string {
  const topCampaignsRows = (data.topCampaigns || []).slice(0, 10).map((c) => {
    const platformBadgeColor = c.platform === "google" ? "#4285F4" : "#0866FF";
    const platformLabel = c.platform === "google" ? "Google" : "Meta";
    return `
    <tr style="border-bottom: 1px solid #e5e7eb;">
      <td style="padding: 10px 12px; font-size: 13px; color: #111827; font-weight: 600;">
        <span style="display: inline-block; background-color: ${platformBadgeColor}; color: #ffffff; font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 3px; margin-right: 6px; text-transform: uppercase;">
          ${platformLabel}
        </span>
        ${escapeHtml(c.name)}
      </td>
      <td style="padding: 10px 12px; font-size: 13px; color: #111827; font-weight: 700; text-align: right;">${formatINR(c.spent)}</td>
      <td style="padding: 10px 12px; font-size: 13px; color: #4b5563; text-align: right;">${(c.clicks || 0).toLocaleString("en-IN")}</td>
      <td style="padding: 10px 12px; font-size: 13px; color: #4b5563; text-align: right;">${(c.impressions || 0).toLocaleString("en-IN")}</td>
      <td style="padding: 10px 12px; font-size: 13px; color: #4b5563; text-align: right;">${c.ctr || 0}%</td>
      <td style="padding: 10px 12px; font-size: 13px; color: #111827; font-weight: 600; text-align: right;">${(c.conversions || 0).toLocaleString("en-IN")}</td>
    </tr>
    `;
  }).join("");

  const topUpsRows = (data.recentTopUps || []).map((t) => `
    <tr style="border-bottom: 1px solid #e5e7eb;">
      <td style="padding: 8px 12px; font-size: 12px; color: #374151;">${escapeHtml(t.date)}</td>
      <td style="padding: 8px 12px; font-size: 12px; color: #111827; font-weight: 700; text-align: right;">${formatINR(t.amount)}</td>
      <td style="padding: 8px 12px; font-size: 12px; color: #4b5563; text-transform: capitalize;">${escapeHtml(t.platform)}</td>
      <td style="padding: 8px 12px; font-size: 12px; color: #4b5563;">${escapeHtml(t.method || "Bank Transfer")}</td>
    </tr>
  `).join("");

  const daysRemDisplay = data.estimatedDaysRemaining !== null
    ? `${data.estimatedDaysRemaining} Days`
    : data.accountType === "postpaid"
    ? "Postpaid / Invoice"
    : "N/A";

  const runwayBadgeBg = (data.estimatedDaysRemaining ?? 99) < 5
    ? "#fee2e2"
    : (data.estimatedDaysRemaining ?? 99) < 10
    ? "#fef3c7"
    : "#dcfce7";
  const runwayBadgeText = (data.estimatedDaysRemaining ?? 99) < 5
    ? "#991b1b"
    : (data.estimatedDaysRemaining ?? 99) < 10
    ? "#92400e"
    : "#166534";

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Monthly Performance Report - ${escapeHtml(data.clientName)} (${escapeHtml(data.monthName)})</title>
</head>
<body style="margin: 0; padding: 24px; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937;">
  <div style="max-width: 720px; margin: 0 auto; background-color: #ffffff; border-radius: 8px; border: 2px solid #111827; overflow: hidden; box-shadow: 4px 4px 0px 0px #111827;">

    <!-- Top Brand Bar -->
    <table style="width: 100%; background-color: #111827; border-bottom: 3px solid #EAF937; border-collapse: collapse;">
      <tr>
        <td style="padding: 18px 0 18px 24px; vertical-align: middle; width: 56px;">
          <img src="${EXAMPLE_AGENCY_LOGO_DATA_URI}" alt="Example Agency" width="48" height="48" style="border-radius: 6px; border: 1.5px solid #EAF937; background: #000000; object-fit: contain; display: block;" />
        </td>
        <td style="padding: 18px 24px 18px 14px; vertical-align: middle;">
          <span style="background-color: #ffd028; color: #111827; font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 4px; text-transform: uppercase; letter-spacing: 1.5px;">
            Example Agency
          </span>
          <h1 style="color: #ffffff; margin: 4px 0 0 0; font-size: 20px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px;">
            Monthly Client Ad Spend &amp; Budget Report
          </h1>
        </td>
        <td style="padding: 18px 24px; vertical-align: middle; text-align: right; color: #ffd028; font-size: 13px; font-weight: 700; white-space: nowrap;">
          ${escapeHtml(data.monthName)}
        </td>
      </tr>
    </table>

    <!-- Executive Client Summary Banner -->
    <div style="background-color: #111827; color: #ffffff; padding: 20px 24px;">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 12px;">
        <div>
          <span style="background-color: #22c55e; color: #111827; font-size: 11px; font-weight: 800; padding: 2px 8px; border-radius: 4px; text-transform: uppercase;">
            ACTIVE ACCOUNT
          </span>
          <h2 style="margin: 8px 0 4px 0; font-size: 24px; font-weight: 800; color: #ffffff;">
            ${escapeHtml(data.clientName)}
          </h2>
          <div style="font-size: 13px; color: #9ca3af;">
            Review Period: <strong style="color: #ffd028;">${escapeHtml(data.periodStart)} – ${escapeHtml(data.periodEnd)}</strong>
          </div>
        </div>
        <div style="font-size: 12px; color: #9ca3af; text-align: right;">
          ${data.googleAdsCustomerId ? `<div>Google Ads: <strong style="color: #ffffff; font-family: monospace;">${escapeHtml(data.googleAdsCustomerId)}</strong></div>` : ""}
          ${data.metaAdAccountIds && data.metaAdAccountIds.length > 0 ? `<div>Meta Accounts: <strong style="color: #ffffff; font-family: monospace;">${data.metaAdAccountIds.length} connected</strong></div>` : ""}
        </div>
      </div>
    </div>

    <!-- Main Content Area -->
    <div style="padding: 24px;">

      <!-- 4 High-Impact KPI Metrics Cards -->
      <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; margin-bottom: 24px;">
        
        <!-- Total Spend -->
        <div style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 16px;">
          <div style="font-size: 11px; font-weight: 700; color: #6b7280; text-transform: uppercase; letter-spacing: 0.5px;">Total Monthly Spend</div>
          <div style="font-size: 24px; font-weight: 800; color: #111827; margin: 4px 0;">${formatINR(data.totalMonthlySpend)}</div>
          <div style="font-size: 11px; color: #4b5563;">
            Google: <strong>${formatINR(data.googleMonthlySpend)}</strong> • Meta: <strong>${formatINR(data.metaMonthlySpend)}</strong>
          </div>
        </div>

        <!-- Available Balance -->
        <div style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 16px;">
          <div style="font-size: 11px; font-weight: 700; color: #6b7280; text-transform: uppercase; letter-spacing: 0.5px;">Closing Available Balance</div>
          <div style="font-size: 24px; font-weight: 800; color: #166534; margin: 4px 0;">${formatINR(data.totalAvailableFunds)}</div>
          <div style="font-size: 11px; color: #4b5563;">
            Google: <strong>${formatINR(data.googleAvailableFunds)}</strong> • Meta: <strong>${formatINR(data.metaAvailableFunds)}</strong>
          </div>
        </div>

        <!-- Daily Burn -->
        <div style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 16px;">
          <div style="font-size: 11px; font-weight: 700; color: #6b7280; text-transform: uppercase; letter-spacing: 0.5px;">Effective Daily Burn</div>
          <div style="font-size: 24px; font-weight: 800; color: #111827; margin: 4px 0;">${formatINR(data.effectiveDailyBurn)}<span style="font-size: 12px; color: #6b7280; font-weight: 500;">/day</span></div>
          <div style="font-size: 11px; color: #4b5563;">
            Budgeted: <strong>${formatINR(data.totalDailyBudget)}/day</strong>
          </div>
        </div>

        <!-- Estimated Runway -->
        <div style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 16px;">
          <div style="font-size: 11px; font-weight: 700; color: #6b7280; text-transform: uppercase; letter-spacing: 0.5px;">Current Runway</div>
          <div style="display: flex; align-items: baseline; gap: 8px; margin: 4px 0;">
            <span style="font-size: 24px; font-weight: 800; color: #111827;">${daysRemDisplay}</span>
            <span style="background-color: ${runwayBadgeBg}; color: ${runwayBadgeText}; font-size: 10px; font-weight: 800; padding: 2px 6px; border-radius: 3px; text-transform: uppercase;">
              ${(data.estimatedDaysRemaining ?? 99) < 10 ? "Action Recommended" : "Healthy"}
            </span>
          </div>
          <div style="font-size: 11px; color: #4b5563;">
            Based on current daily spend rate
          </div>
        </div>

      </div>

      <!-- Platform Performance Table -->
      <div style="margin-bottom: 24px;">
        <h3 style="font-size: 14px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #111827; margin: 0 0 10px 0;">
          Channel &amp; Platform Summary
        </h3>
        <div style="border: 1.5px solid #111827; border-radius: 6px; overflow: hidden;">
          <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 12px;">
            <thead>
              <tr style="background-color: #111827; color: #ffffff;">
                <th style="padding: 10px 12px; font-weight: 700;">Platform</th>
                <th style="padding: 10px 12px; font-weight: 700; text-align: right;">Month Spend</th>
                <th style="padding: 10px 12px; font-weight: 700; text-align: right;">Available Balance</th>
                <th style="padding: 10px 12px; font-weight: 700; text-align: right;">Daily Budget</th>
              </tr>
            </thead>
            <tbody>
              <tr style="border-bottom: 1px solid #e5e7eb;">
                <td style="padding: 10px 12px; font-weight: 700; color: #4285F4;">Google Ads</td>
                <td style="padding: 10px 12px; text-align: right; font-weight: 700; color: #111827;">${formatINR(data.googleMonthlySpend)}</td>
                <td style="padding: 10px 12px; text-align: right; color: #166534; font-weight: 600;">${formatINR(data.googleAvailableFunds)}</td>
                <td style="padding: 10px 12px; text-align: right; color: #4b5563;">${formatINR(data.googleDailyBudget)}/day</td>
              </tr>
              <tr style="border-bottom: 1px solid #e5e7eb; background-color: #f9fafb;">
                <td style="padding: 10px 12px; font-weight: 700; color: #0866FF;">Meta Ads</td>
                <td style="padding: 10px 12px; text-align: right; font-weight: 700; color: #111827;">${formatINR(data.metaMonthlySpend)}</td>
                <td style="padding: 10px 12px; text-align: right; color: #166534; font-weight: 600;">${formatINR(data.metaAvailableFunds)}</td>
                <td style="padding: 10px 12px; text-align: right; color: #4b5563;">${formatINR(data.metaDailyBudget)}/day</td>
              </tr>
              <tr style="background-color: #fef08a; font-weight: 800; color: #111827;">
                <td style="padding: 10px 12px;">Total Portfolio</td>
                <td style="padding: 10px 12px; text-align: right;">${formatINR(data.totalMonthlySpend)}</td>
                <td style="padding: 10px 12px; text-align: right;">${formatINR(data.totalAvailableFunds)}</td>
                <td style="padding: 10px 12px; text-align: right;">${formatINR(data.totalDailyBudget)}/day</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Top Campaigns Section -->
      ${data.topCampaigns && data.topCampaigns.length > 0 ? `
      <div style="margin-bottom: 24px;">
        <h3 style="font-size: 14px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #111827; margin: 0 0 10px 0;">
          Top Campaigns Breakdown
        </h3>
        <div style="border: 1.5px solid #111827; border-radius: 6px; overflow: hidden;">
          <table style="width: 100%; border-collapse: collapse; text-align: left;">
            <thead>
              <tr style="background-color: #111827; color: #ffffff; font-size: 11px;">
                <th style="padding: 10px 12px; font-weight: 700;">Campaign</th>
                <th style="padding: 10px 12px; font-weight: 700; text-align: right;">Spend</th>
                <th style="padding: 10px 12px; font-weight: 700; text-align: right;">Clicks</th>
                <th style="padding: 10px 12px; font-weight: 700; text-align: right;">Impressions</th>
                <th style="padding: 10px 12px; font-weight: 700; text-align: right;">CTR</th>
                <th style="padding: 10px 12px; font-weight: 700; text-align: right;">Conv.</th>
              </tr>
            </thead>
            <tbody>
              ${topCampaignsRows}
            </tbody>
          </table>
        </div>
      </div>
      ` : ""}

      <!-- Recent Top-Ups Section (if any) -->
      ${data.recentTopUps && data.recentTopUps.length > 0 ? `
      <div style="margin-bottom: 24px;">
        <div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 10px;">
          <h3 style="font-size: 14px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #111827; margin: 0;">
            Top-Ups Credited During Month
          </h3>
          <span style="font-size: 12px; color: #166534; font-weight: 700;">
            Total Refilled: ${formatINR(data.totalTopUps)}
          </span>
        </div>
        <div style="border: 1.5px solid #111827; border-radius: 6px; overflow: hidden;">
          <table style="width: 100%; border-collapse: collapse; text-align: left;">
            <thead>
              <tr style="background-color: #f3f4f6; color: #111827; font-size: 11px; border-bottom: 1.5px solid #111827;">
                <th style="padding: 8px 12px; font-weight: 700;">Date</th>
                <th style="padding: 8px 12px; font-weight: 700; text-align: right;">Amount</th>
                <th style="padding: 8px 12px; font-weight: 700;">Platform</th>
                <th style="padding: 8px 12px; font-weight: 700;">Method</th>
              </tr>
            </thead>
            <tbody>
              ${topUpsRows}
            </tbody>
          </table>
        </div>
      </div>
      ` : ""}

      <!-- Dedicated Agency Contacts & Team -->
      <div style="background-color: #f9fafb; border: 1.5px solid #111827; border-radius: 6px; padding: 16px; margin-bottom: 20px;">
        <div style="font-size: 12px; font-weight: 800; color: #111827; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 8px;">
          Dedicated Example Agency Support &amp; Management
        </div>
        <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; font-size: 12px;">
          <div>
            <span style="color: #6b7280; display: block; font-size: 11px;">Account Manager:</span>
            <strong style="color: #111827;">${escapeHtml(data.accountManager || "Assigned Account Lead")}</strong>
          </div>
          <div>
            <span style="color: #6b7280; display: block; font-size: 11px;">Pod / Strategy Lead:</span>
            <strong style="color: #111827;">${escapeHtml(data.podManager || "Example Agency Pod")}</strong>
          </div>
        </div>
      </div>

    </div>

    <!-- Footer -->
    <div style="background-color: #111827; color: #9ca3af; padding: 18px 24px; text-align: center; font-size: 11px;">
      <p style="margin: 0 0 4px 0; color: #ffffff; font-weight: 600;">
        Example Agency Agency Funds Tracker &bull; Confidential &amp; Proprietary Monthly Report
      </p>
      <p style="margin: 0; color: #9ca3af;">
        Auto-generated on the 30th of the month (strictly 28th in Feb) and delivered via Zoho ZeptoMail.
      </p>
    </div>

  </div>
</body>
</html>
  `.trim();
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
