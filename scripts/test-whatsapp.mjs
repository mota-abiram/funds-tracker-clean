#!/usr/bin/env node
/**
 * =============================================================================
 * SpendFlow - WhatsApp Cloud API Verification & Testing CLI
 * =============================================================================
 * Usage:
 *   node scripts/test-whatsapp.mjs 9999999999
 *   node scripts/test-whatsapp.mjs 9999999999 low_balance_alert
 */

import { sendLowBalanceWhatsAppAlert } from "./whatsappCloud.mjs";

const phone = process.argv[2];
const template = process.argv[3] || process.env.WHATSAPP_TEMPLATE_NAME || "low_balance_alert";

if (!phone) {
  console.log("Usage: node scripts/test-whatsapp.mjs <phone_number> [template_name]");
  console.log("Example: node scripts/test-whatsapp.mjs 9999999999 low_balance_alert");
  process.exit(1);
}

async function main() {
  console.log("==================================================");
  console.log("🧪 TESTING WHATSAPP CLOUD API DISPATCH");
  console.log(`Phone: ${phone}`);
  console.log(`Template: ${template}`);
  console.log("==================================================");

  try {
    const result = await sendLowBalanceWhatsAppAlert({
      phone,
      clientName: "Example Agency (Test Client)",
      platform: "google",
      availableFunds: 12500,
      dailyBudget: 3500,
      daysRemaining: 3,
      updatedAt: new Date(),
      templateName: template,
    });

    console.log("✅ Message dispatched successfully!");
    console.log("Response:", JSON.stringify(result, null, 2));
  } catch (err) {
    console.error("❌ Failed to send WhatsApp message:");
    console.error(err.message);
    process.exit(1);
  }
}

main();

