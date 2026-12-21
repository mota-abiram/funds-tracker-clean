import axios from "axios";

export interface ZeptoMailRecipient {
  email: string;
  name?: string;
}

export interface ZeptoMailAttachment {
  content: string; // Base64 encoded string
  mime_type: string; // e.g. "application/pdf"
  name: string; // e.g. "Client_Budget_Report.pdf"
}

export interface SendZeptoMailOptions {
  token: string;
  region?: "in" | "com" | "eu";
  bounceAddress?: string;
  fromEmail: string;
  fromName: string;
  to: ZeptoMailRecipient[];
  subject: string;
  htmlBody: string;
  attachments?: ZeptoMailAttachment[];
}

export interface ZeptoMailResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

/**
 * Sends a transactional email via Zoho ZeptoMail REST API (v1.1).
 *
 * ZeptoMail uses Send Mail Token authentication:
 * Authorization: Zoho-enczapikey <send_mail_token>
 */
export async function sendZeptoMail(options: SendZeptoMailOptions): Promise<ZeptoMailResult> {
  const {
    token,
    region = "in",
    bounceAddress,
    fromEmail,
    fromName,
    to,
    subject,
    htmlBody,
  } = options;

  if (!token || !token.trim()) {
    return { success: false, error: "Missing ZeptoMail Send Mail Token" };
  }

  if (!fromEmail || !fromEmail.trim()) {
    return { success: false, error: "Missing sender email address" };
  }

  if (!to || to.length === 0) {
    return { success: false, error: "No recipients specified" };
  }

  // Normalize API host based on region
  const apiDomain = region === "com" ? "api.zeptomail.com" : region === "eu" ? "api.zeptomail.eu" : "api.zeptomail.in";
  const endpoint = `https://${apiDomain}/v1.1/email`;

  // Ensure token has the required Zoho-enczapikey prefix
  const cleanToken = token.trim();
  const authHeader = cleanToken.startsWith("Zoho-enczapikey ")
    ? cleanToken
    : `Zoho-enczapikey ${cleanToken}`;

  const payload: Record<string, any> = {
    from: {
      address: fromEmail.trim(),
      name: fromName.trim() || "Example Agency Funds Tracker",
    },
    to: to.map((recipient) => ({
      email_address: {
        address: recipient.email.trim(),
        name: recipient.name?.trim() || recipient.email.trim(),
      },
    })),
    subject,
    htmlbody: htmlBody,
  };

  if (bounceAddress && bounceAddress.trim()) {
    payload.bounce_address = bounceAddress.trim();
  }

  if (options.attachments && options.attachments.length > 0) {
    payload.attachments = options.attachments;
  }

  try {
    const response = await axios.post(endpoint, payload, {
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: authHeader,
      },
      timeout: 15000,
    });

    const data = response.data;
    const messageId = data?.data?.[0]?.message_id || data?.message_id || "sent";
    return { success: true, messageId };
  } catch (err: any) {
    const errorDetails = err.response?.data?.error?.details || err.response?.data?.message || err.message;
    console.error("ZeptoMail Send Error:", JSON.stringify(err.response?.data || err.message));
    return {
      success: false,
      error: typeof errorDetails === "object" ? JSON.stringify(errorDetails) : String(errorDetails),
    };
  }
}

