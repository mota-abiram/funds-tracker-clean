export type Brief = {
  business: string;
  niche: string;
  services: string[];
  locations: string[];
  currency: string;
  budgetAmount: number;
  budgetPeriod: "daily" | "monthly";
  leadsPerDay: number;
  clicksPerLead: number;
};

export type Keyword = {
  id: string;
  keyword: string;
  volume: number | null;
  low: number | null;
  high: number | null;
};

export type AdGroup = {
  id: string;
  name: string;
  keywords: Keyword[];
};

export type Campaign = {
  id: string;
  name: string;
  adGroups: AdGroup[];
};

export type Plan = {
  brief: Brief;
  campaigns: Campaign[];
  source: "sample" | "keyword-planner";
  generatedAt: string;
};

export type AllocMode = "volume" | "equal" | "cheapest" | "manual";
export type CpcMethod = "simple" | "volume";

export type GroupRow = {
  campaignId: string;
  campaignName: string;
  groupId: string;
  groupName: string;
  keywords: number;
  bidded: number;
  volume: number;
  low: number | null;
  high: number | null;
  cpc: number | null;
  cpl: number | null;
  share: number;
  dailyBudget: number;
  leadsPerDay: number | null;
  clicksPerDay: number | null;
};

export const r2 = (x: number) => Math.round(x * 100) / 100;

export const hasBid = (k: Keyword) =>
  k.low !== null && k.high !== null && Number.isFinite(k.low) && Number.isFinite(k.high);

export const kwCpc = (k: Keyword) => (hasBid(k) ? r2(((k.low as number) + (k.high as number)) / 2) : null);

function mean(ks: Keyword[], pick: (k: Keyword) => number, method: CpcMethod): number | null {
  if (!ks.length) return null;
  const w = ks.reduce((s, k) => s + (k.volume ?? 0), 0);
  if (method === "volume" && w > 0) {
    return ks.reduce((s, k) => s + (k.volume ?? 0) * pick(k), 0) / w;
  }
  return ks.reduce((s, k) => s + pick(k), 0) / ks.length;
}

export function dailyBudgetOf(plan: Plan): number {
  const b = plan.brief;
  return b.budgetPeriod === "daily" ? b.budgetAmount : b.budgetAmount / 30.4;
}

export function buildRows(
  plan: Plan,
  method: CpcMethod,
  mode: AllocMode,
  manual: Record<string, number>,
): GroupRow[] {
  const { clicksPerLead } = plan.brief;
  const base: GroupRow[] = [];
  for (const c of plan.campaigns) {
    for (const g of c.adGroups) {
      const bid = g.keywords.filter(hasBid);
      const cpc = mean(bid, (k) => ((k.low as number) + (k.high as number)) / 2, method);
      const low = mean(bid, (k) => k.low as number, method);
      const high = mean(bid, (k) => k.high as number, method);
      base.push({
        campaignId: c.id,
        campaignName: c.name,
        groupId: g.id,
        groupName: g.name,
        keywords: g.keywords.length,
        bidded: bid.length,
        volume: g.keywords.reduce((s, k) => s + (k.volume ?? 0), 0),
        low: low === null ? null : r2(low),
        high: high === null ? null : r2(high),
        cpc: cpc === null ? null : r2(cpc),
        cpl: cpc === null ? null : r2(cpc * clicksPerLead),
        share: 0,
        dailyBudget: 0,
        leadsPerDay: null,
        clicksPerDay: null,
      });
    }
  }
  const eligible = base.filter((r) => r.cpl !== null && r.cpc !== null);
  const weight = (r: GroupRow): number => {
    if (mode === "equal") return 1;
    if (mode === "volume") return Math.max(r.volume, 0);
    if (mode === "cheapest") return 1 / (r.cpl as number);
    return Math.max(manual[r.groupId] ?? 0, 0);
  };
  let total = eligible.reduce((s, r) => s + weight(r), 0);
  const useEqual = total <= 0;
  if (useEqual) total = eligible.length;
  const daily = dailyBudgetOf(plan);
  for (const r of eligible) {
    r.share = useEqual ? 1 / total : weight(r) / total;
    r.dailyBudget = r2(daily * r.share);
    r.leadsPerDay = r2(r.dailyBudget / (r.cpl as number));
    r.clicksPerDay = r2(r.dailyBudget / (r.cpc as number));
  }
  return base;
}

export type Summary = {
  keywords: number;
  bidded: number;
  skipped: number;
  cpc: number | null;
  cpl: number | null;
  dailyNeeded: number | null;
  monthlyNeeded: number | null;
  dailyBudget: number;
  monthlyBudget: number;
  leadsAtBudget: number | null;
  targetLeads: number;
};

export function summarise(plan: Plan, rows: GroupRow[], method: CpcMethod): Summary {
  const all = plan.campaigns.flatMap((c) => c.adGroups.flatMap((g) => g.keywords));
  const bid = all.filter(hasBid);
  const cpcRaw = mean(bid, (k) => ((k.low as number) + (k.high as number)) / 2, method);
  const cpc = cpcRaw === null ? null : r2(cpcRaw);
  const cpl = cpc === null ? null : r2(cpc * plan.brief.clicksPerLead);
  const need = cpl === null ? null : r2(cpl * plan.brief.leadsPerDay);
  const daily = dailyBudgetOf(plan);
  const leads = rows.reduce((s, r) => s + (r.leadsPerDay ?? 0), 0);
  return {
    keywords: all.length,
    bidded: bid.length,
    skipped: all.length - bid.length,
    cpc,
    cpl,
    dailyNeeded: need,
    monthlyNeeded: need === null ? null : r2(need * 30.4),
    dailyBudget: r2(daily),
    monthlyBudget: r2(daily * 30.4),
    leadsAtBudget: cpl === null ? null : r2(leads),
    targetLeads: plan.brief.leadsPerDay,
  };
}

export const CURRENCIES: { code: string; symbol: string; locale: string; factor: number }[] = [
  { code: "INR", symbol: "₹", locale: "en-IN", factor: 1 },
  { code: "USD", symbol: "$", locale: "en-US", factor: 0.012 },
  { code: "EUR", symbol: "€", locale: "en-IE", factor: 0.011 },
  { code: "GBP", symbol: "£", locale: "en-GB", factor: 0.0095 },
  { code: "AUD", symbol: "A$", locale: "en-AU", factor: 0.018 },
  { code: "CAD", symbol: "C$", locale: "en-CA", factor: 0.016 },
  { code: "AED", symbol: "AED", locale: "en-AE", factor: 0.044 },
  { code: "SGD", symbol: "S$", locale: "en-SG", factor: 0.016 },
];

export function money(n: number | null | undefined, cur: string, d = 0): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  const c = CURRENCIES.find((x) => x.code === cur);
  try {
    return new Intl.NumberFormat(c?.locale ?? "en-US", {
      style: "currency",
      currency: cur,
      minimumFractionDigits: d,
      maximumFractionDigits: d,
    }).format(n);
  } catch {
    return `${cur} ${n.toFixed(d)}`;
  }
}

export const num = (n: number | null | undefined) =>
  n === null || n === undefined ? "n/a" : n.toLocaleString("en-IN");
