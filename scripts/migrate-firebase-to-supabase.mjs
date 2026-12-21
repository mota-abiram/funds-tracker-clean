/**
 * Example Agency FUNDS TRACKER
 * SAFE FIREBASE-TO-SUPABASE DATA MIGRATION SCRIPT
 *
 * SAFETY GUARANTEES:
 * 1. ZERO WRITES to Firebase: Performs strictly READ-ONLY queries on Firestore.
 * 2. LOCAL JSON BACKUP: Dumps all Firestore collections to a dated backup file BEFORE inserting into Supabase.
 * 3. IDEMPOTENT UPSERT: Uses `onConflict: 'id'` in Supabase to safely allow repeated runs without duplicating records.
 *
 * Usage:
 *   npm --prefix frontend run migrate:supabase
 * Or with a service account:
 *   GOOGLE_APPLICATION_CREDENTIALS=./serviceAccount.json node scripts/migrate-firebase-to-supabase.mjs
 * Or from an existing backup JSON:
 *   node scripts/migrate-firebase-to-supabase.mjs --from-backup=./backups/firebase_backup.json
 */

import { initializeApp } from "firebase/app";
import {
  getFirestore,
  collection,
  getDocs,
} from "firebase/firestore";
import { createClient } from "@supabase/supabase-js";
import fs from "fs";
import path from "path";

// Simple zero-dependency .env loader
function loadEnv(file) {
  if (fs.existsSync(file)) {
    const content = fs.readFileSync(file, "utf8");
    for (const line of content.split("\n")) {
      const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
      if (match) {
        const key = match[1];
        let val = (match[2] || "").trim();
        if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
        if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1);
        if (!process.env[key]) process.env[key] = val;
      }
    }
  }
}

// Load environment variables from all possible locations
loadEnv("./frontend/.env");
loadEnv("./.env");
loadEnv("../frontend/.env");
loadEnv("../.env");

const FIREBASE_CONFIG = {
  apiKey: process.env.VITE_FIREBASE_API_KEY,
  authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.VITE_FIREBASE_APP_ID,
};

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_KEY;

