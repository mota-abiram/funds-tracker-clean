import React from "react";
import { Pause, CheckCircle2, XCircle, X } from "lucide-react";
import { ClientStatus } from "../hooks/useClients";

interface StatusConfirmModalProps {
  isOpen: boolean;
  clientName: string;
  currentStatus: ClientStatus;
  targetStatus: ClientStatus | null;
  isUpdating?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const StatusConfirmModal: React.FC<StatusConfirmModalProps> = ({
  isOpen,
  clientName,
  currentStatus,
  targetStatus,
  isUpdating = false,
  onConfirm,
  onCancel,
}) => {
  if (!isOpen || !targetStatus) return null;

  const targetLabel =
    targetStatus === "active"
      ? "Active"
      : targetStatus === "paused"
      ? "Pause"
      : "Deactive";

  const getImpactDescription = () => {
    switch (targetStatus) {
      case "active":
        return "Daily digest reports, runway alerts, and email notifications will be generated and dispatched as normal.";
      case "paused":
        return "Automated daily reports, daily digests, and runway email/WhatsApp alerts will be temporarily suspended.";
      case "deactivated":
        return "Client will be marked as deactivated and all report generation and alert checks will be stopped.";
    }
  };

  const getIcon = () => {
    switch (targetStatus) {
      case "active":
        return <CheckCircle2 className="w-6 h-6 text-[#15803d]" />;
      case "paused":
        return <Pause className="w-6 h-6 text-[#d97706]" />;
      case "deactivated":
        return <XCircle className="w-6 h-6 text-sub" />;
    }
  };

  const getButtonClass = () => {
    switch (targetStatus) {
      case "active":
        return "bg-[#15803d] text-white hover:bg-[#166534] border-1.5 border-ink";
      case "paused":
        return "bg-[#f59e0b] text-ink hover:bg-[#d97706] hover:text-white border-1.5 border-ink";
      case "deactivated":
        return "bg-ink text-white hover:bg-black border-1.5 border-ink";
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onCancel}
    >
      <div
        className="bg-white border-2 border-ink shadow-[5px_5px_0px_#111827] rounded-lg max-w-md w-full p-6 relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onCancel}
          disabled={isUpdating}
          className="absolute top-4 right-4 text-muted hover:text-ink p-1 rounded transition-colors"
          title="Cancel"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-start gap-3.5 mb-4">
          <div className="p-2.5 rounded-lg border-1.5 border-ink bg-off shrink-0">
            {getIcon()}
          </div>
          <div>
            <h3 className="text-lg font-bold tracking-2 text-ink">
              Confirm Status Change
            </h3>
            <p className="text-xs font-medium text-sub mt-0.5">
              Client: <span className="font-bold text-ink">{clientName}</span>
            </p>
          </div>
        </div>

        <div className="bg-off border-1.5 border-line rounded-md p-3.5 mb-5 text-[13px] leading-relaxed text-ink">
          <p className="font-semibold text-ink mb-1.5">
            Do you really want to choose <span className="uppercase font-bold underline">{targetLabel}</span>?
          </p>
          <div className="text-xs text-sub mb-2.5 flex items-center gap-1.5">
            <span>Changing status from</span>
            <span className="font-bold text-ink uppercase px-1.5 py-0.5 bg-white border border-line rounded">{currentStatus}</span>
            <span>&rarr;</span>
            <span className="font-bold text-ink uppercase px-1.5 py-0.5 bg-white border border-line rounded">{targetLabel}</span>
          </div>
          <p className="text-sub text-xs">
            {getImpactDescription()}
          </p>
        </div>

        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={isUpdating}
            className="btn-secondary text-xs py-2 px-3.5 font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isUpdating}
            className={`text-xs py-2 px-4 font-bold rounded-md uppercase tracking-4 transition-colors flex items-center gap-1.5 ${getButtonClass()}`}
          >
            {isUpdating ? "Updating..." : `Yes, Set to ${targetLabel}`}
          </button>
        </div>
      </div>
    </div>
  );
};

export default StatusConfirmModal;
