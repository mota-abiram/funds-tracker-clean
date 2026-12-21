// Pure helpers for the Meta sync: what an ad account's funds really are, and
// whether the sync result can be trusted. Kept separate so they can be tested.

// Meta account_status values that mean ads are, or are about to be, stopped by billing.
const BILLING_ISSUES = {
  2: "Account disabled",
  3: "Payment failed (unsettled)",
  8: "Payment pending settlement",
  9: "Payment overdue (grace period)",
};

export const accountIssue = (account) => {
  const label = BILLING_ISSUES[account.account_status];
  return label ? { status: account.account_status, label } : null;
};

/**
 * Funds for one ad account.
 * - prepaid: wallet balance from the funding source text
 * - postpaid with a spend limit: limit minus spent (remaining headroom)
 * - postpaid on a card / invoicing with no limit: no funds exist. `balance` is the amount
 *   still owed to Meta, so it is reported as `amountDue`, never as available funds.
 */
export const accountFunds = (account) => {
  const balance = account.balance ? parseFloat(account.balance) / 100 : 0;
  if (account.is_prepay_account === true) {
    const match = account.funding_source_details?.display_string?.match(/(?:[\$₹£€¥]|\w{3})\s*([\d,]+\.?\d*)/);
    const wallet = match ? parseFloat(match[1].replace(/,/g, "")) : 0;
    return { kind: "prepaid", funds: wallet > 0 ? wallet : balance, amountDue: null };
  }
  const cap = account.spend_cap ? parseFloat(account.spend_cap) / 100 : 0;
  if (cap > 0) {
    const spent = account.amount_spent ? parseFloat(account.amount_spent) / 100 : 0;
    return { kind: "postpaid", funds: Math.max(0, cap - spent), amountDue: null };
  }
  return { kind: "postpaid", funds: 0, amountDue: balance };
};

/** ok = every account answered, partial = some failed (funds undercounted), failed = none answered. */
export const buildSyncInfo = ({ errors, okAccounts, issues, amountDue, now }) => ({
  status: errors.length === 0 ? "ok" : okAccounts === 0 ? "failed" : "partial",
  errors,
  issues,
  amountDue: amountDue === null ? null : Math.round(amountDue),
  checkedAt: now,
});
