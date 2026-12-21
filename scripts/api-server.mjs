import http from "http";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { handlePlanRequest } from "./keywordPlanner.mjs";
import { loadRunway } from "./runwayStatus.mjs";
import { loadClientFunds } from "./clientFunds.mjs";
import { evaluateBudgetAlerts, pruneLogs, MAX_LOGS } from "./budgetAlerts.mjs";
import { todayIST } from "./budgetThreshold.mjs";
import { handleIntegrationRequest } from "./integrations.mjs";

// Runway feed cache: syncs land every 3 hours, so a minute-old answer costs
// nothing and spares Supabase a query per trackr dashboard load.
const RUNWAY_CACHE_MS = 60 * 1000;
let runwayCache = null;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");

// Load environment variables
for (const envFile of [".env", "functions/.env", "frontend/.env"]) {
  const fullPath = path.join(projectRoot, envFile);
  if (fs.existsSync(fullPath) && typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile(fullPath);
    } catch (_) { }
  }
}

const PORT = parseInt(process.env.API_PORT || process.env.PORT || "4000", 10);
const SUPABASE_URL = process.env.SUPABASE_URL || "https://your-project-ref.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY || process.env.VITE_SUPABASE_ANON_KEY;

function sendJson(res, statusCode, data) {
  const payload = JSON.stringify(data);
  res.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, x-api-key",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  });
  res.end(payload);
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 5 * 1024 * 1024) {
        // 5MB limit
        reject(new Error("Payload too large"));
      }
    });
    req.on("end", () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

// Fails closed: with no FUNDS_TRACKER_API_KEY set, nothing is authorized.
function verifyAuth(req, urlObj) {
  const apiKey = process.env.FUNDS_TRACKER_API_KEY;
  if (!apiKey) return false;
  const headerKey = req.headers["x-api-key"];
  const authHeader = req.headers["authorization"] || "";
  const bearerKey = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const queryKey = urlObj.searchParams.get("api_key");

  const providedKey = headerKey || bearerKey || queryKey;
  return Boolean(providedKey) && providedKey === apiKey;
}

// Resolves the signed-in Supabase user from the bearer token and returns their
// active team_members row, or null when the token is missing or invalid.
async function getCallerMember(req) {
  const authHeader = req.headers["authorization"] || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return null;
  try {
    const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
    });
    if (!userRes.ok) return null;
    const email = String((await userRes.json()).email || "").trim().toLowerCase();
    if (!email) return null;
    const rows = await (await fetchSupabase(
      `/team_members?email=eq.${encodeURIComponent(email)}&status=eq.active&select=email,role`
    )).json();
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch {
    return null;
  }
}

async function fetchSupabase(endpoint, options = {}) {
  const url = `${SUPABASE_URL}/rest/v1${endpoint}`;
  const headers = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    "Content-Type": "application/json",
    Prefer: "return=representation",
    ...options.headers,
  };
  return fetch(url, { ...options, headers });
}

const BUDGET_ALERT_RECIPIENTS = [
  "user4@example.com",
  "user5@example.com",
  "user3@example.com",
  "user6@example.com",
  "user7@example.com",
];

async function sendZeptoMail({ subject, html }) {
  const token = process.env.ZEPTOMAIL_SEND_MAIL_TOKEN;
  if (!token) return false;
  const res = await fetch("https://api.zeptomail.com/v1.1/email", {
    method: "POST",
    signal: AbortSignal.timeout(10000),
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: token.startsWith("Zoho-enczapikey ") ? token : `Zoho-enczapikey ${token}`,
    },
    body: JSON.stringify({
      from: {
        address: process.env.ZEPTOMAIL_FROM_EMAIL || "user2@example.com",
        name: process.env.ZEPTOMAIL_FROM_NAME || "Example Agency Budget Alerts",
      },
      to: BUDGET_ALERT_RECIPIENTS.map((r) => ({ email_address: { address: r, name: r.split("@")[0] } })),
      subject,
      htmlbody: html,
    }),
  });
  return res.ok;
}

async function budgetStatus(clientId) {
  return evaluateBudgetAlerts(clientId, { fetchSupabase, sendMail: sendZeptoMail });
}

