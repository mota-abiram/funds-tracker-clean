import * as admin from "firebase-admin";
import { sendZeptoMail, ZeptoMailRecipient, ZeptoMailAttachment } from "./zeptoMail";
import {
  buildClientAlertReportHtml,
  buildDailyDigestReportHtml,
  buildUntouchedFundsReportHtml,
  buildClientMonthlyReportHtml,
  ClientReportData,
  DigestReportData,
  UntouchedFundsReportData,
  ClientMonthlyReportData,
} from "./reportTemplates";
import {
  buildClientAlertPdf,
  buildUntouchedFundsPdf,
  buildDailyDigestPdf,
  buildClientMonthlyPdf,
} from "./pdfReportBuilder";
import {
  isSupabaseConfigured,
  getSupabaseActiveClients,
  getSupabaseSnapshotsForDate,
  getSupabaseOldestSnapshot,
  getSupabase,
} from "./supabase";

export interface AgencyNotificationSettings {
  accountsEmails?: string[];
  managementEmails?: string[];
  reportEmails?: string[];
  senderEmail?: string;
  senderName?: string;
  bounceAddress?: string;
  zeptoMailRegion?: "in" | "com" | "eu";
  zeptoMailToken?: string;
  enableRealtimeAlerts?: boolean;
  enableDailyDigest?: boolean;
  criticalThresholdDays?: number;
  warningThresholdDays?: number;
}

export const DEFAULT_AGENCY_SETTINGS: AgencyNotificationSettings = {
  accountsEmails: [],
  managementEmails: [],
  reportEmails: [],
  senderEmail: "user2@example.com",
  senderName: "Example Agency Budget Alerts",
  zeptoMailRegion: "in",
  enableRealtimeAlerts: true,
  enableDailyDigest: true,
  criticalThresholdDays: 5,
  warningThresholdDays: 10,
};

/**
 * Loads notification and report routing settings from Firestore and Supabase.
 */
export async function getAgencyNotificationSettings(): Promise<AgencyNotificationSettings> {
  const db = admin.firestore();
  let firestoreData: Partial<AgencyNotificationSettings> = {};
  try {
    const doc = await db.collection("agencySettings").doc("notifications").get();
    firestoreData = (doc.exists ? doc.data() : {}) as Partial<AgencyNotificationSettings>;
  } catch (err) {
    console.warn("Could not load agency notification settings from Firestore:", err);
  }

  // Also query Supabase public.agency_settings if configured
  let sbData: Partial<AgencyNotificationSettings> = {};
  if (isSupabaseConfigured()) {
    try {
      const sb = getSupabase();
      if (sb) {
        const { data } = await sb.from("agency_settings").select("*").eq("id", "notifications").maybeSingle();
        if (data && data.settings) {
          sbData = typeof data.settings === "object" ? data.settings : {};
        }
      }
    } catch (sbErr) {
      console.warn("Supabase agency_settings check:", sbErr);
    }
  }

  try {
    const envSender = process.env.ZEPTOMAIL_FROM_EMAIL || process.env.SENDER_EMAIL;
    const envSenderName = process.env.ZEPTOMAIL_FROM_NAME || process.env.SENDER_NAME;
    const envBounce = process.env.ZEPTOMAIL_BOUNCE_ADDRESS || process.env.BOUNCE_ADDRESS;
    const envRegion = (process.env.ZEPTOMAIL_REGION as "in" | "com" | "eu") || undefined;
    const envToken = process.env.ZEPTOMAIL_SEND_MAIL_TOKEN;

    // Prioritize Supabase report emails as source of truth
    const finalReportEmails = Array.isArray(sbData.reportEmails) && sbData.reportEmails.length > 0
      ? sbData.reportEmails
      : (Array.isArray(firestoreData.reportEmails) ? firestoreData.reportEmails : []);

    return {
      ...DEFAULT_AGENCY_SETTINGS,
      ...firestoreData,
      ...sbData,
      reportEmails: finalReportEmails,
      senderEmail: envSender || sbData.senderEmail || firestoreData.senderEmail || DEFAULT_AGENCY_SETTINGS.senderEmail,
      senderName: envSenderName || sbData.senderName || firestoreData.senderName || DEFAULT_AGENCY_SETTINGS.senderName,
      bounceAddress: envBounce || sbData.bounceAddress || firestoreData.bounceAddress || DEFAULT_AGENCY_SETTINGS.bounceAddress,
      zeptoMailRegion: envRegion || sbData.zeptoMailRegion || firestoreData.zeptoMailRegion || DEFAULT_AGENCY_SETTINGS.zeptoMailRegion,
      zeptoMailToken: envToken || sbData.zeptoMailToken || firestoreData.zeptoMailToken || DEFAULT_AGENCY_SETTINGS.zeptoMailToken,
    } as AgencyNotificationSettings;
  } catch (err) {
    console.warn("Could not load agency notification settings, using defaults / env:", err);
    return {
      ...DEFAULT_AGENCY_SETTINGS,
      senderEmail: process.env.ZEPTOMAIL_FROM_EMAIL || DEFAULT_AGENCY_SETTINGS.senderEmail,
      senderName: process.env.ZEPTOMAIL_FROM_NAME || DEFAULT_AGENCY_SETTINGS.senderName,
      zeptoMailToken: process.env.ZEPTOMAIL_SEND_MAIL_TOKEN,
    };
  }
}

