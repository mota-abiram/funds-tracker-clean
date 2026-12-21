import test from "node:test";
import assert from "node:assert/strict";
import { buildClientList, buildClientSummary, handleIntegrationRequest } from "./integrations.mjs";

const now = new Date("2026-11-27T06:00:00Z");
const KEY = "k".repeat(32);

const client = (over = {}) => ({
  id: "c1", name: "Amara", slug: "amara", status: "active", is_active: true,
  google_ads_customer_id: "9999999999", meta_ad_account_ids: ["act_1"],
  google_available_funds: null, meta_available_funds: null,
  google_billing_type: "prepaid", meta_billing_type: "prepaid",
  low_balance_threshold: 5, alert_threshold_days: 10, last_top_up_date: "2026-11-20",
  google_budget_threshold: 100000, meta_budget_threshold: 100000, updated_at: "2026-11-27T05:00:00Z",
  // fields that must never leave the tool
  meta_access_token: "SECRET_TOKEN", alert_phone_numbers: ["9999999999"], client_emails: ["client@x.test"],
  ...over,
});
const snap = (platform, over = {}) => ({
  client_id: "c1", platform, date: "2026-11-27", available_funds: 30000, daily_budget: 1000,
  effective_daily_burn: null, days_remaining: null, monthly_spend: 25000, account_type: "prepaid",
  updated_at: "2026-11-27T05:00:00Z", ...over,
});
const payments = [
  { platform: "google", amount: 48131, date: "2026-11-05", method: "UPI", notes: "SECRET_NOTE" },
  { platform: "meta", amount: 2000, date: "2026-10-05", method: "Bank" },
];
const snaps = [snap("google", { available_funds: 3000 }), snap("meta")];
const summary = (c = client(), s = snaps, p = payments) => buildClientSummary(c, s, p, now);
const metric = (r, key) => r.metrics.find((m) => m.key === key);

test("runway is the lowest prepaid platform, and 3 days is critical", () => {
  const m = metric(summary(), "runway_days");
  assert.equal(m.value, 3);
  assert.equal(m.status, "critical");
  assert.equal(m.unit, "days");
});

test("runway status follows the Funds Tracker screen's rules", () => {
  const at = (funds, over) => metric(summary(client(over), [snap("google", { available_funds: funds })]), "runway_days").status;
  assert.equal(at(4900), "critical");
  assert.equal(at(5000), "warning");           // critical is below 5 days
  assert.equal(at(10000), "good");             // warning is below the alert threshold
  assert.equal(at(11000, { alert_threshold_days: 20 }), "warning");
  assert.equal(at(7000, { low_balance_threshold: 8 }), "warning"); // the screen's critical level is fixed
  assert.equal(at(1000, { status: "paused" }), "critical");       // paused clients are rated like any other
});

test("deactivated client, idle funds and capped postpaid match the screen", () => {
  const off = metric(summary(client({ status: "deactivated" })), "runway_days");
  assert.deepEqual([off.value, off.status], [null, "neutral"]);
  const idle = metric(summary(client(), [snap("google", { daily_budget: 0, today_spend: 0 })]), "runway_days");
  assert.deepEqual([idle.value, idle.status], [null, "neutral"]);
  const capped = metric(summary(client(), [snap("google", { account_type: "postpaid", available_funds: 4000, days_remaining: 4 })]), "runway_days");
  assert.deepEqual([capped.value, capped.status], [4, "critical"]);
});

test("manual funds on the client override the synced figure", () => {
  const r = summary(client({ google_available_funds: 20000 }));
  assert.equal(metric(r, "runway_days").value, 20);
  assert.equal(metric(r, "available_funds").value, 50000);
});

test("postpaid only or no snapshot gives n/a, never zero or critical", () => {
  for (const r of [
    summary(client(), []),
    summary(client({ meta_billing_type: "postpaid" }), [snap("meta", { available_funds: 0 })]),
    summary(client(), [snap("google", { account_type: "postpaid", available_funds: 0 })]),
  ]) {
    const m = metric(r, "runway_days");
    assert.equal(m.value, null);
    assert.equal(m.status, "na");
    assert.equal(metric(r, "available_funds").value, null);
  }
});

const old = { updated_at: "2026-11-13T09:31:00Z", date: "2026-11-13" };

test("old figures are shown with their sync date, and are not colour rated", () => {
  const r = summary(client(), [snap("google", { ...old, available_funds: 3000 })]);
  const m = metric(r, "runway_days");
  assert.deepEqual([m.value, m.status], [3, "neutral"]);
  assert.equal(m.hint, "Old figures: last synced 13 Nov");
  assert.equal(m.asOf, old.updated_at);
  assert.equal(metric(r, "available_funds").value, 3000);
  assert.equal(metric(r, "available_funds").hint, "Old figures: last synced 13 Nov");
  assert.equal(metric(r, "google_spend_mtd").value, 25000);
  assert.match(r.sections[0].items[0].value, /last synced 13 Nov/);
});

