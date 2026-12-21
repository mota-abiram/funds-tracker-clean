/**
 * Normalizes an Indian mobile number to the canonical "+91XXXXXXXXXX" form.
 *
 * Accepts the shapes people actually paste — "98765 43210", "9999999999",
 * "091 9999999999", "9999999999" — and reduces them to the last 10 digits.
 * Returns null if the result isn't a plausible Indian mobile, so callers can
 * reject the input rather than silently storing an unreachable number.
 */
export const normalizePhone = (raw: string): string | null => {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 10) return null;

  const local = digits.slice(-10);
  // Indian mobile numbers start 6-9; anything else is a landline or a typo.
  if (!/^[6-9]\d{9}$/.test(local)) return null;

  // Reject a longer number whose prefix isn't a recognisable India country code.
  const prefix = digits.slice(0, -10);
  if (prefix && prefix !== "91" && prefix !== "091" && prefix !== "0") return null;

  return `+91${local}`;
};

/** Formats a stored number for display, e.g. "9999999999" → "+91 98765 43210". */
export const formatPhone = (value?: string): string => {
  if (!value) return "";
  const normalized = normalizePhone(value);
  if (!normalized) return value;
  const local = normalized.slice(3);
  return `+91 ${local.slice(0, 5)} ${local.slice(5)}`;
};
