import { supabase } from "./supabase";

export interface ZeptoRecipient {
  email: string;
  name?: string;
}

export interface ZeptoAttachment {
  name: string;
  mime_type: string;
  content: string; // base64 encoded
}

export interface SendEmailPayload {
  to: string[] | ZeptoRecipient[];
  subject: string;
  htmlBody: string;
  attachments?: ZeptoAttachment[];
  token?: string;
  fromEmail?: string;
  fromName?: string;
  bounceAddress?: string;
  region?: string;
}

export interface SendEmailResponse {
  success: boolean;
  messageId?: string;
  error?: string;
}

/**
 * Sends transactional email via ZeptoMail without requiring Firebase Cloud Functions.
 *
 * Strategies attempted in priority order:
 * 1. Supabase Edge Function ('send-report') via supabase.functions.invoke()
 * 2. Vite Local Development Proxy (/api/zeptomail/v1.1/email)
 * 3. Direct ZeptoMail REST API call
 */
export async function sendZeptoMailClient(payload: SendEmailPayload): Promise<SendEmailResponse> {
  const token =
    payload.token ||
    import.meta.env.VITE_ZEPTOMAIL_SEND_MAIL_TOKEN ||
    "";

  const fromEmail =
    payload.fromEmail ||
    import.meta.env.VITE_ZEPTOMAIL_FROM_EMAIL ||
    "user2@example.com";

  const fromName =
    payload.fromName ||
    import.meta.env.VITE_ZEPTOMAIL_FROM_NAME ||
    "Example Agency Budget Alerts";

  const bounceAddress =
    payload.bounceAddress ||
    import.meta.env.VITE_ZEPTOMAIL_BOUNCE_ADDRESS ||
    "";

  const recipients = (payload.to || []).map((t) => {
    if (typeof t === "string") {
      return { email_address: { address: t.trim(), name: t.trim() } };
    }
    return { email_address: { address: t.email.trim(), name: t.name || t.email.trim() } };
  });

  if (recipients.length === 0) {
    return { success: false, error: "No recipient email addresses provided." };
  }

  const cleanToken = token.trim();
  const authHeader = cleanToken.startsWith("Zoho-enczapikey ")
    ? cleanToken
    : `Zoho-enczapikey ${cleanToken}`;

  const requestBody: Record<string, any> = {
    from: { address: fromEmail.trim(), name: fromName.trim() },
    to: recipients,
    subject: payload.subject,
    htmlbody: payload.htmlBody,
  };

  if (payload.attachments && payload.attachments.length > 0) {
    requestBody.attachments = payload.attachments;
  }

  // Note: Only attach bounce_address if verified with custom Return-Path in ZeptoMail Console.
  // Passing unverified bounce@bounce.example.com causes Zoho to reject with SM_113 (Invalid email address).
  if (
    bounceAddress &&
    bounceAddress.includes("@") &&
    !bounceAddress.toLowerCase().includes("bounce.example.com")
  ) {
    requestBody.bounce_address = bounceAddress.trim();
  }

  // 1. Try Supabase Edge Function if available
  try {
    const { data, error } = await supabase.functions.invoke("send-report", {
      body: requestBody,
    });
    if (!error && data && (data.success || data.data)) {
      return { success: true, messageId: data.messageId || "sent-via-supabase" };
    }
  } catch (sbErr) {
    // Edge function not deployed, fall through to next strategy
  }

  // 2. Try Vite development server proxy (/api/zeptomail/v1.1/email)
  try {
    const response = await fetch("/api/zeptomail/v1.1/email", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: authHeader,
      },
      body: JSON.stringify(requestBody),
    });

    if (response.ok) {
      const data = await response.json();
      return {
        success: true,
        messageId: data?.data?.[0]?.message_id || data?.message_id || "sent-via-proxy",
      };
    } else {
      const errData = await response.json().catch(() => ({}));
      const msg = errData?.error?.details?.[0]?.message || errData?.message || `HTTP ${response.status}`;
      return { success: false, error: msg };
    }
  } catch (proxyErr: any) {
    console.warn("Vite proxy send error:", proxyErr);
  }

  // 3. Fallback direct request
  try {
    const directRes = await fetch("https://api.zeptomail.com/v1.1/email", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: authHeader,
      },
      body: JSON.stringify(requestBody),
    });
    if (directRes.ok) {
      const data = await directRes.json();
      return { success: true, messageId: data?.data?.[0]?.message_id || "sent" };
    }
  } catch (corsErr: any) {
    console.warn("Direct ZeptoMail browser call blocked by CORS:", corsErr);
  }

  return {
    success: false,
    error: "Could not deliver email through Supabase Edge Function or proxy. Check your ZeptoMail credentials in .env.",
  };
}

