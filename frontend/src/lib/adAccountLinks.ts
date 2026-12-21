/** Deep links to each ad platform's billing page, where funds are added manually. */

export function googleBillingUrl(customerId?: string): string | null {
  const id = (customerId || "").replace(/\D/g, "");
  return id ? `https://ads.google.com/aw/billing/summary?__e=${id}` : null;
}

export function metaBillingUrl(accountIds?: string[]): string | null {
  const id = (accountIds?.[0] || "").replace(/^act_/i, "").replace(/\D/g, "");
  return id ? `https://business.facebook.com/billing_hub/payment_settings?asset_id=${id}` : null;
}
