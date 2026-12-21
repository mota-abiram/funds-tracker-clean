import * as admin from "firebase-admin";
import { HttpsError } from "firebase-functions/v2/https";
import { onCall } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2";
import axios from "axios";
import { googleAdsSecrets } from "./googleAdsSecrets";

// The google-ads-api library (protobuf/gRPC definitions for the whole
// Google Ads API) is loaded into every function's container because Cloud
// Functions loads the entire compiled bundle regardless of which export is
// invoked. That pushed baseline memory usage past the 256MiB default and
// crashed functions that never touch Google Ads (e.g. testMetaConnection)
// at startup.
setGlobalOptions({ memory: "512MiB" });

admin.initializeApp();

// Export sub-functions
export { metaSync } from "./metaSync";
export { googleSync } from "./googleSync";
export { alertChecker, dailyWhatsappAlertChecker, dailyReportDigest, monthlyClientReportSchedule } from "./alertChecker";
export { sendAuthOtp, verifyAuthOtp, registerPasskey, verifyPasskey, notifyAccessRequest } from "./authService";
import { sendZeptoMail } from "./zeptoMail";
import { sendDailyDigestEmailReport, sendAllActiveClientsMonthlyReports, sendSingleClientMonthlyReport } from "./reportService";
import { defineSecret } from "firebase-functions/params";

const zeptoMailSecret = defineSecret("ZEPTOMAIL_SEND_MAIL_TOKEN");
import { runMetaSync } from "./metaSync";
import { runGoogleSync } from "./googleSync";
import { onDocumentCreated } from "firebase-functions/v2/firestore";

export const onSyncTriggerCreated = onDocumentCreated(
  {
    document: "syncTriggers/{triggerId}",
    secrets: googleAdsSecrets,
    // A whole-agency sync walks every active client across both platforms and
    // takes well over the 60s default.
    timeoutSeconds: 540,
    memory: "512MiB",
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const data = snapshot.data();
    const clientId = data.clientId;
    if (!clientId) return;

    // "all" syncs every active client; the sync helpers treat an undefined id
    // as "no filter".
    const targetClientId = clientId === "all" ? undefined : clientId;

    try {
      console.log(`Starting sync from Firestore trigger for clientId: ${clientId}`);
      const metaResult = await runMetaSync(targetClientId);
      const googleResult = await runGoogleSync(targetClientId);

      if (metaResult.success && googleResult.success) {
        await snapshot.ref.update({
          status: "success",
          completedAt: admin.firestore.FieldValue.serverTimestamp()
        });
      } else {
        const errors = [];
        if (!metaResult.success) errors.push(`Meta: ${metaResult.error}`);
        if (!googleResult.success) errors.push(`Google: ${googleResult.error}`);
        await snapshot.ref.update({
          status: "error",
          error: errors.join(" | "),
          completedAt: admin.firestore.FieldValue.serverTimestamp()
        });
      }
    } catch (err: any) {
      console.error("Firestore trigger sync failed:", err);
      await snapshot.ref.update({
        status: "error",
        error: err.message || "Unknown error during sync",
        completedAt: admin.firestore.FieldValue.serverTimestamp()
      });
    }
  }
);

/**
 * Callable Function to test Meta API Ad Account Connection
 */
export const testMetaConnection = onCall(
  async (request) => {
    // 1. Authenticate user request
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Authentication required");
    }

    const { adAccountId, metaAccessToken, triggerSync, clientId } = request.data;

    if (triggerSync && clientId) {
      console.log(`Triggering direct client sync inside testMetaConnection for clientId: ${clientId}`);
      const syncResult = await runMetaSync(clientId);
      return {
        success: syncResult.success,
        error: syncResult.error || undefined,
        message: "Manual sync executed"
      };
    }

    if (!adAccountId) {
      throw new HttpsError("invalid-argument", "Missing Meta Ad Account ID");
    }

    if (!metaAccessToken) {
      throw new HttpsError("invalid-argument", "Missing Meta Graph API Access Token for this client");
    }

    const cleanActId = adAccountId.trim();
    const formattedActId = cleanActId.startsWith("act_") ? cleanActId : `act_${cleanActId}`;

    try {
      // Fetch basic account to test connectivity
      const response = await axios.get(
        `https://graph.facebook.com/v19.0/${formattedActId}`,
        {
          params: {
            fields: "id,name,account_status,currency",
            access_token: metaAccessToken,
          },
        }
      );

      return {
        success: true,
        accountName: response.data.name,
        currency: response.data.currency,
        status: response.data.account_status,
      };
    } catch (err: any) {
      console.error("Meta Connection Test Error:", err.response?.data || err.message);
      const apiErrorMsg = err.response?.data?.error?.message || err.message;
      return {
        success: false,
        error: apiErrorMsg,
      };
    }
  }
);

