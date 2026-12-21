import React from "react";
import { AlertOctagon, X } from "lucide-react";
import { Client, SpendSnapshot } from "../hooks/useClients";

interface AlertBannerProps {
  criticalSnapshots: { client: Client; snapshot: SpendSnapshot }[];
}

export const AlertBanner: React.FC<AlertBannerProps> = ({ criticalSnapshots }) => {
  const [isVisible, setIsVisible] = React.useState(true);

  if (!isVisible || criticalSnapshots.length === 0) return null;

  return (
    <div className="bg-danger border-1.5 border-ink rounded-lg text-white py-2.5 px-3.5 sm:py-3 sm:px-4 relative z-10 flex items-center justify-between mb-4 sm:mb-6 shadow-[2px_2px_0px_#111827]">
      <div className="flex items-center space-x-2 overflow-hidden min-w-0">
        <AlertOctagon className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
        <span className="text-xs sm:text-[13px] font-bold sm:font-semibold tracking-wider sm:tracking-8 uppercase whitespace-nowrap">
          Alert:
        </span>
        <div className="text-xs sm:text-[13px] font-normal tracking-3 truncate">
          {criticalSnapshots.map((item, index) => (
            <span key={item.snapshot.id} className="inline-block mr-2 sm:mr-3">
              <strong className="font-semibold">{item.client.name}</strong>{" "}
              ({item.snapshot.platform === "google" ? "Google" : "Meta"}) has only{" "}
              {item.snapshot.daysRemaining} days remaining
              {index < criticalSnapshots.length - 1 && " |"}
            </span>
          ))}
        </div>
      </div>
      <button
        onClick={() => setIsVisible(false)}
        className="p-1 ml-2 rounded text-white hover:bg-danger-hover transition-colors shrink-0 cursor-pointer"
        aria-label="Dismiss Alert"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
export default AlertBanner;
