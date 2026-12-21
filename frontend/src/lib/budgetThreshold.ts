// Mirrors scripts/budgetThreshold.mjs (tested there). Keep in sync.
export type BudgetLevel = "none" | "warn" | "exceeded";
export type BudgetPlatform = "google" | "meta";

export function monthKey(date: string): string {
  return String(date || "").slice(0, 7);
}

/** Calendar date in India (YYYY-MM-DD): budget months roll over at midnight IST on any machine. */
export function todayIST(now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function currentMonthKey(now: Date = new Date()): string {
  return todayIST(now).slice(0, 7);
}

export function sumAddedInMonth(
  payments: { platform: string; amount: number; date: string }[],
  platform: BudgetPlatform | "all",
  month: string
): number {
  return (payments || [])
    .filter((p) => monthKey(p.date) === month && (platform === "all" || p.platform === platform))
    .reduce((s, p) => s + (Number(p.amount) || 0), 0);
}

export function budgetLevel(added: number, cap: number | null | undefined, warnPercent: number): BudgetLevel {
  if (cap === null || cap === undefined || !(Number(cap) > 0)) return "none";
  if (added > cap) return "exceeded";
  if (added >= (cap * warnPercent) / 100) return "warn";
  return "none";
}

export function usagePercent(added: number, cap: number | null | undefined): number {
  if (cap === null || cap === undefined || !(Number(cap) > 0)) return 0;
  return (added / cap) * 100;
}
