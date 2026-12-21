import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  AlertOctagon,
  AlertTriangle,
  Download,
  Eye,
  EyeOff,
  CheckCircle2,
  ExternalLink,
  X,
  Clock,
  Search,
  Activity,
  Calendar,
  Layers,
  BarChart3,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from "recharts";
import { useClients, Client, SpendSnapshot } from "../hooks/useClients";
import { formatINR } from "../lib/formatters";
import PlatformBadge from "../components/PlatformBadge";
import Pagination from "../components/Pagination";
import { evaluateAccount } from "../lib/budgetClassification";
import { downloadClientReportPdf, downloadPortfolioPdf, downloadMonthlyReportPdf } from "../lib/pdfReportGenerator";
import { ReportsSkeleton } from "../components/Skeleton";

const TOOLTIP_PROPS = {
  contentStyle: {
    backgroundColor: "#ffffff",
    border: "1.5px solid #111827",
    borderRadius: "6px",
    boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1)",
    fontSize: "12px",
    fontWeight: 600,
    color: "#111827",
  },
  labelStyle: {
    color: "#111827",
    fontWeight: 700,
    marginBottom: "4px",
    textTransform: "uppercase" as const,
    letterSpacing: "0.05em",
    fontSize: "11px",
  },
} as const;

interface ClientReportRow {
  client: Client;
  platform: "google" | "meta";
  snapshot: SpendSnapshot;
  severity: "critical" | "warning" | "untouched" | "healthy" | "postpaid" | "zero_funds" | "no_data";
  daysRemaining: number | null;
  daysUntouched?: number;
  availableFunds: number;
  dailyBudget: number;
  monthlySpend: number;
  accountType: string;
  accountManager: string;
  contacts: string[];
  depletionDate?: string;
  recommendedRefill?: number;
}