/**
 * Resolves all distinct recipient emails for Accounts, Management, and configured Report Recipients.
 * Checks Firestore settings, Supabase agency_settings, process.env variables, and client-level emails.
 */
export function resolveTeamRecipients(
  settings: AgencyNotificationSettings,
  clientData?: admin.firestore.DocumentData
): ZeptoMailRecipient[] {
  const recipients: ZeptoMailRecipient[] = [];
  const seen = new Set<string>();

  const add = (emailSource?: string[] | string, teamName?: string) => {
    if (!emailSource) return;
    const list = Array.isArray(emailSource)
      ? emailSource
      : typeof emailSource === "string"
      ? emailSource.split(",").map((s) => s.trim())
      : [];

    for (const raw of list) {
      if (typeof raw !== "string") continue;
      const clean = raw.trim().toLowerCase();
      if (!clean || !clean.includes("@") || seen.has(clean)) continue;
      seen.add(clean);
      recipients.push({ email: clean, name: teamName || "Team Member" });
    }
  };

  // 1. From Configured Settings (Firestore & Supabase)
  add(settings.reportEmails, "Report Recipient");
  add(settings.accountsEmails, "Accounts Team");
  add(settings.managementEmails, "Management Team");

  // 2. From Environment variables (e.g. functions/.env)
  add(process.env.ACCOUNTS_EMAILS, "Accounts Team");
  add(process.env.MANAGEMENT_EMAILS, "Management Team");
  add(process.env.ZEPTOMAIL_RECIPIENT_EMAILS, "Agency Team");

  // 3. Client-specific email addresses if set on the client document
  if (clientData) {
    if (clientData.accountManagerEmail) add(clientData.accountManagerEmail, "Account Manager");
    if (clientData.podManagerEmail) add(clientData.podManagerEmail, "Pod Manager");
    if (clientData.clientEmails) add(clientData.clientEmails, "Client Team");
    if (clientData.alertEmails) add(clientData.alertEmails, "Alert Recipient");
  }

  // 4. Default fallback if no internal recipients configured
  if (recipients.length === 0) {
    add(["user5@example.com", "user3@example.com", "user6@example.com", "user4@example.com", "user7@example.com"], "Internal Team");
  }

  return recipients;
}

/**
 * Dispatches a detailed real-time alert report when a client enters Warning or Critical status.
 */
export async function sendClientAlertEmailReport(
  clientDoc: admin.firestore.DocumentSnapshot,
  snapshotData: admin.firestore.DocumentData,
  secretToken?: string
): Promise<{ sent: boolean; reason?: string }> {
  const clientData = clientDoc.data();
  if (!clientData) return { sent: false, reason: "No client data" };
  if (clientData.status === "deactivated" || clientData.status === "paused" || clientData.isActive === false) {
    return { sent: false, reason: "Client is deactivated or paused" };
  }

  const daysRemaining = snapshotData.daysRemaining;
  if (daysRemaining === null || daysRemaining === undefined) {
    return { sent: false, reason: "daysRemaining is null" };
  }

  const settings = await getAgencyNotificationSettings();
  if (settings.enableRealtimeAlerts === false) {
    return { sent: false, reason: "Realtime email alerts disabled in settings" };
  }

  const critThreshold = settings.criticalThresholdDays ?? 5;
  const warnThreshold = clientData.alertThresholdDays ?? settings.warningThresholdDays ?? 10;

  if (daysRemaining >= warnThreshold) {
    return { sent: false, reason: "Days remaining above warning threshold" };
  }

  const severity: "critical" | "warning" = daysRemaining < critThreshold ? "critical" : "warning";
  const platform: "google" | "meta" = snapshotData.platform;

  // Dedup: send at most 1 email alert per client per platform per day (Asia/Kolkata)
  const todayIST = new Date().toLocaleString("en-US", {
    timeZone: "Asia/Kolkata",
    dateStyle: "short",
  });

  const lastEmailSentAt = clientData.lastEmailAlertSentAt;
  if (lastEmailSentAt && typeof lastEmailSentAt === "object" && lastEmailSentAt[platform]) {
    const lastSent: Date = lastEmailSentAt[platform].toDate
      ? lastEmailSentAt[platform].toDate()
      : new Date(lastEmailSentAt[platform]);
    const lastSentIST = lastSent.toLocaleString("en-US", {
      timeZone: "Asia/Kolkata",
      dateStyle: "short",
    });
    if (lastSentIST === todayIST) {
      return { sent: false, reason: "Already sent email alert today for this platform" };
    }
  }

  const recipients = resolveTeamRecipients(settings, clientData);
  if (recipients.length === 0) {
    console.log(`No Accounts or Management email recipients configured. Skipping email report for ${clientData.name}.`);
    return { sent: false, reason: "No recipients configured" };
  }

  const activeToken = secretToken || process.env.ZEPTOMAIL_SEND_MAIL_TOKEN || settings.zeptoMailToken;
  if (!activeToken) {
    console.warn("No ZeptoMail Send Mail Token available. Email cannot be sent.");
    return { sent: false, reason: "Missing ZeptoMail token" };
  }

  const dateStr = new Date().toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const reportData: ClientReportData = {
    clientName: clientData.name,
    clientSlug: clientData.slug,
    platform,
    severity,
    daysRemaining,
    availableFunds: snapshotData.availableFunds ?? null,
    dailyBudget: snapshotData.dailyBudget ?? 0,
    monthlySpend: snapshotData.monthlySpend ?? 0,
    accountType: snapshotData.accountType ?? "prepaid",
    alertContacts: clientData.alertContacts,
    campaigns: snapshotData.campaigns,
    date: dateStr,
  };

  const htmlBody = buildClientAlertReportHtml(reportData);
  const platformDisplay = platform === "google" ? "Google Ads" : "Meta Ads";
  const urgencyPrefix = severity === "critical" ? "🚨 [CRITICAL ALERT]" : "⚠️ [WARNING]";
  const subject = `${urgencyPrefix} ${clientData.name} (${platformDisplay}) — ${daysRemaining} Days Runway Remaining`;

  // Generate formal vector PDF report attachment with same brand palette
  let attachments: ZeptoMailAttachment[] | undefined;
  try {
    const pdfBuf = buildClientAlertPdf(reportData);
    const clientSlug = clientData.slug || clientData.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const pdfName = `${clientSlug}_${platform}_budget_alert_${new Date().toISOString().slice(0, 10)}.pdf`;
    attachments = [
      {
        content: pdfBuf.toString("base64"),
        mime_type: "application/pdf",
        name: pdfName,
      },
    ];
  } catch (pdfErr) {
    console.warn("Could not generate client alert PDF attachment:", pdfErr);
  }

  const sendResult = await sendZeptoMail({
    token: activeToken,
    region: settings.zeptoMailRegion || "in",
    bounceAddress: settings.bounceAddress,
    fromEmail: settings.senderEmail || "user2@example.com",
    fromName: settings.senderName || "Example Agency Budget Alerts",
    to: recipients,
    subject,
    htmlBody,
    attachments,
  });

  if (sendResult.success) {
    console.log(
      `Email report sent successfully for [${clientData.name}] (${platform}) to ${recipients
        .map((r) => r.email)
        .join(", ")}`
    );

    // Record lastEmailAlertSentAt on the client doc to enforce dedup
    await clientDoc.ref.update({
      [`lastEmailAlertSentAt.${platform}`]: admin.firestore.FieldValue.serverTimestamp(),
    });
    return { sent: true };
  } else {
    console.error(`Failed to send email report for ${clientData.name}:`, sendResult.error);
    return { sent: false, reason: sendResult.error };
  }
}

