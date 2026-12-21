import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import * as admin from "firebase-admin";
import { defineSecret } from "firebase-functions/params";
import axios from "axios";
import {
  sendClientAlertEmailReport,
  sendDailyDigestEmailReport,
  sendUntouchedFundsEmailReport,
  sendAllActiveClientsMonthlyReports,
} from "./reportService";
import { sendLowBalanceWhatsAppAlert as sendCloudWhatsAppAlert } from "./whatsappCloud";

const interaktApiKey = defineSecret("INTERAKT_API_KEY");
const zeptoMailApiKey = defineSecret("ZEPTOMAIL_SEND_MAIL_TOKEN");
const whatsappAccessToken = defineSecret("WHATSAPP_ACCESS_TOKEN");
const whatsappPhoneNumberId = defineSecret("WHATSAPP_PHONE_NUMBER_ID");

const INTERAKT_TEMPLATE = "low_balance_alert";
const INTERAKT_URL = "https://api.interakt.ai/v1/public/message/";

// Alert recipients are configured per client as four named roles, any of
// which may be left blank.
const ALERT_ROLE_KEYS = [
  "podManager",
  "accountManager",
  "performanceMarketer",
  "performanceTeamLead",
] as const;

/**
 * Resolves the WhatsApp recipients for a client.
 *
 * Falls back to the legacy flat `alertPhoneNumbers` array for clients that
 * predate the role fields, so existing alerting keeps working un-migrated.
 * Numbers are deduped on their last 10 digits because one person often holds
 * two roles (and may be stored once with a +91 prefix and once without) —
 * without this they would receive the same alert twice.
 */
function resolveAlertRecipients(client: admin.firestore.DocumentData): string[] {
  const contacts = client.alertContacts;
  const fromRoles: string[] = [];

  if (contacts && typeof contacts === "object") {
    for (const key of ALERT_ROLE_KEYS) {
      const value = contacts[key];
      if (typeof value === "string" && value.trim()) fromRoles.push(value.trim());
    }
  }

  const legacy: string[] = Array.isArray(client.alertPhoneNumbers)
    ? client.alertPhoneNumbers.filter((p: unknown): p is string => typeof p === "string" && !!p.trim())
    : [];

  const source = fromRoles.length > 0 ? fromRoles : legacy;

  const seen = new Set<string>();
  const recipients: string[] = [];
  for (const raw of source) {
    const digits = raw.replace(/\D/g, "").slice(-10);
    if (digits.length !== 10 || seen.has(digits)) continue;
    seen.add(digits);
    recipients.push(raw.trim());
  }
  return recipients;
}

async function sendWhatsappAlert(
  apiKey: string,
  rawPhone: string,
  clientName: string,
  platform: string,
  availableFunds: number,
  dailyBudget: number,
  daysRemaining: number,
  updatedAt: Date,
  cloudPhoneNumberId?: string
): Promise<void> {
  // If WhatsApp Cloud API credentials are provided, use Meta Cloud API directly
  if (cloudPhoneNumberId && apiKey) {
    await sendCloudWhatsAppAlert(
      apiKey, // WhatsApp Cloud Access Token
      cloudPhoneNumberId,
      rawPhone,
      clientName,
      platform,
      availableFunds,
      dailyBudget,
      daysRemaining,
      updatedAt,
      process.env.WHATSAPP_TEMPLATE_NAME || "low_balance_alert"
    );
    return;
  }

  // Fallback to Interakt
  const countryCode = "+91";
  const localNumber = rawPhone.replace(/^\+91/, "");
  const platformDisplay = platform === "google" ? "Google Ads" : "Meta Ads";

  const dateStr = updatedAt.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const formattedFunds  = `₹${availableFunds.toLocaleString("en-IN")}`;
  const formattedBudget = `₹${dailyBudget.toLocaleString("en-IN")}`;

  await axios.post(
    INTERAKT_URL,
    {
      countryCode,
      phoneNumber: localNumber,
      callbackData: "low_balance_alert",
      type: "Template",
      template: {
        name: INTERAKT_TEMPLATE,
        languageCode: "en",
        bodyValues: [
          clientName,        // {{1}} Client name
          platformDisplay,   // {{2}} Platform
          formattedFunds,    // {{3}} Available balance
          formattedBudget,   // {{4}} Daily spend
          String(daysRemaining), // {{5}} Days remaining
          dateStr,           // {{6}} Last updated date
        ],
      },
    },
    {
      headers: {
        Authorization: `Basic ${apiKey}`,
        "Content-Type": "application/json",
      },
    }
  );
}