test("with one platform old, the rating comes from the fresh one and the old one is named", () => {
  const r = summary(client(), [snap("google", { ...old, available_funds: 1000 }), snap("meta")]);
  const m = metric(r, "runway_days");
  assert.deepEqual([m.value, m.status], [30, "good"]);
  assert.equal(metric(r, "available_funds").value, 31000);
  assert.equal(metric(r, "available_funds").hint, "Google Ads last synced 13 Nov");
  assert.equal(metric(r, "meta_spend_mtd").hint, undefined);
});

test("fresh figures carry no warning and are dated by their sync", () => {
  const m = metric(summary(), "available_funds");
  assert.equal(m.hint, undefined);
  assert.equal(m.asOf, "2026-11-27T05:00:00Z");
});

test("a client without a countdown says why", () => {
  const why = (c, s) => buildClientList([c], s, {}, now).items[0].subtitle;
  assert.equal(why(client(), []), "Never synced");
  assert.equal(why(client(), [snap("google", { account_type: "postpaid", available_funds: 0 })]), "Postpaid");
  assert.equal(why(client(), [snap("google", { daily_budget: 0, today_spend: 0 })]), "No active spend");
  assert.equal(why(client(), [snap("google", { daily_budget: 0, today_spend: 0, available_funds: 0 })]), "No funds, not spending");
  assert.equal(why(client({ status: "deactivated" }), snaps), "Deactivated");
  assert.equal(why(client(), [snap("google", { ...old, available_funds: 3000 })]), "3 days of funds · last synced 13 Nov");
  assert.equal(metric(summary(client(), [snap("google", { account_type: "postpaid", available_funds: 0 })]), "runway_days").hint, "Postpaid");
});

test("the database is asked for each platform's latest sync, however old", async () => {
  const r = await call("/api/integrations/v1/clients/c1/summary");
  const asked = r.db.map((q) => q.endpoint).filter((e) => e.startsWith("/spend_snapshots"));
  assert.equal(asked.length, 2);
  assert.ok(asked.every((e) => e.includes("limit=1") && !e.includes("updated_at=gte")));
  assert.ok(asked.some((e) => e.includes("platform=eq.google")) && asked.some((e) => e.includes("platform=eq.meta")));
});

test("the list also looks up clients that have not synced today", async () => {
  const r = await call("/api/integrations/v1/clients", { rows: [client(), client({ id: "c2", name: "Zed" })] });
  const extra = r.db.map((q) => q.endpoint).filter((e) => e.includes("client_id=eq.c2"));
  assert.equal(extra.length, 2);
  assert.ok(!r.db.some((q) => q.endpoint.includes("client_id=eq.c1&")));
});

test("month spend and budget used match the dashboard's combined figure", () => {
  const r = summary();
  assert.equal(metric(r, "google_spend_mtd").value, 25000);
  assert.equal(metric(r, "meta_spend_mtd").value, 25000);
  assert.equal(metric(r, "budget_used_pct").value, 25);
  assert.equal(metric(summary(client({ google_budget_threshold: null, meta_budget_threshold: null })), "budget_used_pct").value, null);
});

test("last month's spend is not counted", () => {
  const r = summary(client(), [snap("google", { date: "2026-10-31" })]);
  assert.equal(metric(r, "google_spend_mtd").value, null);
});

test("money metrics and every section are tagged money", () => {
  const r = summary();
  for (const key of ["available_funds", "daily_budget", "google_spend_mtd", "meta_spend_mtd", "budget_used_pct"]) {
    assert.equal(metric(r, key).sensitivity, "money", key);
  }
  for (const key of ["runway_days", "last_top_up"]) assert.equal(metric(r, key).sensitivity, "standard", key);
  assert.deepEqual(r.sections.map((s) => [s.title, s.sensitivity]), [
    ["Platforms", "money"], ["Recent refills", "money"], ["Budget this month", "money"],
  ]);
  const standard = JSON.stringify([r.client, r.metrics.filter((m) => m.sensitivity === "standard")]);
  assert.doesNotMatch(standard, /48131|30000|25000|100000/);
});

test("secrets, contacts and payment notes never appear", () => {
  assert.doesNotMatch(JSON.stringify(summary()), /SECRET_TOKEN|SECRET_NOTE|9999999999|client@x|act_1|9999999999/);
});

