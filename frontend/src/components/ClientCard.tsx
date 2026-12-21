import React, { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Clock, AlertCircle, AlertTriangle, Pause, MoreVertical, Check } from "lucide-react";
import { Client, SpendSnapshot, ClientStatus, checkZeroFundsThreshold } from "../hooks/useClients";
import PlatformBadge from "./PlatformBadge";
import { formatINR, getDaysRemainingStatus, formatDateTime } from "../lib/formatters";
import { computeDaysRemaining } from "../lib/tax";
import { updateClientStatus } from "../lib/supabase";
import StatusConfirmModal from "./StatusConfirmModal";
import AddBudgetMenu from "./AddBudgetMenu";
import { usagePercent } from "../lib/budgetThreshold";
import FundsProblems from "./FundsProblems";
import { fundsProblems } from "../lib/fundsProblems";

interface ClientCardProps {
  client: Client;
  googleSnapshot: SpendSnapshot | undefined;
  metaSnapshot: SpendSnapshot | undefined;
  status?: "critical" | "warning" | "healthy" | "none";
  snapshots?: SpendSnapshot[];
}

export const ClientCard: React.FC<ClientCardProps> = ({
  client,
  googleSnapshot,
  metaSnapshot,
  status = "none",
  snapshots,
}) => {
  const [currentStatus, setCurrentStatus] = useState<ClientStatus>(
    client.status || (client.isActive ? "active" : "deactivated")
  );
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<ClientStatus | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCurrentStatus(client.status || (client.isActive ? "active" : "deactivated"));
  }, [client.status, client.isActive]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    if (isMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isMenuOpen]);

  const { isZeroFunds, isZeroFundsOver10Days, daysZero } = checkZeroFundsThreshold(
    client,
    googleSnapshot,
    metaSnapshot,
    snapshots,
    10
  );

  const requestStatusChange = (newStatus: ClientStatus) => {
    if (isUpdatingStatus || currentStatus === newStatus) return;
    setPendingStatus(newStatus);
  };

  const handleConfirmStatusChange = async () => {
    if (!pendingStatus || isUpdatingStatus) return;
    const target = pendingStatus;
    setCurrentStatus(target);
    setIsUpdatingStatus(true);
    setPendingStatus(null);
    try {
      await updateClientStatus(client.id, target);
    } catch (err) {
      console.error("Failed to update client status:", err);
      setCurrentStatus(client.status || (client.isActive ? "active" : "deactivated"));
    } finally {
      setIsUpdatingStatus(false);
    }
  };
  const renderPlatformSection = (
    platform: "google" | "meta",
    snapshot: SpendSnapshot | undefined
  ) => {
    if (!snapshot) {
      return (
        <div className="py-3 border-t-1.5 border-line">
          <div className="flex items-center justify-between mb-2">
            <PlatformBadge platform={platform} />
            <span className="text-xs font-normal tracking-3 text-muted">No data synchronized</span>
          </div>
          <FundsProblems problems={fundsProblems(client, platform, undefined)} />
        </div>
      );
    }

    const displayAvailableFunds = platform === "google"
      ? (client.googleAvailableFunds !== undefined ? client.googleAvailableFunds : snapshot.availableFunds)
      : (client.metaAvailableFunds !== undefined ? client.metaAvailableFunds : snapshot.availableFunds);

    // Recomputed rather than taken straight from the snapshot so the figure
    // stays correct after a manual balance adjustment or logged payment.
    const recomputed = computeDaysRemaining(displayAvailableFunds, snapshot.dailyBudget, snapshot.effectiveDailyBurn);
    const daysRemaining = recomputed !== null ? recomputed : snapshot.daysRemaining;

    const { color, bg, text } = getDaysRemainingStatus(daysRemaining);

    const info = snapshot.syncInfo;
    const syncFailed = info?.status === "failed";
    // Never read (or unreadable with no manual balance): show a dash, not a made-up ₹0.
    const noFigures = (syncFailed && info?.neverSynced) || (info?.fundsUnknown && !(displayAvailableFunds > 0));
    // Card / invoiced postpaid: nothing to run out of; Meta only reports what is owed.
    const cardPostpaid = snapshot.accountType === "postpaid" && info?.amountDue != null && (daysRemaining === null || daysRemaining === undefined);
    const cap = platform === "google" ? client.googleBudgetThreshold : client.metaBudgetThreshold;
    const budgetUsed = snapshot.accountType === "postpaid" && cap && cap > 0 ? Math.round(usagePercent(snapshot.monthlySpend, cap)) : null;

    return (
      <div className="py-3 border-t-1.5 border-line">
        <div className="flex items-center justify-between mb-3">
          <PlatformBadge platform={platform} />
          {currentStatus === "deactivated" ? (
            <span className="badge bg-off text-sub border-1.5 border-line">Deactive</span>
          ) : noFigures && !syncFailed ? (
            <span className="badge bg-off text-sub border-1.5 border-line">Funds unknown</span>
          ) : syncFailed ? (
            <span className="badge bg-[#fef2f2] text-[#dc2626] border-1.5 border-[#dc2626]">Sync failed</span>
          ) : cardPostpaid ? (
            <span className="badge bg-white text-ink border-1.5 border-ink">Postpaid · card</span>
          ) : snapshot.accountType === "postpaid" && (daysRemaining === null || daysRemaining === undefined) ? (
            <span className="badge bg-white text-ink border-1.5 border-ink">Unlimited</span>
          ) : (
            <span className={`badge border-1.5 ${bg} ${color}`}>{text} remaining</span>
          )}
        </div>

        <FundsProblems problems={fundsProblems(client, platform, snapshot)} className="mb-2" />

        <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-semibold tracking-12 uppercase text-sub truncate">{cardPostpaid ? "Amount due" : syncFailed ? "Last known" : "Available"}</p>
            {/* Only true unlimited postpaid (without any balance or days countdown) shows "Unlimited" */}
            <p className="text-xs sm:text-[14px] md:text-[15px] font-semibold tracking-tight text-ink truncate" title={noFigures ? "Not available" : cardPostpaid ? formatINR(info!.amountDue!) : snapshot.accountType === "postpaid" && (daysRemaining === null || daysRemaining === undefined) ? "Unlimited" : formatINR(displayAvailableFunds)}>
              {noFigures ? "—" : cardPostpaid ? formatINR(info!.amountDue!) : snapshot.accountType === "postpaid" && (daysRemaining === null || daysRemaining === undefined) ? "Unlimited" : formatINR(displayAvailableFunds)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-semibold tracking-12 uppercase text-sub truncate">Daily Budget</p>
            <p className="text-xs sm:text-[14px] md:text-[15px] font-semibold tracking-tight text-ink truncate" title={`${formatINR(snapshot.dailyBudget)}/d`}>
              {noFigures && syncFailed ? "—" : `${formatINR(snapshot.dailyBudget)}/d`}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-semibold tracking-12 uppercase text-sub truncate">Month Spend</p>
            <p className="text-xs sm:text-[14px] md:text-[15px] font-semibold tracking-tight text-ink truncate" title={formatINR(snapshot.monthlySpend)}>
              {noFigures && syncFailed ? "—" : formatINR(snapshot.monthlySpend)}
            </p>
          </div>
        </div>

        {budgetUsed !== null && (
          <p className={`mt-2 text-[11px] font-semibold ${budgetUsed >= 100 ? "text-[#dc2626]" : budgetUsed >= 90 ? "text-[#b45309]" : "text-sub"}`}>
            Budget used: {budgetUsed}% ({formatINR(snapshot.monthlySpend)} of {formatINR(cap!)})
          </p>
        )}

        <div className="mt-3 flex items-center justify-between text-[12px] tracking-3 text-sub">
          <span className="flex items-center">
            <Clock className="w-3.5 h-3.5 mr-1.5" />
            Updated {formatDateTime(snapshot.updatedAt)}
          </span>
          <span className="badge bg-off text-sub text-[11px] tracking-6">{snapshot.accountType}</span>
        </div>
      </div>
    );
  };

  const isGoogleConfigured = !!client.googleAdsCustomerId;
  const isMetaConfigured = client.metaAdAccountIds && client.metaAdAccountIds.length > 0;

  const hoverBorderClass =
    status === "critical"
      ? "hover:border-[#dc2626]"
      : status === "warning"
      ? "hover:border-[#f59e0b]"
      : status === "healthy"
      ? "hover:border-[#15803d]"
      : "hover:border-ink";

  return (
    <div
      className={`card flex flex-col justify-between transition-colors relative ${
        currentStatus === "paused"
          ? "border-[#f59e0b] bg-[#fffdfa]"
          : currentStatus === "deactivated"
          ? "border-sub/50 bg-[#fafafa]"
          : hoverBorderClass
      }`}
    >
      <div className="p-3.5 sm:p-5 flex-1">
        {/* Card Header: Client Name & Interactive Status Control (Available for ALL clients) */}
        <div className="flex items-start justify-between gap-2.5 mb-3.5">
          <div className="min-w-0 flex-1">
            <h3 className="text-base sm:text-lg font-semibold tracking-2 text-ink truncate" title={client.name}>
              {client.name}
            </h3>
            {currentStatus !== "deactivated" && isZeroFunds && (
              <span
                className={`inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-bold px-1.5 py-0.5 rounded mt-0.5 border ${
                  isZeroFundsOver10Days
                    ? "text-[#dc2626] bg-[#fef2f2] border-[#dc2626]"
                    : "text-[#b45309] bg-[#fffbeb] border-[#f59e0b]"
                }`}
              >
                <AlertTriangle className={`w-3 h-3 ${isZeroFundsOver10Days ? "text-[#dc2626]" : "text-[#d97706]"}`} />
                Zero Funds ({daysZero}d)
              </span>
            )}
          </div>

          {/* Status Badge with 3-Dots Dropdown Menu */}
          <div className="relative shrink-0 z-30" ref={menuRef}>
            <div className="inline-flex items-center rounded-md border-1.5 border-ink bg-white p-0.5 shadow-xs">
              {/* Current Status Indicator Pill */}
              <span
                className={`px-2 py-0.5 sm:px-2.5 sm:py-1 text-[10px] sm:text-[11px] font-bold tracking-3 uppercase rounded flex items-center gap-1 sm:gap-1.5 ${
                  currentStatus === "active"
                    ? "bg-[#15803d] text-white"
                    : currentStatus === "paused"
                    ? "bg-[#f59e0b] text-ink font-extrabold"
                    : "bg-ink text-white"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    currentStatus === "active"
                      ? "bg-white animate-pulse"
                      : currentStatus === "paused"
                      ? "bg-ink"
                      : "bg-white"
                  }`}
                />
                {currentStatus === "active" ? "Active" : currentStatus === "paused" ? "Pause" : "Deactive"}
              </span>

              {/* 3 Dots Menu Button beside status */}
              <button
                type="button"
                onClick={() => setIsMenuOpen((prev) => !prev)}
                disabled={isUpdatingStatus}
                className="p-1 hover:bg-off rounded text-ink transition-colors ml-0.5 cursor-pointer"
                title="Options: Change client status"
                aria-label="Status options"
              >
                <MoreVertical className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Dropdown Menu for choosing Active / Pause / Deactive */}
            {isMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-44 sm:w-48 bg-white border-2 border-ink rounded-lg shadow-[3px_3px_0px_#111827] py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100">
                <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-8 text-sub border-b border-line mb-1">
                  Change Status
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    requestStatusChange("active");
                  }}
                  className={`w-full text-left px-3 py-2 text-xs font-semibold flex items-center justify-between transition-colors ${
                    currentStatus === "active"
                      ? "bg-[#f0fdf4] text-[#15803d]"
                      : "hover:bg-off text-ink"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#15803d]" />
                    <span>Active</span>
                  </span>
                  {currentStatus === "active" && (
                    <Check className="w-3.5 h-3.5 text-[#15803d]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    requestStatusChange("paused");
                  }}
                  className={`w-full text-left px-3 py-2 text-xs font-semibold flex items-center justify-between transition-colors ${
                    currentStatus === "paused"
                      ? "bg-[#fffbeb] text-[#92400e]"
                      : "hover:bg-off text-ink"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#f59e0b]" />
                    <span>Pause</span>
                  </span>
                  {currentStatus === "paused" && (
                    <Check className="w-3.5 h-3.5 text-[#92400e]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    requestStatusChange("deactivated");
                  }}
                  className={`w-full text-left px-3 py-2 text-xs font-semibold flex items-center justify-between transition-colors ${
                    currentStatus === "deactivated"
                      ? "bg-off text-ink font-bold"
                      : "hover:bg-off text-ink"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-sub" />
                    <span>Deactive</span>
                  </span>
                  {currentStatus === "deactivated" && (
                    <Check className="w-3.5 h-3.5 text-ink" />
                  )}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Status Notification Banner for Paused / Deactivated Clients */}
        {currentStatus === "paused" && (
          <div className="mb-3 px-3 py-2 bg-[#fffbeb] border-1.5 border-[#f59e0b] rounded-md flex items-center justify-between text-xs font-semibold text-[#92400e]">
            <span className="flex items-center gap-1.5">
              <Pause className="w-3.5 h-3.5 text-[#d97706] shrink-0" />
              Client is Paused — Reports & alerts stopped.
            </span>
            <button
              type="button"
              disabled={isUpdatingStatus}
              onClick={() => requestStatusChange("active")}
              className="text-[11px] font-bold uppercase underline hover:text-ink ml-2 shrink-0"
            >
              Resume
            </button>
          </div>
        )}

        {currentStatus === "deactivated" && (
          <div className="mb-3 px-3 py-2 bg-off border-1.5 border-sub/40 rounded-md flex items-center justify-between text-xs font-semibold text-sub">
            <span>Client is Deactive — Reports disabled.</span>
            <button
              type="button"
              disabled={isUpdatingStatus}
              onClick={() => requestStatusChange("active")}
              className="text-[11px] font-bold uppercase underline hover:text-ink ml-2 shrink-0"
            >
              Activate
            </button>
          </div>
        )}

        {/* Setup warning when no ad accounts are attached */}
        {!isGoogleConfigured && !isMetaConfigured && (
          <div className="bg-brand border-1.5 border-ink rounded-md p-3 mb-2 flex items-start text-[13px] font-medium tracking-3 text-ink">
            <AlertCircle className="w-4 h-4 mr-2 mt-0.5 shrink-0" />
            <span>No ad accounts configured. Edit client details in Settings to add accounts.</span>
          </div>
        )}

        {isGoogleConfigured && renderPlatformSection("google", googleSnapshot)}
        {isMetaConfigured && renderPlatformSection("meta", metaSnapshot)}
      </div>

      {/* Footer bar with live reporting indicator and details link */}
      <div className="bg-off border-t-1.5 border-ink px-4 sm:px-5 py-2.5 flex justify-between items-center text-xs">
        <span className="text-[11px] font-medium flex items-center gap-1.5">
          {currentStatus === "active" ? (
            <span className="text-[#15803d] font-semibold flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#15803d] animate-pulse"></span>
              Reports Active
            </span>
          ) : currentStatus === "paused" ? (
            <span className="text-[#b45309] font-semibold flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#f59e0b]"></span>
              Reports Paused
            </span>
          ) : (
            <span className="text-sub font-semibold flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-sub"></span>
              Reports Disabled
            </span>
          )}
        </span>

        <div className="flex items-center gap-3">
          <AddBudgetMenu googleAdsCustomerId={client.googleAdsCustomerId} metaAdAccountIds={client.metaAdAccountIds} />
          <Link
            to={`/clients/${client.slug}`}
            className="text-[13px] font-semibold tracking-6 uppercase text-ink hover:text-sub transition-colors"
          >
            View Details &rarr;
          </Link>
        </div>
      </div>

      {/* Confirmation modal before updating client status */}
      <StatusConfirmModal
        isOpen={pendingStatus !== null}
        clientName={client.name}
        currentStatus={currentStatus}
        targetStatus={pendingStatus}
        isUpdating={isUpdatingStatus}
        onConfirm={handleConfirmStatusChange}
        onCancel={() => setPendingStatus(null)}
      />
    </div>
  );
};
export default ClientCard;
