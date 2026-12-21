import test from "node:test";
import assert from "node:assert/strict";
import { evaluateBudgetAlerts, pruneLogs } from "./budgetAlerts.mjs";

const MONTH = "2026-11";
function makeDeps(client, payments) {
  const patches = [];
  const mails = [];
  const fetchSupabase = async (endpoint, opts = {}) => {
    if (opts.method === "PATCH") {
      const body = JSON.parse(opts.body);
      Object.assign(client, body);
      patches.push(body);
      return { ok: true, json: async () => [client] };
    }
    if (endpoint.startsWith("/clients")) return { ok: true, json: async () => [client] };
    if (endpoint.startsWith("/payments")) return { ok: true, json: async () => payments };
    throw new Error("unexpected " + endpoint);
  };
  const sendMail = async (m) => { mails.push(m); return true; };
  return { deps: { fetchSupabase, sendMail, month: MONTH }, mails, patches };
}
const base = () => ({ id: "c1", name: "Acme", google_budget_threshold: 100, meta_budget_threshold: null, budget_warn_percent: 90, budget_alert_state: {} });

test("warn sends once, then dedupes", async () => {
  const c = base();
  const { deps, mails } = makeDeps(c, [{ platform: "google", amount: 91, date: "2026-11-02" }]);
  const r = await evaluateBudgetAlerts("c1", deps);
  assert.equal(r.google.level, "warn");
  assert.equal(mails.length, 1);
  await evaluateBudgetAlerts("c1", deps);
  assert.equal(mails.length, 1);
});

test("escalation to exceeded sends again", async () => {
  const c = base();
  const pays = [{ platform: "google", amount: 91, date: "2026-11-02" }];
  const { deps, mails } = makeDeps(c, pays);
  await evaluateBudgetAlerts("c1", deps);
  pays.push({ platform: "google", amount: 20, date: "2026-11-03" });
  const r = await evaluateBudgetAlerts("c1", deps);
  assert.equal(r.google.level, "exceeded");
  assert.equal(mails.length, 2);
});

test("new month re-sends", async () => {
  const c = base();
  c.budget_alert_state = { google: { month: "2026-10", level: "exceeded" } };
  const { deps, mails } = makeDeps(c, [{ platform: "google", amount: 95, date: "2026-11-02" }]);
  await evaluateBudgetAlerts("c1", deps);
  assert.equal(mails.length, 1);
});

test("no cap sends nothing; backdated ignored; combined sums caps", async () => {
  const c = base();
  const { deps, mails } = makeDeps(c, [
    { platform: "meta", amount: 500, date: "2026-11-02" },
    { platform: "google", amount: 999, date: "2026-10-02" },
  ]);
  const r = await evaluateBudgetAlerts("c1", deps);
  assert.equal(mails.length, 0);
  assert.equal(r.meta.level, "none");
  assert.equal(r.google.added, 0);
  assert.equal(r.combined.cap, 100);
});

test("pruneLogs keeps newest 10", () => {
  const logs = Array.from({ length: 12 }, (_, i) => ({ id: "l" + i, created_at: new Date(2026, 0, i + 1).toISOString() }));
  const kept = pruneLogs(logs, 10);
  assert.equal(kept.length, 10);
  assert.equal(kept[0].id, "l11");
  assert.equal(pruneLogs(logs, 10).some((l) => l.id === "l0" || l.id === "l1"), false);
});

test("new month starts from zero and keeps the caps", async () => {
  const c = base();
  const pays = [{ platform: "google", amount: 120, date: "2026-11-30" }];
  const { deps, mails } = makeDeps(c, pays);
  await evaluateBudgetAlerts("c1", deps);
  const dec = await evaluateBudgetAlerts("c1", { ...deps, month: "2026-12" });
  assert.deepEqual(dec.google, { added: 0, cap: 100, level: "none" });
  assert.equal(mails.length, 1);
  pays.push({ platform: "google", amount: 95, date: "2026-12-01" });
  await evaluateBudgetAlerts("c1", { ...deps, month: "2026-12" });
  assert.equal(mails.length, 2);
});
