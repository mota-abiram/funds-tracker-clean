import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Auto-load .env files
const envPaths = [
  path.join(__dirname, "../.env"),
  path.join(__dirname, "../.env.local"),
  "/var/www/spendflow/.env",
];
for (const p of envPaths) {
  if (fs.existsSync(p) && typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile(p);
    } catch (_) { }
  }
}

const WHATSAPP_ACCESS_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN || "";
const WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || "";
const DEFAULT_TEMPLATE_NAME = process.env.WHATSAPP_TEMPLATE_NAME || "low_balance_alert";
const GRAPH_API_VERSION = process.env.WHATSAPP_API_VERSION || "v21.0";

/**
 * Normalizes phone numbers to Meta's expected international E.164 format without '+'
 * e.g., "98765 43210" -> "9999999999"
 *       "9999999999" -> "9999999999"
 *       "09876543210" -> "9999999999"
 */
export function normalizePhoneNumber(rawPhone) {
  if (!rawPhone) return "";
  let cleaned = String(rawPhone).replace(/[^\d]/g, "");

  // If 10 digits (standard Indian mobile), prepend 91
  if (cleaned.length === 10) {
    return `91${cleaned}`;
  }
  // If 11 digits starting with 0, replace 0 with 91
  if (cleaned.length === 11 && cleaned.startsWith("0")) {
    return `91${cleaned.slice(1)}`;
  }
  // If already includes 91 with 12 digits
  if (cleaned.length === 12 && cleaned.startsWith("91")) {
    return cleaned;
  }
  return cleaned;
}

/**
 * Sends a pre-approved WhatsApp Template message via Meta WhatsApp Cloud API
 */
export async function sendWhatsAppTemplate({
  to,
  templateName = DEFAULT_TEMPLATE_NAME,
  languageCode = "en",
  bodyParameters = [],
  buttonParameters = [],
}) {
  const token = WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = WHATSAPP_PHONE_NUMBER_ID;

  if (!token || !phoneNumberId) {
    throw new Error(
      "WhatsApp Cloud API credentials missing: Ensure WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID are configured in .env."
    );
  }

  const recipient = normalizePhoneNumber(to);
  if (!recipient || recipient.length < 10) {
    throw new Error(`Invalid recipient phone number: '${to}'`);
  }

  const endpoint = `https://graph.facebook.com/${GRAPH_API_VERSION}/${phoneNumberId}/messages`;

  const components = [];

  // Build Body Parameters
  if (bodyParameters && bodyParameters.length > 0) {
    components.push({
      type: "body",
      parameters: bodyParameters.map((val) => ({
        type: "text",
        text: String(val ?? ""),
      })),
    });
  }

  // Build Button Parameters (if dynamic URL or quick reply)
  if (buttonParameters && buttonParameters.length > 0) {
    components.push(...buttonParameters);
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

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const responseText = await response.text();

  if (!response.ok) {
    let errorDetail = responseText;
    try {
      const parsed = JSON.parse(responseText);
      errorDetail = parsed.error?.message || responseText;
    } catch (_) { }
    throw new Error(`Meta Cloud API HTTP ${response.status}: ${errorDetail}`);
  }

  try {
    return JSON.parse(responseText);
  } catch (_) {
    return { success: true, raw: responseText };
  }
}

/**
 * Convenience helper specifically for SpendFlow Low Balance Runway Alerts
 */
export async function sendLowBalanceWhatsAppAlert({
  phone,
  clientName,
  platform,
  availableFunds,
  dailyBudget,
  daysRemaining,
  updatedAt = new Date(),
  templateName = DEFAULT_TEMPLATE_NAME,
}) {
  const platformDisplay = platform === "google" ? "Google Ads" : platform === "meta" ? "Meta Ads" : platform;
  const formattedFunds = `₹${Math.round(availableFunds || 0).toLocaleString("en-IN")}`;
  const formattedBudget = `₹${Math.round(dailyBudget || 0).toLocaleString("en-IN")}`;
  const daysStr = String(Math.max(0, Math.round(daysRemaining || 0)));

  const dateObj = updatedAt instanceof Date ? updatedAt : new Date(updatedAt);
  const dateStr = dateObj.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  // 6 Body Variables matching low_balance_alert template
  const bodyParameters = [
    clientName,        // {{1}} Client / Brand Name
    platformDisplay,   // {{2}} Platform (Google Ads / Meta Ads)
    formattedFunds,    // {{3}} Available Balance
    formattedBudget,   // {{4}} Daily Spend / Budget
    daysStr,           // {{5}} Runway (Days Remaining)
    dateStr,           // {{6}} Date checked
  ];

  return sendWhatsAppTemplate({
    to: phone,
    templateName,
    languageCode: "en",
    bodyParameters,
  });
}

