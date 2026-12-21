/**
 * =============================================================================
 * COMMON BUDGET CLASSIFICATION ENGINE (Single Source of Truth)
 * =============================================================================
 * Consumed by both:
 * 1. Screen 1: Budget Tracker (Home.tsx / ClientCard.tsx / ClientDetail.tsx)
 * 2. Screen 2: Management Reports (Reports.tsx / PDF / HTML generators)
 *
 * Strict Business Classification Rules:
 * - Prepaid with 0 days: Critical (< 5 days)
 * - Prepaid below 5 days: Critical (< 5 days)
 * - Prepaid 5–10 days: Warning (5–10 days)
 * - Prepaid above 10 days: Healthy (> 10 days)
 * - Postpaid Unlimited: Postpaid (infinite limit & no days countdown)
 * - Untouched Funds: Positive balance (> ₹0) sitting idle with zero daily burn
 * - Zero Funds / Inactive: ₹0 balance sitting idle with zero daily burn
 * - No Sync Data: No linked account or snapshot available
 * =============================================================================
 */

import { Client, SpendSnapshot } from "../hooks/useClients";
import { computeDaysRemaining } from "./tax";

export type AccountStatus =
  | "critical"   // Runway < 5 days
  | "warning"    // Runway 5–10 days (or < alertThresholdDays)
  | "healthy"    // Runway > 10 days
  | "postpaid"   // True postpaid unlimited (infinite spending limit)
  | "untouched"  // Positive balance sitting idle with no spend
  | "zero_funds" // ₹0 balance sitting idle with no spend
  | "no_data";   // No synced account

export interface AccountEvaluation {
  platform: "google" | "meta";
  status: AccountStatus;
  availableFunds: number;
  dailyBudget: number;
  effectiveDailyBurn: number;
  daysRemaining: number | null;
  todaySpend: number;
  monthlySpend: number;
  accountType: "prepaid" | "postpaid" | "no_budget";
  isZeroBurn: boolean;
  isActionable: boolean;
  statusLabel: string;
  badgeClass: string;
}

export interface ClientEvaluation {
  client: Client;
  google: AccountEvaluation | null;
  meta: AccountEvaluation | null;
  worstStatus: AccountStatus;
  isActionable: boolean;
  totalAvailableFunds: number;
  totalDailyBudget: number;
  totalMonthlySpend: number;
}

/**
 * Evaluates an individual ad account (Google or Meta) for a client.
 */
