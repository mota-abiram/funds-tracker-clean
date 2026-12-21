import React, { useState, useEffect } from "react";
import {
  X,
  Search,
  Eye,
  Calendar,
  Download,
} from "lucide-react";
import { useClients } from "../hooks/useClients";
import { formatINR } from "../lib/formatters";
import PlatformBadge from "./PlatformBadge";
import { computeDaysRemaining } from "../lib/tax";
import { downloadMonthlyReportPdf } from "../lib/pdfReportGenerator";

interface QuickReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeSlug?: string;
  initialClientId?: string;
}

export const QuickReportModal: React.FC<QuickReportModalProps> = ({
  isOpen,
  onClose,
  activeSlug,
  initialClientId,
}) => {
  const { clients, getLatestSnapshot } = useClients();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedClientId, setSelectedClientId] = useState<string>("");
  const [activeReportType, setActiveReportType] = useState<"runway" | "monthly">("runway");

  // Keep selected client ID aligned with activeSlug / initialClientId whenever modal opens or route changes
  useEffect(() => {
    if (!isOpen) return;
    if (activeSlug && clients.length > 0) {
      const match = clients.find((c) => c.slug === activeSlug || c.id === activeSlug);
      if (match) {
        setSelectedClientId(match.id);
        return;
      }
    }
    if (initialClientId) {
      setSelectedClientId(initialClientId);
    }
  }, [isOpen, activeSlug, initialClientId, clients]);

  if (!isOpen) return null;

  const activeClients = (clients || []).filter(
    (c) => c && c.status !== "deactivated" && c.isActive !== false
  );

  const filteredClients = activeClients.filter((c) =>
    c.name.toLowerCase().includes(searchQuery.toLowerCase().trim())
  );

  // Synchronously prioritize:
  // 1. Explicitly selected client by user in dropdown (selectedClientId)
  // 2. Active client dashboard currently open (activeSlug or initialClientId)
  // 3. First search result or first active client
  const matchedFromContext =
    (activeSlug && activeClients.find((c) => c.slug === activeSlug || c.id === activeSlug)) ||
    (initialClientId && activeClients.find((c) => c.id === initialClientId));

  const selectedClient =
    (selectedClientId && activeClients.find((c) => c.id === selectedClientId)) ||
    matchedFromContext ||
    (searchQuery.trim() ? filteredClients[0] : activeClients[0]);

  const googleSnap = selectedClient ? getLatestSnapshot(selectedClient.id, "google") : undefined;
  const metaSnap = selectedClient ? getLatestSnapshot(selectedClient.id, "meta") : undefined;

  // Monthly Metrics Calculation
  const gSpend = Number(googleSnap?.monthlySpend || 0);
  const mSpend = Number(metaSnap?.monthlySpend || 0);
  const totalSpend = gSpend + mSpend;

  const gFunds = Number(
    selectedClient?.googleAvailableFunds !== undefined
      ? selectedClient.googleAvailableFunds
      : googleSnap?.availableFunds || 0
  );
  const mFunds = Number(
    selectedClient?.metaAvailableFunds !== undefined
      ? selectedClient.metaAvailableFunds
      : metaSnap?.availableFunds || 0
  );
  const totalFunds = gFunds + mFunds;

  const gBudget = Number(googleSnap?.dailyBudget || 0);
  const mBudget = Number(metaSnap?.dailyBudget || 0);
  const totalBudget = gBudget + mBudget;

  const dailyBurn = Math.round(
    Number(googleSnap?.effectiveDailyBurn || gBudget) + Number(metaSnap?.effectiveDailyBurn || mBudget)
  );

  const gDays = googleSnap ? computeDaysRemaining(gFunds, gBudget, googleSnap.effectiveDailyBurn) : null;
  const mDays = metaSnap ? computeDaysRemaining(mFunds, mBudget, metaSnap.effectiveDailyBurn) : null;
  const estDays =
    gDays !== null && mDays !== null
      ? Math.min(gDays, mDays)
      : gDays !== null
      ? gDays
      : mDays;

  const targetDate = new Date();
  const monthTitle = targetDate.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  const year = targetDate.getFullYear();
  const month = targetDate.getMonth();
  const firstDayStr = new Date(year, month, 1).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const lastDayStr = new Date(year, month + 1, 0).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

  const campaignsList: any[] = [];
  if (googleSnap?.campaigns) {
    googleSnap.campaigns.forEach((c) => campaignsList.push({ ...c, platform: "google" }));
  }
  if (metaSnap?.campaigns) {
    metaSnap.campaigns.forEach((c) => campaignsList.push({ ...c, platform: "meta" }));
  }
  campaignsList.sort((a, b) => (b.spent || 0) - (a.spent || 0));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white border-2 border-ink shadow-[6px_6px_0px_#111827] rounded-xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Executive Branded Modal Header */}
        <div className="bg-[#111827] border-b-3 border-brand p-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 bg-black border-1.5 border-brand rounded-lg p-1 shrink-0 flex items-center justify-center shadow-[2px_2px_0px_#EAF937]">
              <img
                src="/logo-black.png"
                alt="Example Agency"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <div className="flex items-center gap-2 mb-0.5">
                <span className="bg-brand text-ink text-[10px] font-extrabold px-2 py-0.5 rounded uppercase tracking-wider">
                  Example Agency AGENCY
                </span>
                <span className="text-white/60 text-xs font-semibold">Live Report Engine</span>
              </div>
              <h2 className="text-base sm:text-lg font-bold tracking-tight text-white uppercase leading-tight">
                Quick Client Report Preview
              </h2>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white border-1.5 border-white/20 transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Client Selection Bar & 2 Option Toggles */}
        <div className="bg-off border-b-1.5 border-ink p-4 shrink-0 flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Client Selector with live search filter */}
          <div className="flex-1 max-w-lg flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
              <input
                type="text"
                placeholder="Search client..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="input-field pl-8 py-1.5 text-xs bg-white w-full"
              />
            </div>
            <select
              value={selectedClient?.id || ""}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="input-field py-1.5 px-3 text-xs font-bold uppercase tracking-wide bg-white cursor-pointer w-full sm:max-w-[220px]"
            >
              {filteredClients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {/* Two Report Option Buttons */}
          <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
            <button
              type="button"
              onClick={() => setActiveReportType("runway")}
              className={`flex-1 sm:flex-none px-3.5 py-1.5 text-xs font-bold uppercase tracking-4 rounded-md border-1.5 border-ink flex items-center justify-center gap-1.5 transition-all ${
                activeReportType === "runway"
                  ? "bg-brand text-ink shadow-[2px_2px_0px_#111827]"
                  : "bg-white text-sub hover:text-ink hover:bg-off"
              }`}
            >
              <Eye className="w-4 h-4" />
              <span>Preview Runway</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveReportType("monthly")}
              className={`flex-1 sm:flex-none px-3.5 py-1.5 text-xs font-bold uppercase tracking-4 rounded-md border-1.5 border-ink flex items-center justify-center gap-1.5 transition-all ${
                activeReportType === "monthly"
                  ? "bg-brand text-ink shadow-[2px_2px_0px_#111827]"
                  : "bg-white text-sub hover:text-ink hover:bg-off"
              }`}
            >
              <Calendar className="w-4 h-4" />
              <span>Monthly Report</span>
            </button>
          </div>
        </div>

        {/* Modal Content Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {!selectedClient ? (
            <div className="card p-12 text-center text-sub">
              No clients available for quick reporting.
            </div>
          ) : activeReportType === "runway" ? (
            /* Option 1: Runway Preview */
            <div className="space-y-6">
              {/* Branded Report Header Card */}
              <div className="bg-off border-1.5 border-ink rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-black border-1.5 border-brand rounded-md p-1 shrink-0 flex items-center justify-center shadow-[1px_1px_0px_#111827]">
                    <img src="/logo-black.png" alt="Example Agency" className="w-full h-full object-contain" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-extrabold uppercase bg-ink text-brand px-1.5 py-0.5 rounded tracking-wider">
                        Runway Audit
                      </span>
                      <span className="text-xs text-sub font-mono">
                        Threshold: &lt;{selectedClient.alertThresholdDays} days
                      </span>
                    </div>
                    <h3 className="text-lg font-extrabold text-ink mt-0.5">{selectedClient.name}</h3>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {selectedClient.googleAdsCustomerId && <PlatformBadge platform="google" />}
                  {selectedClient.metaAdAccountIds && selectedClient.metaAdAccountIds.length > 0 && (
                    <PlatformBadge platform="meta" />
                  )}
                  <span
                    className={`badge border-1.5 font-bold uppercase text-xs ${
                      (estDays ?? 99) < 5
                        ? "bg-danger text-white border-ink"
                        : (estDays ?? 99) < 10
                        ? "bg-[#f59e0b] text-ink border-ink"
                        : "bg-[#15803d] text-white border-ink"
                    }`}
                  >
                    {estDays !== null ? `${estDays} Days Runway` : "Postpaid Unlimited"}
                  </span>
                </div>
              </div>

              {/* Runway Status Timeline */}
              <div className="bg-off p-4 rounded-lg border-1.5 border-ink">
                <div className="flex justify-between items-center text-[11px] font-bold uppercase tracking-4 text-sub mb-2">
                  <span className="text-danger flex items-center gap-1">0d (Exhaustion)</span>
                  <span className="text-danger">5d (Critical)</span>
                  <span className="text-[#b45309]">10d (Warning)</span>
                  <span className="text-emerald-700">10d+ (Safe)</span>
                </div>
                <div className="h-3.5 bg-line rounded-full border-1.5 border-ink overflow-hidden flex relative">
                  <div className="h-full bg-red-300 border-r border-ink w-1/2" title="Critical Zone" />
                  <div className="h-full bg-amber-300 border-r border-ink w-1/2" title="Warning Zone" />
                </div>
                <div className="mt-2 flex justify-between items-center text-xs">
                  <span className="text-sub font-medium">
                    Burn rate: <strong className="text-ink">{formatINR(dailyBurn)}/day</strong>
                  </span>
                  <span className="text-sub font-medium">
                    Total balance: <strong className="text-ink">{formatINR(totalFunds)}</strong>
                  </span>
                </div>
              </div>

              {/* Platform breakdown cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Google Card */}
                {selectedClient.googleAdsCustomerId && (
                  <div className="card p-4 bg-off border-1.5 border-ink">
                    <div className="flex items-center justify-between mb-2">
                      <PlatformBadge platform="google" />
                      <span className="text-xs font-bold text-ink">
                        {gDays !== null ? `${gDays} Days` : "Unlimited"}
                      </span>
                    </div>
                    <div className="space-y-1.5 text-xs text-sub">
                      <div className="flex justify-between">
                        <span>Available Funds:</span>
                        <strong className="text-ink font-semibold">{formatINR(gFunds)}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Daily Budget:</span>
                        <strong className="text-ink font-semibold">{formatINR(gBudget)}/d</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Month Spend:</span>
                        <strong className="text-ink font-semibold">{formatINR(gSpend)}</strong>
                      </div>
                    </div>
                  </div>
                )}

                {/* Meta Card */}
                {selectedClient.metaAdAccountIds && selectedClient.metaAdAccountIds.length > 0 && (
                  <div className="card p-4 bg-off border-1.5 border-ink">
                    <div className="flex items-center justify-between mb-2">
                      <PlatformBadge platform="meta" />
                      <span className="text-xs font-bold text-ink">
                        {mDays !== null ? `${mDays} Days` : "Unlimited"}
                      </span>
                    </div>
                    <div className="space-y-1.5 text-xs text-sub">
                      <div className="flex justify-between">
                        <span>Available Funds:</span>
                        <strong className="text-ink font-semibold">{formatINR(mFunds)}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Daily Budget:</span>
                        <strong className="text-ink font-semibold">{formatINR(mBudget)}/d</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Month Spend:</span>
                        <strong className="text-ink font-semibold">{formatINR(mSpend)}</strong>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Option 2: Full Monthly Report */
            <div className="space-y-6">
              {/* Branded Monthly Overview Header Card */}
              <div className="bg-off border-1.5 border-ink rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-black border-1.5 border-brand rounded-md p-1 shrink-0 flex items-center justify-center shadow-[1px_1px_0px_#111827]">
                    <img src="/logo-black.png" alt="Example Agency" className="w-full h-full object-contain" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-extrabold uppercase bg-ink text-brand px-1.5 py-0.5 rounded tracking-wider">
                        Executive Monthly Review
                      </span>
                      <span className="text-xs text-sub font-medium">
                        Period: <strong>{firstDayStr} – {lastDayStr}</strong> ({monthTitle})
                      </span>
                    </div>
                    <h3 className="text-lg font-extrabold text-ink mt-0.5">{selectedClient.name}</h3>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => downloadMonthlyReportPdf(selectedClient, googleSnap, metaSnap)}
                  className="btn-primary text-xs py-2 px-3.5 flex items-center gap-1.5 font-bold uppercase tracking-wider self-start sm:self-auto shadow-[2px_2px_0px_#111827] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Month-End PDF</span>
                </button>
              </div>

              {/* 4 Summary KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="card p-3.5 bg-off border-1.5 border-ink">
                  <span className="text-[10px] font-extrabold text-sub uppercase tracking-wider block">
                    Total Monthly Spend
                  </span>
                  <span className="text-xl font-extrabold text-ink block mt-1">
                    {formatINR(totalSpend)}
                  </span>
                  <span className="text-[10px] text-sub block mt-0.5 font-medium">
                    Google: {formatINR(gSpend)} • Meta: {formatINR(mSpend)}
                  </span>
                </div>

                <div className="card p-3.5 bg-off border-1.5 border-ink">
                  <span className="text-[10px] font-extrabold text-sub uppercase tracking-wider block">
                    Closing Balance
                  </span>
                  <span className="text-xl font-extrabold text-[#166534] block mt-1">
                    {formatINR(totalFunds)}
                  </span>
                  <span className="text-[10px] text-sub block mt-0.5 font-medium">
                    Google: {formatINR(gFunds)} • Meta: {formatINR(mFunds)}
                  </span>
                </div>

                <div className="card p-3.5 bg-off border-1.5 border-ink">
                  <span className="text-[10px] font-extrabold text-sub uppercase tracking-wider block">
                    Daily Burn Rate
                  </span>
                  <span className="text-xl font-extrabold text-ink block mt-1">
                    {formatINR(dailyBurn)}/d
                  </span>
                  <span className="text-[10px] text-sub block mt-0.5 font-medium">
                    Budgeted: {formatINR(totalBudget)}/d
                  </span>
                </div>

                <div className="card p-3.5 bg-off border-1.5 border-ink">
                  <span className="text-[10px] font-extrabold text-sub uppercase tracking-wider block">
                    Estimated Runway
                  </span>
                  <span
                    className={`text-xl font-extrabold block mt-1 ${
                      (estDays ?? 99) < 10 ? "text-danger" : "text-ink"
                    }`}
                  >
                    {estDays !== null ? `${estDays} Days` : "Postpaid"}
                  </span>
                  <span className="text-[10px] text-sub block mt-0.5 font-medium">
                    {(estDays ?? 99) < 10 ? "⚠️ Refill Recommended" : "✅ Healthy Burn"}
                  </span>
                </div>
              </div>

              {/* Active Campaigns Breakdown */}
              {campaignsList.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-ink mb-2">
                    Top Active Campaigns ({campaignsList.length})
                  </h4>
                  <div className="border-1.5 border-ink rounded-lg overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-ink text-white font-bold text-[11px] uppercase">
                          <th className="py-2.5 px-3">Campaign Name</th>
                          <th className="py-2.5 px-3">Platform</th>
                          <th className="py-2.5 px-3 text-right">Spend</th>
                          <th className="py-2.5 px-3 text-right">Clicks</th>
                          <th className="py-2.5 px-3 text-right">CTR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line bg-white font-medium">
                        {campaignsList.slice(0, 8).map((c, idx) => (
                          <tr key={idx} className="hover:bg-off transition-colors">
                            <td className="py-2 px-3 font-semibold text-ink truncate max-w-xs">
                              {c.name || "Untitled Campaign"}
                            </td>
                            <td className="py-2 px-3">
                              <PlatformBadge platform={c.platform} />
                            </td>
                            <td className="py-2 px-3 text-right font-semibold text-ink">
                              {formatINR(c.spent || 0)}
                            </td>
                            <td className="py-2 px-3 text-right text-sub">
                              {c.clicks?.toLocaleString("en-IN") || 0}
                            </td>
                            <td className="py-2 px-3 text-right text-sub">
                              {c.ctr ? `${c.ctr.toFixed(2)}%` : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="bg-off border-t-1.5 border-ink p-3 flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-sub font-mono">
            Auto-dispatched via ZeptoMail on the 30th of each month (28th in Feb)
          </span>
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary text-xs py-1.5 px-4 font-bold"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default QuickReportModal;
