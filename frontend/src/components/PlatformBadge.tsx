import React from "react";

interface PlatformBadgeProps {
  platform: "google" | "meta";
}

export const PlatformBadge: React.FC<PlatformBadgeProps> = ({ platform }) => {
  // Google carries the brand yellow; Meta carries its own platform blue.
  if (platform === "google") {
    return <span className="badge bg-brand text-ink">Google Ads</span>;
  }

  return <span className="badge bg-meta text-white">Meta Ads</span>;
};
export default PlatformBadge;
