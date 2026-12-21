import test from "node:test";
import assert from "node:assert/strict";
import { monthKey, sumAddedInMonth, budgetLevel, usagePercent, todayIST, currentMonthKey } from "./budgetThreshold.mjs";

const pays = [
  { platform: "google", amount: 100, date: "2026-11-02" },
  { platform: "meta", amount: 50, date: "2026-11-10" },
  { platform: "google", amount: 999, date: "2026-10-30" },
];

test("monthKey", () => assert.equal(monthKey("2026-11-23"), "2026-11"));
test("backdated payment excluded", () => assert.equal(sumAddedInMonth(pays, "google", "2026-11"), 100));
test("all platforms summed", () => assert.equal(sumAddedInMonth(pays, "all", "2026-11"), 150));
test("levels", () => {
  assert.equal(budgetLevel(89, 100, 90), "none");
  assert.equal(budgetLevel(90, 100, 90), "warn");
  assert.equal(budgetLevel(100, 100, 90), "warn");
  assert.equal(budgetLevel(101, 100, 90), "exceeded");
});
test("no cap", () => {
  assert.equal(budgetLevel(50, 0, 90), "none");
  assert.equal(budgetLevel(50, null, 90), "none");
  assert.equal(usagePercent(50, 0), 0);
  assert.equal(usagePercent(50, 100), 50);
});

// 00:30 IST on 1 Dec is still 30 Nov in UTC.
const firstNightIST = new Date("2026-11-30T19:00:00Z");
test("month rolls over at midnight IST", () => {
  assert.equal(todayIST(firstNightIST), "2026-12-01");
  assert.equal(currentMonthKey(firstNightIST), "2026-12");
  assert.equal(currentMonthKey(new Date("2026-11-30T18:29:00Z")), "2026-11");
  assert.equal(currentMonthKey(new Date("2026-12-31T18:30:00Z")), "2027-01");
});
