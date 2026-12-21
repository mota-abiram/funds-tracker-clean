/**
 * =============================================================================
 * COMMON BUDGET CLASSIFICATION ENGINE (Backend ESM Node.js Version)
 * =============================================================================
 * Single Source of Truth for Daily Digest, Monthly Reports, and Sync Scripts.
 * Exactly matches frontend/src/lib/budgetClassification.ts and frontend/src/lib/tax.ts.
 *
 * Rules:
 * - Prepaid with days < 5: Critical (< 5 days)
 * - Prepaid with 5 <= days < 10 (or alert threshold): Warning
 * - Prepaid with days >= 10: Healthy
 * - Postpaid without finite spending cap: Postpaid Unlimited (Never Critical/Warning)
 * - Positive funds with zero daily burn: Untouched Funds
 * - Zero funds with zero daily burn: Zero Funds / Inactive (Never Critical/Warning)
 * =============================================================================
 */

/**
 * Calculates runway in days from balance and burn rate.
 */
export function computeDaysRemaining(availableFunds, dailyBudget, effectiveDailyBurn) {
  if (availableFunds === null || availableFunds === undefined) return null;
  const burn = effectiveDailyBurn && effectiveDailyBurn > 0 ? effectiveDailyBurn : dailyBudget;
  if (!burn || burn <= 0) return null;
  return Math.round((Number(availableFunds) / Number(burn)) * 10) / 10;
}

/**
 * Evaluates an individual ad account (Google or Meta) for a client.
 * Supports both snake_case (Supabase DB rows) and camelCase (Frontend models).
 */
export function evaluateAccount(client, platform, snap) {
  if (!snap) return null;

  // Resolve manual fund override or snapshot balance
  let manualFunds = null;
  if (platform === "google") {
    manualFunds = client.google_available_funds !== undefined && client.google_available_funds !== null
      ? Number(client.google_available_funds)
      : client.googleAvailableFunds !== undefined && client.googleAvailableFunds !== null
      ? Number(client.googleAvailableFunds)
      : null;
  } else {
    manualFunds = client.meta_available_funds !== undefined && client.meta_available_funds !== null
      ? Number(client.meta_available_funds)
      : client.metaAvailableFunds !== undefined && client.metaAvailableFunds !== null
      ? Number(client.metaAvailableFunds)
      : null;
  }

  const snapFunds = Number(snap.available_funds ?? snap.availableFunds ?? 0);
  const funds = manualFunds !== null ? manualFunds : snapFunds;

  const dailyBudget = Number(snap.daily_budget ?? snap.dailyBudget ?? 0);
  const todaySpend = Number(snap.today_spend ?? snap.todaySpend ?? 0);
  const monthlySpend = Number(snap.monthly_spend ?? snap.monthlySpend ?? 0);
  const effectiveBurn = Number(snap.effective_daily_burn ?? snap.effectiveDailyBurn ?? (dailyBudget > 0 ? dailyBudget : 0));
  const isZeroBurn = dailyBudget === 0 && todaySpend === 0;

  const snapAccountType = snap.account_type || snap.accountType || "prepaid";
  const metaBillingType = client.meta_billing_type || client.metaBillingType;
  const isPostpaid = snapAccountType === "postpaid" || (platform === "meta" && metaBillingType === "postpaid");

  // Deactivated accounts: Do not flag as critical or actionable
  const isDeactivated = client.status === "deactivated" || (!client.status && (client.is_active === false || client.isActive === false));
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
      accountType: snapAccountType,
      isZeroBurn,
      isActionable: false,
      statusLabel: "Deactivated",
    };
  }

  // A sync that could not reach the account says nothing about funds: never rate it.
  if ((snap.sync_info || snap.syncInfo)?.status === "failed") {
    return {
      platform,
      status: "no_data",
      availableFunds: funds,
      dailyBudget,
      effectiveDailyBurn: effectiveBurn,
      daysRemaining: null,
      todaySpend,
      monthlySpend,
      accountType: snapAccountType,
      isZeroBurn,
      isActionable: false,
      statusLabel: "Sync failed",
    };
  }

  const snapDays = snap.days_remaining !== undefined ? snap.days_remaining : snap.daysRemaining;
  const hasFiniteSpendingCap =
    snap.hasSpendingLimit === true ||
    (isPostpaid && funds > 0 && snapDays !== null && snapDays !== undefined);

  // 1. Postpaid Unlimited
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
      isActionable: false,
      statusLabel: "Postpaid Unlimited",
    };
  }

  // Calculate days remaining
  const recomputed = computeDaysRemaining(funds, dailyBudget, effectiveBurn);
  const days = recomputed !== null ? recomputed : (snapDays !== null && snapDays !== undefined ? Number(snapDays) : null);

  // 2. Zero Funds / Inactive: ₹0 balance sitting idle with zero burn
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
      accountType: snapAccountType,
      isZeroBurn: true,
      isActionable: false,
      statusLabel: "0 Funds (Inactive)",
    };
  }

  // 3. Untouched Funds: Positive balance sitting idle with zero burn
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
      accountType: snapAccountType,
      isZeroBurn: true,
      isActionable: true,
      statusLabel: "Untouched Funds",
    };
  }

  // 4. Active Burning Accounts (Calculated Runway)
  if (days !== null && days !== undefined && !isZeroBurn && !Number.isNaN(days)) {
    const threshold = Number(client.alert_threshold_days || client.alertThresholdDays || 10);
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
        accountType: snapAccountType,
        isZeroBurn: false,
        isActionable: true,
        statusLabel: `Critical (${days}d)`,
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
        accountType: snapAccountType,
        isZeroBurn: false,
        isActionable: true,
        statusLabel: `Warning (${days}d)`,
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
      accountType: snapAccountType,
      isZeroBurn: false,
      isActionable: false,
      statusLabel: `Healthy (${days}d)`,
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
    accountType: snapAccountType,
    isZeroBurn,
    isActionable: false,
    statusLabel: "No Active Spend",
  };
}

/**
 * Evaluates an entire client by aggregating Google Ads and Meta Ads accounts.
 */
export function evaluateClient(client, googleSnap, metaSnap) {
  const isDeactivated = client.status === "deactivated" || (!client.status && (client.is_active === false || client.isActive === false));
  const google = evaluateAccount(client, "google", googleSnap);
  const meta = evaluateAccount(client, "meta", metaSnap);

  const statuses = [google?.status, meta?.status].filter(Boolean);

  let worstStatus = "no_data";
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