/**
 * Dispatches an automated email report when client funds are untouched / unused for > 15 days.
 */
export async function sendUntouchedFundsEmailReport(
  clientDoc: admin.firestore.DocumentSnapshot,
  snapshotData: admin.firestore.DocumentData,
  daysUntouched: number,
  secretToken?: string
): Promise<{ sent: boolean; reason?: string }> {
  const clientData = clientDoc.data();
  if (!clientData) return { sent: false, reason: "No client data" };
  if (clientData.status === "deactivated" || clientData.status === "paused" || clientData.isActive === false) {
    return { sent: false, reason: "Client is deactivated or paused" };
  }

  const availableFunds = snapshotData.availableFunds;
  if (!availableFunds || availableFunds <= 0) {
    return { sent: false, reason: "No positive available funds" };
  }

  if (daysUntouched < 15) {
    return { sent: false, reason: "Funds untouched for less than 15 days" };
  }

  const settings = await getAgencyNotificationSettings();
  if (settings.enableRealtimeAlerts === false) {
    return { sent: false, reason: "Realtime alerts disabled in settings" };
  }

  const platform: "google" | "meta" = snapshotData.platform;

  // Dedup: send at most 1 untouched funds email alert per client per platform every 7 days (or per day)
  const todayIST = new Date().toLocaleString("en-US", {
    timeZone: "Asia/Kolkata",
    dateStyle: "short",
  });

  const lastUntouchedAlert = clientData.lastUntouchedEmailAlertSentAt;
  if (lastUntouchedAlert && typeof lastUntouchedAlert === "object" && lastUntouchedAlert[platform]) {
    const lastSent: Date = lastUntouchedAlert[platform].toDate
      ? lastUntouchedAlert[platform].toDate()
      : new Date(lastUntouchedAlert[platform]);
    const lastSentIST = lastSent.toLocaleString("en-US", {
      timeZone: "Asia/Kolkata",
      dateStyle: "short",
    });
    if (lastSentIST === todayIST) {
      return { sent: false, reason: "Already sent untouched funds alert today" };
    }
  }

  const recipients = resolveTeamRecipients(settings, clientData);
  if (recipients.length === 0) {
    console.log(`No Accounts or Management email recipients configured. Skipping untouched funds report for ${clientData.name}.`);
    return { sent: false, reason: "No recipients configured" };
  }

  const activeToken = secretToken || process.env.ZEPTOMAIL_SEND_MAIL_TOKEN || settings.zeptoMailToken;
  if (!activeToken) {
    return { sent: false, reason: "Missing ZeptoMail token" };
  }

  const dateStr = new Date().toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const reportData: UntouchedFundsReportData = {
    clientName: clientData.name,
    clientSlug: clientData.slug,
    platform,
    daysUntouched,
    availableFunds,
    dailyBudget: snapshotData.dailyBudget ?? 0,
    monthlySpend: snapshotData.monthlySpend ?? 0,
    accountType: snapshotData.accountType ?? "prepaid",
    alertContacts: clientData.alertContacts,
    date: dateStr,
  };

  const htmlBody = buildUntouchedFundsReportHtml(reportData);
  const platformDisplay = platform === "google" ? "Google Ads" : "Meta Ads";
  const formattedFunds = "₹" + Math.round(availableFunds).toLocaleString("en-IN");
  const subject = `⏸️ [UNTOUCHED FUNDS ALERT] ${clientData.name} (${platformDisplay}) — ${formattedFunds} Idle for ${daysUntouched} Days`;

  // Generate formal vector PDF report attachment with same brand palette
  let attachments: ZeptoMailAttachment[] | undefined;
  try {
    const pdfBuf = buildUntouchedFundsPdf(reportData);
    const clientSlug = clientData.slug || clientData.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const pdfName = `${clientSlug}_${platform}_untouched_funds_${new Date().toISOString().slice(0, 10)}.pdf`;
    attachments = [
      {
        content: pdfBuf.toString("base64"),
        mime_type: "application/pdf",
        name: pdfName,
      },
    ];
  } catch (pdfErr) {
    console.warn("Could not generate untouched funds PDF attachment:", pdfErr);
  }

  const sendResult = await sendZeptoMail({
    token: activeToken,
    region: settings.zeptoMailRegion || "in",
    bounceAddress: settings.bounceAddress,
    fromEmail: settings.senderEmail || "user2@example.com",
    fromName: settings.senderName || "Example Agency Budget Alerts",
    to: recipients,
    subject,
    htmlBody,
    attachments,
  });

  if (sendResult.success) {
    console.log(
      `Untouched funds email report sent for [${clientData.name}] (${platform}) to ${recipients
        .map((r) => r.email)
        .join(", ")}`
    );

    await clientDoc.ref.update({
      [`lastUntouchedEmailAlertSentAt.${platform}`]: admin.firestore.FieldValue.serverTimestamp(),
    });
    return { sent: true };
  } else {
    console.error(`Failed to send untouched funds report for ${clientData.name}:`, sendResult.error);
    return { sent: false, reason: sendResult.error };
  }
}