test("list carries no rupee figures, pages by 25, searches, and hides duplicates", () => {
  const many = [
    ...Array.from({ length: 30 }, (_, i) => client({ id: `c${i + 1}`, name: `Client ${i + 1}` })),
    client({ id: "dup", name: "Amara (duplicate)" }),
    client({ id: "old", name: "Old", slug: "old-deprecated" }),
    client({ id: "tquepBzryPy1EMrdAtCD", name: "Hidden" }),
  ];
  const list = buildClientList(many, snaps, { search: "", page: 1, pageSize: 500 }, now);
  assert.equal(list.total, 30);
  assert.equal(list.items.length, 25);
  assert.equal(list.items[0].subtitle, "3 days of funds");
  assert.equal(list.items[1].subtitle, "Never synced");
  assert.doesNotMatch(JSON.stringify(list), /30000|3000\b|SECRET/);
  assert.equal(buildClientList(many, snaps, { search: "client 3", page: 1, pageSize: 25 }, now).total, 2);
});

// ---- HTTP handling ----
const call = async (path, { key = KEY, header = `Bearer ${KEY}`, method = "GET", rows = [client()], failBudgetColumns = false } = {}) => {
  const db = [];
  const out = {};
  const fetchSupabase = async (endpoint, options) => {
    db.push({ endpoint, options });
    if (failBudgetColumns && endpoint.includes("google_budget_threshold")) return { ok: false, json: async () => ({}) };
    const body = endpoint.startsWith("/clients") ? rows.filter((c) => !endpoint.includes("id=eq.") || endpoint.includes(`id=eq.${c.id}&`))
      : endpoint.startsWith("/spend_snapshots") ? snaps : payments;
    return { ok: true, json: async () => body };
  };
  const handled = await handleIntegrationRequest(
    { method, headers: header ? { authorization: header } : {} },
    new URL(`http://x${path}`),
    { fetchSupabase, sendJson: (_res, status, body) => Object.assign(out, { status, body }), res: {}, apiKey: key, now },
  );
  return { handled, db, ...out };
};

test("other paths are left to the existing server", async () => {
  for (const path of ["/api/v1/clients", "/api/v1/health", "/api/runway-status", "/api/integrations", "/api/integrations/v10/clients", "/"]) {
    const r = await call(path, { header: null });
    assert.equal(r.handled, false, path);
    assert.equal(r.status, undefined);
    assert.equal(r.db.length, 0);
  }
});

test("401 for missing, wrong, unset or short key, without touching the database", async () => {
  for (const opts of [
    { header: null },
    { header: `Bearer ${"x".repeat(32)}` },
    { header: KEY },
    { key: null },
    { key: "", header: "Bearer " },
    { key: "short", header: "Bearer short" },
  ]) {
    const r = await call("/api/integrations/v1/clients", opts);
    assert.equal(r.status, 401);
    assert.equal(r.db.length, 0);
  }
});

test("a key in the query string is not accepted", async () => {
  assert.equal((await call(`/api/integrations/v1/clients?api_key=${KEY}`, { header: null })).status, 401);
});

test("health needs no key and reports the last sync", async () => {
  const r = await call("/api/integrations/v1/health", { header: null });
  assert.deepEqual(r.body, { ok: true, tool: "funds-tracker", version: "1", lastSyncAt: "2026-11-27T05:00:00Z" });
});

test("only GET is allowed, and the database is only read", async () => {
  assert.equal((await call("/api/integrations/v1/clients", { method: "POST" })).status, 405);
  for (const path of ["/api/integrations/v1/clients", "/api/integrations/v1/clients/c1/summary"]) {
    const r = await call(path);
    assert.equal(r.status, 200);
    assert.ok(r.db.length > 0);
    assert.ok(r.db.every((q) => q.options === undefined && !q.endpoint.includes("select=*")));
    assert.ok(r.db.every((q) => !/token|phone|email|contact|notes/.test(q.endpoint)));
  }
});

test("unknown, hidden or malformed client is 404", async () => {
  assert.equal((await call("/api/integrations/v1/clients/nope/summary")).status, 404);
  assert.equal((await call("/api/integrations/v1/clients/a%26b/summary")).status, 404);
  const hidden = await call("/api/integrations/v1/clients/d1/summary", { rows: [client({ id: "d1", name: "duplicate" })] });
  assert.equal(hidden.status, 404);
  assert.equal((await call("/api/integrations/v1/other")).status, 404);
});

test("summary still works before the budget threshold columns exist", async () => {
  const r = await call("/api/integrations/v1/clients/c1/summary", { failBudgetColumns: true });
  assert.equal(r.status, 200);
});
