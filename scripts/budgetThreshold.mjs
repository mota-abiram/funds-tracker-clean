// Pure helpers for monthly budget thresholds. Mirrored in frontend/src/lib/budgetThreshold.ts.
/** Calendar date in India (YYYY-MM-DD): budget months roll over at midnight IST on any server. */
export function todayIST(now = new Date()) {
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function currentMonthKey(now = new Date()) {
  return todayIST(now).slice(0, 7);
}

export function monthKey(date) {
  return String(date || "").slice(0, 7);
}

export function sumAddedInMonth(payments, platform, month) {
  return (payments || [])
    .filter((p) => monthKey(p.date) === month && (platform === "all" || p.platform === platform))
    .reduce((s, p) => s + (Number(p.amount) || 0), 0);
}

export function budgetLevel(added, cap, warnPercent) {
  if (cap === null || cap === undefined || !(Number(cap) > 0)) return "none";
  if (added > cap) return "exceeded";
  if (added >= (cap * warnPercent) / 100) return "warn";
  return "none";
}

export function usagePercent(added, cap) {
  if (cap === null || cap === undefined || !(Number(cap) > 0)) return 0;
  return (added / cap) * 100;
}