/**
 * Builds and sends the daily morning digest to Accounts and Management teams.
 */
export async function sendDailyDigestEmailReport(
  secretToken?: string,
  forceSend?: boolean
): Promise<{ success: boolean; sent: boolean; totalAffected?: number; error?: string }> {
  const db = admin.firestore();
  const settings = await getAgencyNotificationSettings();

  if (settings.enableDailyDigest === false) {
    return { success: true, sent: false, totalAffected: 0, error: "Daily digest disabled in settings" };
  }

  const recipients = resolveTeamRecipients(settings);
  if (recipients.length === 0) {
    console.log("No Accounts or Management email recipients configured for daily digest.");
    return { success: true, sent: false, totalAffected: 0, error: "No recipients configured" };
  }

  const activeToken = secretToken || process.env.ZEPTOMAIL_SEND_MAIL_TOKEN || settings.zeptoMailToken;
  if (!activeToken) {
    console.warn("No ZeptoMail Send Mail Token found for daily digest.");
    return { success: false, sent: false, error: "Missing ZeptoMail token" };
  }

  const todayIST = new Date().toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).split("/").reverse().join("-"); // "YYYY-MM-DD"

  const displayDate = new Date().toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const critThreshold = settings.criticalThresholdDays ?? 5;
  const criticalClients: ClientReportData[] = [];
  const warningClients: ClientReportData[] = [];
  const untouchedClients: UntouchedFundsReportData[] = [];

  if (isSupabaseConfigured()) {
    console.log("Compiling Daily Morning Digest from Supabase PostgreSQL...");
    const sbClients = await getSupabaseActiveClients();
    const sbSnapshots = await getSupabaseSnapshotsForDate(todayIST);

    for (const client of sbClients) {
      if (client.status === "deactivated" || client.status === "paused" || client.is_active === false) {
        continue;
      }
      const clientId = client.id;
      const clientWarnThreshold = client.alert_threshold_days ?? settings.warningThresholdDays ?? 10;

      for (const platform of ["google", "meta"] as const) {
        const latestSnap = sbSnapshots
          .filter((s) => s.client_id === clientId && s.platform === platform)
          .sort((a, b) => new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime())[0];

        if (!latestSnap) continue;

        const availableFunds = latestSnap.available_funds;
        const daysRemaining = latestSnap.days_remaining;

        // ── Untouched Funds Check (> 15 Days) ──
        if (availableFunds && availableFunds > 0 && (!latestSnap.daily_budget || latestSnap.daily_budget === 0)) {
          const fifteenDaysAgoStr = new Date(Date.now() - 15 * 86400000)
            .toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" })
            .split("/")
            .reverse()
            .join("-");

          const oldSnap = await getSupabaseOldestSnapshot(clientId, platform, fifteenDaysAgoStr);
          let isUntouched = false;
          let daysUntouched = 15;

          if (oldSnap && oldSnap.available_funds && oldSnap.available_funds > 0) {
            const oldDateMs = new Date(oldSnap.date).getTime();
            daysUntouched = Math.max(15, Math.floor((Date.now() - oldDateMs) / 86400000));
            isUntouched = true;
          } else if (client.created_at) {
            const createdMs = new Date(client.created_at).getTime();
            const ageDays = Math.floor((Date.now() - createdMs) / 86400000);
            if (ageDays >= 15) {
              daysUntouched = ageDays;
              isUntouched = true;
            }
          }

          if (isUntouched) {
            untouchedClients.push({
              clientName: client.name,
              clientSlug: client.slug,
              platform,
              daysUntouched,
              availableFunds,
              dailyBudget: 0,
              monthlySpend: latestSnap.monthly_spend ?? 0,
              accountType: latestSnap.account_type ?? "prepaid",
              alertContacts: client.alert_contacts,
              date: displayDate,
            });
          }
        }

        if (daysRemaining === null || daysRemaining === undefined) continue;

        if (daysRemaining < clientWarnThreshold) {
          const severity: "critical" | "warning" = daysRemaining < critThreshold ? "critical" : "warning";
          const item: ClientReportData = {
            clientName: client.name,
            clientSlug: client.slug,
            platform,
            severity,
            daysRemaining,
            availableFunds: latestSnap.available_funds ?? null,
            dailyBudget: latestSnap.daily_budget ?? 0,
            monthlySpend: latestSnap.monthly_spend ?? 0,
            accountType: latestSnap.account_type ?? "prepaid",
            alertContacts: client.alert_contacts,
            campaigns: latestSnap.campaigns || [],
            date: displayDate,
          };

          if (severity === "critical") {
            criticalClients.push(item);
          } else {
            warningClients.push(item);
          }
        }
      }
    }
  } else {
    // ── Fallback to Firestore ────────────────────────────────────────────────
    const activeClientsSnap = await db.collection("clients").where("isActive", "==", true).get();

    for (const clientDoc of activeClientsSnap.docs) {
      const client = clientDoc.data();
      if (client.status === "deactivated" || client.status === "paused" || client.isActive === false) {
        continue;
      }
      const clientId = clientDoc.id;
      const clientWarnThreshold = client.alertThresholdDays ?? settings.warningThresholdDays ?? 10;

      for (const platform of ["google", "meta"] as const) {
        // Find today's snapshot
        const snapQuery = await db
          .collection("spendSnapshots")
          .where("clientId", "==", clientId)
          .where("platform", "==", platform)
          .where("date", "==", todayIST)
          .get();

        if (snapQuery.empty) continue;

        // Pick latest snapshot
        const latestDoc = snapQuery.docs.sort((a, b) => {
          const ta = a.data().updatedAt?.toDate?.()?.getTime() ?? 0;
          const tb = b.data().updatedAt?.toDate?.()?.getTime() ?? 0;
          return tb - ta;
        })[0];

        const snapData = latestDoc.data();
        const availableFunds = snapData.availableFunds;
        const daysRemaining = snapData.daysRemaining;

        // ── Untouched Funds Check (> 10 Days) ──
        if (availableFunds && availableFunds > 0 && (!snapData.dailyBudget || snapData.dailyBudget === 0)) {
          const tenDaysAgoStr = new Date(Date.now() - 10 * 86400000)
            .toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" })
            .split("/")
            .reverse()
            .join("-");

          const oldSnaps = await db.collection("spendSnapshots")
            .where("clientId", "==", clientId)
            .where("platform", "==", platform)
            .where("date", "<=", tenDaysAgoStr)
            .orderBy("date", "desc")
            .limit(1)
            .get();

          let isUntouched = false;
          let daysUntouched = 10;

          if (!oldSnaps.empty) {
            const oldData = oldSnaps.docs[0].data();
            if (oldData.availableFunds && oldData.availableFunds > 0) {
              const oldDateMs = new Date(oldData.date).getTime();
              daysUntouched = Math.max(10, Math.floor((Date.now() - oldDateMs) / 86400000));
              isUntouched = true;
            }
          } else if (client.createdAt) {
            const createdMs = client.createdAt.toMillis ? client.createdAt.toMillis() : new Date(client.createdAt).getTime();
            const ageDays = Math.floor((Date.now() - createdMs) / 86400000);
            if (ageDays >= 10) {
              daysUntouched = ageDays;
              isUntouched = true;
            }
          }

          if (isUntouched) {
            untouchedClients.push({
              clientName: client.name,
              clientSlug: client.slug,
              platform,
              daysUntouched,
              availableFunds,
              dailyBudget: 0,
              monthlySpend: snapData.monthlySpend ?? 0,
              accountType: snapData.accountType ?? "prepaid",
              alertContacts: client.alertContacts,
              date: displayDate,
            });
          }
        }

        if (daysRemaining === null || daysRemaining === undefined) continue;

        if (daysRemaining < clientWarnThreshold) {
          const severity: "critical" | "warning" = daysRemaining < critThreshold ? "critical" : "warning";
          const item: ClientReportData = {
            clientName: client.name,
            clientSlug: client.slug,
            platform,
            severity,
            daysRemaining,
            availableFunds: snapData.availableFunds ?? null,
            dailyBudget: snapData.dailyBudget ?? 0,
            monthlySpend: snapData.monthlySpend ?? 0,
            accountType: snapData.accountType ?? "prepaid",
            alertContacts: client.alertContacts,
            campaigns: snapData.campaigns,
            date: displayDate,
          };

          if (severity === "critical") {
            criticalClients.push(item);
          } else {
            warningClients.push(item);
          }
        }
      }
    }
  }

  const totalAffected = criticalClients.length + warningClients.length + untouchedClients.length;

  // Only dispatch if there are clients in critical, warning, or untouched state, unless forceSend is enabled
  if (totalAffected === 0 && !forceSend) {
    console.log("Daily digest: All clients healthy, no critical, warning, or untouched accounts found. Skipping email.");
    return { success: true, sent: false, totalAffected: 0 };
  }

  const digestData: DigestReportData = {
    dateStr: displayDate,
    criticalClients,
    warningClients,
    untouchedClients,
  };

  const htmlBody = buildDailyDigestReportHtml(digestData);
  const subject = totalAffected > 0
    ? `📊 Example Agency Daily Digest — ${totalAffected} Client(s) Critical/Warning/Untouched (${displayDate})`
    : `✅ Example Agency Daily Digest (Test Dispatch) — All Client Accounts Healthy (${displayDate})`;

  // Generate formal vector PDF report attachment with same brand palette
  let attachments: ZeptoMailAttachment[] | undefined;
  try {
    const pdfBuf = buildDailyDigestPdf(digestData);
    const pdfName = `Example_Agency_Daily_Digest_${new Date().toISOString().slice(0, 10)}.pdf`;
    attachments = [
      {
        content: pdfBuf.toString("base64"),
        mime_type: "application/pdf",
        name: pdfName,
      },
    ];
  } catch (pdfErr) {
    console.warn("Could not generate daily digest PDF attachment:", pdfErr);
  }

  const sendResult = await sendZeptoMail({
    token: activeToken,
    region: settings.zeptoMailRegion || "in",
    bounceAddress: settings.bounceAddress,
    fromEmail: settings.senderEmail || "user2@example.com",
    fromName: settings.senderName || "Example Agency Budget Alerts",
    to: recipients,
    subject,
    htmlBody,
    attachments,
  });

  if (sendResult.success) {
    console.log(`Daily digest email sent successfully to ${recipients.map((r) => r.email).join(", ")}`);
    return { success: true, sent: true, totalAffected };
  } else {
    console.error("Failed to send daily digest email:", sendResult.error);
    return { success: false, sent: false, totalAffected, error: sendResult.error };
  }
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * Monthly Client Performance & Budget Reports
 * Auto-generated and delivered on the 30th of each month (strictly 28th in Feb) via Zoho ZeptoMail.
 * Sent to client emails and internal team (Accounts & Management).
 * Active clients receive reports as usual; paused/deactivated clients are skipped.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export async function compileClientMonthlyReportData(
  client: any,
  targetDate: Date = new Date()
): Promise<ClientMonthlyReportData | null> {
  const status = client.status || (client.isActive ? "active" : "deactivated");
  if (status !== "active") {
    console.log(`[Monthly Report] Skipping client ${client.name} — status is "${status}".`);
    return null;
  }

  const clientId = client.id;
  const clientName = client.name;
  const clientSlug = client.slug || clientName.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  // Determine Month Period in Asia/Kolkata timezone
  const monthName = targetDate.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    month: "long",
    year: "numeric",
  });

  const year = targetDate.getFullYear();
  const month = targetDate.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  const periodStart = firstDay.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const periodEnd = lastDay.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const generatedDate = new Date().toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  let googleSnap: any = null;
  let metaSnap: any = null;
  const recentTopUps: any[] = [];

  // Query snapshots and payments from Supabase if configured
  if (isSupabaseConfigured()) {
    try {
      const supabase = getSupabase();
      if (supabase) {
        // Query latest google snapshot
        const { data: gData } = await supabase
          .from("spend_snapshots")
          .select("*")
          .eq("client_id", clientId)
          .eq("platform", "google")
          .order("date", { ascending: false })
          .limit(1);
        if (gData && gData.length > 0) googleSnap = gData[0];

        // Query latest meta snapshot
        const { data: mData } = await supabase
          .from("spend_snapshots")
          .select("*")
          .eq("client_id", clientId)
          .eq("platform", "meta")
          .order("date", { ascending: false })
          .limit(1);
        if (mData && mData.length > 0) metaSnap = mData[0];

        // Query recent payments for this month
        const { data: pData } = await supabase
          .from("payments")
          .select("*")
          .eq("client_id", clientId)
          .order("date", { ascending: false })
          .limit(5);
        if (pData) {
          pData.forEach((p) => {
            recentTopUps.push({
              date: p.date,
              amount: Number(p.amount || 0),
              platform: p.platform || "Ad Spend",
              method: p.method || "Bank Transfer",
            });
          });
        }
      }
    } catch (err) {
      console.warn("Supabase monthly snapshot fetch error:", err);
    }
  }

  // Fallback to Firestore if needed
  if (!googleSnap || !metaSnap) {
    try {
      const db = admin.firestore();
      if (!googleSnap) {
        const gSnap = await db
          .collection("spendSnapshots")
          .where("clientId", "==", clientId)
          .where("platform", "==", "google")
          .orderBy("date", "desc")
          .limit(1)
          .get();
        if (!gSnap.empty) googleSnap = gSnap.docs[0].data();
      }
      if (!metaSnap) {
        const mSnap = await db
          .collection("spendSnapshots")
          .where("clientId", "==", clientId)
          .where("platform", "==", "meta")
          .orderBy("date", "desc")
          .limit(1)
          .get();
        if (!mSnap.empty) metaSnap = mSnap.docs[0].data();
      }
      if (recentTopUps.length === 0) {
        const pSnap = await db
          .collection("payments")
          .where("clientId", "==", clientId)
          .orderBy("date", "desc")
          .limit(5)
          .get();
        pSnap.forEach((doc) => {
          const d = doc.data();
          recentTopUps.push({
            date: d.date,
            amount: Number(d.amount || 0),
            platform: d.platform || "Ad Spend",
            method: d.method || "Bank Transfer",
          });
        });
      }
    } catch (err) {
      console.warn("Firestore monthly snapshot fetch error:", err);
    }
  }

  const googleMonthlySpend = Number(googleSnap?.monthly_spend ?? googleSnap?.monthlySpend ?? 0);
  const metaMonthlySpend = Number(metaSnap?.monthly_spend ?? metaSnap?.monthlySpend ?? 0);
  const totalMonthlySpend = googleMonthlySpend + metaMonthlySpend;

  const googleAvailableFunds = Number(googleSnap?.available_funds ?? googleSnap?.availableFunds ?? client.googleAvailableFunds ?? 0);
  const metaAvailableFunds = Number(metaSnap?.available_funds ?? metaSnap?.availableFunds ?? client.metaAvailableFunds ?? 0);
  const totalAvailableFunds = googleAvailableFunds + metaAvailableFunds;

  const googleDailyBudget = Number(googleSnap?.daily_budget ?? googleSnap?.dailyBudget ?? 0);
  const metaDailyBudget = Number(metaSnap?.daily_budget ?? metaSnap?.dailyBudget ?? 0);
  const totalDailyBudget = googleDailyBudget + metaDailyBudget;

  const googleBurn = Number(googleSnap?.effective_daily_burn ?? googleSnap?.effectiveDailyBurn ?? googleDailyBudget);
  const metaBurn = Number(metaSnap?.effective_daily_burn ?? metaSnap?.effectiveDailyBurn ?? metaDailyBudget);
  const effectiveDailyBurn = Math.round(googleBurn + metaBurn);

  const googleDays = googleSnap?.days_remaining ?? googleSnap?.daysRemaining ?? null;
  const metaDays = metaSnap?.days_remaining ?? metaSnap?.daysRemaining ?? null;

  let estimatedDaysRemaining: number | null = null;
  if (googleDays !== null && metaDays !== null) {
    estimatedDaysRemaining = Math.min(googleDays, metaDays);
  } else if (googleDays !== null) {
    estimatedDaysRemaining = googleDays;
  } else if (metaDays !== null) {
    estimatedDaysRemaining = metaDays;
  }

  // Combine and sort top campaigns
  const campaignsList: any[] = [];
  if (googleSnap?.campaigns && Array.isArray(googleSnap.campaigns)) {
    googleSnap.campaigns.forEach((c: any) => {
      campaignsList.push({ ...c, platform: "google", spent: Number(c.spent || c.spend || 0) });
    });
  }
  if (metaSnap?.campaigns && Array.isArray(metaSnap.campaigns)) {
    metaSnap.campaigns.forEach((c: any) => {
      campaignsList.push({ ...c, platform: "meta", spent: Number(c.spent || c.spend || 0) });
    });
  }

  campaignsList.sort((a, b) => b.spent - a.spent);

  const totalTopUps = recentTopUps.reduce((sum, t) => sum + (t.amount || 0), 0);

  const contacts = client.alertContacts || client.alert_contacts || {};
  const accountManager = contacts.accountManager || client.accountManagerEmail || client.account_manager_email;
  const podManager = contacts.podManager || client.podManagerEmail || client.pod_manager_email;

  const clientEmails = Array.isArray(client.clientEmails || client.client_emails)
    ? client.clientEmails || client.client_emails
    : typeof (client.clientEmails || client.client_emails) === "string"
    ? (client.clientEmails || client.client_emails).split(",").map((s: string) => s.trim())
    : [];

  return {
    clientName,
    clientSlug,
    monthName,
    periodStart,
    periodEnd,
    googleAdsCustomerId: client.googleAdsCustomerId || client.google_ads_customer_id,
    metaAdAccountIds: client.metaAdAccountIds || client.meta_ad_account_ids || [],
    totalMonthlySpend,
    googleMonthlySpend,
    metaMonthlySpend,
    googleAvailableFunds,
    metaAvailableFunds,
    totalAvailableFunds,
    googleDailyBudget,
    metaDailyBudget,
    totalDailyBudget,
    effectiveDailyBurn,
    estimatedDaysRemaining,
    status: "active",
    accountType: (client.googleBillingType === "postpaid" && client.metaBillingType === "postpaid") ? "postpaid" : "prepaid",
    campaignCount: campaignsList.length,
    topCampaigns: campaignsList.slice(0, 10),
    recentTopUps,
    totalTopUps,
    accountManager,
    podManager,
    clientEmails,
    generatedDate,
  };
}

