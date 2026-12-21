// scripts/integrations.mjs
//
// Read-only integration API (contract v1) for the Example Agency Workspace, under
// /api/integrations/v1. It has its own key (INTEGRATION_API_KEY), only reads
// from Supabase, selects columns by name and never triggers a sync, a mail or a
// budget alert. The existing /api/v1 API is untouched.

import { timingSafeEqual } from "node:crypto";
import { SNAPSHOT_LOOKBACK_MS } from "./runwayStatus.mjs";
import { evaluateAccount } from "./budgetClassification.mjs";
import { currentMonthKey, monthKey, sumAddedInMonth, usagePercent } from "./budgetThreshold.mjs";

const PREFIX = "/api/integrations/v1";
const MIN_KEY_LENGTH = 32;
const MAX_PAGE_SIZE = 25;
const REFILL_ROWS = 10;
const PAGE_ROWS = 1000; // PostgREST's default max rows per request
const MAX_PAGES = 20;
const CLIENT_ID = /^[A-Za-z0-9_-]{1,64}$/;
const APP_URL = "https://spendflow.example.com";
const PLATFORMS = [
  ["google", "Google Ads"],
  ["meta", "Meta Ads"],
];

const BASE_COLUMNS = [
  "id", "name", "slug", "status", "is_active",
  "google_available_funds", "meta_available_funds", "google_billing_type", "meta_billing_type",
  "alert_threshold_days", "last_top_up_date", "updated_at",
];
const BUDGET_COLUMNS = ["google_budget_threshold", "meta_budget_threshold"];
const SNAPSHOT_COLUMNS =
  "client_id,platform,date,available_funds,daily_budget,effective_daily_burn,days_remaining,today_spend,monthly_spend,account_type,updated_at";

const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
const sum = (values) => {
  const known = values.filter((v) => v !== null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
};
const inr = (v) =>
  v === null ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(v);

const isListed = (c) =>
  c.id !== "tquepBzryPy1EMrdAtCD" && !c.slug?.includes("deprecated") && !c.name?.toLowerCase().includes("duplicate");
const statusOf = (c) => c.status || (c.is_active === false ? "deactivated" : "active");

const shortDate = (iso) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const isOld = (iso, now) => new Date(iso).getTime() < now.getTime() - SNAPSHOT_LOOKBACK_MS;

/**
 * Latest snapshot per platform, whatever its age (as the dashboard shows it), rated by the
 * dashboard's own rules. `old` marks a sync more than a day ago.
 */
function platformView(client, snapshots, now) {
  const month = currentMonthKey(now);
  return PLATFORMS.map(([key, label]) => {
    const latest = snapshots
      .filter((s) => s.client_id === client.id && s.platform === key)
      .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))[0];
    const rated = evaluateAccount(client, key, latest);
    const postpaid = rated ? rated.status === "postpaid" : client[`${key}_billing_type`] === "postpaid";

    return {
      key,
      label,
      postpaid,
      syncedAt: latest?.updated_at ?? null,
      old: latest ? isOld(latest.updated_at, now) : false,
      status: rated?.status ?? null,
      funds: rated && !postpaid ? rated.availableFunds : null,
      days: rated?.daysRemaining ?? null,
      dailyBudget: latest ? num(latest.daily_budget) : null,
      spend: latest && monthKey(latest.date) === month ? num(latest.monthly_spend) : null,
    };
  });
}

/** A warning for figures from an old sync, or undefined when they are all current. */
function oldNote(platforms, only) {
  const synced = platforms.filter((p) => p.syncedAt);
  const old = synced.filter((p) => p.old && (!only || p.key === only));
  if (!old.length) return undefined;
  if (synced.every((p) => p.old)) {
    const newest = synced.map((p) => p.syncedAt).sort((a, b) => new Date(b) - new Date(a))[0];
    return `Old figures: last synced ${shortDate(newest)}`;
  }
  return old.map((p) => `${p.label} last synced ${shortDate(p.syncedAt)}`).join(", ");
}

