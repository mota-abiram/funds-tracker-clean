import React from "react";
import { AlertCircle } from "lucide-react";
import type { FundsProblem } from "../lib/fundsProblems";

export const FundsProblems: React.FC<{ problems: FundsProblem[]; className?: string }> = ({ problems, className = "" }) => {
  if (!problems.length) return null;
  return (
    <div className={`space-y-1.5 ${className}`}>
      {problems.map((p) => (
        <p
          key={p.message}
          role="alert"
          className={`flex items-start gap-1.5 rounded border-1.5 px-2 py-1.5 text-[11px] sm:text-xs font-semibold leading-snug ${
            p.severity === "error" ? "bg-[#fef2f2] border-[#dc2626] text-[#b91c1c]" : "bg-[#fffbeb] border-[#f59e0b] text-[#92400e]"
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" />
          <span>{p.message}</span>
        </p>
      ))}
    </div>
  );
};

export default FundsProblems;