/**
 * Builds and sends the Monthly Performance & Budget Report for a single client.
 * Delivered to client emails and internal team (Accounts & Management).
 */
export async function sendSingleClientMonthlyReport(
  client: any,
  secretToken?: string,
  forceSend: boolean = false
): Promise<{ sent: boolean; reason?: string; clientName: string; recipients?: string[] }> {
  const clientName = client.name || "Client";
  const status = client.status || (client.isActive ? "active" : "deactivated");

  if (!forceSend && status !== "active") {
    return { sent: false, reason: `Client is ${status}`, clientName };
  }

  const reportData = await compileClientMonthlyReportData(client);
  if (!reportData) {
    return { sent: false, reason: "Could not compile monthly report data", clientName };
  }

  const settings = await getAgencyNotificationSettings();
  const activeToken = secretToken || process.env.ZEPTOMAIL_SEND_MAIL_TOKEN || settings.zeptoMailToken;

  if (!activeToken) {
    console.warn("No ZeptoMail Send Mail Token available for monthly report.");
    return { sent: false, reason: "Missing ZeptoMail token", clientName };
  }

  // 1. Resolve internal team recipients (Accounts & Management 3 emails)
  const recipients = resolveTeamRecipients(settings, client);

  // 2. Resolve client-specific email addresses
  const rawClientEmails = client.clientEmails || client.client_emails || [];
  const clientEmailList: string[] = Array.isArray(rawClientEmails)
    ? rawClientEmails
    : typeof rawClientEmails === "string"
    ? rawClientEmails.split(",").map((s) => s.trim())
    : [];

  const seen = new Set(recipients.map((r) => r.email.toLowerCase()));
  for (const raw of clientEmailList) {
    const clean = raw.trim().toLowerCase();
    if (clean && clean.includes("@") && !seen.has(clean)) {
      seen.add(clean);
      recipients.push({ email: clean, name: `${clientName} Team` });
    }
  }

  if (recipients.length === 0) {
    console.log(`No recipients configured for monthly report of ${clientName}.`);
    return { sent: false, reason: "No email recipients configured", clientName };
  }

  const htmlBody = buildClientMonthlyReportHtml(reportData);
  const monthSlug = reportData.monthName.toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const subject = `📈 Example Agency Monthly Ad Spend & Budget Report — ${reportData.clientName} (${reportData.monthName})`;

  // Generate attached formal vector PDF document
  let attachments: ZeptoMailAttachment[] | undefined;
  try {
    const pdfBuf = buildClientMonthlyPdf(reportData);
    const pdfName = `ExampleAgency_${reportData.clientSlug}_Monthly_Report_${monthSlug}.pdf`;
    attachments = [
      {
        content: pdfBuf.toString("base64"),
        mime_type: "application/pdf",
        name: pdfName,
      },
    ];
  } catch (pdfErr) {
    console.warn(`Could not generate monthly PDF attachment for ${clientName}:`, pdfErr);
  }

  const sendResult = await sendZeptoMail({
    token: activeToken,
    region: settings.zeptoMailRegion || "in",
    bounceAddress: settings.bounceAddress,
    fromEmail: settings.senderEmail || "user2@example.com",
    fromName: settings.senderName || "Example Agency Budget Alerts",
    to: recipients,
    subject,
    htmlBody,
    attachments,
  });

  if (sendResult.success) {
    const recipientList = recipients.map((r) => r.email);
    console.log(`Monthly report sent successfully for [${clientName}] to: ${recipientList.join(", ")}`);

    // Record last monthly report sent timestamp
    try {
      const db = admin.firestore();
      if (client.id) {
        await db.collection("clients").doc(client.id).update({
          lastMonthlyReportSentAt: admin.firestore.FieldValue.serverTimestamp(),
          lastMonthlyReportPeriod: reportData.monthName,
        });
      }
    } catch {
      // ignore
    }

    return { sent: true, clientName, recipients: recipientList };
  } else {
    console.error(`Failed to send monthly report for ${clientName}:`, sendResult.error);
    return { sent: false, reason: sendResult.error, clientName };
  }
}

