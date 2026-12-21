import test from "node:test";
import assert from "node:assert/strict";
import { accountFunds, accountIssue, buildSyncInfo } from "./metaFunds.mjs";

test("prepaid reads the wallet, not the amount owed", () => {
  const r = accountFunds({ is_prepay_account: true, balance: "406230", funding_source_details: { display_string: "Available balance (₹31,400.78 INR)" } });
  assert.deepEqual(r, { kind: "prepaid", funds: 31400.78, amountDue: null });
});

test("prepaid with no wallet text falls back to balance", () => {
  assert.equal(accountFunds({ is_prepay_account: true, balance: "5000" }).funds, 50);
});

test("card postpaid has no funds, balance is the amount due", () => {
  const r = accountFunds({ is_prepay_account: false, balance: "176275", spend_cap: "0", funding_source_details: { display_string: "VISA *6156" } });
  assert.deepEqual(r, { kind: "postpaid", funds: 0, amountDue: 1762.75 });
});

test("postpaid with a spend limit reports remaining limit", () => {
  const r = accountFunds({ is_prepay_account: false, spend_cap: "1000000", amount_spent: "250000", balance: "999" });
  assert.deepEqual(r, { kind: "postpaid", funds: 7500, amountDue: null });
});

test("billing problems are flagged, a healthy account is not", () => {
  assert.equal(accountIssue({ account_status: 1 }), null);
  assert.equal(accountIssue({ account_status: 3 }).label, "Payment failed (unsettled)");
  assert.equal(accountIssue({ account_status: 2 }).status, 2);
});

test("sync status: ok, partial and failed", () => {
  const base = { issues: [], amountDue: null, now: "t" };
  assert.equal(buildSyncInfo({ ...base, errors: [], okAccounts: 2 }).status, "ok");
  assert.equal(buildSyncInfo({ ...base, errors: [{}], okAccounts: 1 }).status, "partial");
  assert.equal(buildSyncInfo({ ...base, errors: [{}], okAccounts: 0 }).status, "failed");
  assert.equal(buildSyncInfo({ ...base, errors: [], okAccounts: 1, amountDue: 1762.75 }).amountDue, 1763);
});