/** Why there is no countdown. */
function noRunwayReason(client, platforms) {
  if (statusOf(client) === "deactivated") return "Deactivated";
  const synced = platforms.filter((p) => p.syncedAt);
  if (!synced.length) return "Never synced";
  if (synced.some((p) => p.status === "untouched")) return "No active spend";
  if (synced.some((p) => p.status === "zero_funds")) return "No funds, not spending";
  if (synced.every((p) => p.postpaid)) return "Postpaid";
  return "No countdown";
}

/**
 * Lowest runway, with the worst platform rating in the dashboard's priority order. Current
 * platforms decide; old figures are shown only when there are none, and are never rated.
 */
function runway(client, all) {
  const current = all.filter((p) => p.syncedAt && !p.old);
  const platforms = current.length ? current : all;
  const days = platforms.map((p) => p.days).filter((d) => d !== null);
  const value = days.length ? Math.min(...days) : null;
  if (statusOf(client) === "deactivated") return { value, status: "neutral" };
  if (!current.length && all.some((p) => p.syncedAt)) return { value, status: "neutral" };
  const has = (...statuses) => platforms.some((p) => statuses.includes(p.status));
  const status = has("critical")
    ? "critical"
    : has("warning")
      ? "warning"
      : has("untouched")
        ? "neutral"
        : has("healthy")
          ? "good"
          : has("zero_funds")
            ? "neutral"
            : "na";
  return { value, status };
}

export function buildClientList(clients, snapshots, { search = "", page = 1, pageSize = MAX_PAGE_SIZE }, now) {
  const needle = search.trim().toLowerCase();
  const matches = clients.filter((c) => isListed(c) && (!needle || c.name?.toLowerCase().includes(needle)));
  const current = Math.max(1, Math.floor(page) || 1);
  const size = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(pageSize) || MAX_PAGE_SIZE));
  const items = matches.slice((current - 1) * size, current * size).map((c) => {
    const platforms = platformView(c, snapshots, now);
    const { value } = runway(c, platforms);
    const text = value === null ? noRunwayReason(c, platforms) : `${value} days of funds`;
    const synced = platforms.filter((p) => p.syncedAt);
    const allOld = synced.length && synced.every((p) => p.old);
    const newest = synced.map((p) => p.syncedAt).sort((a, b) => new Date(b) - new Date(a))[0];
    return {
      id: c.id,
      name: c.name,
      status: statusOf(c),
      subtitle: allOld ? `${text} · last synced ${shortDate(newest)}` : text,
      ...(c.updated_at ? { updatedAt: c.updated_at } : {}),
    };
  });
  return { items, total: matches.length, page: current, pageSize: size, asOf: now.toISOString() };
}