export const alertChecker = onDocumentCreated(
  {
    document: "spendSnapshots/{snapshotId}",
    secrets: [interaktApiKey, zeptoMailApiKey, whatsappAccessToken, whatsappPhoneNumberId],
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const data = snapshot.data();
    const clientId      = data.clientId;
    const platform      = data.platform;
    const daysRemaining = data.daysRemaining;
    const rawAvailableFunds = data.availableFunds;

    // Return only if there is no daysRemaining AND no positive funds to check
    if ((daysRemaining === null || daysRemaining === undefined) && (!rawAvailableFunds || rawAvailableFunds <= 0)) {
      return;
    }

    const db = admin.firestore();

    try {
      const clientDoc = await db.collection("clients").doc(clientId).get();
      if (!clientDoc.exists) {
        console.warn(`Client ${clientId} not found for snapshot ${event.params.snapshotId}`);
        return;
      }

      const client = clientDoc.data()!;
      if (client.status === "deactivated" || client.status === "paused" || client.isActive === false) {
        console.log(`Skipping alerts for ${client.name}: Client status is ${client.status || "inactive"}`);
        return;
      }

      let zeptoToken: string | undefined;
      try {
        zeptoToken = zeptoMailApiKey.value();
      } catch {
        zeptoToken = undefined;
      }

      // ── Untouched / Idle Funds Check (> 10 Days Zero Spend) ─────────────────
      if (rawAvailableFunds && rawAvailableFunds > 0 && (!data.dailyBudget || data.dailyBudget === 0)) {
        const tenDaysAgoStr = new Date(Date.now() - 10 * 86400000)
          .toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" })
          .split("/").reverse().join("-");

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
          try {
            await sendUntouchedFundsEmailReport(clientDoc, data, daysUntouched, zeptoToken);
          } catch (err) {
            console.error(`Failed to send untouched funds report for ${client.name}:`, err);
          }
        }
      }

      // ── Automated Detailed Email Report to Accounts & Management via ZeptoMail ─
      if (daysRemaining !== null && daysRemaining !== undefined) {
        try {
          await sendClientAlertEmailReport(clientDoc, data, zeptoToken);
        } catch (emailErr) {
          console.error(`Failed to send email report for ${client.name}:`, emailErr);
        }
      }

      // ── Existing: log internal alert to Firestore alerts collection ─────────
      if (daysRemaining < 10) {
        const startOfDay = admin.firestore.Timestamp.fromDate(
          new Date(new Date().setHours(0, 0, 0, 0))
        );
        const endOfDay = admin.firestore.Timestamp.fromDate(
          new Date(new Date().setHours(23, 59, 59, 999))
        );

        const existingAlerts = await db
          .collection("alerts")
          .where("clientId", "==", clientId)
          .where("platform", "==", platform)
          .where("sentAt", ">=", startOfDay)
          .where("sentAt", "<=", endOfDay)
          .limit(1)
          .get();

        if (existingAlerts.empty) {
          const severity = daysRemaining < 5 ? "critical" : "warning";
          await db.collection("alerts").add({
            clientId,
            platform,
            daysRemaining,
            severity,
            sentAt: admin.firestore.FieldValue.serverTimestamp(),
            channel: "system",
          });
          console.log(
            `Alert logged: [${client.name}] (${platform}) — ${daysRemaining} days remaining (${severity})`
          );
        } else {
          console.log(`Alert for [${client.name}] (${platform}) already logged today. Skipping.`);
        }
      }

      // ── WhatsApp alerts via Interakt ─────────────────────────────────────────
      const alertPhoneNumbers = resolveAlertRecipients(client);
      const lowBalanceThreshold: number = client.lowBalanceThreshold ?? 5;

      // Only proceed for clients that have at least one alert contact set
      if (alertPhoneNumbers.length === 0) return;
      if (daysRemaining > lowBalanceThreshold) return;

      // Dedup: one WhatsApp alert per client per platform per day (Asia/Kolkata)
      const todayIST = new Date()
        .toLocaleString("en-US", { timeZone: "Asia/Kolkata", dateStyle: "short" });

      const lastAlertSentAt = client.lastAlertSentAt;
      if (lastAlertSentAt && typeof lastAlertSentAt === "object" && lastAlertSentAt[platform]) {
        const lastSent: Date = lastAlertSentAt[platform].toDate
          ? lastAlertSentAt[platform].toDate()
          : new Date(lastAlertSentAt[platform]);
        const lastSentIST = lastSent
          .toLocaleString("en-US", { timeZone: "Asia/Kolkata", dateStyle: "short" });
        if (lastSentIST === todayIST) {
          console.log(
            `WhatsApp alert for [${client.name}] (${platform}) already sent today. Skipping.`
          );
          return;
        }
      }

      // Resolve WhatsApp credentials: Meta Cloud API takes precedence over Interakt
      let cloudToken: string | undefined;
      let cloudPhoneId: string | undefined;
      try {
        cloudToken = whatsappAccessToken.value();
        cloudPhoneId = whatsappPhoneNumberId.value();
      } catch {}
      if (!cloudToken) cloudToken = process.env.WHATSAPP_ACCESS_TOKEN;
      if (!cloudPhoneId) cloudPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;

      let interaktKey: string | undefined;
      try {
        interaktKey = interaktApiKey.value();
      } catch {}
      if (!interaktKey) interaktKey = process.env.INTERAKT_API_KEY;

      const activeKey = cloudToken || interaktKey;
      if (!activeKey) {
        console.log("No WhatsApp credentials configured (WHATSAPP_ACCESS_TOKEN or INTERAKT_API_KEY). Skipping WhatsApp alert.");
        return;
      }

      const availableFunds = data.availableFunds ?? 0;
      const dailyBudget    = data.dailyBudget    ?? 0;
      const updatedAt: Date = data.updatedAt?.toDate ? data.updatedAt.toDate() : new Date();

      const results = await Promise.allSettled(
        alertPhoneNumbers.map((phone) =>
          sendWhatsappAlert(
            activeKey,
            phone,
            client.name,
            platform,
            availableFunds,
            dailyBudget,
            daysRemaining,
            updatedAt,
            cloudPhoneId
          )
        )
      );

      const failures = results
        .filter((r): r is PromiseRejectedResult => r.status === "rejected")
        .map((r) => r.reason?.response?.data || r.reason?.message);

      if (failures.length === 0) {
        console.log(
          `WhatsApp alerts sent: [${client.name}] (${platform}) — ${daysRemaining} days → ${alertPhoneNumbers.join(", ")}`
        );
      } else {
        console.warn(
          `WhatsApp partial failure for [${client.name}] (${platform}):`,
          JSON.stringify(failures)
        );
      }

      // Mark last alert time per platform so we don't re-send today
      await clientDoc.ref.update({
        [`lastAlertSentAt.${platform}`]: admin.firestore.FieldValue.serverTimestamp(),
      });

    } catch (error) {
      console.error("Error in alertChecker:", error);
    }
  }
);

