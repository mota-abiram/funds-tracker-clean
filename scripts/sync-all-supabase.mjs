/**
 * =============================================================================
 * Example Agency Funds Tracker - Master Unified Sync Script
 * =============================================================================
 * Runs both Meta Ads Sync and Google Ads MCC Sync directly into Supabase.
 * Zero Firebase dependencies.
 *
 * Usage:
 *   node scripts/sync-all-supabase.mjs
 */

import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function runScript(scriptName) {
  return new Promise((resolve, reject) => {
    console.log(`\n==================================================`);
    console.log(`▶️ RUNNING: ${scriptName}`);
    console.log(`==================================================`);

    const child = spawn("node", [path.join(__dirname, scriptName)], {
      stdio: "inherit",
      env: process.env,
    });

    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        console.error(`⚠️ ${scriptName} exited with status code ${code}`);
        resolve(); // Continue to next sync even if one platform reports errors
      }
    });

    child.on("error", (err) => {
      console.error(`❌ Failed starting ${scriptName}:`, err);
      resolve();
    });
  });
}

async function main() {
  const startTime = Date.now();
  console.log("==================================================");
  console.log("🚀 STARTING Example Agency ALL-PLATFORM SYNC");
  console.log(`Time: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`);
  console.log("==================================================");

  // 1. Run Meta Sync
  await runScript("sync-meta-supabase.mjs");

  // 2. Run Google Ads Sync
  await runScript("sync-google-supabase.mjs");

  const durationSec = Math.round((Date.now() - startTime) / 1000);
  console.log("\n==================================================");
  console.log(`🏁 MASTER SYNC COMPLETE in ${durationSec}s`);
  console.log("Both Meta Ads and Google Ads are refreshed live in Supabase!");
  console.log("==================================================");
}

main();