export function buildClientSummary(client, snapshots, payments, now) {
  const asOf = now.toISOString();
  const month = currentMonthKey(now);
  const platforms = platformView(client, snapshots, now);
  const [google, meta] = platforms;
  const lowest = runway(client, platforms);

  const caps = { google: num(client.google_budget_threshold), meta: num(client.meta_budget_threshold) };
  const combinedCap = caps.google === null && caps.meta === null ? null : (caps.google || 0) + (caps.meta || 0);
  const spent = sum([google.spend, meta.spend]);
  const used = spent !== null && combinedCap > 0 ? Math.round(usagePercent(spent, combinedCap)) : null;

  const metric = (key, label, value, extra) => ({ key, label, value, window: "latest", asOf, sensitivity: "money", ...extra });
  const rupees = { unit: "INR" };
  /** Dates a figure by the oldest sync behind it and carries the warning if that sync is old. */
  const from = (field, only) => {
    const used = platforms.filter((p) => p[field] !== null && (!only || p.key === only));
    const oldest = used.map((p) => p.syncedAt).filter(Boolean).sort((a, b) => new Date(a) - new Date(b))[0];
    const hint = used.length ? oldNote(platforms, only) : undefined;
    return { ...(oldest ? { asOf: oldest } : {}), ...(hint ? { hint } : {}) };
  };
  const runwayNote = oldNote(platforms) ?? (lowest.value === null ? noRunwayReason(client, platforms) : undefined);

  return {
    client: { id: client.id, name: client.name, status: statusOf(client) },
    period: { month },
    metrics: [
      metric("runway_days", "Runway", lowest.value, {
        ...from("days"), ...(runwayNote ? { hint: runwayNote } : {}),
        unit: "days", status: lowest.status, better: "higher", sensitivity: "standard",
      }),
      metric("available_funds", "Available funds", sum(platforms.map((p) => p.funds)), { ...rupees, ...from("funds") }),
      metric("daily_budget", "Daily budget", sum(platforms.map((p) => p.dailyBudget)), { ...rupees, ...from("dailyBudget") }),
      metric("google_spend_mtd", "Google spend", google.spend, { ...rupees, window: "MTD", ...from("spend", "google") }),
      metric("meta_spend_mtd", "Meta spend", meta.spend, { ...rupees, window: "MTD", ...from("spend", "meta") }),
      metric("last_top_up", "Last top-up", client.last_top_up_date || null, { sensitivity: "standard" }),
      metric("budget_used_pct", "Budget used", used, { unit: "%", window: "MTD", ...from("spend") }),
    ],
    sections: [
      {
        type: "kv",
        title: "Platforms",
        sensitivity: "money",
        items: platforms.map((p) => ({
          label: p.label,
          value:
            (p.postpaid
              ? "Postpaid"
              : p.funds === null
                ? "Never synced"
                : `${inr(p.funds)} funds · ${inr(p.dailyBudget)} per day · ${p.days === null ? "—" : `${p.days} days`}`) +
            (p.old ? ` · last synced ${shortDate(p.syncedAt)}` : ""),
        })),
      },
      {
        type: "table",
        title: "Recent refills",
        sensitivity: "money",
        columns: [
          { key: "date", label: "Date" },
          { key: "platform", label: "Platform" },
          { key: "amount", label: "Amount", unit: "INR" },
          { key: "method", label: "Method" },
        ],
        rows: [...payments]
          .sort((a, b) => String(b.date).localeCompare(String(a.date)))
          .slice(0, REFILL_ROWS)
          .map((p) => ({ date: p.date, platform: p.platform, amount: num(p.amount), method: p.method || "" })),
      },
      {
        type: "kv",
        title: "Budget this month",
        sensitivity: "money",
        items: platforms.map((p) => ({
          label: p.label,
          value: `Spent ${inr(p.spend)} · Added ${inr(sumAddedInMonth(payments, p.key, month))} · Cap ${caps[p.key] === null ? "none" : inr(caps[p.key])}`,
        })),
      },
    ],
    sourceUrl: client.slug ? `${APP_URL}/clients/${encodeURIComponent(client.slug)}` : APP_URL,
    asOf,
  };
}

function isAuthorized(authorization, key) {
  if (!key || key.length < MIN_KEY_LENGTH || !authorization) return false;
  const expected = Buffer.from(`Bearer ${key}`);
  const actual = Buffer.from(authorization);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function read(fetchSupabase, endpoint) {
  const res = await fetchSupabase(endpoint);
  if (!res.ok) throw new Error(`query failed: ${endpoint.split("?")[0]} ${res.status ?? ""}`);
  return res.json();
}

async function recentSnapshots(fetchSupabase, now) {
  const since = encodeURIComponent(new Date(now.getTime() - SNAPSHOT_LOOKBACK_MS).toISOString());
  const rows = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const batch = await read(
      fetchSupabase,
      `/spend_snapshots?select=${SNAPSHOT_COLUMNS}&updated_at=gte.${since}&order=updated_at.desc&limit=${PAGE_ROWS}&offset=${page * PAGE_ROWS}`,
    );
    rows.push(...batch);
    if (batch.length < PAGE_ROWS) break;
  }
  return rows;
}

