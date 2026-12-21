import axios from "axios";

export interface SendWhatsAppTemplateOptions {
  token: string;
  phoneNumberId: string;
  to: string;
  templateName: string;
  languageCode?: string;
  bodyParameters?: string[];
  apiVersion?: string;
}

/**
 * Normalizes phone numbers to Meta's expected international E.164 format without '+'
 * e.g., "98765 43210" -> "9999999999"
 */
export function normalizePhoneNumber(rawPhone: string): string {
  if (!rawPhone) return "";
  const cleaned = rawPhone.replace(/[^\d]/g, "");

  if (cleaned.length === 10) {
    return `91${cleaned}`;
  }
  if (cleaned.length === 11 && cleaned.startsWith("0")) {
    return `91${cleaned.slice(1)}`;
  }
  if (cleaned.length === 12 && cleaned.startsWith("91")) {
    return cleaned;
  }
  return cleaned;
}

/**
 * Sends a WhatsApp Template message via Meta's WhatsApp Cloud API
 */
export async function sendWhatsAppCloudTemplate(
  options: SendWhatsAppTemplateOptions
): Promise<any> {
  const {
    token,
    phoneNumberId,
    to,
    templateName,
    languageCode = "en",
    bodyParameters = [],
    apiVersion = "v21.0",
  } = options;

  if (!token || !phoneNumberId) {
    throw new Error(
      "WhatsApp Cloud API credentials missing: token or phoneNumberId is undefined."
    );
  }

  const recipient = normalizePhoneNumber(to);
  if (!recipient || recipient.length < 10) {
    throw new Error(`Invalid recipient phone number: '${to}'`);
  }

  const endpoint = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`;

  const components: any[] = [];
  if (bodyParameters && bodyParameters.length > 0) {
    components.push({
      type: "body",
      parameters: bodyParameters.map((val) => ({
        type: "text",
        text: String(val ?? ""),
      })),
    });
  }

  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: recipient,
    type: "template",
    template: {
      name: templateName,
      language: {
        code: languageCode,
      },
      components,
    },
  };

  const response = await axios.post(endpoint, payload, {
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  });

  return response.data;
}

/**
 * Specific helper for SpendFlow Low Balance Runway Alert
 */
export async function sendLowBalanceWhatsAppAlert(
  token: string,
  phoneNumberId: string,
  rawPhone: string,
  clientName: string,
  platform: string,
  availableFunds: number,
  dailyBudget: number,
  daysRemaining: number,
  updatedAt: Date,
  templateName = "low_balance_alert"
): Promise<any> {
  const platformDisplay = platform === "google" ? "Google Ads" : platform === "meta" ? "Meta Ads" : platform;
  const formattedFunds = `₹${Math.round(availableFunds || 0).toLocaleString("en-IN")}`;
  const formattedBudget = `₹${Math.round(dailyBudget || 0).toLocaleString("en-IN")}`;
  const daysStr = String(Math.max(0, Math.round(daysRemaining || 0)));

  const dateStr = updatedAt.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const bodyParameters = [
    clientName,        // {{1}}
    platformDisplay,   // {{2}}
    formattedFunds,    // {{3}}
    formattedBudget,   // {{4}}
    daysStr,           // {{5}}
    dateStr,           // {{6}}
  ];

  return sendWhatsAppCloudTemplate({
    token,
    phoneNumberId,
    to: rawPhone,
    templateName,
    languageCode: "en",
    bodyParameters,
  });
}

