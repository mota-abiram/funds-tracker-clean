// Tests the page's error rules (frontend/src/lib/fundsProblems.ts). Needs a Node with TS type stripping.
import test from "node:test";
import assert from "node:assert/strict";
import { fundsProblems } from "../frontend/src/lib/fundsProblems.ts";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const client = { status: "active", googleAdsCustomerId: "123", metaAdAccountIds: [] };
const snap = (over = {}, hoursOld = 1) => ({
  availableFunds: 5000,
  accountType: "prepaid",
  updatedAt: { toDate: () => new Date(NOW - hoursOld * 3_600_000) },
  ...over,
});
const messages = (...a) => fundsProblems(...a).map((p) => p.message).join(" | ");

test("healthy account shows nothing", () => assert.equal(fundsProblems(client, "google", snap(), NOW).length, 0));
test("unlinked platform or deactivated client shows nothing", () => {
  assert.equal(fundsProblems(client, "meta", undefined, NOW).length, 0);
  assert.equal(fundsProblems({ ...client, status: "deactivated" }, "google", undefined, NOW).length, 0);
});
test("linked but never synced is stated", () => assert.match(messages(client, "google", undefined, NOW), /has not been synced/));
test("failed sync states the reason and that figures are old", () => {
  const s = snap({ syncInfo: { status: "failed", errors: [{ message: "not linked to the manager account" }] } }, 30);
  assert.match(messages(client, "google", s, NOW), /sync failed: not linked.*old/);
});
test("a stopped cron is stated as stale figures", () => assert.match(messages(client, "google", snap({}, 24), NOW), /24 hours old/));
test("zero funds, unreadable funds and payment issues are stated", () => {
  assert.match(messages(client, "google", snap({ availableFunds: 0 }), NOW), /No funds left/);
  const unknown = snap({ availableFunds: 0, syncInfo: { status: "ok", errors: [], issues: [], fundsUnknown: true } });
  assert.match(messages(client, "google", unknown, NOW), /no account budget.*Add the balance/);
  const issue = snap({ syncInfo: { status: "ok", errors: [], issues: [{ label: "Payment failed" }] } });
  assert.match(messages(client, "google", issue, NOW), /Payment failed/);
});
test("a manual balance counts as funds; postpaid zero is not a problem", () => {
  assert.equal(fundsProblems({ ...client, googleAvailableFunds: 900 }, "google", snap({ availableFunds: 0 }), NOW).length, 0);
  assert.equal(fundsProblems(client, "google", snap({ availableFunds: 0, accountType: "postpaid" }), NOW).length, 0);
});
