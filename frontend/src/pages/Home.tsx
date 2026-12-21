import React, { useState, useEffect } from "react";
import { triggerPlatformSync } from "../lib/supabase";
import { Search, RefreshCw, Bot } from "lucide-react";
import { useClients, checkZeroFundsThreshold } from "../hooks/useClients";
import { evaluateClient } from "../lib/budgetClassification";
import SummaryBar from "../components/SummaryBar";
import ClientCard from "../components/ClientCard";
import AlertBanner from "../components/AlertBanner";
import FundsProblems from "../components/FundsProblems";
import { snapshotTime, STALE_AFTER_HOURS } from "../lib/fundsProblems";
import ClientChatbot from "../components/ClientChatbot";
import Pagination from "../components/Pagination";
import { DashboardSkeleton } from "../components/Skeleton";

export const Home: React.FC = () => {
  const { clients, snapshots, getLatestSnapshot, loading, error } = useClients();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<
    "all" | "zeroFunds10d" | "active" | "paused" | "deactivated" | "google" | "meta" | "critical" | "warning" | "healthy"
  >("all");
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{ kind: "ok" | "error"; msg: string } | null>(null);
  const [isChatOpen, setIsChatOpen] = useState(false);

  // Pagination states (9 cards = clean 3x3 grid)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(9);

  // Reset to first page when filtering or searching
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, activeTab]);

  // Refreshes every active client across Google and Meta — spend, campaigns
  // and conversions. A whole-agency pass takes a couple of minutes, so the
  // timeout is generous.
  const handleSyncAll = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    setSyncStatus({ kind: "ok", msg: "⚡ Syncing live budgets & spends across Google Ads MCC and Meta Ads..." });

    try {
      const res = await triggerPlatformSync("all");
      setIsSyncing(false);
      setSyncStatus({ kind: "ok", msg: res.msg || "Live sync completed! All platform figures updated." });
      setTimeout(() => setSyncStatus(null), 5000);
    } catch (err: any) {
      console.error("Sync-all trigger error:", err);
      setIsSyncing(false);
      setSyncStatus({ kind: "error", msg: err.message || "Failed to trigger sync." });
    }
  };

  if (loading) {
    return <DashboardSkeleton />;
  }

  if (error) {
    return (
      <div className="card border-danger p-5">
        <h3 className="text-xl font-semibold tracking-4 text-danger mb-1">Database Error</h3>
        <p className="text-sm font-normal tracking-3 text-sub">
          Unable to connect to Supabase. Verify database connection and configuration. Details: {error.message}
        </p>
      </div>
    );
  }

  // Find latest snapshots for all clients and run common classification engine
  const processedClients = clients
    .filter(
      (c) =>
        c.id !== "tquepBzryPy1EMrdAtCD" &&
        !c.slug?.includes("deprecated") &&
        !c.name?.toLowerCase().includes("duplicate")
    )
    .map((client) => {
    const isDeactivated = client.status === "deactivated" || (!client.status && client.isActive === false);
    const googleSnap = getLatestSnapshot(client.id, "google");
    const metaSnap = getLatestSnapshot(client.id, "meta");
    const evaluation = evaluateClient(client, googleSnap, metaSnap);

    const { isZeroFunds, isZeroFundsOver10Days, daysZero } = checkZeroFundsThreshold(
      client,
      googleSnap,
      metaSnap,
      snapshots,
      10
    );

    return {
      client,
      isDeactivated,
      googleSnap,
      metaSnap,
      evaluation,
      worstStatus: isDeactivated ? ("no_data" as const) : evaluation.worstStatus,
      gStatus: isDeactivated ? ("none" as const) : (evaluation.google?.status ?? "none"),
      mStatus: isDeactivated ? ("none" as const) : (evaluation.meta?.status ?? "none"),
      isZeroFunds: isDeactivated ? false : isZeroFunds,
      isZeroFundsOver10Days: isDeactivated ? false : isZeroFundsOver10Days,
      daysZero: isDeactivated ? 0 : daysZero,
    };
  });

  // Calculate totals (strictly exclude deactivated accounts from critical, warning, healthy, and 0-funds counts)
  const totalClientsCount = clients.length;
  const criticalCount = processedClients.filter((p) => !p.isDeactivated && p.worstStatus === "critical").length;
  const warningCount = processedClients.filter((p) => !p.isDeactivated && p.worstStatus === "warning").length;
  const healthyCount = processedClients.filter((p) => !p.isDeactivated && p.worstStatus === "healthy").length;
  const zeroFunds10dCount = processedClients.filter((p) => !p.isDeactivated && p.isZeroFundsOver10Days).length;
  const activeCount = processedClients.filter((p) => !p.isDeactivated && (p.client.status === "active" || (!p.client.status && p.client.isActive))).length;
  const pausedCount = processedClients.filter((p) => !p.isDeactivated && p.client.status === "paused").length;
  const deactivatedCount = processedClients.filter((p) => p.isDeactivated).length;

  // Filter lists based on Search & Tabs
  const filteredClients = processedClients.filter(({ client, worstStatus, isZeroFundsOver10Days, isDeactivated }) => {
    // 1. Search Query Filter: tokenized partial match on name, slug, Google Ads ID, Meta account IDs
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const terms = q.split(/\s+/).filter(Boolean);

      const matchesAllTerms = terms.every((term) => {
        const matchName = client.name.toLowerCase().includes(term);
        const matchSlug = client.slug ? client.slug.toLowerCase().includes(term) : false;
        const matchGoogleId = client.googleAdsCustomerId
          ? client.googleAdsCustomerId.replace(/-/g, "").includes(term.replace(/-/g, ""))
          : false;
        const matchMetaId = client.metaAdAccountIds
          ? client.metaAdAccountIds.some((id) => id.toLowerCase().includes(term))
          : false;

        return matchName || matchSlug || matchGoogleId || matchMetaId;
      });

      if (!matchesAllTerms) return false;
    }

    // 2. Tab selection filter
    if (activeTab === "all") return true;
    if (activeTab === "zeroFunds10d") {
      return !isDeactivated && isZeroFundsOver10Days;
    }
    if (activeTab === "active") return !isDeactivated && (client.status === "active" || (!client.status && client.isActive));
    if (activeTab === "paused") return !isDeactivated && client.status === "paused";
    if (activeTab === "deactivated") return isDeactivated;
    if (activeTab === "critical") return !isDeactivated && worstStatus === "critical";
    if (activeTab === "warning") return !isDeactivated && worstStatus === "warning";
    if (activeTab === "healthy") return !isDeactivated && worstStatus === "healthy";
    if (activeTab === "google") return !isDeactivated && !!client.googleAdsCustomerId;
    if (activeTab === "meta") return !isDeactivated && !!(client.metaAdAccountIds && client.metaAdAccountIds.length > 0);

    return true;
  });

  // Build critical item array for header banner notification (exclude deactivated accounts)
  const criticalSnapshots: { client: any; snapshot: any }[] = [];
  processedClients.forEach((p) => {
    if (p.isDeactivated) return;
    if (p.gStatus === "critical" && p.googleSnap) {
      criticalSnapshots.push({ client: p.client, snapshot: p.googleSnap });
    }
    if (p.mStatus === "critical" && p.metaSnap) {
      criticalSnapshots.push({ client: p.client, snapshot: p.metaSnap });
    }
  });

  const newestSync = snapshots.reduce((max, s) => Math.max(max, snapshotTime(s) || 0), 0);

  return (
    <div>
      {/* Critical alerts sticky banner */}
      <AlertBanner criticalSnapshots={criticalSnapshots} />

      {/* If even the newest snapshot is old, the scheduled sync itself has stopped */}
      {newestSync > 0 && Date.now() - newestSync > STALE_AFTER_HOURS * 3_600_000 && (
        <FundsProblems
          className="mb-4"
          problems={[{ severity: "error", message: `No account has synced since ${new Date(newestSync).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}. The scheduled sync is not running, so every figure below is out of date.` }]}
        />
      )}

      <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-6 sm:mb-8 gap-4">
        <div>
          <h1 className="text-2xl sm:text-[32px] leading-tight font-extrabold sm:font-semibold tracking-2 text-ink">
            Agency Funds Dashboard
          </h1>
          <p className="text-xs sm:text-sm font-normal tracking-2 text-sub mt-1">
            Real-time advertising spend, remaining budgets, and running days calculations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full md:w-auto">
          {syncStatus && (
            <span className={`text-xs font-medium tracking-3 whitespace-nowrap w-full sm:w-auto ${syncStatus.kind === "ok" ? "text-sub" : "text-danger"}`}>
              {syncStatus.msg}
            </span>
          )}
          <button
            onClick={() => setIsChatOpen(true)}
            className="btn-primary text-xs py-2 px-3 whitespace-nowrap flex items-center justify-center gap-1.5 flex-1 sm:flex-none cursor-pointer"
            title="Ask AI Assistant for an instant client summary"
          >
            <Bot className="w-4 h-4 shrink-0" />
            <span>Ask Assistant</span>
          </button>
          <button
            onClick={handleSyncAll}
            disabled={isSyncing}
            className="btn-secondary text-xs py-2 px-3 whitespace-nowrap flex items-center justify-center gap-1.5 flex-1 sm:flex-none cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 shrink-0 ${isSyncing ? "animate-spin" : ""}`} />
            <span>{isSyncing ? "Syncing..." : "Sync All"}</span>
          </button>

          {/* Search */}
          <div className="relative w-full sm:w-64 md:w-72 mt-1 sm:mt-0">
            <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search by client name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="input-field pl-10 text-xs py-2 w-full"
            />
          </div>
        </div>
      </div>

      {/* Summary stats */}
      <SummaryBar
        totalClients={totalClientsCount}
        criticalCount={criticalCount}
        warningCount={warningCount}
        healthyCount={healthyCount}
        activeFilter={activeTab}
        onSelectFilter={(filter) => setActiveTab(filter)}
      />

      {/* Filtering Tabs */}
      <div className="border-b-1.5 border-ink mb-6 flex overflow-x-auto scroll-smooth no-scrollbar gap-1 sm:gap-1.5 pb-1 -mx-3.5 px-3.5 sm:mx-0 sm:px-0">
        {[
          { key: "all", label: "All", count: totalClientsCount },
          { key: "zeroFunds10d", label: "0 Funds (>10d)", count: zeroFunds10dCount, alert: zeroFunds10dCount > 0 },
          { key: "active", label: "Active", count: activeCount },
          { key: "paused", label: "Paused", count: pausedCount },
          { key: "deactivated", label: "Deactive", count: deactivatedCount },
          { key: "critical", label: "Critical (<5d)", count: criticalCount },
          { key: "warning", label: "Warning (5–10d)", count: warningCount },
          { key: "healthy", label: "Healthy", count: healthyCount },
          { key: "google", label: "Google Ads" },
          { key: "meta", label: "Meta Ads" },
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key as any)}
            className={`px-3.5 py-2 text-[12px] tracking-6 uppercase whitespace-nowrap transition-colors rounded-t-md flex items-center gap-1.5 ${
              activeTab !== tab.key
                ? "bg-transparent text-sub font-medium hover:bg-brand-soft hover:text-ink"
                : tab.key === "meta"
                ? "bg-meta text-white font-semibold"
                : tab.key === "zeroFunds10d"
                ? "bg-[#f59e0b] text-ink font-bold"
                : tab.key === "critical"
                ? "bg-[#dc2626] text-white font-semibold"
                : tab.key === "warning"
                ? "bg-[#f59e0b] text-ink font-bold"
                : tab.key === "healthy"
                ? "bg-[#15803d] text-white font-semibold"
                : "bg-brand text-ink font-semibold"
            }`}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                  activeTab === tab.key
                    ? "bg-ink text-white"
                    : tab.alert
                    ? "bg-[#dc2626] text-white"
                    : "bg-line text-sub"
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Card listing grid */}
      {filteredClients.length === 0 ? (
        <div className="card p-12 text-center">
          <p className="text-sm font-medium tracking-3 text-sub">
            No clients match the selected filter/search criteria.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredClients
              .slice((currentPage - 1) * pageSize, currentPage * pageSize)
              .map(({ client, googleSnap, metaSnap, worstStatus, isDeactivated }) => (
                <ClientCard
                  key={client.id}
                  client={client}
                  googleSnapshot={googleSnap}
                  metaSnapshot={metaSnap}
                  status={
                    !isDeactivated && (worstStatus === "critical" || worstStatus === "warning" || worstStatus === "healthy")
                      ? worstStatus
                      : "none"
                  }
                  snapshots={snapshots}
                />
              ))}
          </div>

          {/* Pagination Controls */}
          <div className="card p-4 mt-6">
            <Pagination
              currentPage={currentPage}
              totalItems={filteredClients.length}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              pageSizeOptions={[6, 9, 12, 24]}
              itemName="clients"
              className="border-t-0 pt-0"
            />
          </div>
        </>
      )}

      {/* Floating & Interactive Client Summary Chatbot */}
      <ClientChatbot
        clients={clients}
        getLatestSnapshot={getLatestSnapshot}
        isOpen={isChatOpen}
        setIsOpen={setIsChatOpen}
      />
    </div>
  );
};
export default Home;