/**
 * Builds the HTML content for an instant sample/test budget digest report
 */
export function buildTestDigestHtml(recipients: string[]): string {
  const timestamp = new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Example Agency Funds Tracker — Automated Report Delivery</title>
</head>
<body style="margin: 0; padding: 24px; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #111827;">
  <div style="max-width: 620px; margin: 0 auto; background-color: #ffffff; border: 2px solid #111827; border-radius: 8px; overflow: hidden; box-shadow: 4px 4px 0px #111827;">
    
    <!-- Header -->
    <div style="background-color: #FFDE59; border-bottom: 2px solid #111827; padding: 20px 24px;">
      <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px; color: #111827; margin-bottom: 4px;">
        Example Agency Agency Funds Tracker &bull; Supabase Backend
      </div>
      <h1 style="margin: 0; font-size: 20px; font-weight: 800; color: #111827; line-height: 1.3;">
        Automated Budget Report Notification
      </h1>
    </div>

    <!-- Body Content -->
    <div style="padding: 24px;">
      <div style="background-color: #dcfce7; border: 1.5px solid #111827; border-radius: 6px; padding: 14px 16px; margin-bottom: 20px;">
        <div style="font-size: 14px; font-weight: 700; color: #166534; margin-bottom: 2px;">
          ✅ Email Delivery Verified Successfully
        </div>
        <div style="font-size: 12px; color: #166534;">
          This email address is now configured in Supabase to receive automated daily morning digests, low-balance runway warnings, and monthly performance reports.
        </div>
      </div>

      <div style="border: 1.5px solid #111827; border-radius: 6px; background-color: #f9fafb; padding: 16px; margin-bottom: 20px;">
        <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; color: #6b7280; margin-bottom: 10px;">
          Configuration Details
        </div>
        <table style="width: 100%; font-size: 13px; color: #111827;">
          <tr>
            <td style="padding: 4px 0; color: #6b7280; width: 120px;">Recipients:</td>
            <td style="padding: 4px 0; font-weight: 600; font-family: monospace;">${recipients.join(", ")}</td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #6b7280;">Backend:</td>
            <td style="padding: 4px 0; font-weight: 600;">Supabase Database &amp; ZeptoMail</td>
          </tr>
          <tr>
            <td style="padding: 4px 0; color: #6b7280;">Dispatch Time:</td>
            <td style="padding: 4px 0; font-weight: 600;">${timestamp} IST</td>
          </tr>
        </table>
      </div>

      <div style="font-size: 13px; color: #4b5563; line-height: 1.6;">
        Reports include:
        <ul style="margin: 8px 0; padding-left: 20px;">
          <li><strong>Daily Morning Digest:</strong> Overview of all client balances, burns, and warning accounts.</li>
          <li><strong>Real-time Runway Alerts:</strong> Immediate notification when a client balance drops below 5-10 days.</li>
          <li><strong>Untouched Funds Report:</strong> Highlights clients with prepaid funds remaining idle with zero daily ad burn.</li>
          <li><strong>Monthly Client Report:</strong> Comprehensive monthly client performance PDF.</li>
        </ul>
      </div>
    </div>

    <!-- Footer -->
    <div style="background-color: #f9fafb; border-top: 1.5px solid #111827; padding: 12px 24px; text-align: center; font-size: 11px; color: #6b7280;">
      Example Agency &bull; Internal Advertising Intelligence &amp; Budget Runway Tracker
    </div>

  </div>
</body>
</html>`;
}