/**
 * Callable Function to test Zoho ZeptoMail API configuration
 */
export const testZeptoMailConnection = onCall(
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Authentication required");
    }

    try {
      const { token, region, fromEmail, fromName, bounceAddress, testRecipient } = request.data || {};

      let secretToken: string | undefined;
      try {
        secretToken = zeptoMailSecret.value();
      } catch {
        secretToken = undefined;
      }

      const activeToken = (token && String(token).trim()) || secretToken || process.env.ZEPTOMAIL_SEND_MAIL_TOKEN;
      if (!activeToken) {
        return { success: false, error: "Missing ZeptoMail Send Mail Token in configuration." };
      }

      const recipient = (testRecipient && String(testRecipient).trim()) || request.auth.token.email;
      if (!recipient) {
        return { success: false, error: "Missing recipient email address." };
      }

      const sender = (fromEmail && String(fromEmail).trim()) || "user2@example.com";
      const senderDisplayName = (fromName && String(fromName).trim()) || "Example Agency Budget Alerts";

      const testHtml = `
        <div style="font-family: sans-serif; padding: 24px; max-width: 600px; margin: 0 auto; border: 1.5px solid #111827; border-radius: 8px;">
          <div style="background-color: #111827; color: #ffffff; padding: 14px 20px; border-radius: 4px; margin-bottom: 20px;">
            <h2 style="margin: 0; font-size: 18px;">✅ Zoho ZeptoMail Test Successful</h2>
          </div>
          <p style="font-size: 14px; color: #374151; line-height: 1.5;">
            This test message confirms that <strong>Zoho ZeptoMail</strong> is properly configured to send automated budget reports to the configured recipients.
          </p>
          <div style="background-color: #f3f4f6; padding: 12px 16px; border-radius: 6px; font-size: 13px; margin: 16px 0;">
            <div><strong>Sender:</strong> ${sender} (${senderDisplayName})</div>
            <div><strong>Recipient:</strong> ${recipient}</div>
            <div><strong>Region:</strong> ${region || "com"}</div>
            <div><strong>Timestamp:</strong> ${new Date().toISOString()}</div>
          </div>
          <p style="font-size: 12px; color: #6b7280; margin: 0;">
            Sent from Example Agency Agency Funds Tracker.
          </p>
        </div>
      `;

      const result = await sendZeptoMail({
        token: activeToken,
        region: region || "com",
        bounceAddress,
        fromEmail: sender,
        fromName: senderDisplayName,
        to: [{ email: recipient, name: "Agency Administrator" }],
        subject: "✅ Test Report: Zoho ZeptoMail Connected to Example Agency Funds Tracker",
        htmlBody: testHtml,
      });

      return result;
    } catch (err: any) {
      console.error("testZeptoMailConnection error:", err);
      return { success: false, error: err.message || "Failed to send test email" };
    }
  }
);

/**
 * Callable Function to manually trigger the Daily Morning Digest Report to Accounts & Management
 */
export const triggerManualReportDigest = onCall(
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Authentication required");
    }

    try {
      let secretToken: string | undefined;
      try {
        secretToken = zeptoMailSecret.value();
      } catch {
        secretToken = undefined;
      }

      const { forceSend = true } = request.data || {};
      const result = await sendDailyDigestEmailReport(secretToken, forceSend);
      return result;
    } catch (err: any) {
      console.error("triggerManualReportDigest error:", err);
      return { success: false, sent: false, error: err.message || "Error running daily digest report" };
    }
  }
);

/**
 * Callable Function to manually trigger Monthly Client Reports
 * Can send for a single client (if clientId is passed) or all active clients.
 */
export const triggerMonthlyClientReports = onCall(
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Authentication required");
    }

    try {
      let secretToken: string | undefined;
      try {
        secretToken = zeptoMailSecret.value();
      } catch {
        secretToken = undefined;
      }

      const { clientId, forceSend } = request.data || {};

      if (clientId) {
        const db = admin.firestore();
        const clientDoc = await db.collection("clients").doc(clientId).get();
        if (!clientDoc.exists) {
          throw new HttpsError("not-found", "Client not found");
        }
        const clientData = { id: clientDoc.id, ...clientDoc.data() };
        const singleRes = await sendSingleClientMonthlyReport(clientData, secretToken, forceSend);
        return { success: true, ...singleRes };
      }

      const result = await sendAllActiveClientsMonthlyReports(secretToken);
      return result;
    } catch (err: any) {
      console.error("triggerMonthlyClientReports error:", err);
      return { success: false, error: err.message || "Error triggering monthly reports" };
    }
  }
);