// ── Daily scheduled WhatsApp alert — 10:30 AM IST every day ─────────────────
export const dailyWhatsappAlertChecker = onSchedule(
  {
    schedule: "30 10 * * *",
    timeZone: "Asia/Kolkata",
    secrets: [interaktApiKey, whatsappAccessToken, whatsappPhoneNumberId],
  },
  async () => {
    const db = admin.firestore();
    let cloudToken: string | undefined;
    let cloudPhoneId: string | undefined;
    try {
      cloudToken = whatsappAccessToken.value();
      cloudPhoneId = whatsappPhoneNumberId.value();
    } catch {}
    if (!cloudToken) cloudToken = process.env.WHATSAPP_ACCESS_TOKEN;
    if (!cloudPhoneId) cloudPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;

    let interaktKey: string | undefined;
    try {
      interaktKey = interaktApiKey.value();
    } catch {}
    if (!interaktKey) interaktKey = process.env.INTERAKT_API_KEY;

    const apiKey = cloudToken || interaktKey;
    if (!apiKey) {
      console.log("No WhatsApp credentials configured (WHATSAPP_ACCESS_TOKEN or INTERAKT_API_KEY). Skipping daily WhatsApp alert check.");
      return;
    }

    // Today's date string in IST (matches the `date` field format written by sync functions)
    const todayIST = new Date().toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).split("/").reverse().join("-"); // → "YYYY-MM-DD"

    const todayISTShort = new Date()
      .toLocaleString("en-US", { timeZone: "Asia/Kolkata", dateStyle: "short" });

    console.log(`Daily WhatsApp alert check — ${todayIST} (IST)`);

    // Fetch all active clients; filter in code for those with alert contacts
    const clientsSnap = await db.collection("clients").where("isActive", "==", true).get();
    const alertClients = clientsSnap.docs.filter((doc) => {
      const data = doc.data();
      if (data.status === "deactivated" || data.status === "paused" || data.isActive === false) return false;
      return resolveAlertRecipients(data).length > 0;
    });

    console.log(`Found ${alertClients.length} client(s) with alert contacts configured.`);

    for (const clientDoc of alertClients) {
      const client = clientDoc.data();
      const clientId = clientDoc.id;
      const alertPhoneNumbers = resolveAlertRecipients(client);
      const lowBalanceThreshold: number = client.lowBalanceThreshold ?? 5;
      const lastAlertSentAt = client.lastAlertSentAt;

      for (const platform of ["google", "meta"]) {
        // Dedup: skip if already sent today for this platform
        if (lastAlertSentAt && typeof lastAlertSentAt === "object" && lastAlertSentAt[platform]) {
          const lastSent: Date = lastAlertSentAt[platform].toDate
            ? lastAlertSentAt[platform].toDate()
            : new Date(lastAlertSentAt[platform]);
          const lastSentShort = lastSent
            .toLocaleString("en-US", { timeZone: "Asia/Kolkata", dateStyle: "short" });
          if (lastSentShort === todayISTShort) {
            console.log(`[${client.name}] (${platform}) already alerted today — skipping.`);
            continue;
          }
        }

        // Get today's snapshots for this client+platform (equality filters only — no composite index needed)
        const snapsSnap = await db.collection("spendSnapshots")
          .where("clientId", "==", clientId)
          .where("platform", "==", platform)
          .where("date", "==", todayIST)
          .get();

        if (snapsSnap.empty) {
          console.log(`[${client.name}] (${platform}) — no snapshot for today yet, skipping.`);
          continue;
        }

        // Pick latest by updatedAt (sort client-side)
        const latestSnap = snapsSnap.docs
          .sort((a, b) => {
            const ta = a.data().updatedAt?.toDate?.()?.getTime() ?? 0;
            const tb = b.data().updatedAt?.toDate?.()?.getTime() ?? 0;
            return tb - ta;
          })[0].data();

        const daysRemaining = latestSnap.daysRemaining;
        if (daysRemaining === null || daysRemaining === undefined) {
          console.log(`[${client.name}] (${platform}) — daysRemaining is null, skipping.`);
          continue;
        }
        if (daysRemaining > lowBalanceThreshold) {
          console.log(`[${client.name}] (${platform}) — ${daysRemaining} days, above threshold (${lowBalanceThreshold}). No alert.`);
          continue;
        }

        // Send WhatsApp to all numbers
        const availableFunds: number = latestSnap.availableFunds ?? 0;
        const dailyBudget: number    = latestSnap.dailyBudget    ?? 0;
        const updatedAt: Date        = latestSnap.updatedAt?.toDate?.() ?? new Date();

        const results = await Promise.allSettled(
          alertPhoneNumbers.map((phone) =>
            sendWhatsappAlert(apiKey, phone, client.name, platform, availableFunds, dailyBudget, daysRemaining, updatedAt, cloudPhoneId)
          )
        );

        const failures = results
          .filter((r): r is PromiseRejectedResult => r.status === "rejected")
          .map((r) => r.reason?.response?.data || r.reason?.message);

        if (failures.length === 0) {
          console.log(
            `Daily WhatsApp sent: [${client.name}] (${platform}) — ${daysRemaining} days → ${alertPhoneNumbers.join(", ")}`
          );
        } else {
          console.warn(
            `Daily WhatsApp failures for [${client.name}] (${platform}):`,
            JSON.stringify(failures)
          );
        }

        await clientDoc.ref.update({
          [`lastAlertSentAt.${platform}`]: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }

    console.log("Daily WhatsApp alert check complete.");
  }
);

// ── Daily scheduled Accounts & Management email digest — 10:00 AM IST every day ──
export const dailyReportDigest = onSchedule(
  {
    schedule: "0 10 * * *",
    timeZone: "Asia/Kolkata",
    secrets: [zeptoMailApiKey],
  },
  async () => {
    let zeptoToken: string | undefined;
    try {
      zeptoToken = zeptoMailApiKey.value();
    } catch {
      zeptoToken = undefined;
    }
    console.log("Starting daily morning Accounts & Management report digest check...");
    const result = await sendDailyDigestEmailReport(zeptoToken);
    console.log("Daily report digest result:", JSON.stringify(result));
  }
);

/**
 * ── Monthly Client Reports Schedule ──
 * Automatically executes on the 30th of every month at 8:00 PM IST (20:00),
 * and strictly on the 28th in February.
 * Dispatches monthly ad spend & budget reports to client emails and internal team.
 * Paused / deactivated clients are automatically skipped.
 */
export const monthlyClientReportSchedule = onSchedule(
  {
    schedule: "0 20 28,30 * *",
    timeZone: "Asia/Kolkata",
    secrets: [zeptoMailApiKey],
  },
  async () => {
    let zeptoToken: string | undefined;
    try {
      zeptoToken = zeptoMailApiKey.value();
    } catch {
      zeptoToken = undefined;
    }

    const now = new Date();
    // Parse current date parts in Asia/Kolkata timezone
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
    const isDispatchDay =
      (currentMonth === 2 && currentDay === 28) ||
      (currentMonth !== 2 && currentDay === 30);

    if (!isDispatchDay) {
      console.log(`[Monthly Schedule] Today is Month ${currentMonth}, Day ${currentDay} (IST). Scheduled date is 30th (or 28th in Feb). Skipping automated dispatch.`);
      return;
    }

    console.log(`[Monthly Schedule] 🎯 Scheduled date matched: Month ${currentMonth}, Day ${currentDay} (IST). Triggering monthly client reports for all active accounts...`);
    const result = await sendAllActiveClientsMonthlyReports(zeptoToken);
    console.log("Monthly client reports result:", JSON.stringify(result));
  }
);
