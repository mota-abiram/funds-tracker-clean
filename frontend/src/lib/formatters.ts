/**
 * Formats a number to Indian Rupee (INR) currency format.
 */
export const formatINR = (value: number | undefined | null): string => {
  if (value === undefined || value === null) return "₹0";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);
};

/**
 * Evaluates days remaining and returns color code / status.
 */
export const getDaysRemainingStatus = (
  days: number | null | undefined
): {
  color: string;
  bg: string;
  text: string;
  status: "critical" | "warning" | "healthy" | "none";
} => {
  // Urgency is the one place the brand palette is extended: a funds tracker
  // has to make "about to run dry" readable at a glance, and yellow/black
  // alone cannot carry that. Everything else follows the design system.
  if (days === null || days === undefined) {
    return {
      color: "text-sub",
      bg: "bg-off border-ink",
      text: "N/A",
      status: "none",
    };
  }

  if (days < 5) {
    return {
      color: "text-white",
      bg: "bg-[#dc2626] border-ink",
      text: `${days} days`,
      status: "critical",
    };
  }

  if (days < 10) {
    return {
      color: "text-ink",
      bg: "bg-[#f59e0b] border-ink",
      text: `${days} days`,
      status: "warning",
    };
  }

  return {
    color: "text-white",
    bg: "bg-[#15803d] border-ink",
    text: `${days} days`,
    status: "healthy",
  };
};

/**
 * Formats timestamp to human readable date
 */
export const formatDateTime = (timestamp: any): string => {
  if (!timestamp) return "Never";
  const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  return date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    day: "numeric",
    month: "short",
  });
};