/** The latest sync of each platform for one client, however old. */
async function latestSnapshots(fetchSupabase, clientId) {
  const rows = await Promise.all(
    PLATFORMS.map(([platform]) =>
      read(
        fetchSupabase,
        `/spend_snapshots?client_id=eq.${encodeURIComponent(clientId)}&platform=eq.${platform}&select=${SNAPSHOT_COLUMNS}&order=updated_at.desc&limit=1`,
      ),
    ),
  );
  return rows.flat();
}

async function oneClient(fetchSupabase, id) {
  const query = (columns) => `/clients?id=eq.${id}&select=${columns.join(",")}`;
  try {
    return (await read(fetchSupabase, query([...BASE_COLUMNS, ...BUDGET_COLUMNS])))[0];
  } catch {
    // budget_thresholds.sql may not have been run on this database yet
    return (await read(fetchSupabase, query(BASE_COLUMNS)))[0];
  }
}

/**
 * Handles requests under /api/integrations/v1. Returns false for every other
 * path so the existing server carries on as before.
 */
export async function handleIntegrationRequest(req, urlObj, { fetchSupabase, sendJson, res, apiKey, now = new Date() }) {
  const { pathname, searchParams } = urlObj;
  if (pathname !== PREFIX && !pathname.startsWith(`${PREFIX}/`)) return false;
  const reply = (status, body) => {
    sendJson(res, status, body);
    return true;
  };

  try {
    if (req.method !== "GET") return reply(405, { error: "Method not allowed" });
    const path = pathname.slice(PREFIX.length);

    if (path === "/health") {
      try {
        const [newest] = await read(fetchSupabase, "/spend_snapshots?select=updated_at&order=updated_at.desc&limit=1");
        return reply(200, { ok: true, tool: "funds-tracker", version: "1", ...(newest ? { lastSyncAt: newest.updated_at } : {}) });
      } catch {
        return reply(200, { ok: false, tool: "funds-tracker", version: "1" });
      }
    }

    if (!isAuthorized(req.headers.authorization, apiKey)) return reply(401, { error: "Unauthorized" });

    if (path === "/clients") {
      const [clients, snapshots] = await Promise.all([
        read(fetchSupabase, `/clients?select=${BASE_COLUMNS.join(",")}&order=name.asc`),
        recentSnapshots(fetchSupabase, now),
      ]);
      const query = {
        search: searchParams.get("search") ?? "",
        page: Number(searchParams.get("page")),
        pageSize: Number(searchParams.get("pageSize")),
      };
      // Clients that have not synced today still show their last figures.
      const today = new Set(snapshots.map((s) => s.client_id));
      const older = await Promise.all(
        clients.filter((c) => isListed(c) && !today.has(c.id)).map((c) => latestSnapshots(fetchSupabase, c.id)),
      );
      return reply(200, buildClientList(clients, snapshots.concat(older.flat()), query, now));
    }

    const match = path.match(/^\/clients\/([^/]+)\/summary$/);
    if (match) {
      const id = match[1];
      if (!CLIENT_ID.test(id)) return reply(404, { error: "Not found" });
      const client = await oneClient(fetchSupabase, id);
      if (!client || !isListed(client)) return reply(404, { error: "Not found" });
      const [snapshots, payments] = await Promise.all([
        latestSnapshots(fetchSupabase, id),
        read(fetchSupabase, `/payments?client_id=eq.${id}&select=date,platform,amount,method&order=date.desc&limit=500`),
      ]);
      return reply(200, buildClientSummary(client, snapshots, payments, now));
    }

    return reply(404, { error: "Not found" });
  } catch (error) {
    console.error("integration request failed:", pathname, error.message);
    return reply(502, { error: "Failed to read data" });
  }
}