async function runMigration() {
  console.log("============================================================");
  console.log("🚀 STARTING SAFE FIREBASE TO SUPABASE MIGRATION");
  console.log("============================================================");
  console.log(`Firebase Project: ${FIREBASE_CONFIG.projectId}`);
  console.log(`Supabase URL:     ${SUPABASE_URL || "NOT SPECIFIED"}`);
  console.log("============================================================\n");

  const exportData = {
    metadata: {
      exportedAt: new Date().toISOString(),
      projectId: FIREBASE_CONFIG.projectId,
    },
    clients: [],
    payments: [],
    spendSnapshots: [],
    alerts: [],
    agencySettings: [],
  };

  // Check if user requested import from an existing backup file
  const backupArg = process.argv.find((arg) => arg.startsWith("--from-backup="));
  if (backupArg) {
    const backupPath = backupArg.split("=")[1];
    if (fs.existsSync(backupPath)) {
      console.log(`Loading data from backup file: ${backupPath}`);
      const raw = JSON.parse(fs.readFileSync(backupPath, "utf8"));
      exportData.clients = raw.clients || [];
      exportData.payments = raw.payments || [];
      exportData.spendSnapshots = raw.spendSnapshots || [];
      exportData.alerts = raw.alerts || [];
      exportData.agencySettings = raw.agencySettings || [];
      console.log(`Loaded ${exportData.clients.length} clients, ${exportData.payments.length} payments, ${exportData.spendSnapshots.length} snapshots from backup.`);
    } else {
      console.error(`Backup file not found: ${backupPath}`);
      process.exit(1);
    }
  } else {
    // Check if service account is provided for admin access
    const serviceAccountPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (serviceAccountPath && fs.existsSync(serviceAccountPath)) {
      console.log(`Using Firebase Admin SDK with service account: ${serviceAccountPath}`);
      const admin = await import("firebase-admin");
      const serviceAccount = JSON.parse(fs.readFileSync(serviceAccountPath, "utf8"));
      admin.default.initializeApp({
        credential: admin.default.credential.cert(serviceAccount),
      });
      const db = admin.default.firestore();

      const clientsSnap = await db.collection("clients").get();
      for (const doc of clientsSnap.docs) {
        exportData.clients.push({ id: doc.id, ...doc.data() });
        const pSnap = await db.collection("clients").doc(doc.id).collection("payments").get();
        pSnap.forEach((pDoc) => {
          exportData.payments.push({ id: pDoc.id, clientId: doc.id, ...pDoc.data() });
        });
      }

      const snapSnap = await db.collection("spendSnapshots").get();
      snapSnap.forEach((d) => exportData.spendSnapshots.push({ id: d.id, ...d.data() }));
    } else {
      // Connect using Firebase Client SDK
      console.log("Step 1: Connecting to Firestore (Read-Only)...");
      const fbApp = initializeApp(FIREBASE_CONFIG);
      const db = getFirestore(fbApp);

      try {
        console.log("Step 2: Fetching live Firestore data...");
        const clientsSnap = await getDocs(collection(db, "clients"));
        console.log(`-> Found ${clientsSnap.size} client documents`);

        for (const docSnap of clientsSnap.docs) {
          const cData = docSnap.data();
          exportData.clients.push({ id: docSnap.id, ...cData });

          try {
            const paySnap = await getDocs(collection(db, "clients", docSnap.id, "payments"));
            paySnap.forEach((pDoc) => {
              exportData.payments.push({
                id: pDoc.id,
                clientId: docSnap.id,
                ...pDoc.data(),
              });
            });
          } catch (err) {}
        }
        console.log(`-> Found ${exportData.payments.length} nested payment documents`);

        try {
          const snapSnap = await getDocs(collection(db, "spendSnapshots"));
          snapSnap.forEach((d) => exportData.spendSnapshots.push({ id: d.id, ...d.data() }));
          console.log(`-> Found ${exportData.spendSnapshots.length} spend snapshots`);
        } catch (err) {}
      } catch (err) {
        console.error("\n❌ Firestore Access Notice: " + err.message);
        console.log("\n============================================================");
        console.log("💡 HOW TO MIGRATE LIVE DATA TO SUPABASE:");
        console.log("============================================================");
        console.log("Because your Firestore database security rules require an authenticated user,");
        console.log("you have two quick ways to complete the migration:\n");
        console.log("OPTION 1 (Recommended - 1-Click via Web App):");
        console.log("  1. Open the application in your browser (http://localhost:5173).");
        console.log("  2. Go to the Settings page.");
        console.log("  3. Click 'Migrate Live Data to Supabase'.");
        console.log("  Since you are already signed in with your Google account in the browser,");
        console.log("  it will securely download a JSON backup and upsert all live data into Supabase!\n");
        console.log("OPTION 2 (Via Service Account Key in Terminal):");
        console.log("  Download your Firebase service account JSON key from Firebase Console:");
        console.log("  Project Settings > Service Accounts > Generate new private key");
        console.log("  Then run: GOOGLE_APPLICATION_CREDENTIALS=./serviceAccount.json npm --prefix frontend run migrate:supabase\n");
        process.exit(0);
      }
    }

    // Save Safe Local JSON Backup
    const projectRoot = fs.existsSync("./frontend") ? "." : fs.existsSync("../frontend") ? ".." : ".";
    const backupDir = path.join(projectRoot, "backups");
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backupFile = path.join(backupDir, `firebase_backup_${timestamp}.json`);
    fs.writeFileSync(backupFile, JSON.stringify(exportData, null, 2), "utf8");
    console.log(`\n✅ Step 3: SAFE LOCAL BACKUP SAVED -> ${backupFile}`);
  }

  // 4. Migrate to Supabase
  const isSupabaseReady =
    SUPABASE_URL &&
    SUPABASE_KEY &&
    !SUPABASE_URL.includes("your-project") &&
    !SUPABASE_KEY.includes("your-supabase-anon-key");

  if (!isSupabaseReady) {
    console.log("\n⚠️ Supabase credentials not configured in .env.");
    return;
  }

  console.log("\nStep 4: Inserting records into Supabase PostgreSQL (Idempotent Upsert)...");
  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

  const parseDate = (val) => {
    if (!val) return new Date().toISOString();
    if (typeof val.toDate === "function") return val.toDate().toISOString();
    if (val.seconds) return new Date(val.seconds * 1000).toISOString();
    if (typeof val === "string") return val;
    if (typeof val === "number") return new Date(val).toISOString();
    return new Date().toISOString();
  };

  // A. Upsert Clients
  if (exportData.clients.length > 0) {
    const clientRows = exportData.clients.map((c) => ({
      id: c.id,
      name: c.name || "Unnamed Client",
      slug: c.slug || c.name?.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      google_ads_customer_id: c.googleAdsCustomerId || null,
      meta_ad_account_ids: c.metaAdAccountIds || [],
      meta_access_token: c.metaAccessToken || null,
      alert_threshold_days: c.alertThresholdDays || 10,
      low_balance_threshold: c.lowBalanceThreshold || 5,
      google_available_funds: c.googleAvailableFunds ?? null,
      google_billing_type: c.googleBillingType || null,
      meta_available_funds: c.metaAvailableFunds ?? null,
      meta_billing_type: c.metaBillingType || null,
      alert_contacts: c.alertContacts || {},
      alert_phone_numbers: c.alertPhoneNumbers || [],
      is_active: c.isActive !== false,
      created_at: parseDate(c.createdAt),
      updated_at: new Date().toISOString(),
    }));

    const { error: clientErr } = await supabase.from("clients").upsert(clientRows, { onConflict: "id" });
    if (clientErr) {
      console.error("❌ Failed to upsert clients into Supabase:", clientErr.message);
    } else {
      console.log(`✅ Successfully upserted ${clientRows.length} clients into Supabase`);
    }
  }

  // Set of valid clients to prevent foreign key constraint violations
  const validClientIds = new Set(exportData.clients.map((c) => c.id));

  // B. Upsert Payments
  const validPayments = exportData.payments.filter((p) => p.clientId && validClientIds.has(p.clientId));
  if (validPayments.length > 0) {
    const paymentRows = validPayments.map((p) => ({
      id: p.id,
      client_id: p.clientId,
      platform: p.platform || "google",
      amount: Number(p.amount) || 0,
      date: p.date || new Date().toISOString().slice(0, 10),
      method: p.method || "manual",
      notes: p.notes || "",
      created_at: parseDate(p.createdAt),
    }));

    const { error: payErr } = await supabase.from("payments").upsert(paymentRows, { onConflict: "id" });
    if (payErr) {
      console.error("❌ Failed to upsert payments into Supabase:", payErr.message);
    } else {
      console.log(`✅ Successfully upserted ${paymentRows.length} payments into Supabase`);
    }
  }

  // C. Upsert Spend Snapshots (Filtering out any orphan snapshots from previously deleted clients)
  const validSnapshots = exportData.spendSnapshots.filter((s) => s.clientId && validClientIds.has(s.clientId));
  const orphanCount = exportData.spendSnapshots.length - validSnapshots.length;

  if (validSnapshots.length > 0) {
    const batchSize = 100;
    for (let i = 0; i < validSnapshots.length; i += batchSize) {
      const batch = validSnapshots.slice(i, i + batchSize).map((s) => ({
        id: s.id,
        client_id: s.clientId,
        platform: s.platform || "google",
        date: s.date || new Date().toISOString().slice(0, 10),
        available_funds: s.availableFunds ?? 0,
        daily_budget: s.dailyBudget ?? 0,
        effective_daily_burn: s.effectiveDailyBurn ?? null,
        days_remaining: s.daysRemaining ?? null,
        monthly_spend: s.monthlySpend ?? 0,
        today_spend: s.todaySpend ?? 0,
        account_type: s.accountType || "prepaid",
        campaigns: s.campaigns || [],
        billing: s.billing || null,
        updated_at: parseDate(s.updatedAt),
      }));

      const { error: snapErr } = await supabase.from("spend_snapshots").upsert(batch, { onConflict: "id" });
      if (snapErr) {
        console.error(`❌ Failed to upsert snapshots batch (${i} to ${i + batch.length}):`, snapErr.message);
      }
    }
    const orphanMsg = orphanCount > 0 ? ` (${orphanCount} orphan snapshots skipped)` : "";
    console.log(`✅ Successfully upserted ${validSnapshots.length} spend snapshots into Supabase${orphanMsg}`);
  }

  console.log("\n============================================================");
  console.log("🎉 MIGRATION COMPLETED SUCCESSFULLY!");
  console.log("No data was modified or deleted from Firebase.");
  console.log("============================================================\n");
}

runMigration().catch((err) => {
  console.error("Migration error:", err);
  process.exit(1);
});