export function evaluateAccount(
  client: Client,
  platform: "google" | "meta",
  snap?: SpendSnapshot
): AccountEvaluation | null {
  if (!snap) return null;

  // Resolve available funds (favoring manual adjustment if present, else snapshot)
  const funds =
    platform === "google"
      ? client.googleAvailableFunds !== undefined && client.googleAvailableFunds !== null
        ? client.googleAvailableFunds
        : snap.availableFunds ?? 0
      : client.metaAvailableFunds !== undefined && client.metaAvailableFunds !== null
      ? client.metaAvailableFunds
      : snap.availableFunds ?? 0;

  const dailyBudget = snap.dailyBudget ?? 0;
  const todaySpend = snap.todaySpend ?? 0;
  const monthlySpend = snap.monthlySpend ?? 0;
  const effectiveBurn = snap.effectiveDailyBurn && snap.effectiveDailyBurn > 0 ? snap.effectiveDailyBurn : dailyBudget;
  const isZeroBurn = dailyBudget === 0 && todaySpend === 0;

  // Deactivated accounts: Do not flag as critical or actionable
  const isDeactivated = client.status === "deactivated" || (!client.status && client.isActive === false);
  if (isDeactivated) {
    return {
      platform,
      status: "no_data",
      availableFunds: funds,
      dailyBudget,
      effectiveDailyBurn: effectiveBurn,
      daysRemaining: null,
      todaySpend,
      monthlySpend,
      accountType: snap.accountType ?? "prepaid",
      isZeroBurn,
      isActionable: false,
      statusLabel: "Deactivated",
      badgeClass: "bg-off text-sub border-1.5 border-line",
    };
  }

  // A sync that could not reach the account says nothing about funds: never rate it.
  if (snap.syncInfo?.status === "failed") {
    return {
      platform,
      status: "no_data",
      availableFunds: funds,
      dailyBudget,
      effectiveDailyBurn: effectiveBurn,
      daysRemaining: null,
      todaySpend,
      monthlySpend,
      accountType: snap.accountType ?? "prepaid",
      isZeroBurn,
      isActionable: false,
      statusLabel: "Sync failed",
      badgeClass: "bg-[#fef2f2] text-[#dc2626] border-1.5 border-[#dc2626]",
    };
  }

  // 1. Postpaid Unlimited: Account has postpaid billing AND has no finite spending countdown.
  // For postpaid accounts, 0 or null available funds represents unlimited/invoiced billing, not 0-day exhaustion.
  const isPostpaid =
    snap.accountType === "postpaid" ||
    (platform === "meta" && client.metaBillingType === "postpaid");
  const hasFiniteSpendingCap =
    (snap as any).hasSpendingLimit === true ||
    (isPostpaid && funds > 0 && snap.daysRemaining !== null && snap.daysRemaining !== undefined);

  if (isPostpaid && !hasFiniteSpendingCap) {
    return {
      platform,
      status: "postpaid",
      availableFunds: funds,
      dailyBudget,
      effectiveDailyBurn: effectiveBurn,
      daysRemaining: null,
      todaySpend,
      monthlySpend,
      accountType: "postpaid",
      isZeroBurn,
      isActionable: !!snap.syncInfo?.issues?.length,
      statusLabel: snap.syncInfo?.issues?.length
        ? snap.syncInfo.issues[0].label
        : snap.syncInfo?.amountDue != null
        ? "Postpaid (card)"
        : "Postpaid Unlimited",
      badgeClass: snap.syncInfo?.issues?.length
        ? "bg-[#dc2626] text-white border-1.5 border-ink"
        : "bg-white text-ink border-1.5 border-ink",
    };
  }

  // Recomputed days remaining from funds & burn rate for prepaid or capped accounts
  const recomputed = computeDaysRemaining(funds, dailyBudget, effectiveBurn);
  const days = recomputed !== null ? recomputed : snap.daysRemaining;

  // 2. Zero Funds / Inactive: ₹0 balance sitting idle with zero daily burn
  if (funds <= 0 && isZeroBurn) {
    return {
      platform,
      status: "zero_funds",
      availableFunds: funds,
      dailyBudget,
      effectiveDailyBurn: effectiveBurn,
      daysRemaining: null,
      todaySpend,
      monthlySpend,
      accountType: snap.accountType ?? "prepaid",
      isZeroBurn: true,
      isActionable: false,
      statusLabel: "0 Funds (Inactive)",
      badgeClass: "bg-off text-sub border-1.5 border-line",
    };
  }

  // 3. Untouched Funds: Positive balance sitting idle (> 10 days / zero burn)
  if (funds > 0 && isZeroBurn) {
    return {
      platform,
      status: "untouched",
      availableFunds: funds,
      dailyBudget,
      effectiveDailyBurn: effectiveBurn,
      daysRemaining: null,
      todaySpend,
      monthlySpend,
      accountType: snap.accountType ?? "prepaid",
      isZeroBurn: true,
      isActionable: true,
      statusLabel: "Untouched Funds",
      badgeClass: "bg-[#7c3aed] text-white border-1.5 border-ink",
    };
  }

  // 4. Active Burning Accounts (Calculated Runway)
  if (days !== null && days !== undefined && !isZeroBurn) {
    const threshold = client.alertThresholdDays || 10;
    if (days < 5) {
      return {
        platform,
        status: "critical",
        availableFunds: funds,
        dailyBudget,
        effectiveDailyBurn: effectiveBurn,
        daysRemaining: days,
        todaySpend,
        monthlySpend,
        accountType: snap.accountType ?? "prepaid",
        isZeroBurn: false,
        isActionable: true,
        statusLabel: `Critical (${days}d)`,
        badgeClass: "bg-[#dc2626] text-white border-1.5 border-ink",
      };
    }
    if (days < threshold) {
      return {
        platform,
        status: "warning",
        availableFunds: funds,
        dailyBudget,
        effectiveDailyBurn: effectiveBurn,
        daysRemaining: days,
        todaySpend,
        monthlySpend,
        accountType: snap.accountType ?? "prepaid",
        isZeroBurn: false,
        isActionable: true,
        statusLabel: `Warning (${days}d)`,
        badgeClass: "bg-[#f59e0b] text-ink border-1.5 border-ink",
      };
    }
    return {
      platform,
      status: "healthy",
      availableFunds: funds,
      dailyBudget,
      effectiveDailyBurn: effectiveBurn,
      daysRemaining: days,
      todaySpend,
      monthlySpend,
      accountType: snap.accountType ?? "prepaid",
      isZeroBurn: false,
      isActionable: false,
      statusLabel: `Healthy (${days}d)`,
      badgeClass: "bg-[#16a34a] text-white border-1.5 border-ink",
    };
  }

  return {
    platform,
    status: "no_data",
    availableFunds: funds,
    dailyBudget,
    effectiveDailyBurn: effectiveBurn,
    daysRemaining: null,
    todaySpend,
    monthlySpend,
    accountType: snap.accountType ?? "prepaid",
    isZeroBurn,
    isActionable: false,
    statusLabel: "No Active Spend",
    badgeClass: "bg-off text-sub border-1.5 border-line",
  };
}

/**
 * Evaluates an entire client by aggregating their Google Ads and Meta Ads accounts.
 */
export function evaluateClient(
  client: Client,
  googleSnap?: SpendSnapshot,
  metaSnap?: SpendSnapshot
): ClientEvaluation {
  const isDeactivated = client.status === "deactivated" || (!client.status && client.isActive === false);
  const google = evaluateAccount(client, "google", googleSnap);
  const meta = evaluateAccount(client, "meta", metaSnap);

  const statuses = [google?.status, meta?.status].filter(Boolean) as AccountStatus[];

  // Priority order for client worst status:
  // Critical > Warning > Untouched > Healthy > Postpaid > Zero Funds > No Data
  let worstStatus: AccountStatus = "no_data";
  if (!isDeactivated) {
    if (statuses.includes("critical")) worstStatus = "critical";
    else if (statuses.includes("warning")) worstStatus = "warning";
    else if (statuses.includes("untouched")) worstStatus = "untouched";
    else if (statuses.includes("healthy")) worstStatus = "healthy";
    else if (statuses.includes("postpaid")) worstStatus = "postpaid";
    else if (statuses.includes("zero_funds")) worstStatus = "zero_funds";
  }

  const totalAvailableFunds = (google?.availableFunds ?? 0) + (meta?.availableFunds ?? 0);
  const totalDailyBudget = (google?.dailyBudget ?? 0) + (meta?.dailyBudget ?? 0);
  const totalMonthlySpend = (google?.monthlySpend ?? 0) + (meta?.monthlySpend ?? 0);
  const isActionable = !isDeactivated && (worstStatus === "critical" || worstStatus === "warning" || worstStatus === "untouched");

  return {
    client,
    google,
    meta,
    worstStatus,
    isActionable,
    totalAvailableFunds,
    totalDailyBudget,
    totalMonthlySpend,
  };
}