/**
 * Iterates through all active clients and sends their monthly performance & budget reports.
 * Skipped for paused and deactivated clients.
 */
export async function sendAllActiveClientsMonthlyReports(
  secretToken?: string
): Promise<{
  success: boolean;
  totalActive: number;
  totalSent: number;
  totalSkipped: number;
  results: any[];
}> {
  console.log("Starting dispatch of Monthly Client Reports for all active clients...");
  let clients: any[] = [];

  if (isSupabaseConfigured()) {
    try {
      clients = await getSupabaseActiveClients();
    } catch (err) {
      console.warn("Could not query active clients from Supabase for monthly report:", err);
    }
  }

  if (!clients || clients.length === 0) {
    try {
      const db = admin.firestore();
      const snap = await db.collection("clients").get();
      clients = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch (err) {
      console.error("Firestore clients fetch error for monthly report:", err);
    }
  }

  let totalActive = 0;
  let totalSent = 0;
  let totalSkipped = 0;
  const results: any[] = [];

  for (const client of clients) {
    const status = client.status || (client.isActive !== false && client.is_active !== false ? "active" : "deactivated");
    if (status !== "active") {
      totalSkipped++;
      results.push({ clientName: client.name, sent: false, reason: `Client is ${status}` });
      continue;
    }

    totalActive++;
    try {
      const res = await sendSingleClientMonthlyReport(client, secretToken);
      results.push(res);
      if (res.sent) totalSent++;
    } catch (err: any) {
      console.error(`Error sending monthly report for ${client.name}:`, err);
      results.push({ clientName: client.name, sent: false, reason: err.message });
    }
  }

  console.log(`Monthly reports dispatch complete: ${totalSent}/${totalActive} active sent (${totalSkipped} skipped).`);

  return {
    success: true,
    totalActive,
    totalSent,
    totalSkipped,
    results,
  };
}

