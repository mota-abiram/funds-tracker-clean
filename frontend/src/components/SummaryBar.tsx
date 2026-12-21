import React from "react";
import { Users, AlertOctagon, AlertTriangle, ShieldCheck } from "lucide-react";

interface SummaryBarProps {
  totalClients: number;
  criticalCount: number;
  warningCount: number;
  healthyCount: number;
  activeFilter?: string;
  onSelectFilter?: (filter: "all" | "critical" | "warning" | "healthy") => void;
}

interface StatBoxProps {
  icon: React.ReactNode;
  label: string;
  value: number;
  subtitle?: string;
  valueClass?: string;
  isActive?: boolean;
  activeClass?: string;
  hoverClass?: string;
  onClick?: () => void;
}

const StatBox: React.FC<StatBoxProps> = ({
  icon,
  label,
  value,
  subtitle,
  valueClass = "text-ink",
  isActive = false,
  activeClass = "bg-brand text-ink border-ink shadow-[4px_4px_0px_#111827]",
  hoverClass = "hover:bg-brand hover:border-ink hover:shadow-[3px_3px_0px_#111827]",
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full text-left card p-3 sm:p-4 md:p-5 flex items-center justify-between transition-all duration-150 cursor-pointer group ${
      isActive
        ? `${activeClass} -translate-y-0.5`
        : `bg-white hover:-translate-y-0.5 active:translate-y-0 ${hoverClass}`
    }`}
    title={`Click to show ${label} clients`}
  >
    <div className="flex items-center space-x-2.5 sm:space-x-4 min-w-0">
      <div className={`shrink-0 transition-colors ${isActive ? "text-inherit" : "text-sub group-hover:text-inherit"}`}>
        {icon}
      </div>
      <div className="min-w-0">
        <p
          className={`text-[10px] sm:text-[11px] font-bold tracking-wider sm:tracking-12 uppercase truncate transition-colors ${
            isActive ? "text-inherit" : "text-sub group-hover:text-inherit"
          }`}
        >
          {label}
        </p>
        <p
          className={`text-2xl sm:text-3xl md:text-[36px] xl:text-[42px] leading-tight sm:leading-none font-bold tracking-tight transition-colors ${
            isActive ? "text-inherit" : `${valueClass} group-hover:text-inherit`
          }`}
        >
          {value}
        </p>
        {subtitle && (
          <p
            className={`text-[10px] sm:text-[11px] font-medium truncate mt-0.5 transition-colors ${
              isActive ? "text-inherit/90" : "text-sub/90 group-hover:text-inherit/90"
            }`}
          >
            {subtitle}
          </p>
        )}
      </div>
    </div>

    {isActive && (
      <span className="hidden sm:inline-block shrink-0 text-[9px] sm:text-[10px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 sm:px-2 rounded border border-ink bg-white text-ink shadow-[1px_1px_0px_#111827] ml-1">
        Active
      </span>
    )}
  </button>
);

export const SummaryBar: React.FC<SummaryBarProps> = ({
  totalClients,
  criticalCount,
  warningCount,
  healthyCount,
  activeFilter = "all",
  onSelectFilter,
}) => {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 mb-6 sm:mb-8">
      {/* All Clients: Brand Yellow on Hover / Active */}
      <StatBox
        icon={<Users className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />}
        label="All Clients"
        value={totalClients}
        isActive={activeFilter === "all"}
        activeClass="bg-brand text-ink border-ink shadow-[4px_4px_0px_#111827]"
        hoverClass="hover:bg-brand hover:border-ink text-ink hover:text-ink"
        onClick={() => onSelectFilter?.("all")}
      />

      {/* Critical / Alerts: Red on Hover / Active */}
      <StatBox
        icon={<AlertOctagon className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />}
        label="Critical (<5d)"
        value={criticalCount}
        valueClass="text-[#dc2626]"
        isActive={activeFilter === "critical"}
        activeClass="bg-[#dc2626] text-white border-ink shadow-[4px_4px_0px_#111827]"
        hoverClass="hover:bg-[#dc2626] hover:border-ink text-ink hover:text-white"
        onClick={() => onSelectFilter?.("critical")}
      />

      {/* Warning: Orange on Hover / Active */}
      <StatBox
        icon={<AlertTriangle className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />}
        label="Warning (5–10d)"
        value={warningCount}
        valueClass="text-[#b45309]"
        isActive={activeFilter === "warning"}
        activeClass="bg-[#f59e0b] text-ink border-ink shadow-[4px_4px_0px_#111827]"
        hoverClass="hover:bg-[#f59e0b] hover:border-ink text-ink hover:text-ink"
        onClick={() => onSelectFilter?.("warning")}
      />

      {/* Healthy: Green on Hover / Active */}
      <StatBox
        icon={<ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />}
        label="Healthy"
        value={healthyCount}
        valueClass="text-[#15803d]"
        isActive={activeFilter === "healthy"}
        activeClass="bg-[#15803d] text-white border-ink shadow-[4px_4px_0px_#111827]"
        hoverClass="hover:bg-[#15803d] hover:border-ink text-ink hover:text-white"
        onClick={() => onSelectFilter?.("healthy")}
      />
    </div>
  );
};

export default SummaryBar;