export const Reports: React.FC = () => {
  const { clients, getLatestSnapshot, loading } = useClients();
  const [filter, setFilter] = useState<"all" | "critical" | "warning" | "untouched" | "healthy" | "zero_funds" | "allClients">("allClients");
  const [platformFilter, setPlatformFilter] = useState<"all" | "google" | "meta">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showKpiBoxes, setShowKpiBoxes] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("reports_show_kpi_boxes");
      return saved !== null ? saved === "true" : true;
    } catch {
      return true;
    }
  });

  const toggleKpiBoxes = () => {
    setShowKpiBoxes((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("reports_show_kpi_boxes", String(next));
      } catch {}
      return next;
    });
  };
  const [previewItem, setPreviewItem] = useState<ClientReportRow | null>(null);
  const [monthlyPreviewClient, setMonthlyPreviewClient] = useState<Client | null>(null);

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Reset page when search or filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [filter, platformFilter, searchQuery]);

  if (loading) {
    return <ReportsSkeleton />;
  }

  // Auto-generate reports from live Firebase spendSnapshots & client collections:
  // 1. Critical (< 5 days runway)
  // 2. Warning (< 10 days runway)
  // 3. Untouched Funds (> 10 days with positive balance and zero ad burn)
  // 4. Healthy (Safe runway or unlimited postpaid)
  const reportRows: ClientReportRow[] = [];

  for (const client of clients) {
    // If client is deactivated or paused, skip — no reports generated or sent
    if (client.isActive === false || client.status === "deactivated" || client.status === "paused") continue;

    for (const platform of ["google", "meta"] as const) {
      const snap = getLatestSnapshot(client.id, platform);
      if (!snap) continue;

      const evalResult = evaluateAccount(client, platform, snap);
      if (!evalResult) continue;

      const contactList: string[] = [];
      if (client.alertContacts) {
        if (client.alertContacts.accountManager) {
          contactList.push(`AM: ${client.alertContacts.accountManager}`);
        }
        if (client.alertContacts.podManager) {
          contactList.push(`Pod: ${client.alertContacts.podManager}`);
        }
        if (client.alertContacts.performanceMarketer) {
          contactList.push(`Marketer: ${client.alertContacts.performanceMarketer}`);
        }
      }

      const accountManager =
        client.alertContacts?.accountManager ||
        client.alertContacts?.podManager ||
        "Unassigned";

      const depletionDate = evalResult.daysRemaining !== null
        ? new Date(Date.now() + Math.max(0, evalResult.daysRemaining) * 86400000).toLocaleDateString("en-IN", {
            month: "short",
            day: "numeric",
          })
        : undefined;

      const recommendedRefill =
        evalResult.status === "postpaid"
          ? 0
          : Math.max(0, evalResult.dailyBudget * 30 - evalResult.availableFunds);

      reportRows.push({
        client,
        platform,
        snapshot: snap,
        severity: evalResult.status,
        daysRemaining: evalResult.daysRemaining,
        daysUntouched: evalResult.status === "untouched" ? 10 : undefined,
        availableFunds: evalResult.availableFunds,
        dailyBudget: evalResult.dailyBudget,
        monthlySpend: evalResult.monthlySpend,
        accountType: evalResult.accountType,
        accountManager,
        contacts: contactList,
        depletionDate,
        recommendedRefill,
      });
    }
  }

  // Sort: Critical first, then Warning (by lowest days), then Untouched (by longest idle), then Healthy, then Postpaid, then Zero Funds
  reportRows.sort((a, b) => {
    const severityRank: Record<string, number> = { critical: 1, warning: 2, untouched: 3, healthy: 4, postpaid: 5, zero_funds: 6, no_data: 7 };
    if ((severityRank[a.severity] || 99) !== (severityRank[b.severity] || 99)) {
      return (severityRank[a.severity] || 99) - (severityRank[b.severity] || 99);
    }
    if (a.severity === "untouched" && b.severity === "untouched") {
      return (b.daysUntouched || 0) - (a.daysUntouched || 0);
    }
    return (a.daysRemaining ?? 999) - (b.daysRemaining ?? 999);
  });

  const criticalRows = reportRows.filter((r) => r.severity === "critical");
  const warningRows = reportRows.filter((r) => r.severity === "warning");
  const untouchedRows = reportRows.filter((r) => r.severity === "untouched");
  const healthyRows = reportRows.filter((r) => r.severity === "healthy" || r.severity === "postpaid");
  const zeroFundsRows = reportRows.filter((r) => r.severity === "zero_funds");
  const actionableRows = [...criticalRows, ...warningRows, ...untouchedRows];

  // Summary Metrics (Actionable accounts requiring attention)
  const totalActionable = actionableRows.length;
  const critPct = totalActionable > 0 ? Math.round((criticalRows.length / totalActionable) * 100) : 0;
  const warnPct = totalActionable > 0 ? Math.round((warningRows.length / totalActionable) * 100) : 0;
  const untouchedPct = totalActionable > 0 ? 100 - critPct - warnPct : 0;

  const totalAtRiskDailyBurn = [...criticalRows, ...warningRows].reduce((s, r) => s + r.dailyBudget, 0);
  const totalUntouchedFunds = untouchedRows.reduce((sum, r) => sum + r.availableFunds, 0);
  const total30DayRefillNeeded = [...criticalRows, ...warningRows].reduce((s, r) => s + (r.recommendedRefill || 0), 0);

  // Filters application
  const filteredRows = reportRows.filter((r) => {
    // 1. Platform selector filter
    if (platformFilter !== "all" && r.platform !== platformFilter) return false;

    // 2. Search query filter: tokenized matching on client name, slug, account IDs, and assigned AM
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const terms = q.split(/\s+/).filter(Boolean);

      // Every typed term must match at least one relevant attribute of this report
      const matchesAllTerms = terms.every((term) => {
        const matchName = r.client.name.toLowerCase().includes(term);
        const matchSlug = r.client.slug ? r.client.slug.toLowerCase().includes(term) : false;
        const matchGoogleId = r.client.googleAdsCustomerId
          ? r.client.googleAdsCustomerId.replace(/-/g, "").includes(term.replace(/-/g, ""))
          : false;
        const matchMetaId = r.client.metaAdAccountIds
          ? r.client.metaAdAccountIds.some((id) => id.toLowerCase().includes(term))
          : false;
        const matchAM =
          r.accountManager && r.accountManager !== "Unassigned"
            ? r.accountManager.toLowerCase().includes(term)
            : false;
        const matchContacts = r.client.alertContacts
          ? Object.values(r.client.alertContacts).some(
              (val) => val && typeof val === "string" && val.toLowerCase().includes(term)
            )
          : false;
        const matchPlatform =
          (term === "google" && r.platform === "google") ||
          (term === "meta" && r.platform === "meta");
        const matchSeverity =
          ["critical", "warning", "untouched", "healthy", "postpaid"].includes(term) &&
          r.severity === term;

        return (
          matchName ||
          matchSlug ||
          matchGoogleId ||
          matchMetaId ||
          matchAM ||
          matchContacts ||
          matchPlatform ||
          matchSeverity
        );
      });

      return matchesAllTerms;
    }

    // 3. Tab filter when not searching
    if (filter === "all") {
      return r.severity === "critical" || r.severity === "warning" || r.severity === "untouched"; // Default Actionable view
    }
    if (filter === "allClients") {
      return true; // Show all ad accounts
    }
    if (filter === "healthy") {
      return r.severity === "healthy" || r.severity === "postpaid";
    }
    return r.severity === filter;
  });

  // CSV Export for Accounts Team
  const handleExportCSV = () => {
    const headers = [
      "Client Name",
      "Platform",
      "Report Category",
      "Status / Runway",
      "Available Funds (INR)",
      "Daily Budget (INR)",
      "Month Spend (INR)",
      "Account Type",
      "Projected Depletion",
      "Recommended 30d Refill (INR)",
      "Account Manager",
    ];

    const rows = filteredRows.map((r) => [
      `"${r.client.name.replace(/"/g, '""')}"`,
      r.platform === "google" ? "Google Ads" : "Meta Ads",
      r.severity === "untouched" ? "UNTOUCHED (>15 DAYS)" : r.severity.toUpperCase(),
      r.severity === "untouched" ? `Untouched ${r.daysUntouched}d` : `${r.daysRemaining} days remaining`,
      r.availableFunds,
      r.dailyBudget,
      r.monthlySpend,
      r.accountType,
      r.depletionDate ? `"${r.depletionDate}"` : "N/A",
      r.recommendedRefill ?? 0,
      `"${r.accountManager.replace(/"/g, '""')}"`,
    ]);

    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `example-agency-budget-report-${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Top 10 accounts with lowest runway for visual emergency graph
  const runwayChartData = [...criticalRows, ...warningRows]
    .sort((a, b) => (a.daysRemaining ?? 999) - (b.daysRemaining ?? 999))
    .slice(0, 10)
    .map((r) => ({
      name: r.client.name.length > 13 ? r.client.name.slice(0, 11) + "…" : r.client.name,
      fullName: r.client.name,
      platform: r.platform === "google" ? "Google Ads" : "Meta Ads",
      days: r.daysRemaining ?? 0,
      severity: r.severity,
      availableFunds: r.availableFunds,
      dailyBudget: r.dailyBudget,
      depletionDate: r.depletionDate || "N/A",
      accountManager: r.accountManager,
      color: r.severity === "critical" ? "#dc2626" : "#f59e0b",
    }));

  // Top 8 accounts by financial top-up need or daily burn rate
  const capitalExposureData = [...criticalRows, ...warningRows]
    .sort((a, b) => (b.recommendedRefill || 0) - (a.recommendedRefill || 0))
    .slice(0, 8)
    .map((r) => ({
      name: r.client.name.length > 13 ? r.client.name.slice(0, 11) + "…" : r.client.name,
      fullName: r.client.name,
      platform: r.platform === "google" ? "Google Ads" : "Meta Ads",
      funds: r.availableFunds,
      refill: r.recommendedRefill || 0,
      dailyBudget: r.dailyBudget,
      isGoogle: r.platform === "google",
    }));

  // Channel breakdown metrics
  const googleAtRiskRows = [...criticalRows, ...warningRows].filter((r) => r.platform === "google");
  const metaAtRiskRows = [...criticalRows, ...warningRows].filter((r) => r.platform === "meta");
  const googleDailyBurn = googleAtRiskRows.reduce((sum, r) => sum + r.dailyBudget, 0);
  const metaDailyBurn = metaAtRiskRows.reduce((sum, r) => sum + r.dailyBudget, 0);
  const totalBurn = googleDailyBurn + metaDailyBurn;
  const googleBurnPct = totalBurn > 0 ? Math.round((googleDailyBurn / totalBurn) * 100) : 50;
  const metaBurnPct = 100 - googleBurnPct;

  // 30-day projection date window for capital exposure & refill forecast
  const projectionStartDate = new Date().toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const projectionEndDate = new Date(Date.now() + 30 * 86400000).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const projectionDateRange = `${projectionStartDate} – ${projectionEndDate}`;

  // Max values for relative visual scale bars in table
  const maxFundsInReport = Math.max(...filteredRows.map((r) => r.availableFunds), 1);
  const maxDailyBudgetInReport = Math.max(...filteredRows.map((r) => r.dailyBudget), 1);
  const maxMonthlySpendInReport = Math.max(...filteredRows.map((r) => r.monthlySpend), 1);

  return (
    <div>
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-4 gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <h1 className="text-2xl sm:text-[32px] leading-tight font-extrabold sm:font-semibold tracking-2 text-ink">
              Accounts &amp; Management Reports
            </h1>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-sub bg-off border border-line px-2.5 py-0.5 rounded-full select-none">
              <Sparkles className="w-3 h-3 text-sub shrink-0" />
              Live Auto-Generated
            </span>
          </div>
          <p className="text-xs sm:text-sm font-normal tracking-2 text-sub mt-1">
            Real-time automated reports, budget runway audits, and client briefings.
          </p>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-2.5 w-full md:w-auto shrink-0">
          <button
            onClick={() => downloadPortfolioPdf(filteredRows)}
            disabled={filteredRows.length === 0}
            className="btn-primary flex-1 sm:flex-none whitespace-nowrap text-xs flex items-center justify-center shadow-sm h-[38px]"
            title="Download Vector PDF Briefing with Graphs for Management & Accounts"
          >
            <Download className="w-4 h-4 mr-1.5" />
            Download PDF Report
          </button>
          <button
            onClick={handleExportCSV}
            disabled={filteredRows.length === 0}
            className="btn-secondary flex-1 sm:flex-none whitespace-nowrap text-xs flex items-center justify-center shadow-sm h-[38px]"
            title="Download CSV for Excel / Accounting"
          >
            <Download className="w-4 h-4 mr-1.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Prominent Top Search & Filter Bar */}
      <div className="card p-3 mb-6 bg-white border-1.5 border-ink shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="relative w-full md:w-[420px]">
          <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search any client report by name, AM, platform..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="input-field pl-10 pr-9 py-2 w-full text-xs bg-white border-1.5 border-ink focus:outline-none focus:ring-2 focus:ring-brand font-medium h-[38px]"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-muted hover:text-ink rounded transition-colors"
              title="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between md:justify-end gap-3 w-full md:w-auto">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-sub tracking-6 uppercase">Platform:</span>
            <select
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value as any)}
              className="input-field py-1.5 px-3 text-xs w-auto bg-white border-1.5 border-ink cursor-pointer font-medium h-[38px]"
            >
              <option value="all">All Platforms ({reportRows.length})</option>
              <option value="google">Google Ads ({reportRows.filter((r) => r.platform === "google").length})</option>
              <option value="meta">Meta Ads ({reportRows.filter((r) => r.platform === "meta").length})</option>
            </select>
          </div>

          <div className="flex items-center gap-2 border-l-1.5 border-ink/20 pl-3">
            <span className="text-xs font-semibold text-ink whitespace-nowrap">
              <strong>{filteredRows.length}</strong> / {reportRows.length} Reports
            </span>
            {searchQuery && (
              <button
                onClick={() => {
                  const el = document.getElementById("client-reports-table");
                  el?.scrollIntoView({ behavior: "smooth" });
                }}
                className="text-[11px] font-bold text-ink underline hover:text-brand-dark transition-colors whitespace-nowrap"
              >
                View Table ↓
              </button>
            )}
          </div>
        </div>
      </div>

      {/* KPI Cards Header & Hide/Show Option */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3 px-0.5">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-extrabold uppercase tracking-12 text-sub">
            Executive Health Overview
          </span>
          <span className="text-[10px] font-bold text-sub bg-off border border-line px-2 py-0.5 rounded-full select-none">
            4 Metric Cards
          </span>
        </div>
        <button
          type="button"
          onClick={toggleKpiBoxes}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold text-ink bg-white hover:bg-brand border-1.5 border-ink rounded-lg shadow-[1.5px_1.5px_0px_#111827] transition-all cursor-pointer self-start sm:self-auto select-none"
          title={showKpiBoxes ? "Hide the 4 summary KPI cards" : "Show the 4 summary KPI cards"}
        >
          {showKpiBoxes ? (
            <>
              <EyeOff className="w-3.5 h-3.5 shrink-0" />
              <span>Hide Metric Cards</span>
            </>
          ) : (
            <>
              <Eye className="w-3.5 h-3.5 shrink-0" />
              <span>Show Metric Cards (4)</span>
            </>
          )}
        </button>
      </div>

      {/* KPI Cards Grid (Collapsible & Responsive) */}
      {showKpiBoxes && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6 animate-in fade-in duration-150">
          <div
            onClick={() => setFilter("all")}
            className={`card p-4 sm:p-5 cursor-pointer group transition-all duration-150 ${
              filter === "all"
                ? "bg-brand text-ink border-ink shadow-[4px_4px_0px_#111827] -translate-y-0.5"
                : "bg-white hover:bg-brand hover:border-ink hover:shadow-[3px_3px_0px_#111827] text-ink"
            }`}
            title="Filter all actionable accounts"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold tracking-12 uppercase text-sub transition-colors group-hover:text-inherit truncate">
                Total Actionable
              </span>
              <Layers className="w-4 h-4 text-sub transition-colors group-hover:text-inherit shrink-0" />
            </div>
            <div className="text-2xl sm:text-[32px] font-bold tracking-2 text-ink mt-1.5 sm:mt-2 transition-colors group-hover:text-inherit">
              {actionableRows.length}
            </div>
            <p className="text-xs text-sub mt-1 transition-colors group-hover:text-inherit/80 truncate">
              {criticalRows.length} Critical • {warningRows.length} Warning • {untouchedRows.length} Dormant
            </p>
            <p className={`text-[10px] sm:text-[11px] font-normal mt-1.5 pt-1.5 border-t border-line/80 transition-colors line-clamp-2 ${
              filter === "all" ? "text-ink/80" : "text-sub group-hover:text-inherit/80"
            }`}>
              Account-level audit: 36 ad accounts across 33 unique clients
            </p>
          </div>

          <div
            onClick={() => setFilter("critical")}
            className={`card p-4 sm:p-5 cursor-pointer group transition-all duration-150 ${
              filter === "critical"
                ? "bg-[#dc2626] text-white border-ink shadow-[4px_4px_0px_#111827] -translate-y-0.5"
                : "bg-white hover:bg-[#dc2626] hover:border-ink hover:shadow-[3px_3px_0px_#111827] text-ink hover:text-white"
            }`}
            title="Filter critical runway (< 5 days)"
          >
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold tracking-12 uppercase transition-colors truncate ${
                filter === "critical" ? "text-white" : "text-danger group-hover:text-white"
              }`}>
                Critical (&lt; 5 Days)
              </span>
              <AlertOctagon className={`w-4 h-4 transition-colors shrink-0 ${
                filter === "critical" ? "text-white" : "text-danger group-hover:text-white"
              }`} />
            </div>
            <div className={`text-2xl sm:text-[32px] font-bold tracking-2 mt-1.5 sm:mt-2 transition-colors ${
              filter === "critical" ? "text-white" : "text-danger group-hover:text-white"
            }`}>
              {criticalRows.length}
            </div>
            <p className={`text-xs font-medium mt-1 transition-colors truncate ${
              filter === "critical" ? "text-white/90" : "text-danger group-hover:text-white/90"
            }`}>
              Imminent stall hazard
            </p>
            <p className={`text-[10px] sm:text-[11px] font-normal mt-1.5 pt-1.5 border-t border-current/20 transition-colors line-clamp-2 ${
              filter === "critical" ? "text-white/85" : "text-sub group-hover:text-white/85"
            }`}>
              19 accounts across 18 unique clients (Trogon is critical on both Google &amp; Meta)
            </p>
          </div>

          <div
            onClick={() => setFilter("warning")}
            className={`card p-4 sm:p-5 cursor-pointer group transition-all duration-150 ${
              filter === "warning"
                ? "bg-[#f59e0b] text-ink border-ink shadow-[4px_4px_0px_#111827] -translate-y-0.5"
                : "bg-white hover:bg-[#f59e0b] hover:border-ink hover:shadow-[3px_3px_0px_#111827] text-ink"
            }`}
            title="Filter warning runway (5–10 days)"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold tracking-12 uppercase text-[#b45309] transition-colors group-hover:text-inherit truncate">
                Warning (5–10 Days)
              </span>
              <AlertTriangle className="w-4 h-4 text-[#b45309] transition-colors group-hover:text-inherit shrink-0" />
            </div>
            <div className="text-2xl sm:text-[32px] font-bold tracking-2 text-[#b45309] mt-1.5 sm:mt-2 transition-colors group-hover:text-inherit">
              {warningRows.length}
            </div>
            <p className="text-xs text-[#b45309] font-medium mt-1 transition-colors group-hover:text-inherit/90 truncate">
              Upcoming replenishment
            </p>
            <p className="text-[10px] sm:text-[11px] font-normal mt-1.5 pt-1.5 border-t border-line/80 text-sub group-hover:text-inherit/80 line-clamp-2">
              Accounts nearing safe minimum thresholds
            </p>
          </div>

          <div
            onClick={() => setFilter("untouched")}
            className={`card p-4 sm:p-5 cursor-pointer group transition-all duration-150 ${
              filter === "untouched"
                ? "bg-[#7c3aed] text-white border-ink shadow-[4px_4px_0px_#111827] -translate-y-0.5"
                : "bg-white hover:bg-[#7c3aed] hover:border-ink hover:shadow-[3px_3px_0px_#111827] text-ink hover:text-white"
            }`}
            title="Filter untouched funds (> 15 days dormant)"
          >
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold tracking-12 uppercase transition-colors truncate ${
                filter === "untouched" ? "text-white" : "text-[#7c3aed] group-hover:text-white"
              }`}>
                Untouched (&gt; 15 Days)
              </span>
              <Clock className={`w-4 h-4 transition-colors shrink-0 ${
                filter === "untouched" ? "text-white" : "text-[#7c3aed] group-hover:text-white"
              }`} />
            </div>
            <div className={`text-2xl sm:text-[32px] font-bold tracking-2 mt-1.5 sm:mt-2 transition-colors ${
              filter === "untouched" ? "text-white" : "text-[#7c3aed] group-hover:text-white"
            }`}>
              {untouchedRows.length}
            </div>
            <p className={`text-xs mt-1 font-medium transition-colors truncate ${
              filter === "untouched" ? "text-white/90" : "text-sub group-hover:text-white/90"
            }`}>
              {formatINR(totalUntouchedFunds)} dormant balance
            </p>
            <p className={`text-[10px] sm:text-[11px] font-normal mt-1.5 pt-1.5 border-t border-current/20 transition-colors line-clamp-2 ${
              filter === "untouched" ? "text-white/85" : "text-sub group-hover:text-white/85"
            }`}>
              Prepaid wallets funded but zero spend in &gt;10d
            </p>
          </div>
        </div>
      )}

      {/* Client Audit Reports Section Header & Filter Tabs */}
      <div id="client-reports-table" className="mb-4 scroll-mt-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold tracking-2 text-ink">
                Client Audit &amp; Performance Reports
              </h2>
              <span className="badge bg-white text-ink border-1.5 border-ink text-xs font-semibold">
                {filteredRows.length} {filteredRows.length === 1 ? "Report" : "Reports"}
              </span>
            </div>
            <p className="text-xs text-sub mt-0.5">
              Audit logs, runway forecasts, and 1-click management alerts.
            </p>
          </div>

          {(filter !== "allClients" || platformFilter !== "all" || searchQuery.trim()) && (
            <button
              onClick={() => {
                setFilter("allClients");
                setPlatformFilter("all");
                setSearchQuery("");
              }}
              className="text-xs font-bold text-sub hover:text-ink flex items-center gap-1 cursor-pointer self-start sm:self-auto"
            >
              <X className="w-3.5 h-3.5" />
              <span>Reset all filters</span>
            </button>
          )}
        </div>

        {/* Filter Tabs Bar (No duplicate search or duplicate platform selector) */}
        <div className="card p-2 flex items-center overflow-x-auto scrollbar-none gap-1.5">
          {(
            [
              {
                id: "allClients",
                label: `All Accounts (${reportRows.length})`,
                activeClass: "bg-ink text-white border-ink shadow-[2px_2px_0px_#111827]",
                hoverClass: "hover:bg-off hover:text-ink hover:border-ink/40",
              },
              {
                id: "all",
                label: `Actionable (${actionableRows.length})`,
                activeClass: "bg-brand text-ink border-ink shadow-[2px_2px_0px_#111827]",
                hoverClass: "hover:bg-brand/30 hover:text-ink hover:border-ink/40",
              },
              {
                id: "critical",
                label: `Critical (${criticalRows.length})`,
                activeClass: "bg-[#dc2626] text-white border-[#dc2626] shadow-[2px_2px_0px_#111827]",
                hoverClass: "hover:bg-red-50 hover:text-danger hover:border-danger/40",
              },
              {
                id: "warning",
                label: `Warning (${warningRows.length})`,
                activeClass: "bg-[#f59e0b] text-ink border-[#f59e0b] shadow-[2px_2px_0px_#111827]",
                hoverClass: "hover:bg-amber-50 hover:text-[#b45309] hover:border-[#f59e0b]/40",
              },
              {
                id: "untouched",
                label: `Untouched (${untouchedRows.length})`,
                activeClass: "bg-[#7c3aed] text-white border-[#7c3aed] shadow-[2px_2px_0px_#111827]",
                hoverClass: "hover:bg-purple-50 hover:text-[#7c3aed] hover:border-[#7c3aed]/40",
              },
              {
                id: "healthy",
                label: `Healthy (${healthyRows.length})`,
                activeClass: "bg-[#15803d] text-white border-[#15803d] shadow-[2px_2px_0px_#111827]",
                hoverClass: "hover:bg-emerald-50 hover:text-[#15803d] hover:border-[#15803d]/40",
              },
              {
                id: "zero_funds",
                label: `0 Funds (${zeroFundsRows.length})`,
                activeClass: "bg-ink/10 text-ink border-ink shadow-[2px_2px_0px_#111827]",
                hoverClass: "hover:bg-off hover:text-ink hover:border-ink/40",
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id as any)}
              className={`px-3 py-1.5 text-xs tracking-6 uppercase whitespace-nowrap rounded-md font-semibold transition-all border-1.5 cursor-pointer ${
                filter === tab.id
                  ? tab.activeClass
                  : `bg-transparent text-sub border-transparent ${tab.hoverClass}`
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Active Search Notification Banner */}
      {searchQuery.trim() && (
        <div className="mb-4 bg-brand/20 border-1.5 border-ink rounded-md px-4 py-2.5 flex items-center justify-between text-xs text-ink shadow-sm">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-brand-dark shrink-0" />
            <span>
              Showing <strong>{filteredRows.length}</strong> client report{filteredRows.length === 1 ? "" : "s"} matching &ldquo;<strong>{searchQuery}</strong>&rdquo;
            </span>
          </div>
          <button
            onClick={() => setSearchQuery("")}
            className="text-[11px] font-bold uppercase tracking-4 text-ink hover:bg-white px-2.5 py-1 rounded border border-ink/40 flex items-center gap-1 transition-colors bg-brand shrink-0"
          >
            Clear Search
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Auto-Generated Reports Table */}
      {filteredRows.length === 0 ? (
        <div className="card p-12 text-center">
          {searchQuery.trim() ? (
            <>
              <Search className="w-10 h-10 text-muted mx-auto mb-3 opacity-60" />
              <h3 className="text-lg font-semibold text-ink">No Client Reports Found</h3>
              <p className="text-sm text-sub mt-1">
                No active client reports match your search query &ldquo;<strong>{searchQuery}</strong>&rdquo;.
              </p>
              <button
                onClick={() => setSearchQuery("")}
                className="btn-secondary text-xs mt-4 inline-flex items-center"
              >
                <X className="w-3.5 h-3.5 mr-1" />
                Reset Search (Show All)
              </button>
            </>
          ) : (
            <>
              <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto mb-3" />
              <h3 className="text-lg font-semibold text-ink">All Client Accounts In Order</h3>
              <p className="text-sm text-sub mt-1">
                No active client accounts currently match the selected report filter.
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-off border-b-1.5 border-ink text-[11px] font-semibold tracking-12 uppercase text-sub">
                <th className="py-3 px-4">Client</th>
                <th className="py-3 px-4">Platform</th>
                <th className="py-3 px-4 text-center">Visual Runway / Status</th>
                <th className="py-3 px-4 text-right">Available Funds</th>
                <th className="py-3 px-4 text-right">Daily Budget</th>
                <th className="py-3 px-4 text-right">Month Spend</th>
                <th className="py-3 px-4">Assigned Team</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y-1.5 divide-line text-[13px] font-medium text-ink">
              {filteredRows
                .slice((currentPage - 1) * pageSize, currentPage * pageSize)
                .map((r, idx) => {
                const isCrit = r.severity === "critical";
                const isWarn = r.severity === "warning";
                const isUntouched = r.severity === "untouched";
                const isHealthy = r.severity === "healthy";
                const runwayPercent = isUntouched
                  ? 100
                  : Math.min(100, Math.max(10, Math.round(((r.daysRemaining ?? 0) / 10) * 100)));
                const rowHoverClass = isCrit
                  ? "hover:bg-red-50/75"
                  : isUntouched
                  ? "hover:bg-purple-50/75"
                  : isWarn
                  ? "hover:bg-amber-50/75"
                  : "hover:bg-emerald-50/60";

                return (
                  <tr key={`${r.client.id}-${r.platform}-${idx}`} className={`${rowHoverClass} transition-colors`}>
                    <td className="py-3.5 px-4">
                      <Link
                        to={`/clients/${r.client.slug}`}
                        className="font-semibold text-ink hover:underline flex items-center gap-1.5"
                      >
                        {r.client.name}
                        <ExternalLink className="w-3.5 h-3.5 text-muted inline" />
                      </Link>
                      <span className="text-xs text-sub block font-normal capitalize">
                        {r.accountType === "postpaid" ? "Postpaid Invoiced" : "Prepaid Wallet"}
                      </span>
                    </td>

                    <td className="py-3.5 px-4">
                      <PlatformBadge platform={r.platform} />
                    </td>

                    {/* Visual Runway Status Gauge */}
                    <td className="py-3.5 px-4 text-center">
                      {isUntouched ? (
                        <div className="inline-flex flex-col items-center">
                          <span className="badge border-1.5 bg-[#7c3aed] text-white border-ink font-semibold">
                            {r.daysUntouched}d Untouched
                          </span>
                          <div className="w-20 bg-purple-100 h-1.5 rounded-full overflow-hidden mt-1.5 border border-[#7c3aed]/40">
                            <div className="bg-[#7c3aed] h-full rounded-full w-full" />
                          </div>
                          <span className="text-[10px] text-[#7c3aed] font-medium mt-0.5">
                            Zero active burn
                          </span>
                        </div>
                      ) : (
                        <div className="inline-flex flex-col items-center">
                          <div className="w-24 bg-line h-2 rounded-full overflow-hidden mb-1 border border-ink/30 relative">
                            <div
                              style={{ width: `${runwayPercent}%` }}
                              className={`h-full rounded-full transition-all ${
                                isCrit
                                  ? "bg-danger"
                                  : isWarn
                                  ? "bg-[#f59e0b]"
                                  : "bg-[#15803d]"
                              }`}
                            />
                          </div>
                          <span
                            className={`badge border-1.5 text-xs font-bold ${
                              isCrit
                                ? "bg-danger text-white border-ink"
                                : isWarn
                                ? "bg-[#f59e0b] text-ink border-ink"
                                : "bg-[#15803d] text-white border-ink"
                            }`}
                          >
                            {r.accountType === "postpaid"
                              ? "Postpaid Unlimited"
                              : isHealthy
                              ? `${r.daysRemaining}d Safe`
                              : `${r.daysRemaining} ${r.daysRemaining === 1 ? "Day" : "Days"}`}
                          </span>
                          {r.depletionDate && (
                            <span className="text-[10px] text-muted font-normal mt-0.5">
                              Depletes {r.depletionDate}
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    {/* Available Funds with Proportional Visual Bar */}
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex flex-col items-end">
                        <div className="font-semibold text-ink">
                          {r.accountType === "postpaid" ? "Unlimited" : formatINR(r.availableFunds)}
                        </div>
                        {r.accountType !== "postpaid" && (
                          <div className="w-20 bg-line h-1.5 rounded-full overflow-hidden mt-1 border border-ink/20">
                            <div
                              style={{
                                width: `${Math.min(
                                  100,
                                  Math.max(6, Math.round((r.availableFunds / maxFundsInReport) * 100))
                                )}%`,
                              }}
                              className={`h-full rounded-full ${
                                r.platform === "google" ? "bg-brand" : "bg-[#0866FF]"
                              }`}
                            />
                          </div>
                        )}
                        <span className="text-[10px] text-sub font-normal mt-0.5 capitalize">
                          {r.accountType === "postpaid" ? "Invoiced" : "Prepaid"}
                        </span>
                      </div>
                    </td>

                    {/* Daily Budget with Visual Burn Intensity Bar */}
                    <td className="py-3.5 px-4 text-right text-sub">
                      <div className="flex flex-col items-end">
                        {isUntouched ? (
                          <span className="text-muted font-normal text-xs">₹0/d (Idle)</span>
                        ) : (
                          <>
                            <span className="font-semibold text-ink">{formatINR(r.dailyBudget)}/d</span>
                            <div className="w-16 bg-line h-1.5 rounded-full overflow-hidden mt-1 border border-ink/20">
                              <div
                                style={{
                                  width: `${Math.min(
                                    100,
                                    Math.max(6, Math.round((r.dailyBudget / maxDailyBudgetInReport) * 100))
                                  )}%`,
                                }}
                                className="bg-ink h-full rounded-full"
                              />
                            </div>
                          </>
                        )}
                      </div>
                    </td>

                    {/* Month Spend with Relative Scale Bar */}
                    <td className="py-3.5 px-4 text-right text-sub">
                      <div className="flex flex-col items-end">
                        <span className="font-semibold text-ink">{formatINR(r.monthlySpend)}</span>
                        <div className="w-16 bg-line h-1.5 rounded-full overflow-hidden mt-1 border border-ink/20">
                          <div
                            style={{
                              width: `${Math.min(
                                100,
                                Math.max(6, Math.round((r.monthlySpend / maxMonthlySpendInReport) * 100))
                              )}%`,
                            }}
                            className="bg-sub h-full rounded-full"
                          />
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-4 text-xs text-sub">
                      <div className="flex items-center gap-1.5">
                        <span className="w-6 h-6 rounded-full bg-off border border-ink text-ink font-bold flex items-center justify-center text-[10px]">
                          {r.accountManager.slice(0, 2).toUpperCase()}
                        </span>
                        <span className="font-semibold text-ink truncate max-w-[120px]">
                          {r.accountManager}
                        </span>
                      </div>
                      {r.contacts.length > 0 && (
                        <div className="text-[11px] text-muted truncate max-w-[140px] mt-0.5">
                          {r.contacts[0]}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => setPreviewItem(r)}
                          className="p-1.5 border-1.5 border-ink rounded-md text-ink hover:bg-brand transition-colors inline-flex items-center gap-1 text-xs font-semibold uppercase"
                          title="Preview daily runway & alert report"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Runway
                        </button>
                        <button
                          onClick={() => setMonthlyPreviewClient(r.client)}
                          className="p-1.5 border-1.5 border-ink rounded-md text-ink bg-brand/30 hover:bg-brand transition-colors inline-flex items-center gap-1 text-xs font-semibold uppercase"
                          title="Preview full monthly client report (spend, balance, campaigns, budget)"
                        >
                          <Calendar className="w-3.5 h-3.5" />
                          Monthly
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Pagination Controls */}
          <div className="p-4 bg-white border-t-1.5 border-line">
            <Pagination
              currentPage={currentPage}
              totalItems={filteredRows.length}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              pageSizeOptions={[10, 20, 50]}
              itemName="reports"
              className="border-t-0 pt-0"
            />
          </div>
        </div>
      )}

      
      {/* Visual Analytics & Portfolio Intelligence Breakdown */}
      {totalActionable > 0 && (
        <div className="mt-8 mb-4 pt-6 border-t-1.5 border-line">
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold tracking-2 text-ink uppercase">
              Portfolio Analytics &amp; Capital Exposure Breakdown
            </h2>
            <span className="badge bg-off text-sub border border-line text-xs font-semibold">
              Visual Intelligence
            </span>
          </div>
          <p className="text-xs text-sub mt-0.5">
            Interactive charts, remaining runway ranking, and 30-day top-up requirements across all connected accounts.
          </p>
        </div>
      )}

      {/* Visual Runway Distribution & Financial Exposure Bar */}
      {totalActionable > 0 && (
        <div className="card p-5 mb-6">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-3 gap-2">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-4 text-ink flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-brand-dark" />
                Portfolio Alert Distribution &amp; Capital Exposure
              </h3>
              <p className="text-xs text-sub">
                Proportional breakdown of active advertising budgets requiring agency action
              </p>
            </div>
            {/* Visual Legend */}
            <div className="flex items-center gap-3 text-xs font-semibold">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-danger" />
                Critical: {criticalRows.length} ({critPct}%)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#f59e0b]" />
                Warning: {warningRows.length} ({warnPct}%)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#7c3aed]" />
                Untouched: {untouchedRows.length} ({untouchedPct}%)
              </span>
            </div>
          </div>

          {/* Segmented Visual Bar */}
          <div className="h-3 w-full bg-line rounded-full overflow-hidden flex border-1.5 border-ink mb-4">
            {critPct > 0 && (
              <div
                style={{ width: `${critPct}%` }}
                className="bg-danger h-full border-r border-ink transition-all"
                title={`Critical: ${critPct}%`}
              />
            )}
            {warnPct > 0 && (
              <div
                style={{ width: `${warnPct}%` }}
                className="bg-[#f59e0b] h-full border-r border-ink transition-all"
                title={`Warning: ${warnPct}%`}
              />
            )}
            {untouchedPct > 0 && (
              <div
                style={{ width: `${untouchedPct}%` }}
                className="bg-[#7c3aed] h-full transition-all"
                title={`Untouched: ${untouchedPct}%`}
              />
            )}
          </div>

          {/* Precision Financial Exposure Chips */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t-1.5 border-line">
            <div className="bg-off p-3 rounded-md border-1.5 border-line transition-colors hover:border-ink hover:bg-amber-50/30">
              <span className="text-[10px] font-semibold tracking-12 uppercase text-sub block">
                At-Risk Daily Burn Rate
              </span>
              <span className="text-lg font-bold text-ink">
                {formatINR(totalAtRiskDailyBurn)}/day
              </span>
              <span className="text-[11px] text-sub block mt-0.5">
                Combined daily spend across low-runway accounts
              </span>
            </div>

            <div className="bg-off p-3 rounded-md border-1.5 border-line transition-colors hover:border-[#7c3aed] hover:bg-purple-50/40">
              <span className="text-[10px] font-semibold tracking-12 uppercase text-[#7c3aed] block">
                Total Dormant Capital
              </span>
              <span className="text-lg font-bold text-[#7c3aed]">
                {formatINR(totalUntouchedFunds)}
              </span>
              <span className="text-[11px] text-sub block mt-0.5">
                Client wallet funds idle with 0 ad spend (&gt;15 days)
              </span>
            </div>

            <div className="bg-off p-3 rounded-md border-1.5 border-line transition-colors hover:border-danger hover:bg-red-50/30">
              <span className="text-[10px] font-semibold tracking-12 uppercase text-sub block">
                Est. 30-Day Top-Up Required
              </span>
              <span className="text-lg font-bold text-ink">
                {formatINR(total30DayRefillNeeded)}
              </span>
              <span className="text-[11px] text-sub block mt-0.5">
                Recommended refill for 30-day runway ({projectionDateRange})
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Visual Analytics Graphs Section (Visuals rather than reading numbers) */}
      {totalActionable > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
          {/* Visual Graph 1: Client Runway Emergency Countdown */}
          <div className="card p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-4 text-ink flex items-center gap-1.5">
                  <BarChart3 className="w-4 h-4 text-brand-dark" />
                  Client Runway Countdown Graph
                </h3>
                <p className="text-xs text-sub">
                  Visual ranking of most urgent client accounts by remaining days
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs font-semibold">
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-danger" />
                  &lt;5d Crit
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#f59e0b]" />
                  5–10d Warn
                </span>
              </div>
            </div>

            {runwayChartData.length > 0 ? (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={runwayChartData} margin={{ top: 12, right: 12, bottom: 25, left: -10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" vertical={false} />
                    <XAxis
                      dataKey="name"
                      stroke="#666666"
                      fontSize={11}
                      fontWeight={600}
                      tickLine={false}
                      interval={0}
                      angle={-20}
                      textAnchor="end"
                    />
                    <YAxis
                      stroke="#999999"
                      fontSize={11}
                      fontWeight={500}
                      tickLine={false}
                      axisLine={{ stroke: "#e5e5e5" }}
                      domain={[0, 10]}
                      tickFormatter={(v) => `${v}d`}
                      width={35}
                    />
                    <Tooltip
                      formatter={(val: any) => [`${val} Days Remaining`, "Runway"]}
                      labelFormatter={(label: any, payload: any) => {
                        const item = payload?.[0]?.payload;
                        return item ? `${item.fullName} (${item.platform})` : label;
                      }}
                      contentStyle={TOOLTIP_PROPS.contentStyle}
                      labelStyle={TOOLTIP_PROPS.labelStyle}
                      cursor={{ fill: "rgba(0,0,0,0.04)" }}
                    />
                    <Bar dataKey="days" stroke="#111827" strokeWidth={1.5} radius={[3, 3, 0, 0]}>
                      {runwayChartData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-64 flex flex-col items-center justify-center bg-off rounded-lg border border-dashed border-line text-sub text-xs">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 mb-2" />
                <span>All clients currently have more than 10 days runway.</span>
              </div>
            )}
          </div>

          {/* Visual Graph 2: Capital Top-Up Required vs Available Balance */}
          <div className="card p-5 flex flex-col justify-between">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between mb-3 gap-2">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold uppercase tracking-4 text-ink flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-brand-dark" />
                    Top Capital Exposure &amp; Refill Required
                  </h3>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-brand/20 border border-ink/40 text-ink select-none">
                    <Calendar className="w-3 h-3 text-ink shrink-0" />
                    {projectionDateRange} (30-Day Window)
                  </span>
                </div>
                <p className="text-xs text-sub mt-0.5">
                  Visual comparison of available balance vs recommended 30-day runway top-up ({projectionStartDate} to {projectionEndDate})
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs font-semibold shrink-0">
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-brand border border-ink" />
                  Google
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#0866FF] border border-ink" />
                  Meta
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#ef4444] border border-ink" />
                  Top-Up Req.
                </span>
              </div>
            </div>

            {capitalExposureData.length > 0 ? (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={capitalExposureData} margin={{ top: 12, right: 12, bottom: 25, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" vertical={false} />
                    <XAxis
                      dataKey="name"
                      stroke="#666666"
                      fontSize={11}
                      fontWeight={600}
                      tickLine={false}
                      interval={0}
                      angle={-20}
                      textAnchor="end"
                    />
                    <YAxis
                      stroke="#999999"
                      fontSize={11}
                      fontWeight={500}
                      tickLine={false}
                      axisLine={{ stroke: "#e5e5e5" }}
                      tickFormatter={(v) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`}
                      width={55}
                    />
                    <Tooltip
                      formatter={(val: any, name: string) => [
                        formatINR(Number(val)),
                        name === "funds"
                          ? "Available Funds"
                          : `30d Refill Needed (${projectionDateRange})`,
                      ]}
                      labelFormatter={(label: any, payload: any) => {
                        const item = payload?.[0]?.payload;
                        return item ? `${item.fullName} (${item.platform})` : label;
                      }}
                      contentStyle={TOOLTIP_PROPS.contentStyle}
                      labelStyle={TOOLTIP_PROPS.labelStyle}
                      cursor={{ fill: "rgba(0,0,0,0.04)" }}
                    />
                    <Bar
                      dataKey="funds"
                      name="funds"
                      stroke="#111827"
                      strokeWidth={1.5}
                      radius={[3, 3, 0, 0]}
                    >
                      {capitalExposureData.map((entry, index) => (
                        <Cell
                          key={`fund-cell-${index}`}
                          fill={entry.isGoogle ? "#ffc61a" : "#0866FF"}
                        />
                      ))}
                    </Bar>
                    <Bar
                      dataKey="refill"
                      name="refill"
                      fill="#ef4444"
                      stroke="#111827"
                      strokeWidth={1.5}
                      radius={[3, 3, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-64 flex flex-col items-center justify-center bg-off rounded-lg border border-dashed border-line text-sub text-xs">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 mb-2" />
                <span>No pending top-up requirements found.</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Visual Channel Exposure & At-Risk Daily Burn Meter (Google Ads vs Meta Ads) */}
      {totalBurn > 0 && (
        <div className="card p-4 mb-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-2.5 gap-2">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-4 text-ink flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-brand-dark" />
                Channel At-Risk Burn Comparison (Google Ads vs Meta Ads)
              </h4>
              <p className="text-[11px] text-sub">
                Proportional daily burn facing imminent runway stall across channels
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-bold">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-brand border border-ink" />
                Google: {formatINR(googleDailyBurn)}/d ({googleBurnPct}%)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#0866FF] border border-ink" />
                Meta: {formatINR(metaDailyBurn)}/d ({metaBurnPct}%)
              </span>
            </div>
          </div>
          <div className="h-3 w-full bg-line rounded-full overflow-hidden flex border-1.5 border-ink">
            {googleBurnPct > 0 && (
              <div
                style={{ width: `${googleBurnPct}%` }}
                className="bg-brand h-full border-r border-ink transition-all"
                title={`Google Ads: ${formatINR(googleDailyBurn)}/d (${googleBurnPct}%)`}
              />
            )}
            {metaBurnPct > 0 && (
              <div
                style={{ width: `${metaBurnPct}%` }}
                className="bg-[#0866FF] h-full transition-all"
                title={`Meta Ads: ${formatINR(metaDailyBurn)}/d (${metaBurnPct}%)`}
              />
            )}
          </div>
        </div>
      )}

      {/* Rich Generated Report Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 bg-ink/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white border-2 border-ink shadow-[8px_8px_0px_#111827] rounded-xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in duration-150">
            {/* Executive Branded Modal Header */}
            <div className="bg-[#111827] border-b-3 border-brand p-4 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 bg-black border-1.5 border-brand rounded-lg p-1 shrink-0 flex items-center justify-center shadow-[2px_2px_0px_#EAF937]">
                  <img
                    src="/logo-black.png"
                    alt="Example Agency"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="bg-brand text-ink text-[10px] font-extrabold px-2 py-0.5 rounded uppercase tracking-wider">
                      Example Agency AGENCY REPORT
                    </span>
                    <PlatformBadge platform={previewItem.platform} />
                  </div>
                  <h3 className="font-extrabold text-base sm:text-lg text-white tracking-tight truncate">
                    {previewItem.client.name} — Budget &amp; Runway Audit
                  </h3>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => downloadClientReportPdf(previewItem)}
                  className="btn-primary text-xs py-1.5 px-3 flex items-center gap-1.5 shadow-[2px_2px_0px_#EAF937] cursor-pointer"
                  title="Download Vector PDF Report"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Download PDF</span>
                </button>
                <button
                  onClick={() => setPreviewItem(null)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white border-1.5 border-white/20 transition-colors cursor-pointer"
                  title="Close preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Document Metadata Bar */}
            <div className="bg-off border-b-1.5 border-line px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-sub shrink-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span>Account: <strong className="text-ink">{previewItem.client.name}</strong></span>
                <span>•</span>
                <span>Billing: <strong className="text-ink uppercase">{previewItem.accountType}</strong></span>
                <span>•</span>
                <span>Manager: <strong className="text-ink">{previewItem.accountManager}</strong></span>
              </div>
              <div className="text-[11px] font-semibold text-muted">
                Audit Date: {new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
              </div>
            </div>

            {/* Modal Body: Visual Report */}
            <div className="p-6 overflow-y-auto space-y-5 font-sans text-ink">
              {/* Alert Severity Banner */}
              {/* Dynamic calculations for modal runway meter & health state */}
              {(() => {
                const isPostpaid =
                  previewItem.accountType === "postpaid" ||
                  previewItem.severity === "postpaid";
                const isUntouched = previewItem.severity === "untouched";
                const isCritical = previewItem.severity === "critical";
                const isWarning = previewItem.severity === "warning";
                const days = previewItem.daysRemaining;

                // 0 - 5d (Critical: 0% to 33.33%)
                // 5 - 10d (Warning: 33.33% to 66.67%)
                // 10d+ (Safe: 66.67% to 100%, scaling up to 20 days)
                const runwayPct =
                  isPostpaid || days === null
                    ? 100
                    : days <= 0
                    ? 0
                    : days <= 5
                    ? (days / 5) * 33.33
                    : days <= 10
                    ? 33.33 + ((days - 5) / 5) * 33.34
                    : Math.min(100, 66.67 + ((days - 10) / 10) * 33.33);

                const runwayColor =
                  isPostpaid || (days !== null && days >= 10)
                    ? "bg-[#15803d]"
                    : days !== null && days < 5
                    ? "bg-danger"
                    : "bg-[#f59e0b]";

                const badgeClass = isPostpaid
                  ? "bg-[#15803d] text-white border-ink"
                  : isCritical
                  ? "bg-danger text-white border-ink"
                  : isWarning
                  ? "bg-[#f59e0b] text-ink border-ink"
                  : "bg-[#15803d] text-white border-ink";

                const runwayLabel = isPostpaid
                  ? "Unlimited (Postpaid)"
                  : days !== null
                  ? `${days} Days`
                  : "Safe";

                return (
                  <>
                    {/* Executive Status Banner */}
                    {isUntouched ? (
                      <div className="p-4 rounded-md border-1.5 bg-purple-50 border-[#7c3aed] text-[#5b21b6]">
                        <div className="flex items-center gap-2 font-bold text-sm uppercase">
                          <Clock className="w-4 h-4 shrink-0 text-[#7c3aed]" />
                          UNTOUCHED FUNDS ALERT — Idle for {previewItem.daysUntouched} Consecutive Days
                        </div>
                        <p className="text-xs mt-1 text-[#6d28d9]">
                          Client wallet funds have remained completely dormant with zero ad burn.
                        </p>
                      </div>
                    ) : isPostpaid ? (
                      <div className="p-4 rounded-md border-1.5 bg-emerald-50 border-[#15803d] text-[#15803d]">
                        <div className="flex items-center gap-2 font-bold text-sm uppercase">
                          <ShieldCheck className="w-4 h-4 shrink-0 text-[#15803d]" />
                          POSTPAID UNLIMITED REPORT — Monthly Invoiced Ad Account
                        </div>
                        <p className="text-xs mt-1 text-emerald-800">
                          This account operates on a direct credit line / monthly invoice. No prepaid wallet top-up required.
                        </p>
                      </div>
                    ) : previewItem.severity === "healthy" ? (
                      <div className="p-4 rounded-md border-1.5 bg-emerald-50 border-[#15803d] text-[#15803d]">
                        <div className="flex items-center gap-2 font-bold text-sm uppercase">
                          <ShieldCheck className="w-4 h-4 shrink-0 text-[#15803d]" />
                          HEALTHY ACCOUNT REPORT — {previewItem.daysRemaining} Days Safe Runway
                        </div>
                        <p className="text-xs mt-1 text-emerald-800">
                          Budget pacing and available funds are operating comfortably within safe agency thresholds.
                        </p>
                      </div>
                    ) : (
                      <div
                        className={`p-4 rounded-md border-1.5 ${
                          isCritical
                            ? "bg-red-50 border-danger text-danger"
                            : "bg-amber-50 border-amber-500 text-amber-800"
                        }`}
                      >
                        <div className="flex items-center gap-2 font-bold text-sm uppercase">
                          {isCritical ? (
                            <AlertOctagon className="w-4 h-4 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                          )}
                          {previewItem.severity.toUpperCase()} ALERT — {previewItem.daysRemaining} Days Runway Remaining
                        </div>
                        <p className="text-xs mt-1 text-sub">
                          Immediate replenishing invoice required to prevent advertising stalls.
                        </p>
                      </div>
                    )}

                    {/* Visual Runway Gauge / Timeline */}
                    {isUntouched ? (
                      <div className="bg-off p-4 rounded-md border-1.5 border-ink">
                        <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-4 text-sub mb-2">
                          <span>Day 0 (Active Ad Spend)</span>
                          <span className="text-[#7c3aed]">Day 15 (Threshold Reached)</span>
                          <span className="text-purple-900 font-extrabold">Day {previewItem.daysUntouched} (Current Status)</span>
                        </div>
                        <div className="h-3.5 bg-purple-200 rounded-full border-1.5 border-[#7c3aed] relative overflow-hidden">
                          <div className="h-full bg-[#7c3aed] rounded-full w-full" />
                        </div>
                        <div className="mt-2 flex justify-between items-center text-xs text-sub">
                          <span>Wallet funds unutilized with zero active campaign burn</span>
                          <strong className="text-ink">{previewItem.daysUntouched} Days Inactive</strong>
                        </div>
                      </div>
                    ) : (
                      <div className="bg-off p-4 rounded-md border-1.5 border-ink">
                        <div className="relative text-[10px] font-bold uppercase tracking-4 text-sub mb-2 h-4 select-none">
                          <span className="absolute left-0 text-danger">0d (Exhaustion)</span>
                          <span className="absolute left-[33.33%] -translate-x-1/2 text-danger">5d (Critical)</span>
                          <span className="absolute left-[66.67%] -translate-x-1/2 text-[#b45309]">10d (Warning)</span>
                          <span className="absolute right-0 text-emerald-700">10d+ (Safe)</span>
                        </div>

                        {/* Dynamic gauge bar with 3 health zones, animated fill, and needle indicator */}
                        <div className="relative my-3">
                          <div className="h-3.5 bg-line rounded-full border-1.5 border-ink overflow-hidden flex relative shadow-inner">
                            {/* Critical Zone (0-5d) */}
                            <div className="h-full bg-red-100 border-r border-ink/30 w-1/3" title="Critical Zone (0-5d)" />
                            {/* Warning Zone (5-10d) */}
                            <div className="h-full bg-amber-100 border-r border-ink/30 w-1/3" title="Warning Zone (5-10d)" />
                            {/* Safe Zone (10d+) */}
                            <div className="h-full bg-emerald-100 w-1/3" title="Safe Zone (10d+)" />

                            {/* Dynamic Active Fill Bar */}
                            <div
                              style={{ width: `${runwayPct}%` }}
                              className={`absolute left-0 top-0 h-full ${runwayColor} opacity-75 transition-all duration-500 rounded-l-full`}
                            />
                          </div>

                          {/* Dynamic Needle Marker with live badge */}
                          <div
                            style={{ left: `${Math.max(2, Math.min(98, runwayPct))}%` }}
                            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 transition-all duration-500 z-10"
                          >
                            <div className="relative flex flex-col items-center">
                              <div className="w-5 h-5 rounded-full bg-ink border-2 border-white shadow-md flex items-center justify-center">
                                <div className={`w-2 h-2 rounded-full ${runwayColor}`} />
                              </div>
                              {/* Floating badge showing exact value */}
                              <span className="absolute -top-6 whitespace-nowrap bg-ink text-white text-[9px] font-bold px-1.5 py-0.5 rounded shadow pointer-events-none">
                                {isPostpaid ? "Postpaid" : days !== null ? `${days}d` : "Safe"}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="mt-2.5 flex justify-between items-center text-xs">
                          <div className="flex items-center gap-2">
                            <span className="text-sub font-semibold">Current Runway:</span>
                            <span className={`badge border-1.5 ${badgeClass}`}>
                              {runwayLabel}
                            </span>
                          </div>
                          <div className="text-sub font-medium">
                            Projected Run-Out Date:{" "}
                            <strong className="text-ink">
                              {isPostpaid ? "No Expiry (Postpaid)" : previewItem.depletionDate || "N/A"}
                            </strong>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}

              {/* Financial KPI 4-Metric Grid with Visual Micro Gauges */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-off p-4 rounded-md border-1.5 border-ink text-center">
                <div className="flex flex-col justify-between">
                  <div>
                    <div className="text-[11px] font-semibold text-sub uppercase">Available Funds</div>
                    <div className="text-base font-bold text-ink mt-0.5">
                      {previewItem.accountType === "postpaid"
                        ? "Unlimited"
                        : formatINR(previewItem.availableFunds)}
                    </div>
                  </div>
                  <div className="w-full bg-line h-1.5 rounded-full overflow-hidden mt-2 border border-ink/20">
                    <div
                      style={{
                        width: `${
                          previewItem.accountType === "postpaid"
                            ? 100
                            : Math.min(
                                100,
                                Math.max(10, Math.round(((previewItem.availableFunds || 0) / Math.max(previewItem.availableFunds || 1, previewItem.recommendedRefill || 1, 1)) * 100))
                              )
                        }%`,
                      }}
                      className={`h-full rounded-full ${
                        previewItem.accountType === "postpaid"
                          ? "bg-[#15803d]"
                          : previewItem.platform === "google"
                          ? "bg-brand"
                          : "bg-[#0866FF]"
                      }`}
                    />
                  </div>
                  <span className="text-[10px] text-muted capitalize block mt-1">{previewItem.accountType}</span>
                </div>

                <div className="flex flex-col justify-between">
                  <div>
                    <div className="text-[11px] font-semibold text-sub uppercase">Daily Burn Rate</div>
                    <div className="text-base font-bold text-ink mt-0.5">
                      {previewItem.severity === "untouched" ? "₹0/d (Stalled)" : `${formatINR(previewItem.dailyBudget)}/d`}
                    </div>
                  </div>
                  <div className="w-full bg-line h-1.5 rounded-full overflow-hidden mt-2 border border-ink/20">
                    <div
                      style={{
                        width: `${previewItem.dailyBudget > 0 ? Math.min(100, Math.max(15, Math.round(((previewItem.dailyBudget * 10) / Math.max(previewItem.availableFunds || 1, previewItem.dailyBudget * 10, 1)) * 100))) : 0}%`,
                      }}
                      className="h-full rounded-full bg-ink"
                    />
                  </div>
                  <span className="text-[10px] text-muted block mt-1">Budget Pacing</span>
                </div>

                <div className="flex flex-col justify-between">
                  <div>
                    <div className="text-[11px] font-semibold text-sub uppercase">
                      {previewItem.severity === "untouched" ? "Inactive Duration" : "Depletion Date"}
                    </div>
                    <div className="text-base font-bold text-ink mt-0.5 flex items-center justify-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-muted inline" />
                      {previewItem.severity === "untouched"
                        ? `${previewItem.daysUntouched} Days`
                        : previewItem.accountType === "postpaid"
                        ? "No Expiry"
                        : previewItem.depletionDate || "N/A"}
                    </div>
                  </div>
                  <div className="w-full bg-line h-1.5 rounded-full overflow-hidden mt-2 border border-ink/20">
                    <div
                      style={{
                        width: `${
                          previewItem.severity === "untouched"
                            ? 100
                            : previewItem.accountType === "postpaid"
                            ? 100
                            : Math.min(100, Math.max(10, Math.round(((previewItem.daysRemaining ?? 0) / 10) * 100)))
                        }%`,
                      }}
                      className={`h-full rounded-full ${
                        previewItem.severity === "untouched"
                          ? "bg-[#7c3aed]"
                          : previewItem.accountType === "postpaid"
                          ? "bg-[#15803d]"
                          : previewItem.severity === "critical"
                          ? "bg-danger"
                          : "bg-[#f59e0b]"
                      }`}
                    />
                  </div>
                  <span className="text-[10px] text-muted block mt-1">
                    {previewItem.accountType === "postpaid" ? "Continuous Runway" : "Projected Timeline"}
                  </span>
                </div>

                <div className="flex flex-col justify-between">
                  <div>
                    <div className="text-[11px] font-semibold text-sub uppercase">
                      {previewItem.severity === "untouched"
                        ? "Status"
                        : previewItem.accountType === "postpaid"
                        ? "Billing Mode"
                        : "30d Top-Up Est."}
                    </div>
                    <div className="text-base font-bold text-ink mt-0.5">
                      {previewItem.severity === "untouched"
                        ? "Dormant"
                        : previewItem.accountType === "postpaid"
                        ? "Monthly Invoice"
                        : formatINR(previewItem.recommendedRefill)}
                    </div>
                  </div>
                  <div className="w-full bg-line h-1.5 rounded-full overflow-hidden mt-2 border border-ink/20">
                    <div
                      style={{
                        width: `${
                          previewItem.severity === "untouched"
                            ? 100
                            : previewItem.accountType === "postpaid"
                            ? 100
                            : Math.min(100, Math.max(10, Math.round(((previewItem.recommendedRefill || 0) / Math.max(previewItem.availableFunds || 1, previewItem.recommendedRefill || 1, 1)) * 100)))
                        }%`,
                      }}
                      className={`h-full rounded-full ${
                        previewItem.severity === "untouched"
                          ? "bg-[#7c3aed]"
                          : previewItem.accountType === "postpaid"
                          ? "bg-[#15803d]"
                          : "bg-[#ef4444]"
                      }`}
                    />
                  </div>
                  <span className="text-[10px] text-muted block mt-1">
                    {previewItem.severity === "untouched"
                      ? "Reactivate Ads"
                      : previewItem.accountType === "postpaid"
                      ? "Direct Invoiced"
                      : "To fund 30 days"}
                  </span>
                </div>
              </div>

              {/* Visual Graph: Capital Exposure & 30-Day Top-Up Bar Chart */}
              <div className="card p-4">
                <div className="flex items-center justify-between mb-2">
                  <h4 className="font-bold text-xs uppercase tracking-4 text-ink flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-brand-dark" />
                    {previewItem.accountType === "postpaid"
                      ? "Postpaid Campaign Pacing & 30-Day Spend Graph"
                      : "Capital Balance vs 30-Day Top-Up Graph"}
                  </h4>
                  <span className="text-[11px] font-semibold text-sub">
                    {previewItem.accountType === "postpaid"
                      ? "Monthly Invoiced Account"
                      : "Accounts Financial Health"}
                  </span>
                </div>
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={
                        previewItem.accountType === "postpaid"
                          ? [
                              {
                                metric: "Daily Burn",
                                amount: previewItem.dailyBudget,
                                fill: previewItem.platform === "google" ? "#ffc61a" : "#0866FF",
                              },
                              {
                                metric: "Month Spend",
                                amount: previewItem.monthlySpend,
                                fill: "#111827",
                              },
                              {
                                metric: "30d Projected Burn",
                                amount: previewItem.dailyBudget * 30,
                                fill: "#15803d",
                              },
                            ]
                          : [
                              {
                                metric: "Current Funds",
                                amount: previewItem.availableFunds,
                                fill: previewItem.platform === "google" ? "#ffc61a" : "#0866FF",
                              },
                              {
                                metric: "30d Refill Needed",
                                amount: previewItem.recommendedRefill || 0,
                                fill: "#ef4444",
                              },
                              {
                                metric: "Month Spend",
                                amount: previewItem.monthlySpend,
                                fill: "#111827",
                              },
                            ]
                      }
                      margin={{ top: 8, right: 16, bottom: 20, left: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" vertical={false} />
                      <XAxis dataKey="metric" stroke="#666666" fontSize={11} fontWeight={600} tickLine={false} />
                      <YAxis
                        stroke="#999999"
                        fontSize={10}
                        tickLine={false}
                        axisLine={{ stroke: "#e5e5e5" }}
                        tickFormatter={(v) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`}
                        width={50}
                      />
                      <Tooltip
                        formatter={(val: any) => [formatINR(Number(val)), "Amount"]}
                        contentStyle={TOOLTIP_PROPS.contentStyle}
                        labelStyle={TOOLTIP_PROPS.labelStyle}
                        cursor={{ fill: "rgba(0,0,0,0.04)" }}
                      />
                      <Bar
                        dataKey="amount"
                        stroke="#111827"
                        strokeWidth={1.5}
                        radius={[3, 3, 0, 0]}
                      >
                        <Cell fill={previewItem.platform === "google" ? "#ffc61a" : "#0866FF"} />
                        <Cell fill={previewItem.accountType === "postpaid" ? "#111827" : "#ef4444"} />
                        <Cell fill={previewItem.accountType === "postpaid" ? "#15803d" : "#111827"} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Visual Dormant Capital Inactivity Graph for Untouched Accounts */}
              {previewItem.severity === "untouched" && (
                <div className="card p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="font-bold text-xs uppercase tracking-4 text-ink flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-[#7c3aed]" />
                      Dormant Funds vs Activity Graph
                    </h4>
                    <span className="text-[11px] font-semibold text-[#7c3aed]">
                      {previewItem.daysUntouched} Days Zero Ad Burn
                    </span>
                  </div>
                  <div className="h-44 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={[
                          {
                            metric: "Untouched Wallet",
                            amount: previewItem.availableFunds,
                          },
                          {
                            metric: "Daily Burn",
                            amount: previewItem.dailyBudget,
                          },
                          {
                            metric: "Monthly Spend",
                            amount: previewItem.monthlySpend,
                          },
                        ]}
                        margin={{ top: 8, right: 16, bottom: 20, left: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" vertical={false} />
                        <XAxis dataKey="metric" stroke="#666666" fontSize={11} fontWeight={600} tickLine={false} />
                        <YAxis
                          stroke="#999999"
                          fontSize={10}
                          tickLine={false}
                          axisLine={{ stroke: "#e5e5e5" }}
                          tickFormatter={(v) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`}
                          width={50}
                        />
                        <Tooltip
                          formatter={(val: any) => [formatINR(Number(val)), "Amount"]}
                          contentStyle={TOOLTIP_PROPS.contentStyle}
                          labelStyle={TOOLTIP_PROPS.labelStyle}
                          cursor={{ fill: "rgba(0,0,0,0.04)" }}
                        />
                        <Bar
                          dataKey="amount"
                          stroke="#111827"
                          strokeWidth={1.5}
                          radius={[3, 3, 0, 0]}
                        >
                          <Cell fill="#7c3aed" />
                          <Cell fill="#9ca3af" />
                          <Cell fill="#111827" />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Team Contacts */}
              {previewItem.contacts.length > 0 && (
                <div className="p-3 border-1.5 border-line rounded-md text-xs space-y-1 bg-white">
                  <div className="font-bold uppercase text-sub text-[11px]">
                    Assigned Account Team Contacts:
                  </div>
                  <div className="text-ink flex flex-wrap gap-2 pt-1">
                    {previewItem.contacts.map((contact, i) => (
                      <span key={i} className="badge bg-off text-ink border border-line">
                        {contact}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Active Campaigns Breakdown with Interactive Visual Bar Chart */}
              {previewItem.snapshot.campaigns && previewItem.snapshot.campaigns.length > 0 && (
                <div className="card p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="font-bold text-xs uppercase tracking-4 text-ink flex items-center gap-1.5">
                      <BarChart3 className="w-4 h-4 text-brand-dark" />
                      Campaign Spend &amp; Results Visual Graph
                    </h4>
                    <span className="text-[11px] font-semibold text-sub">
                      Top {Math.min(5, previewItem.snapshot.campaigns.length)} Campaigns
                    </span>
                  </div>

                  {/* Recharts Bar Chart */}
                  <div className="h-44 w-full mb-4">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={previewItem.snapshot.campaigns.slice(0, 5).map((c) => ({
                          name: c.name.length > 14 ? c.name.slice(0, 12) + "…" : c.name,
                          fullName: c.name,
                          spent: c.spent,
                          conversions: c.conversions,
                        }))}
                        margin={{ top: 8, right: 12, bottom: 20, left: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" vertical={false} />
                        <XAxis dataKey="name" stroke="#666666" fontSize={10} fontWeight={600} tickLine={false} />
                        <YAxis
                          stroke="#999999"
                          fontSize={10}
                          tickLine={false}
                          axisLine={{ stroke: "#e5e5e5" }}
                          tickFormatter={(v) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`}
                          width={45}
                        />
                        <Tooltip
                          formatter={(val: any, name: string) => [
                            name === "spent" ? formatINR(Number(val)) : val,
                            name === "spent" ? "Spend" : "Conversions",
                          ]}
                          labelFormatter={(label: any, payload: any) => {
                            const item = payload?.[0]?.payload;
                            return item?.fullName || label;
                          }}
                          contentStyle={TOOLTIP_PROPS.contentStyle}
                          labelStyle={TOOLTIP_PROPS.labelStyle}
                          cursor={{ fill: "rgba(0,0,0,0.04)" }}
                        />
                        <Bar
                          dataKey="spent"
                          name="spent"
                          fill={previewItem.platform === "google" ? "#ffc61a" : "#0866FF"}
                          stroke="#111827"
                          strokeWidth={1.5}
                          radius={[3, 3, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  {(() => {
                    const maxCampaignSpend = Math.max(
                      ...previewItem.snapshot.campaigns.map((c) => c.spent),
                      1
                    );
                    return (
                      <div className="border-1.5 border-line rounded-md overflow-hidden text-xs">
                        <table className="w-full text-left">
                          <thead className="bg-off border-b-1.5 border-line font-semibold text-[11px] text-sub">
                            <tr>
                              <th className="p-2">Campaign</th>
                              <th className="p-2 text-right">Spend &amp; Share</th>
                              <th className="p-2 text-right">Clicks</th>
                              <th className="p-2 text-right">Conversions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-line">
                            {previewItem.snapshot.campaigns.slice(0, 5).map((c, i) => {
                              const share = Math.round((c.spent / maxCampaignSpend) * 100);
                              return (
                                <tr key={i}>
                                  <td className="p-2 font-medium">{c.name}</td>
                                  <td className="p-2 text-right">
                                    <div className="flex items-center justify-end gap-2">
                                      <div className="w-16 bg-line h-1.5 rounded-full overflow-hidden">
                                        <div
                                          style={{ width: `${share}%` }}
                                          className={`h-full rounded-full ${
                                            previewItem.platform === "google" ? "bg-brand" : "bg-[#0866FF]"
                                          }`}
                                        />
                                      </div>
                                      <span className="font-semibold">{formatINR(c.spent)}</span>
                                    </div>
                                  </td>
                                  <td className="p-2 text-right">{c.clicks}</td>
                                  <td className="p-2 text-right font-semibold">{c.conversions}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Recommended Action Checklist */}
              <div className="bg-off p-4 rounded-md text-xs border-1.5 border-line space-y-2">
                <span className="font-bold uppercase tracking-4 text-ink block">
                  Action Checklist for Accounts &amp; Management:
                </span>
                {previewItem.severity === "untouched" ? (
                  <ul className="list-disc pl-5 space-y-1 text-sub">
                    <li>
                      <strong className="text-ink">Accounts Team:</strong> Verify client prepaid wallet balance of{" "}
                      {formatINR(previewItem.availableFunds)} and validate contract status.
                    </li>
                    <li>
                      <strong className="text-ink">Performance Team:</strong> Review why campaigns have spent zero for {previewItem.daysUntouched} days; contact client to reactivate ads or process fund reallocation.
                    </li>
                  </ul>
                ) : (
                  <ul className="list-disc pl-5 space-y-1 text-sub">
                    <li>
                      <strong className="text-ink">Accounts Team:</strong> Prepare and issue top-up invoice (estimated at{" "}
                      {formatINR(previewItem.recommendedRefill)}) before wallet exhaustion on {previewItem.depletionDate || "upcoming days"}.
                    </li>
                    <li>
                      <strong className="text-ink">Performance Team:</strong> Monitor daily ad pacing to prevent abrupt campaign shutdown.
                    </li>
                  </ul>
                )}
              </div>
            </div>

            {/* Modal Footer with Download Report Option */}
            <div className="bg-off border-t-1.5 border-ink p-3 flex items-center justify-between gap-3">
              <button
                onClick={() => downloadClientReportPdf(previewItem)}
                className="btn-primary text-xs flex items-center shadow-sm"
                title="Download this client report as vector PDF"
              >
                <Download className="w-3.5 h-3.5 mr-1.5" />
                Download PDF Report
              </button>
              <button
                onClick={() => setPreviewItem(null)}
                className="btn-secondary text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Monthly Report Full Preview Modal */}
      {monthlyPreviewClient && (() => {
        const client = monthlyPreviewClient;
        const gSnap = getLatestSnapshot(client.id, "google");
        const mSnap = getLatestSnapshot(client.id, "meta");

        const gSpend = Number(gSnap?.monthlySpend || 0);
        const mSpend = Number(mSnap?.monthlySpend || 0);
        const totalSpend = gSpend + mSpend;

        const gFunds = Number(gSnap?.availableFunds || 0);
        const mFunds = Number(mSnap?.availableFunds || 0);
        const totalFunds = gFunds + mFunds;

        const gBudget = Number(gSnap?.dailyBudget || 0);
        const mBudget = Number(mSnap?.dailyBudget || 0);
        const totalBudget = gBudget + mBudget;

        const dailyBurn = Math.round(
          Number(gSnap?.effectiveDailyBurn || gBudget) + Number(mSnap?.effectiveDailyBurn || mBudget)
        );

        const gDays = gSnap?.daysRemaining ?? null;
        const mDays = mSnap?.daysRemaining ?? null;
        const estDays = (gDays !== null && mDays !== null)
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
        if (gSnap?.campaigns) {
          gSnap.campaigns.forEach((c) => campaignsList.push({ ...c, platform: "google" }));
        }
        if (mSnap?.campaigns) {
          mSnap.campaigns.forEach((c) => campaignsList.push({ ...c, platform: "meta" }));
        }
        campaignsList.sort((a, b) => (b.spent || 0) - (a.spent || 0));

        return (
          <div className="fixed inset-0 bg-ink/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-white border-2 border-ink shadow-[8px_8px_0px_#111827] rounded-xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in duration-150">
              
              {/* Executive Branded Modal Header */}
              <div className="bg-[#111827] border-b-3 border-brand p-4 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-11 h-11 bg-black border-1.5 border-brand rounded-lg p-1 shrink-0 flex items-center justify-center shadow-[2px_2px_0px_#EAF937]">
                    <img
                      src="/logo-black.png"
                      alt="Example Agency"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="bg-brand text-ink text-[10px] font-extrabold px-2 py-0.5 rounded uppercase tracking-wider">
                        EXECUTIVE MONTHLY REPORT
                      </span>
                      <span className="text-white/70 text-[11px] font-semibold">
                        {monthTitle}
                      </span>
                    </div>
                    <h3 className="font-extrabold text-base sm:text-lg text-white tracking-tight truncate">
                      {client.name} — Monthly Performance &amp; Budget Review
                    </h3>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => downloadMonthlyReportPdf(client, gSnap, mSnap)}
                    className="btn-primary text-xs py-1.5 px-3 flex items-center gap-1.5 shadow-[2px_2px_0px_#EAF937] cursor-pointer"
                    title="Download Executive Monthly PDF"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Download PDF</span>
                  </button>
                  <button
                    onClick={() => setMonthlyPreviewClient(null)}
                    className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white border-1.5 border-white/20 transition-colors cursor-pointer"
                    title="Close preview"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Document Metadata Sub-bar */}
              <div className="bg-off border-b-1.5 border-line px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-sub shrink-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span>Client: <strong className="text-ink">{client.name}</strong></span>
                  <span>•</span>
                  <span>Review Period: <strong className="text-ink">{firstDayStr} – {lastDayStr}</strong></span>
                  {(client.alertContacts?.accountManager || client.alertContacts?.podManager) && (
                    <>
                      <span>•</span>
                      <span>Account Lead: <strong className="text-ink">{client.alertContacts.accountManager || client.alertContacts.podManager}</strong></span>
                    </>
                  )}
                </div>
                <div className="text-[11px] font-semibold text-muted">
                  Audited on {new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                </div>
              </div>

              {/* Modal Body */}
              <div className="p-6 overflow-y-auto space-y-6 font-sans text-ink">
                {/* 4 Summary KPI Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="card p-3.5 bg-off border-1.5 border-ink">
                    <span className="text-[10px] font-extrabold text-sub uppercase tracking-wider block">Total Monthly Spend</span>
                    <span className="text-xl font-extrabold text-ink block mt-1">{formatINR(totalSpend)}</span>
                    <span className="text-[10px] text-sub block mt-0.5 font-medium">Google: {formatINR(gSpend)} • Meta: {formatINR(mSpend)}</span>
                  </div>

                  <div className="card p-3.5 bg-off border-1.5 border-ink">
                    <span className="text-[10px] font-extrabold text-sub uppercase tracking-wider block">Closing Available Balance</span>
                    <span className="text-xl font-extrabold text-[#166534] block mt-1">{formatINR(totalFunds)}</span>
                    <span className="text-[10px] text-sub block mt-0.5 font-medium">Google: {formatINR(gFunds)} • Meta: {formatINR(mFunds)}</span>
                  </div>

                  <div className="card p-3.5 bg-off border-1.5 border-ink">
                    <span className="text-[10px] font-extrabold text-sub uppercase tracking-wider block">Daily Burn Rate</span>
                    <span className="text-xl font-extrabold text-ink block mt-1">{formatINR(dailyBurn)}/d</span>
                    <span className="text-[10px] text-sub block mt-0.5 font-medium">Budgeted: {formatINR(totalBudget)}/d</span>
                  </div>

                  <div className="card p-3.5 bg-off border-1.5 border-ink">
                    <span className="text-[10px] font-extrabold text-sub uppercase tracking-wider block">Estimated Runway</span>
                    <span className={`text-xl font-extrabold block mt-1 ${(estDays ?? 99) < 10 ? "text-danger" : "text-ink"}`}>
                      {estDays !== null ? `${estDays} Days` : "Postpaid"}
                    </span>
                    <span className="text-[10px] text-sub block mt-0.5 font-medium">
                      {(estDays ?? 99) < 10 ? "⚠️ Refill Recommended" : "✅ Healthy Burn"}
                    </span>
                  </div>
                </div>

                {/* Channel & Platform Breakdown Table */}
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-ink mb-2">Channel &amp; Platform Breakdown</h4>
                  <div className="border-1.5 border-ink rounded-lg overflow-hidden">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-ink text-white font-bold text-[11px] uppercase">
                          <th className="py-2.5 px-3">Platform</th>
                          <th className="py-2.5 px-3 text-right">Month Spend</th>
                          <th className="py-2.5 px-3 text-right">Available Balance</th>
                          <th className="py-2.5 px-3 text-right">Daily Budget</th>
                          <th className="py-2.5 px-3 text-right">Est. Days</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        <tr className="bg-white">
                          <td className="py-2.5 px-3 font-bold text-[#4285F4]">Google Ads</td>
                          <td className="py-2.5 px-3 text-right font-bold text-ink">{formatINR(gSpend)}</td>
                          <td className="py-2.5 px-3 text-right font-semibold text-[#166534]">{formatINR(gFunds)}</td>
                          <td className="py-2.5 px-3 text-right text-sub">{formatINR(gBudget)}/d</td>
                          <td className="py-2.5 px-3 text-right font-bold">{gDays !== null ? `${gDays}d` : "—"}</td>
                        </tr>
                        <tr className="bg-off">
                          <td className="py-2.5 px-3 font-bold text-[#0866FF]">Meta Ads</td>
                          <td className="py-2.5 px-3 text-right font-bold text-ink">{formatINR(mSpend)}</td>
                          <td className="py-2.5 px-3 text-right font-semibold text-[#166534]">{formatINR(mFunds)}</td>
                          <td className="py-2.5 px-3 text-right text-sub">{formatINR(mBudget)}/d</td>
                          <td className="py-2.5 px-3 text-right font-bold">{mDays !== null ? `${mDays}d` : "—"}</td>
                        </tr>
                        <tr className="bg-brand/30 font-bold border-t-2 border-ink">
                          <td className="py-2.5 px-3 text-ink">Total Portfolio</td>
                          <td className="py-2.5 px-3 text-right text-ink">{formatINR(totalSpend)}</td>
                          <td className="py-2.5 px-3 text-right text-[#166534]">{formatINR(totalFunds)}</td>
                          <td className="py-2.5 px-3 text-right text-ink">{formatINR(totalBudget)}/d</td>
                          <td className="py-2.5 px-3 text-right text-ink">{estDays !== null ? `${estDays}d` : "—"}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Top Active Campaigns Breakdown */}
                {campaignsList.length > 0 && (
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-ink mb-2">
                      Top Active Campaigns ({campaignsList.length})
                    </h4>
                    <div className="border-1.5 border-ink rounded-lg overflow-hidden max-h-56 overflow-y-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="sticky top-0 bg-ink text-white font-bold text-[11px] uppercase">
                          <tr>
                            <th className="py-2 px-3">Campaign</th>
                            <th className="py-2 px-3 text-right">Spend</th>
                            <th className="py-2 px-3 text-right">Clicks</th>
                            <th className="py-2 px-3 text-right">Impressions</th>
                            <th className="py-2 px-3 text-right">CTR</th>
                            <th className="py-2 px-3 text-right">Conversions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {campaignsList.slice(0, 8).map((c, idx) => (
                            <tr key={idx} className={idx % 2 === 0 ? "bg-white" : "bg-off"}>
                              <td className="py-2 px-3 font-semibold text-ink">
                                <span className={`inline-block text-[9px] font-bold uppercase px-1.5 py-0.2 border border-ink rounded mr-1.5 ${
                                  c.platform === "google" ? "bg-[#e0edff] text-[#1d4ed8]" : "bg-[#dbeafe] text-[#1e40af]"
                                }`}>
                                  {c.platform}
                                </span>
                                {c.name}
                              </td>
                              <td className="py-2 px-3 text-right font-bold text-ink">{formatINR(c.spent)}</td>
                              <td className="py-2 px-3 text-right text-sub">{(c.clicks || 0).toLocaleString("en-IN")}</td>
                              <td className="py-2 px-3 text-right text-sub">{(c.impressions || 0).toLocaleString("en-IN")}</td>
                              <td className="py-2 px-3 text-right text-sub">{c.ctr || 0}%</td>
                              <td className="py-2 px-3 text-right font-bold text-ink">{(c.conversions || 0).toLocaleString("en-IN")}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Assigned Team Contacts */}
                <div className="p-3.5 bg-white border-1.5 border-ink rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="font-bold text-sub text-[11px] uppercase block">Assigned Account Manager:</span>
                    <strong className="text-ink text-sm">{client.alertContacts?.accountManager || "Accounts Lead"}</strong>
                  </div>
                  <div>
                    <span className="font-bold text-sub text-[11px] uppercase block">Pod Strategy Lead:</span>
                    <strong className="text-ink text-sm">{client.alertContacts?.podManager || "Example Agency Pod"}</strong>
                  </div>
                  <div>
                    <span className="font-bold text-sub text-[11px] uppercase block">Scheduled Dispatch Date:</span>
                    <strong className="text-ink text-sm">Every 30th of Month (28th in Feb) at 8:00 PM IST</strong>
                  </div>
                </div>

              </div>

              {/* Modal Footer */}
              <div className="bg-off border-t-1.5 border-ink p-3 flex items-center justify-between gap-3">
                <button
                  onClick={() => downloadMonthlyReportPdf(client, gSnap, mSnap)}
                  className="btn-primary text-xs flex items-center shadow-sm font-bold uppercase tracking-wider"
                  title="Download complete monthly client report as vector PDF"
                >
                  <Download className="w-3.5 h-3.5 mr-1.5" />
                  Download Monthly PDF
                </button>
                <button
                  onClick={() => setMonthlyPreviewClient(null)}
                  className="btn-secondary text-xs"
                >
                  Close Preview
                </button>
              </div>

            </div>
          </div>
        );
      })()}
    </div>
  );
};
export default Reports;