const server = http.createServer(async (req, res) => {
  // CORS Preflight
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, x-api-key",
      "Access-Control-Max-Age": "86400",
    });
    res.end();
    return;
  }

  const urlObj = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = urlObj.pathname;

  try {
    // Read-only integration API for the Workspace; has its own key and ignores every other path.
    if (await handleIntegrationRequest(req, urlObj, { fetchSupabase, sendJson, res, apiKey: process.env.INTEGRATION_API_KEY })) {
      return;
    }

    // -------------------------------------------------------------------------
    // 1. ZeptoMail Proxy (/api/zeptomail/*)
    // -------------------------------------------------------------------------
    if (pathname.startsWith("/api/zeptomail/")) {
      const targetSubPath = pathname.replace(/^\/api\/zeptomail\//, "");
      const zeptoTargetUrl = `https://api.zeptomail.com/${targetSubPath}${urlObj.search}`;

      const rawBody = await new Promise((resolve, reject) => {
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => resolve(Buffer.concat(chunks)));
        req.on("error", reject);
      });

      const forwardHeaders = {
        "Content-Type": req.headers["content-type"] || "application/json",
        Accept: req.headers["accept"] || "application/json",
      };
      if (req.headers["authorization"]) {
        forwardHeaders["Authorization"] = req.headers["authorization"];
      } else if (process.env.ZEPTOMAIL_SEND_MAIL_TOKEN) {
        forwardHeaders["Authorization"] = `Zoho-enczapikey ${process.env.ZEPTOMAIL_SEND_MAIL_TOKEN}`;
      }

      const zeptoRes = await fetch(zeptoTargetUrl, {
        method: req.method,
        headers: forwardHeaders,
        body: rawBody.length > 0 ? rawBody : undefined,
      });

      const resContentType = zeptoRes.headers.get("content-type") || "application/json";
      const resBody = await zeptoRes.text();
      res.writeHead(zeptoRes.status, {
        "Content-Type": resContentType,
        "Access-Control-Allow-Origin": "*",
      });
      res.end(resBody);
      return;
    }

    // -------------------------------------------------------------------------
    // 1b. Keyword & Budget Planner Endpoint (/api/plan)
    // -------------------------------------------------------------------------
    if (pathname === "/api/plan" && req.method === "POST") {
      const body = await parseJsonBody(req).catch(() => null);
      if (!body) {
        sendJson(res, 400, { error: "Invalid JSON." });
        return;
      }
      const { status, data } = await handlePlanRequest(body);
      sendJson(res, status, data);
      return;
    }

    // -------------------------------------------------------------------------
    // 2. Trigger Sync Endpoint (/api/trigger-sync)
    // -------------------------------------------------------------------------
    if (pathname === "/api/trigger-sync" && req.method === "POST") {
      console.log("\n⚡ [API Server] Manual Sync Requested!");
      const scriptPath = path.join(projectRoot, "scripts", "sync-all-supabase.mjs");

      const child = spawn("node", [scriptPath], {
        cwd: projectRoot,
        stdio: "inherit",
        env: process.env,
      });

      child.on("close", (code) => {
        if (code === 0) {
          console.log("✅ [API Server] Manual Sync finished successfully.");
          sendJson(res, 200, { success: true, message: "Sync completed successfully" });
        } else {
          console.warn(`⚠️ [API Server] Sync exited with code ${code}`);
          sendJson(res, 200, { success: true, warning: true, code });
        }
      });

      child.on("error", (err) => {
        console.error("❌ [API Server] Failed to execute sync:", err);
        sendJson(res, 500, { success: false, error: err.message });
      });
      return;
    }

    // -------------------------------------------------------------------------
    // 2b. Request Access Endpoint (/api/request-access) - Public
    // -------------------------------------------------------------------------
    if (pathname === "/api/request-access" && req.method === "POST") {
      const body = await parseJsonBody(req).catch(() => ({}));
      const { name, email, role } = body;
      const cleanEmail = (email || "").trim().toLowerCase();
      const cleanName = (name || "").trim() || cleanEmail.split("@")[0];
      const cleanRole = (role || "").trim() || "Account Manager";

      if (!cleanEmail || !cleanEmail.includes("@")) {
        sendJson(res, 400, { success: false, error: "Valid email address is required." });
        return;
      }

      console.log(`\n🔔 [API Server] Access Request received from: ${cleanName} (${cleanEmail}) [${cleanRole}]`);

      const nowIso = new Date().toISOString();
      const record = {
        name: cleanName,
        email: cleanEmail,
        role: cleanRole,
        status: "pending",
        invited_by: "Self-Requested",
        updated_at: nowIso,
      };

      // 1. Persist to public.team_members in Supabase
      let dbSaved = false;
      try {
        const insertRes = await fetchSupabase("/team_members", {
          method: "POST",
          headers: {
            Prefer: "resolution=merge-duplicates,return=representation",
          },
          body: JSON.stringify(record),
        });
        if (insertRes.ok) {
          dbSaved = true;
          console.log(`✅ [API Server] Saved pending access request for ${cleanEmail} in team_members.`);
        } else {
          const errText = await insertRes.text();
          console.warn(`⚠️ [API Server] team_members write returned ${insertRes.status}:`, errText);
        }
      } catch (err) {
        console.warn("⚠️ [API Server] Failed to insert into team_members:", err.message);
      }

      // 2. Dispatch notification email to all management team members via ZeptoMail
      const zeptoToken = process.env.ZEPTOMAIL_SEND_MAIL_TOKEN;
      const senderEmail = process.env.ZEPTOMAIL_FROM_EMAIL || "user2@example.com";
      const senderName = process.env.ZEPTOMAIL_FROM_NAME || "Example Agency Budget Alerts";

      const recipients = [
        "user4@example.com",
        "user5@example.com",
        "user3@example.com",
        "user6@example.com",
        "user7@example.com",
      ];

      const htmlBody = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; padding: 24px; max-width: 580px; margin: 0 auto; border: 2px solid #111827; border-radius: 8px; background: #ffffff; color: #111827;">
          <div style="background-color: #ffc61a; padding: 14px 18px; border-radius: 6px; border: 2px solid #111827; margin-bottom: 20px;">
            <span style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px; color: #111827;">
              SpendFlow &bull; Access Approval Request
            </span>
            <h1 style="margin: 4px 0 0 0; font-size: 18px; font-weight: 800; text-transform: uppercase; color: #111827;">
              New Staff Access Request
            </h1>
          </div>

          <p style="font-size: 14px; color: #374151; margin: 0 0 16px 0;">
            A staff member has requested access to the <strong>Example Agency Funds Tracker (SpendFlow)</strong> dashboard:
          </p>

          <div style="background-color: #f9fafb; border: 1.5px solid #111827; padding: 16px; border-radius: 6px; margin: 0 0 20px 0; font-size: 13px;">
            <div style="margin-bottom: 8px;"><strong>Full Name:</strong> ${cleanName}</div>
            <div style="margin-bottom: 8px;"><strong>Work Email:</strong> <code style="background: #e5e7eb; padding: 2px 6px; border-radius: 4px;">${cleanEmail}</code></div>
            <div style="margin-bottom: 8px;"><strong>Requested Role:</strong> <span style="background: #ffc61a; font-weight: 700; padding: 2px 8px; border-radius: 4px; border: 1px solid #111827;">${cleanRole}</span></div>
            <div><strong>Request Time:</strong> ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</div>
          </div>

          <p style="font-size: 13px; color: #374151; margin: 0 0 20px 0;">
            To review, approve, or reject this request, go to the <strong>Settings &gt; Team Members</strong> panel in the dashboard:
          </p>

          <div style="text-align: center; margin: 24px 0;">
            <a href="https://spendflow.example.com/settings" target="_blank" style="display: inline-block; background-color: #ffc61a; color: #111827; text-decoration: none; font-weight: 800; font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; padding: 12px 24px; border-radius: 6px; border: 2px solid #111827; box-shadow: 3px 3px 0px #111827;">
              Review &amp; Approve in Settings &rarr;
            </a>
          </div>

          <p style="font-size: 11px; color: #9ca3af; margin: 24px 0 0 0; text-align: center; border-top: 1px solid #e5e7eb; padding-top: 12px;">
            Example Agency Funds Tracker &bull; Automated Staff Access Controller
          </p>
        </div>
      `;

      let emailSent = false;
      if (zeptoToken) {
        try {
          const payload = {
            from: { address: senderEmail, name: senderName },
            to: recipients.map((r) => ({ email_address: { address: r, name: r.split("@")[0] } })),
            subject: `🔔 Staff Access Request: ${cleanName} (${cleanRole})`,
            htmlbody: htmlBody,
          };
          const zeptoRes = await fetch("https://api.zeptomail.com/v1.1/email", {
            method: "POST",
            headers: {
              Accept: "application/json",
              "Content-Type": "application/json",
              Authorization: zeptoToken.startsWith("Zoho-enczapikey ") ? zeptoToken : `Zoho-enczapikey ${zeptoToken}`,
            },
            body: JSON.stringify(payload),
          });
          emailSent = zeptoRes.ok;
          if (emailSent) {
            console.log(`✅ [API Server] Access request email dispatched to ${recipients.join(", ")}`);
          } else {
            const zData = await zeptoRes.text();
            console.warn(`⚠️ [API Server] ZeptoMail dispatch returned ${zeptoRes.status}:`, zData);
          }
        } catch (zErr) {
          console.warn("⚠️ [API Server] Could not send ZeptoMail alert:", zErr.message);
        }
      }

      sendJson(res, 200, {
        success: true,
        dbSaved,
        emailSent,
        message: "Access request registered successfully. Management team has been notified.",
      });
      return;
    }

    // -------------------------------------------------------------------------
    // 2c. Team Members API (/api/team-members)
    // -------------------------------------------------------------------------
    if (pathname === "/api/team-members" && req.method === "GET") {
      if (!(await getCallerMember(req))) {
        sendJson(res, 401, { success: false, error: "Sign in to view the team." });
        return;
      }
      try {
        const sbRes = await fetchSupabase("/team_members?order=created_at.desc");
        const rows = await sbRes.json();
        if (Array.isArray(rows)) {
          sendJson(res, 200, { success: true, data: rows });
          return;
        }
      } catch (err) {
        console.warn("⚠️ [API Server] Failed to fetch team_members:", err.message);
      }
      sendJson(res, 200, { success: true, data: [] });
      return;
    }

    if (pathname === "/api/team-members" && req.method === "POST") {
      const caller = await getCallerMember(req);
      if (!caller) {
        sendJson(res, 401, { success: false, error: "Sign in required." });
        return;
      }
      if (caller.role !== "Admin") {
        sendJson(res, 403, { success: false, error: "Only admins can change the team." });
        return;
      }
      const body = await parseJsonBody(req).catch(() => ({}));
      const normEmail = (body.email || "").trim().toLowerCase();
      if (!normEmail || !normEmail.includes("@")) {
        sendJson(res, 400, { success: false, error: "Valid email is required" });
        return;
      }
      const record = {
        name: (body.name || "").trim() || normEmail.split("@")[0],
        email: normEmail,
        role: body.role || "Account Manager",
        status: body.status || "active",
        invited_by: body.invitedBy || body.invited_by || null,
        updated_at: new Date().toISOString(),
      };
      try {
        const sbRes = await fetchSupabase("/team_members", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=representation" },
          body: JSON.stringify(record),
        });
        const saved = await sbRes.json();
        sendJson(res, 200, { success: true, data: saved });
        return;
      } catch (err) {
        sendJson(res, 500, { success: false, error: err.message });
        return;
      }
    }

    if (pathname === "/api/team-members" && req.method === "DELETE") {
      const caller = await getCallerMember(req);
      if (!caller) {
        sendJson(res, 401, { success: false, error: "Sign in required." });
        return;
      }
      if (caller.role !== "Admin") {
        sendJson(res, 403, { success: false, error: "Only admins can change the team." });
        return;
      }
      const body = await parseJsonBody(req).catch(() => ({}));
      const email = (body.email || urlObj.searchParams.get("email") || "").trim().toLowerCase();
      if (!email) {
        sendJson(res, 400, { success: false, error: "Email is required" });
        return;
      }
      try {
        await fetchSupabase(`/team_members?email=eq.${encodeURIComponent(email)}`, {
          method: "DELETE",
        });
        sendJson(res, 200, { success: true });
        return;
      } catch (err) {
        sendJson(res, 500, { success: false, error: err.message });
        return;
      }
    }

    // -------------------------------------------------------------------------
    // Runway feed for trackr (/api/runway-status) - Public, read-only.
    // Outside /api/v1/ on purpose: trackr's browser can't hold the API key.
    // Exposes only ad-account IDs, name hashes and days remaining.
    // -------------------------------------------------------------------------
    if (pathname === "/api/runway-status" && req.method === "GET") {
      try {
        if (!runwayCache || Date.now() - runwayCache.at > RUNWAY_CACHE_MS) {
          runwayCache = { at: Date.now(), data: await loadRunway(fetchSupabase) };
        }
        sendJson(res, 200, runwayCache.data);
      } catch (error) {
        console.error("runway-status failed:", error);
        sendJson(res, 500, { error: "Failed to load runway status" });
      }
      return;
    }

    // -------------------------------------------------------------------------
    // 3. Health Check (/api/v1/health) - Public
    // -------------------------------------------------------------------------
    if (pathname === "/api/v1/health" && req.method === "GET") {
      let supabaseConnected = false;
      try {
        const sbRes = await fetchSupabase("/clients?limit=1&select=id");
        supabaseConnected = sbRes.ok;
      } catch (_) { }

      sendJson(res, 200, {
        status: "ok",
        service: "SpendFlow REST API",
        version: "1.0.0",
        timestamp: new Date().toISOString(),
        supabaseConnected,
      });
      return;
    }

    // Auth gate for protected /api/v1/* routes
    if (pathname.startsWith("/api/v1/")) {
      if (!verifyAuth(req, urlObj)) {
        sendJson(res, 401, { error: "Unauthorized: Invalid or missing API key." });
        return;
      }
    }

    // -------------------------------------------------------------------------
    // One client's funds for the trackr dashboard (/api/v1/client-funds)
    // -------------------------------------------------------------------------
    if (pathname === "/api/v1/client-funds" && req.method === "GET") {
      // The fallback API key is committed to the repo, so it must not unlock balances.
      if (!process.env.FUNDS_TRACKER_API_KEY) {
        sendJson(res, 503, { error: "FUNDS_TRACKER_API_KEY is not configured on this server." });
        return;
      }
      if (!verifyAuth(req, urlObj)) {
        sendJson(res, 401, { error: "Unauthorized: Invalid or missing API key." });
        return;
      }
      try {
        const q = urlObj.searchParams;
        sendJson(res, 200, await loadClientFunds(fetchSupabase, {
          google: q.get("google"),
          meta: q.get("meta"),
          names: q.getAll("name"),
        }));
      } catch (error) {
        console.error("client-funds failed:", error);
        sendJson(res, 500, { error: "Failed to load client funds" });
      }
      return;
    }

    // -------------------------------------------------------------------------
    // 4. Agency Overview (/api/v1/overview)
    // -------------------------------------------------------------------------
    if (pathname === "/api/v1/overview" && req.method === "GET") {
      const clientsRes = await fetchSupabase("/clients?select=*");
      if (!clientsRes.ok) {
        sendJson(res, 502, { error: "Failed to query Supabase clients" });
        return;
      }
      const rawClients = await clientsRes.json();
      const clients = (Array.isArray(rawClients) ? rawClients : []).filter(
        (c) =>
          c.id !== "tquepBzryPy1EMrdAtCD" &&
          !c.slug?.includes("deprecated") &&
          !c.name?.toLowerCase().includes("duplicate")
      );

      let totalAvailableFunds = 0;
      let totalDailyBudget = 0;
      let criticalCount = 0;
      let warningCount = 0;
      let healthyCount = 0;
      const criticalClients = [];

      for (const c of clients) {
        const googleFunds = Number(c.google_available_funds) || 0;
        const metaFunds = Number(c.meta_available_funds) || 0;
        const availableFunds = googleFunds + metaFunds;
        totalAvailableFunds += availableFunds;

        const dailyBudget = Number(c.daily_budget) || 0;
        totalDailyBudget += dailyBudget;

        const lowThresh = Number(c.low_balance_threshold) || 5;
        const warnThresh = Number(c.alert_threshold_days) || 10;
        const daysRemaining = dailyBudget > 0 ? availableFunds / dailyBudget : 999;

        if (daysRemaining <= lowThresh) {
          criticalCount++;
          criticalClients.push({
            id: c.id,
            name: c.name,
            daysRemaining: Math.round(daysRemaining * 10) / 10,
            availableFunds,
            dailyBudget,
          });
        } else if (daysRemaining <= warnThresh) {
          warningCount++;
        } else {
          healthyCount++;
        }
      }

      sendJson(res, 200, {
        summary: {
          totalAvailableFunds: Math.round(totalAvailableFunds),
          totalDailyBudget: Math.round(totalDailyBudget),
          estimatedDaysOfRunway: totalDailyBudget > 0 ? Math.round((totalAvailableFunds / totalDailyBudget) * 10) / 10 : 0,
        },
        counts: {
          total: clients.length,
          active: clients.filter((c) => c.is_active !== false).length,
          critical: criticalCount,
          warning: warningCount,
          healthy: healthyCount,
        },
        criticalClients,
        generatedAt: new Date().toISOString(),
      });
      return;
    }

    // -------------------------------------------------------------------------
    // 5. List Clients (/api/v1/clients)
    // -------------------------------------------------------------------------
    if (pathname === "/api/v1/clients" && req.method === "GET") {
      let sbQuery = "/clients?select=*&order=name.asc";
      const statusParam = urlObj.searchParams.get("status");
      const searchParam = urlObj.searchParams.get("search");

      if (statusParam === "active") sbQuery += "&is_active=eq.true";
      else if (statusParam === "deactivated") sbQuery += "&is_active=eq.false";
      if (searchParam) sbQuery += `&name=ilike.*${encodeURIComponent(searchParam)}*`;

      const clientsRes = await fetchSupabase(sbQuery);
      if (!clientsRes.ok) {
        sendJson(res, 502, { error: "Failed to list clients" });
        return;
      }
      const rawClients = await clientsRes.json();
      const clients = rawClients
        .filter(
          (c) =>
            c.id !== "tquepBzryPy1EMrdAtCD" &&
            !c.slug?.includes("deprecated") &&
            !c.name?.toLowerCase().includes("duplicate")
        )
        .map((c) => {
        const googleFunds = Number(c.google_available_funds) || 0;
        const metaFunds = Number(c.meta_available_funds) || 0;
        const availableFunds = googleFunds + metaFunds;
        return {
          id: c.id,
          name: c.name,
          slug: c.slug,
          status: c.status || (c.is_active ? "active" : "deactivated"),
          availableFunds,
          platforms: {
            google: {
              active: !!c.google_ads_customer_id,
              customerId: c.google_ads_customer_id,
              billingType: c.google_billing_type || "prepaid",
              funds: googleFunds,
            },
            meta: {
              active: Array.isArray(c.meta_ad_account_ids) && c.meta_ad_account_ids.length > 0,
              accountIds: c.meta_ad_account_ids || [],
              billingType: c.meta_billing_type || "prepaid",
              funds: metaFunds,
            },
          },
          lastTopUpDate: c.last_top_up_date || null,
          updatedAt: c.updated_at,
        };
      });

      sendJson(res, 200, { total: clients.length, clients });
      return;
    }

    // -------------------------------------------------------------------------
    // 6. Single Client Details (/api/v1/clients/:id)
    // -------------------------------------------------------------------------
    const clientMatch = pathname.match(/^\/api\/v1\/clients\/([^/]+)$/);
    if (clientMatch && req.method === "GET") {
      const clientId = clientMatch[1];
      const clientRes = await fetchSupabase(`/clients?id=eq.${clientId}&select=*`);
      const clients = await clientRes.json();
      if (!clients || clients.length === 0) {
        sendJson(res, 404, { error: `Client not found: ${clientId}` });
        return;
      }
      const client = clients[0];

      // Fetch recent payments
      const paymentsRes = await fetchSupabase(`/payments?client_id=eq.${clientId}&order=date.desc&limit=10&select=*`);
      const payments = paymentsRes.ok ? await paymentsRes.json() : [];

      // Fetch recent spend snapshots
      const snapshotsRes = await fetchSupabase(`/spend_snapshots?client_id=eq.${clientId}&order=date.desc&limit=14&select=*`);
      const snapshots = snapshotsRes.ok ? await snapshotsRes.json() : [];

      sendJson(res, 200, { client, payments, snapshots });
      return;
    }

    // -------------------------------------------------------------------------
    // 7. Update Client (/api/v1/clients/:id)
    // -------------------------------------------------------------------------
    if (clientMatch && req.method === "PATCH") {
      const clientId = clientMatch[1];
      const body = await parseJsonBody(req);
      body.updated_at = new Date().toISOString();

      const updateRes = await fetchSupabase(`/clients?id=eq.${clientId}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });

      if (!updateRes.ok) {
        sendJson(res, 502, { error: "Failed to update client" });
        return;
      }
      sendJson(res, 200, { success: true, updated: clientId });
      return;
    }

    // -------------------------------------------------------------------------
    // 7b. Delete Client (/api/v1/clients/:id)
    // -------------------------------------------------------------------------
    if (clientMatch && req.method === "DELETE") {
      const clientId = clientMatch[1];
      console.log(`🗑️ [API Server] Deleting client ${clientId} and related records...`);
      await fetchSupabase(`/spend_snapshots?client_id=eq.${clientId}`, { method: "DELETE" });
      await fetchSupabase(`/payments?client_id=eq.${clientId}`, { method: "DELETE" });
      await fetchSupabase(`/alerts?client_id=eq.${clientId}`, { method: "DELETE" });
      const delRes = await fetchSupabase(`/clients?id=eq.${clientId}`, { method: "DELETE" });

      if (!delRes.ok) {
        sendJson(res, 502, { error: "Failed to delete client" });
        return;
      }
      sendJson(res, 200, { success: true, deleted: clientId });
      return;
    }

    // -------------------------------------------------------------------------
    // 8. Payments Listing & Recording (/api/v1/payments)
    // -------------------------------------------------------------------------
    if (pathname === "/api/v1/payments" && req.method === "GET") {
      let sbQuery = "/payments?select=*&order=date.desc&limit=50";
      const clientParam = urlObj.searchParams.get("client_id");
      if (clientParam) sbQuery += `&client_id=eq.${clientParam}`;

      const resPayments = await fetchSupabase(sbQuery);
      if (!resPayments.ok) {
        sendJson(res, 502, { error: "Failed to query payments" });
        return;
      }
      const payments = await resPayments.json();
      sendJson(res, 200, { total: payments.length, payments });
      return;
    }

    if (pathname === "/api/v1/payments" && req.method === "POST") {
      const body = await parseJsonBody(req);
      if (!body.client_id || !body.amount || !body.platform) {
        sendJson(res, 400, { error: "Missing required fields: client_id, amount, platform" });
        return;
      }
      if (!["google", "meta"].includes(body.platform) || !(Number(body.amount) > 0)) {
        sendJson(res, 400, { error: "Invalid platform or amount" });
        return;
      }

      const paymentRecord = {
        id: body.id || `pay_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        client_id: body.client_id,
        platform: body.platform,
        amount: Number(body.amount),
        date: body.date || todayIST(),
        method: body.method || "Bank Transfer",
        notes: body.notes || "",
        created_at: new Date().toISOString(),
      };

      const createdBy = body.created_by ? String(body.created_by).slice(0, 120) : null;
      let insertRes = await fetchSupabase("/payments", {
        method: "POST",
        body: JSON.stringify({ ...paymentRecord, created_by: createdBy }),
      });
      if (!insertRes.ok && createdBy) {
        // payments.created_by column not migrated yet: still record the payment.
        insertRes = await fetchSupabase("/payments", { method: "POST", body: JSON.stringify(paymentRecord) });
      }

      if (!insertRes.ok) {
        sendJson(res, 502, { error: "Failed to record payment" });
        return;
      }

      // Update client's available funds
      let availableFunds;
      try {
        const clientRes = await fetchSupabase(`/clients?id=eq.${body.client_id}&select=*`);
        const clients = await clientRes.json();
        if (clients && clients.length > 0) {
          const client = clients[0];
          const updateField = body.platform === "google" ? "google_available_funds" : "meta_available_funds";
          const current =
            client[updateField] == null && body.funds_base != null
              ? Number(body.funds_base) || 0
              : Number(client[updateField]) || 0;
          availableFunds = current + Number(body.amount);
          await fetchSupabase(`/clients?id=eq.${body.client_id}`, {
            method: "PATCH",
            body: JSON.stringify({
              [updateField]: availableFunds,
              last_top_up_date: paymentRecord.date,
              updated_at: new Date().toISOString(),
            }),
          });
        }
      } catch (err) {
        console.warn("Could not update client balance for payment:", err);
      }

      let budget = null;
      try {
        budget = await budgetStatus(body.client_id);
      } catch (err) {
        console.warn("Budget evaluation failed:", err.message);
      }
      sendJson(res, 201, { success: true, payment: paymentRecord, availableFunds, budget });
      return;
    }

    // -------------------------------------------------------------------------
    // 8b. Edit / delete a payment (/api/v1/payments/:id) — adjusts client funds
    // -------------------------------------------------------------------------
    const payMatch = pathname.match(/^\/api\/v1\/payments\/([^/]+)$/);
    if (payMatch && (req.method === "PUT" || req.method === "DELETE")) {
      const payId = encodeURIComponent(payMatch[1]);
      const existingRes = await fetchSupabase(`/payments?id=eq.${payId}&select=*`);
      const existing = existingRes.ok ? (await existingRes.json())[0] : null;
      if (!existing) {
        sendJson(res, 404, { error: "Payment not found" });
        return;
      }

      let newAmount = Number(existing.amount);
      let patch = null;
      let patchBody;
      if (req.method === "PUT") {
        const body = await parseJsonBody(req);
        patchBody = body;
        patch = {};
        if (body.amount !== undefined) {
          newAmount = Number(body.amount);
          if (!Number.isFinite(newAmount) || newAmount <= 0) {
            sendJson(res, 400, { error: "Invalid amount" });
            return;
          }
          patch.amount = newAmount;
        }
        for (const k of ["date", "method", "notes"]) if (body[k] !== undefined) patch[k] = body[k];
        const upRes = await fetchSupabase(`/payments?id=eq.${payId}`, { method: "PATCH", body: JSON.stringify(patch) });
        if (!upRes.ok) {
          sendJson(res, 502, { error: "Failed to update payment" });
          return;
        }
      } else {
        const delRes = await fetchSupabase(`/payments?id=eq.${payId}`, { method: "DELETE" });
        if (!delRes.ok) {
          sendJson(res, 502, { error: "Failed to delete payment" });
          return;
        }
        newAmount = 0;
      }

      const diff = newAmount - Number(existing.amount);
      let availableFunds;
      if (diff !== 0) {
        const field = existing.platform === "google" ? "google_available_funds" : "meta_available_funds";
        const cRes = await fetchSupabase(`/clients?id=eq.${encodeURIComponent(existing.client_id)}&select=${field}`);
        const c = cRes.ok ? (await cRes.json())[0] : null;
        if (c) {
          const fundsBase =
            c[field] == null
              ? Number(urlObj.searchParams.get("funds_base") ?? patchBody?.funds_base) || 0
              : Number(c[field]) || 0;
          availableFunds = Math.max(0, fundsBase + diff);
          await fetchSupabase(`/clients?id=eq.${encodeURIComponent(existing.client_id)}`, {
            method: "PATCH",
            body: JSON.stringify({ [field]: availableFunds, updated_at: new Date().toISOString() }),
          });
        }
      }

      let budget = null;
      try {
        budget = await budgetStatus(existing.client_id);
      } catch (err) {
        console.warn("Budget evaluation failed:", err.message);
      }
      sendJson(res, 200, { success: true, platform: existing.platform, availableFunds, budget });
      return;
    }

    // -------------------------------------------------------------------------
    // 8c. Budget thresholds, history and status
    // -------------------------------------------------------------------------
    const budgetMatch = pathname.match(/^\/api\/v1\/clients\/([^/]+)\/(budget|budget-logs|budget-thresholds)$/);
    if (budgetMatch) {
      const clientId = budgetMatch[1];
      const kind = budgetMatch[2];

      if (kind === "budget" && req.method === "GET") {
        sendJson(res, 200, { budget: await budgetStatus(clientId) });
        return;
      }

      if (kind === "budget-logs" && req.method === "GET") {
        const lRes = await fetchSupabase(
          `/budget_threshold_logs?client_id=eq.${encodeURIComponent(clientId)}&select=*&order=created_at.desc&limit=${MAX_LOGS}`
        );
        if (!lRes.ok) {
          sendJson(res, 502, { error: "Failed to load threshold history" });
          return;
        }
        sendJson(res, 200, { logs: await lRes.json() });
        return;
      }

      if (kind === "budget-thresholds" && req.method === "PUT") {
        const body = await parseJsonBody(req);
        const validCap = (v) => v === null || (Number.isFinite(Number(v)) && Number(v) >= 0);
        for (const k of ["google", "meta"]) {
          if (body[k] !== undefined && !validCap(body[k])) {
            sendJson(res, 400, { error: `Invalid ${k} threshold` });
            return;
          }
        }
        if (body.warnPercent !== undefined && !(Number(body.warnPercent) >= 1 && Number(body.warnPercent) <= 100)) {
          sendJson(res, 400, { error: "warnPercent must be between 1 and 100" });
          return;
        }

        const cRes = await fetchSupabase(`/clients?id=eq.${encodeURIComponent(clientId)}&select=*`);
        const client = cRes.ok ? (await cRes.json())[0] : null;
        if (!client) {
          sendJson(res, 404, { error: "Client not found" });
          return;
        }

        const update = { updated_at: new Date().toISOString() };
        const now = Date.now();
        const newLogs = [];
        for (const platform of ["google", "meta"]) {
          if (body[platform] === undefined) continue;
          const col = `${platform}_budget_threshold`;
          const oldVal = client[col] == null ? null : Number(client[col]);
          const newVal = body[platform] === null ? null : Number(body[platform]);
          if (oldVal === newVal) continue;
          update[col] = newVal;
          newLogs.push({
            id: `bl_${now}_${platform}_${Math.random().toString(36).slice(2, 6)}`,
            client_id: clientId,
            platform,
            old_value: oldVal,
            new_value: newVal,
            changed_by: String(body.changedBy || "staff").slice(0, 120),
            created_at: new Date(now).toISOString(),
          });
        }
        if (body.warnPercent !== undefined) update.budget_warn_percent = Number(body.warnPercent);

        const upRes = await fetchSupabase(`/clients?id=eq.${encodeURIComponent(clientId)}`, {
          method: "PATCH",
          body: JSON.stringify(update),
        });
        if (!upRes.ok) {
          sendJson(res, 502, { error: "Failed to save thresholds (has the budget_thresholds.sql migration been run?)" });
          return;
        }

        if (newLogs.length) {
          await fetchSupabase("/budget_threshold_logs", { method: "POST", body: JSON.stringify(newLogs) });
          const allRes = await fetchSupabase(
            `/budget_threshold_logs?client_id=eq.${encodeURIComponent(clientId)}&select=id,created_at`
          );
          if (allRes.ok) {
            const all = await allRes.json();
            const keep = new Set(pruneLogs(all, MAX_LOGS).map((l) => l.id));
            const drop = all.filter((l) => !keep.has(l.id)).map((l) => l.id);
            if (drop.length) {
              await fetchSupabase(`/budget_threshold_logs?id=in.(${drop.map(encodeURIComponent).join(",")})`, {
                method: "DELETE",
              });
            }
          }
        }

        // Reset dedupe when a cap changes so a lowered cap alerts immediately.
        if (newLogs.length) {
          const state = { ...(client.budget_alert_state || {}) };
          for (const l of newLogs) delete state[l.platform];
          await fetchSupabase(`/clients?id=eq.${encodeURIComponent(clientId)}`, {
            method: "PATCH",
            body: JSON.stringify({ budget_alert_state: state }),
          });
        }

        // Reply first: alert emails must not keep the save dialog waiting.
        sendJson(res, 200, { success: true });
        budgetStatus(clientId).catch((err) => console.warn("Budget evaluation failed:", err.message));
        return;
      }
    }

    // -------------------------------------------------------------------------
    // 9. Trigger Platform Sync (/api/v1/sync)
    // -------------------------------------------------------------------------
    if (pathname === "/api/v1/sync" && req.method === "POST") {
      const scriptPath = path.join(projectRoot, "scripts", "sync-all-supabase.mjs");
      spawn("node", [scriptPath], {
        cwd: projectRoot,
        detached: true,
        stdio: "ignore",
        env: process.env,
      }).unref();

      sendJson(res, 202, { success: true, message: "Sync job initiated asynchronously." });
      return;
    }

    // -------------------------------------------------------------------------
    // 10. Reports (/api/v1/reports/digest, /api/v1/reports/monthly)
    // -------------------------------------------------------------------------
    if (pathname === "/api/v1/reports/digest" && req.method === "POST") {
      const scriptPath = path.join(projectRoot, "scripts", "send-scheduled-reports.mjs");
      spawn("node", [scriptPath, "daily"], {
        cwd: projectRoot,
        detached: true,
        stdio: "ignore",
        env: process.env,
      }).unref();

      sendJson(res, 202, { success: true, message: "Daily digest dispatch job initiated." });
      return;
    }

    if (pathname === "/api/v1/reports/monthly" && req.method === "POST") {
      const scriptPath = path.join(projectRoot, "scripts", "send-scheduled-reports.mjs");
      spawn("node", [scriptPath, "monthly"], {
        cwd: projectRoot,
        detached: true,
        stdio: "ignore",
        env: process.env,
      }).unref();

      sendJson(res, 202, { success: true, message: "Monthly reports dispatch job initiated." });
      return;
    }

    // -------------------------------------------------------------------------
    // 11. WhatsApp Cloud Alert Dispatch / Test (/api/v1/alerts/whatsapp)
    // -------------------------------------------------------------------------
    if (pathname === "/api/v1/alerts/whatsapp" && req.method === "POST") {
      const body = await parseJsonBody(req);
      const { phone, clientName, platform, availableFunds, dailyBudget, daysRemaining, templateName } = body;

      if (!phone) {
        sendJson(res, 400, { error: "Missing required parameter: 'phone'" });
        return;
      }

      try {
        const { sendLowBalanceWhatsAppAlert } = await import("./whatsappCloud.mjs");
        const waResult = await sendLowBalanceWhatsAppAlert({
          phone,
          clientName: clientName || "Example Agency",
          platform: platform || "Google Ads",
          availableFunds: availableFunds || 15000,
          dailyBudget: dailyBudget || 3000,
          daysRemaining: daysRemaining || 5,
          updatedAt: new Date(),
          templateName,
        });

        sendJson(res, 200, { success: true, result: waResult });
      } catch (err) {
        sendJson(res, 500, { error: "WhatsApp Cloud API Error", message: err.message });
      }
      return;
    }

    // 404 for unhandled routes
    sendJson(res, 404, { error: `Endpoint not found: ${req.method} ${pathname}` });
  } catch (error) {
    console.error("Unhandled error in API Server:", error);
    sendJson(res, 500, { error: "Internal Server Error", message: error.message });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`==================================================`);
  console.log(`🚀 SpendFlow API Server running on http://0.0.0.0:${PORT}`);
  console.log(`🔐 Supabase: ${SUPABASE_URL}`);
  console.log(`==================================================`);
});

