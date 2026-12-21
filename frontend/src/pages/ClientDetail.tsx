import React, { useState, useEffect, useRef } from "react";
import { useParams, Link, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  TrendingDown,
  BarChart3,
  ReceiptText,
  FolderKanban,
  Percent,
  Edit2,
  Edit,
  Mail,
  Send,
  CheckCircle2,
  AlertCircle,
  Save,
  Plus,
  Trash2,
  X,
  RefreshCw,
  Activity,
  Layers,
  MoreVertical,
  Check,
  Eye,
  Download,
  Calendar,
} from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { useClients, ClientStatus } from "../hooks/useClients";
import { useSpendData } from "../hooks/useSpendData";
import { formatINR, formatDateTime, getDaysRemainingStatus } from "../lib/formatters";
import { computeDaysRemaining } from "../lib/tax";
import {
  getSupabasePayments,
  addSupabasePayment,
  updateSupabasePayment,
  deleteSupabasePayment,
  updateSupabaseClient,
  triggerPlatformSync,
  updateClientStatus,
  supabase,
} from "../lib/supabase";
import { ClientDetailSkeleton } from "../components/Skeleton";
import StatusConfirmModal from "../components/StatusConfirmModal";
import PlatformBadge from "../components/PlatformBadge";
import { getLocalAuthUser } from "../lib/supabaseAuth";
import BudgetThresholdSection from "../components/BudgetThresholdSection";
import { budgetLevel, currentMonthKey, sumAddedInMonth, todayIST } from "../lib/budgetThreshold";
import { buildClientMonthlyReportHtml } from "../lib/htmlReportGenerator";
import FundsProblems from "../components/FundsProblems";
import { fundsProblems } from "../lib/fundsProblems";
import { sendZeptoMailClient } from "../lib/zeptoMailClient";
import {
  downloadMonthlyReportPdf,
  buildMonthlyReportPdfBlob,
  blobToBase64,
} from "../lib/pdfReportGenerator";

// Chart series colors, matching each platform's badge so color follows the
// entity: Google carries the brand yellow (#ffc61a), Meta carries platform blue (#0064e0).
const SERIES = {
  google: "#ffc61a",
  meta: "#0064e0",
} as const;
const META_DASH = "6 4";

const CHART_MARGIN = { top: 8, right: 16, bottom: 0, left: 8 };

// Grid and axes stay recessive so the data marks read as the only content.
const GRID_PROPS = {
  strokeDasharray: "3 3",
  stroke: "#e5e5e5",
  vertical: false,
} as const;

const AXIS_PROPS = {
  stroke: "#999999",
  fontSize: 12,
  fontWeight: 500,
  tickLine: false,
  axisLine: { stroke: "#e5e5e5" },
} as const;

const TOOLTIP_PROPS = {
  contentStyle: {
    border: "1.5px solid #000000",
    borderRadius: 6,
    boxShadow: "none",
    fontFamily: "'League Spartan', sans-serif",
    fontSize: 13,
    letterSpacing: "0.03em",
  },
  labelStyle: { fontWeight: 600, letterSpacing: "0.02em", color: "#000000" },
  cursor: { stroke: "#000000", strokeWidth: 1 },
} as const;

const LEGEND_PROPS = {
  wrapperStyle: {
    fontSize: 12,
    fontWeight: 600,
    letterSpacing: "0.06em",
    textTransform: "uppercase" as const,
    paddingTop: 12,
  },
  // Recharts tints legend labels with the series color by default. Labels are
  // text and belong in ink; the swatch beside them already carries identity.
  formatter: (value: string) => <span style={{ color: "#000000" }}>{value}</span>,
} as const;

export const ClientDetail: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const { clients, getLatestSnapshot, loading: clientsLoading } = useClients();
  // ?tab=meta (from the trackr deep link) opens straight on the Meta tab.
  const [searchParams] = useSearchParams();
  const [, setBudgetTick] = useState(0);
  const [activeTab, setActiveTab] = useState<"google" | "meta">(
    searchParams.get("tab") === "meta" ? "meta" : "google"
  );

  // Find matching client
  const client = clients.find((c) => c.slug === slug);
  const { history, loading: historyLoading } = useSpendData(client?.id);

  // Payments and Manual Balance Tracking states
  interface Payment {
    id: string;
    platform: "google" | "meta";
    amount: number;
    date: string;
    method: string;
    notes?: string;
    createdBy?: string;
  }

  const [payments, setPayments] = useState<Payment[]>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(true);

  // Modal and form states
  const [showAddPaymentModal, setShowAddPaymentModal] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(todayIST());
  const [paymentMethod, setPaymentMethod] = useState("NetBanking");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);

  // Edit payment states
  const [editingPayment, setEditingPayment] = useState<Payment | null>(null);
  const [editPaymentAmount, setEditPaymentAmount] = useState("");
  const [editPaymentDate, setEditPaymentDate] = useState("");
  const [editPaymentMethod, setEditPaymentMethod] = useState("NetBanking");
  const [editPaymentNotes, setEditPaymentNotes] = useState("");
  const [isUpdatingPayment, setIsUpdatingPayment] = useState(false);
  const [deletingPaymentId, setDeletingPaymentId] = useState<string | null>(null);

  const openEditPayment = (payment: Payment) => {
    setEditingPayment(payment);
    setEditPaymentAmount(String(payment.amount));
    setEditPaymentDate(payment.date);
    setEditPaymentMethod(payment.method || "NetBanking");
    setEditPaymentNotes(payment.notes || "");
  };

  const [showAdjustBalanceModal, setShowAdjustBalanceModal] = useState(false);
  const [adjustAmount, setAdjustAmount] = useState("");
  const [isSubmittingAdjust, setIsSubmittingAdjust] = useState(false);

  const [detailStatus, setDetailStatus] = useState<ClientStatus>(
    client?.status || (client?.isActive ? "active" : "deactivated")
  );
  const [pendingStatus, setPendingStatus] = useState<ClientStatus | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Automated Monthly Performance Report states
  const [isEditingEmails, setIsEditingEmails] = useState(false);
  const [clientEmailsInput, setClientEmailsInput] = useState("");
  const [isSavingEmails, setIsSavingEmails] = useState(false);
  const [emailSaveSuccess, setEmailSaveSuccess] = useState<string | null>(null);
  const [isSendingReport, setIsSendingReport] = useState(false);
  const [reportSendStatus, setReportSendStatus] = useState<{ success: boolean; msg: string } | null>(null);
  const [showMonthlyPreview, setShowMonthlyPreview] = useState(false);

  useEffect(() => {
    if (client) {
      setClientEmailsInput((client.clientEmails || []).join(", "));
    }
  }, [client?.clientEmails]);

  useEffect(() => {
    if (client) {
      setDetailStatus(client.status || (client.isActive ? "active" : "deactivated"));
    }
  }, [client?.status, client?.isActive]);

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

  const requestStatusChange = (newStatus: ClientStatus) => {
    if (isUpdatingStatus || detailStatus === newStatus) return;
    setPendingStatus(newStatus);
  };

  const handleConfirmStatusChange = async () => {
    if (!pendingStatus || !client?.id || isUpdatingStatus) return;
    const target = pendingStatus;
    setDetailStatus(target);
    setIsUpdatingStatus(true);
    setPendingStatus(null);
    try {
      await updateClientStatus(client.id, target);
    } catch (err) {
      console.error("Failed to update client status:", err);
      setDetailStatus(client.status || (client.isActive ? "active" : "deactivated"));
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{ kind: "ok" | "error"; msg: string } | null>(null);

  // One trigger runs BOTH platforms for this client — spend, campaigns and
  // conversions — so there is no need for separate per-platform buttons.
  // Safe to run alongside the scheduled sync: every figure is recomputed from
  // the ad platforms rather than adjusted in place, so a double run is a no-op.
  const handleManualSync = async () => {
    if (!client?.id || isSyncing) return;
    setIsSyncing(true);
    setSyncStatus({ kind: "ok", msg: `⚡ Fetching live data for ${client.name}...` });

    try {
      const res = await triggerPlatformSync("client", client.id);
      setIsSyncing(false);
      setSyncStatus({ kind: "ok", msg: res.msg || "Live client sync completed!" });
      setTimeout(() => setSyncStatus(null), 5000);
    } catch (err: any) {
      console.error("Manual sync trigger error:", err);
      setIsSyncing(false);
      setSyncStatus({ kind: "error", msg: err?.message || "Sync failed." });
    }
  };

  useEffect(() => {
    if (!client?.id) {
      setPaymentsLoading(false);
      return;
    }

    const loadPayments = async () => {
      try {
        const list = await getSupabasePayments(client.id);
        setPayments(list);
        setPaymentsLoading(false);
      } catch (err) {
        console.error("Error loading payments from Supabase:", err);
        setPaymentsLoading(false);
      }
    };

    loadPayments();

    const channelId = `payments-${client.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const channel = supabase
      .channel(channelId)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "payments",
          filter: `client_id=eq.${client.id}`,
        },
        () => {
          loadPayments();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [client?.id]);

  const googleSnap = getLatestSnapshot(client?.id || "", "google");
  const metaSnap = getLatestSnapshot(client?.id || "", "meta");

  // Monthly performance review calculations for this client
  const gSpend = Number(googleSnap?.monthlySpend || 0);
  const mSpend = Number(metaSnap?.monthlySpend || 0);
  const totalSpend = gSpend + mSpend;

  const gFunds = Number(
    client?.googleAvailableFunds !== undefined
      ? client.googleAvailableFunds
      : googleSnap?.availableFunds || 0
  );
  const mFunds = Number(
    client?.metaAvailableFunds !== undefined
      ? client.metaAvailableFunds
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

  const loggedByName = (() => {
    const u = getLocalAuthUser();
    return u?.displayName || u?.email || "Unknown";
  })();

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client?.id || !paymentAmount || isSubmittingPayment) return;

    const amountNum = parseFloat(paymentAmount);
    if (isNaN(amountNum) || amountNum <= 0) {
      alert("Please enter a valid amount.");
      return;
    }

    {
      const cap = activeTab === "google" ? client.googleBudgetThreshold : client.metaBudgetThreshold;
      const month = paymentDate.slice(0, 7) || currentMonthKey();
      const added = sumAddedInMonth(payments, activeTab, month);
      if (budgetLevel(added + amountNum, cap, client.budgetWarnPercent ?? 90) === "exceeded") {
        const ok = window.confirm(
          `This will exceed the ${activeTab === "google" ? "Google" : "Meta"} monthly threshold (${formatINR(added + amountNum)} / ${formatINR(cap || 0)}). Continue?`
        );
        if (!ok) return;
      }
    }

    setIsSubmittingPayment(true);
    try {
      const currentFunds =
        activeTab === "google"
          ? client.googleAvailableFunds !== undefined
            ? client.googleAvailableFunds
            : googleSnap?.availableFunds || 0
          : client.metaAvailableFunds !== undefined
          ? client.metaAvailableFunds
          : metaSnap?.availableFunds || 0;

      // Server writes the payment and updates the client's balance (anon key is read-only under RLS).
      const result = await addSupabasePayment({
        clientId: client.id,
        platform: activeTab,
        amount: amountNum,
        date: paymentDate,
        method: paymentMethod,
        notes: paymentNotes.trim(),
        fundsBase: currentFunds,
        createdBy: loggedByName,
      });

      setPayments((prev) => [
        {
          id: result.id,
          platform: activeTab,
          amount: amountNum,
          date: paymentDate,
          method: paymentMethod,
          notes: paymentNotes.trim(),
          createdBy: loggedByName,
        },
        ...prev,
      ]);

      const newFunds = Math.round(result.availableFunds ?? currentFunds + amountNum);
      if (activeTab === "google") client.googleAvailableFunds = newFunds;
      else client.metaAvailableFunds = newFunds;

      setPaymentAmount("");
      setPaymentDate(todayIST());
      setPaymentMethod("NetBanking");
      setPaymentNotes("");
      setShowAddPaymentModal(false);
    } catch (err) {
      console.error("Error adding payment:", err);
      alert("Failed to add payment transaction.");
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  const handleUpdatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPayment || !client?.id || isUpdatingPayment) return;

    const newAmount = parseFloat(editPaymentAmount);
    if (isNaN(newAmount) || newAmount <= 0) {
      alert("Please enter a valid payment amount.");
      return;
    }

    setIsUpdatingPayment(true);
    try {
      const currentFunds =
        editingPayment.platform === "google"
          ? client.googleAvailableFunds !== undefined
            ? client.googleAvailableFunds
            : googleSnap?.availableFunds || 0
          : client.metaAvailableFunds !== undefined
          ? client.metaAvailableFunds
          : metaSnap?.availableFunds || 0;

      const result = await updateSupabasePayment(editingPayment.id, {
        amount: newAmount,
        date: editPaymentDate,
        method: editPaymentMethod,
        notes: editPaymentNotes.trim(),
        fundsBase: currentFunds,
      });

      if (result.availableFunds !== undefined) {
        const rounded = Math.round(result.availableFunds);
        if (editingPayment.platform === "google") client.googleAvailableFunds = rounded;
        else client.metaAvailableFunds = rounded;
      }

      // Update local payments list immediately
      setPayments((prev) =>
        prev.map((p) =>
          p.id === editingPayment.id
            ? {
                ...p,
                amount: newAmount,
                date: editPaymentDate,
                method: editPaymentMethod,
                notes: editPaymentNotes.trim(),
              }
            : p
        )
      );

      setEditingPayment(null);
    } catch (err: any) {
      console.error("Error updating payment:", err);
      alert(err.message || "Failed to update payment transaction.");
    } finally {
      setIsUpdatingPayment(false);
    }
  };

  const handleDeletePayment = async (payment: Payment) => {
    if (!client?.id || deletingPaymentId) return;
    if (!window.confirm(`Are you sure you want to delete this payment of ${formatINR(payment.amount)} on ${payment.date}?`)) {
      return;
    }

    setDeletingPaymentId(payment.id);
    try {
      const currentFunds =
        payment.platform === "google"
          ? client.googleAvailableFunds !== undefined
            ? client.googleAvailableFunds
            : googleSnap?.availableFunds || 0
          : client.metaAvailableFunds !== undefined
          ? client.metaAvailableFunds
          : metaSnap?.availableFunds || 0;

      const result = await deleteSupabasePayment(payment.id, currentFunds);

      // Remove from local list immediately
      setPayments((prev) => prev.filter((p) => p.id !== payment.id));

      if (result.availableFunds !== undefined) {
        const rounded = Math.round(result.availableFunds);
        if (payment.platform === "google") client.googleAvailableFunds = rounded;
        else client.metaAvailableFunds = rounded;
      }
    } catch (err: any) {
      console.error("Error deleting payment:", err);
      alert(err.message || "Failed to delete payment transaction.");
    } finally {
      setDeletingPaymentId(null);
    }
  };

  const handleAdjustBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client?.id || !adjustAmount || isSubmittingAdjust) return;

    const amountNum = parseFloat(adjustAmount);
    if (isNaN(amountNum) || amountNum < 0) {
      alert("Please enter a valid amount.");
      return;
    }

    setIsSubmittingAdjust(true);
    try {
      if (activeTab === "google") {
        await updateSupabaseClient(client.id, {
          googleAvailableFunds: Math.round(amountNum),
        });
      } else {
        await updateSupabaseClient(client.id, {
          metaAvailableFunds: Math.round(amountNum),
        });
      }
      setShowAdjustBalanceModal(false);
    } catch (err) {
      console.error("Error adjusting balance:", err);
      alert("Failed to adjust balance.");
    } finally {
      setIsSubmittingAdjust(false);
    }
  };

  const handleSaveEmails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client?.id) return;
    setIsSavingEmails(true);
    try {
      const parsed = clientEmailsInput
        .split(/[,;\s]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s && s.includes("@"));

      await updateSupabaseClient(client.id, { clientEmails: parsed });
      // Update local reference
      client.clientEmails = parsed;
      setIsEditingEmails(false);
      setEmailSaveSuccess(`Saved! ${parsed.length} recipient email(s) configured for automated monthly reports.`);
      setTimeout(() => setEmailSaveSuccess(null), 4000);
    } catch (err: any) {
      console.error("Failed to update client emails:", err);
      alert("Failed to update notification emails: " + (err.message || err));
    } finally {
      setIsSavingEmails(false);
    }
  };

  const handleSendMonthlyReport = async () => {
    if (!client) return;
    const emails = client.clientEmails || [];
    if (emails.length === 0) {
      alert("Please add at least one client email address in 'Automated Monthly Performance Reports' before dispatching.");
      setIsEditingEmails(true);
      return;
    }

    if (
      !confirm(
        `Dispatch the Monthly Performance & Budget Report for ${client.name} now to:\n\n${emails.join(
          "\n"
        )}\n\nOnly ${client.name}'s performance metrics and ad accounts will be included.`
      )
    ) {
      return;
    }

    setIsSendingReport(true);
    setReportSendStatus(null);
    try {
      const monthName = new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" });
      const htmlBody = buildClientMonthlyReportHtml({
        clientName: client.name,
        clientSlug: client.slug,
        monthName,
        totalMonthlySpend: (googleSnap?.monthlySpend || 0) + (metaSnap?.monthlySpend || 0),
        googleMonthlySpend: googleSnap?.monthlySpend || 0,
        metaMonthlySpend: metaSnap?.monthlySpend || 0,
        totalAvailableFunds: displayGoogleFunds + displayMetaFunds,
        googleAvailableFunds: displayGoogleFunds,
        metaAvailableFunds: displayMetaFunds,
        totalDailyBudget: (googleSnap?.dailyBudget || 0) + (metaSnap?.dailyBudget || 0),
        estimatedDaysRemaining:
          displayGoogleDays !== null && displayMetaDays !== null
            ? Math.min(displayGoogleDays, displayMetaDays)
            : (displayGoogleDays ?? displayMetaDays),
        depletionDate: null,
        recommendedRefill: Math.max(
          0,
          ((googleSnap?.dailyBudget || 0) + (metaSnap?.dailyBudget || 0)) * 30 -
            (displayGoogleFunds + displayMetaFunds)
        ),
        campaigns: [
          ...(googleSnap?.campaigns || []).map((c) => ({ ...c, platform: "Google Ads" })),
          ...(metaSnap?.campaigns || []).map((c) => ({ ...c, platform: "Meta Ads" })),
        ],
        recentTopUps: payments.slice(0, 5).map((p) => ({
          date: p.date,
          amount: p.amount,
          platform: p.platform,
          method: p.method,
        })),
        accountManager: client.alertContacts?.accountManager || "Unassigned",
        generatedDate: new Date().toLocaleDateString("en-IN", { dateStyle: "long" }),
      });

      let attachments: any[] | undefined;
      try {
        const pdfBlob = buildMonthlyReportPdfBlob(client, googleSnap, metaSnap);
        const pdfBase64 = await blobToBase64(pdfBlob);
        const clientSlug = client.slug || client.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        const pdfName = `ExampleAgency_${clientSlug}_Monthly_Report_${new Date().toISOString().slice(0, 7)}.pdf`;
        attachments = [
          {
            name: pdfName,
            mime_type: "application/pdf",
            content: pdfBase64,
          },
        ];
      } catch (pdfErr) {
        console.warn("Could not generate client monthly PDF attachment:", pdfErr);
      }

      const res = await sendZeptoMailClient({
        to: emails,
        subject: `📈 Example Agency Monthly Performance & Ad Spend Report — ${client.name} (${monthName})`,
        htmlBody,
        attachments,
      });

      if (res.success) {
        setReportSendStatus({
          success: true,
          msg: `✅ Monthly report & vector PDF dispatched successfully to ${emails.length} client recipient(s)!`,
        });
      } else {
        setReportSendStatus({
          success: false,
          msg: `❌ Dispatch error: ${res.error || "ZeptoMail transmission failed"}`,
        });
      }
    } catch (err: any) {
      setReportSendStatus({
        success: false,
        msg: `❌ Failed to dispatch monthly report: ${err.message || err}`,
      });
    } finally {
      setIsSendingReport(false);
      setTimeout(() => setReportSendStatus(null), 6000);
    }
  };

  if (clientsLoading || historyLoading || paymentsLoading) {
    return <ClientDetailSkeleton />;
  }

  if (!client) {
    return (
      <div className="text-center py-20 card">
        <h3 className="text-lg font-semibold text-ink mb-2">Client Not Found</h3>
        <p className="text-sub mb-6 font-medium">The client you requested does not exist or has been removed.</p>
        <Link
          to="/"
          className="btn-primary"
        >
          <ArrowLeft className="w-4 h-4 mr-2" /> Back to Dashboard
        </Link>
      </div>
    );
  }

  // Format Recharts data
  const chartDataMap: { [date: string]: { date: string; googleSpend: number; metaSpend: number; googleFunds: number; metaFunds: number } } = {};

  history.forEach((snap) => {
    const d = snap.date;
    if (!chartDataMap[d]) {
      chartDataMap[d] = {
        date: d,
        googleSpend: 0,
        metaSpend: 0,
        googleFunds: 0,
        metaFunds: 0,
      };
    }
    if (snap.platform === "google") {
      chartDataMap[d].googleSpend = snap.dailyBudget;
      chartDataMap[d].googleFunds = snap.availableFunds;
    } else {
      chartDataMap[d].metaSpend = snap.dailyBudget;
      chartDataMap[d].metaFunds = snap.availableFunds;
    }
  });

  const chartData = Object.values(chartDataMap).sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  // Manual tracking vs snapshot tracking calculations
  // Postpaid accounts have no "available funds" wallet to divide by budget —
  // recomputing days-remaining from funds/budget for them produces a bogus
  // number (e.g. 0 or a sentinel-driven huge value), so fall back to the
  // platform's own reported daysRemaining instead.
  const displayGoogleFunds = client.googleAvailableFunds !== undefined ? client.googleAvailableFunds : (googleSnap?.availableFunds || 0);
  const displayGoogleDays = googleSnap?.accountType === "postpaid"
    ? (googleSnap?.daysRemaining ?? null)
    : (computeDaysRemaining(displayGoogleFunds, googleSnap?.dailyBudget, googleSnap?.effectiveDailyBurn) ?? (googleSnap?.daysRemaining || null));

  const displayMetaFunds = client.metaAvailableFunds !== undefined ? client.metaAvailableFunds : (metaSnap?.availableFunds || 0);
  const displayMetaDays = metaSnap?.accountType === "postpaid"
    ? (metaSnap?.daysRemaining ?? null)
    : (computeDaysRemaining(displayMetaFunds, metaSnap?.dailyBudget, metaSnap?.effectiveDailyBurn) ?? (metaSnap?.daysRemaining || null));

  const filteredPayments = payments.filter((p) => p.platform === activeTab);

  // Helper to render interactive visual graphs for active platform
  const renderVisualAnalytics = (
    platform: "google" | "meta",
    snap: any,
    displayFunds: number,
    displayDays: number | null
  ) => {
    const isGoogle = platform === "google";
    const campaigns: any[] = snap?.campaigns || [];
    const dailyBudget = snap?.dailyBudget || 0;
    const todaySpend =
      snap?.todaySpend !== undefined
        ? snap.todaySpend
        : campaigns.reduce((acc: number, c: any) => acc + (c.spent || 0), 0);
    const pacingPct = dailyBudget > 0 ? Math.min(150, Math.round((todaySpend / dailyBudget) * 100)) : 0;
    const depletionDate =
      displayDays !== null && displayDays > 0 && dailyBudget > 0
        ? new Date(Date.now() + displayDays * 86400000).toLocaleDateString("en-IN", {
            month: "short",
            day: "numeric",
            year: "numeric",
          })
        : null;
    const recommendedRefill = Math.max(0, dailyBudget * 30 - displayFunds);

    // Compute dynamic runway gauge position across 3 health zones:
    // 0 - 5d (Critical: 0% to 33.33%)
    // 5 - 10d (Warning: 33.33% to 66.67%)
    // 10d+ (Safe: 66.67% to 100%, scaling up to 20 days)
    const runwayPct =
      displayDays === null
        ? 100
        : displayDays <= 0
        ? 0
        : displayDays <= 5
        ? (displayDays / 5) * 33.33
        : displayDays <= 10
        ? 33.33 + ((displayDays - 5) / 5) * 33.34
        : Math.min(100, 66.67 + ((displayDays - 10) / 10) * 33.33);

    const runwayColor =
      displayDays === null || displayDays >= 10
        ? "bg-[#15803d]"
        : displayDays >= 5
        ? "bg-[#f59e0b]"
        : "bg-danger";

    const runwayTextColor =
      displayDays === null || displayDays >= 10
        ? "text-emerald-700"
        : displayDays >= 5
        ? "text-[#b45309]"
        : "text-danger";

    // Top campaigns by spend for visual bar chart
    const topCampaigns = [...campaigns]
      .sort((a, b) => (b.spent || 0) - (a.spent || 0))
      .slice(0, 6)
      .map((c) => ({
        name: c.name.length > 15 ? c.name.slice(0, 13) + "…" : c.name,
        fullName: c.name,
        spent: c.spent || 0,
        conversions: c.conversions || 0,
        clicks: c.clicks || 0,
      }));

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Visual Graph 1: Campaign Spend & Performance Bar Chart */}
        <div className="lg:col-span-7 card p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-4 text-ink flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4 text-brand-dark" />
                Campaign Spend &amp; Performance Graph
              </h3>
              <p className="text-xs text-sub">
                Visual comparison of active campaign budgets and results
              </p>
            </div>
            <span className="text-[11px] font-semibold text-sub bg-off border border-line px-2 py-0.5 rounded">
              Active Campaigns
            </span>
          </div>

          {topCampaigns.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topCampaigns} margin={{ top: 8, right: 16, bottom: 20, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" vertical={false} />
                  <XAxis
                    dataKey="name"
                    stroke="#666666"
                    fontSize={11}
                    fontWeight={600}
                    tickLine={false}
                    interval={0}
                    angle={-15}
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
                  <Legend
                    wrapperStyle={{ fontSize: 11, fontWeight: 600, paddingTop: 8 }}
                    formatter={(value) => (
                      <span style={{ color: "#111827" }}>
                        {value === "spent" ? "Spend (INR)" : "Conversions"}
                      </span>
                    )}
                  />
                  <Bar
                    dataKey="spent"
                    name="spent"
                    fill={isGoogle ? "#ffc61a" : "#0866FF"}
                    stroke="#111827"
                    strokeWidth={1.5}
                    radius={[3, 3, 0, 0]}
                  />
                  <Bar
                    dataKey="conversions"
                    name="conversions"
                    fill="#15803d"
                    stroke="#111827"
                    strokeWidth={1.5}
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex flex-col items-center justify-center bg-off rounded-lg border border-dashed border-line text-sub text-xs">
              <BarChart3 className="w-8 h-8 text-muted mb-2" />
              <span>No active campaign cost data available to graph.</span>
            </div>
          )}
        </div>

        {/* Visual Graph 2: Runway & Budget Burn Health Gauge */}
        <div className="lg:col-span-5 card p-5 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-sm font-bold uppercase tracking-4 text-ink flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-brand-dark" />
                Runway &amp; Pacing Health
              </h3>
              <span
                className={`badge border-1.5 ${
                  displayDays === null
                    ? "bg-off text-sub border-line"
                    : displayDays < 5
                    ? "bg-danger text-white border-ink"
                    : displayDays < 10
                    ? "bg-[#f59e0b] text-ink border-ink"
                    : "bg-[#15803d] text-white border-ink"
                }`}
              >
                {displayDays === null
                  ? "Zero Burn"
                  : displayDays < 5
                  ? "Critical"
                  : displayDays < 10
                  ? "Warning"
                  : "Healthy"}
              </span>
            </div>
            <p className="text-xs text-sub">Capital countdown and pacing gauge</p>
          </div>

          {/* Visual Runway Progress Meter */}
          <div className="bg-off p-3.5 rounded-md border-1.5 border-line">
            <div className="relative text-[10px] font-bold uppercase tracking-6 text-sub mb-2 h-4 select-none">
              <span className="absolute left-0 text-danger">0d (Depletion)</span>
              <span className="absolute left-[33.33%] -translate-x-1/2 text-danger">5d (Crit)</span>
              <span className="absolute left-[66.67%] -translate-x-1/2 text-[#b45309]">10d (Warn)</span>
              <span className="absolute right-0 text-emerald-700">10d+ (Safe)</span>
            </div>

            {/* Dynamic gauge bar with 3 health zones, animated fill, and needle indicator */}
            <div className="relative my-3">
              <div className="h-3.5 bg-line rounded-full border-1.5 border-ink overflow-hidden flex relative shadow-inner">
                {/* Critical Zone (0-5d) */}
                <div className="h-full bg-red-100 dark:bg-red-950/40 border-r border-ink/30 w-1/3" title="Critical Zone (0-5d)" />
                {/* Warning Zone (5-10d) */}
                <div className="h-full bg-amber-100 dark:bg-amber-950/40 border-r border-ink/30 w-1/3" title="Warning Zone (5-10d)" />
                {/* Safe Zone (10d+) */}
                <div className="h-full bg-emerald-100 dark:bg-emerald-950/40 w-1/3" title="Safe Zone (10d+)" />

                {/* Dynamic Active Fill Bar */}
                <div
                  style={{ width: `${runwayPct}%` }}
                  className={`absolute left-0 top-0 h-full ${runwayColor} opacity-75 transition-all duration-500 rounded-l-full`}
                />
              </div>

              {/* Dynamic Needle Marker with live badge */}
              <div
                style={{ left: `${Math.max(2, Math.min(98, runwayPct))}%` }}
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 transition-all duration-500 z-10 group"
              >
                <div className="relative flex flex-col items-center">
                  <div className="w-5 h-5 rounded-full bg-ink border-2 border-white shadow-md flex items-center justify-center">
                    <div className={`w-2 h-2 rounded-full ${runwayColor}`} />
                  </div>
                  {/* Floating badge showing exact value */}
                  <span className="absolute -top-6 whitespace-nowrap bg-ink text-white text-[9px] font-bold px-1.5 py-0.5 rounded shadow pointer-events-none">
                    {displayDays !== null ? `${displayDays}d` : "Safe"}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs mt-2.5 pt-1.5 border-t border-line/60">
              <div>
                <span className="text-sub font-semibold text-[11px]">Runway: </span>
                <strong className={runwayTextColor}>
                  {displayDays !== null ? `${displayDays} Days` : "Unlimited / N/A"}
                </strong>
              </div>
              {depletionDate ? (
                <span className="text-[11px] text-sub">
                  Depletes: <strong className="text-ink">{depletionDate}</strong>
                </span>
              ) : (
                <span className="text-[11px] text-emerald-700 font-semibold">Zero Burn / Safe</span>
              )}
            </div>
          </div>

          {/* Today's Spend vs Daily Budget Pacing Meter */}
          <div className="bg-off p-3.5 rounded-md border-1.5 border-line">
            <div className="flex justify-between items-center text-xs mb-1.5">
              <span className="font-semibold text-ink text-[11px] uppercase tracking-4">
                Today's Budget Pacing
              </span>
              <span className="text-xs font-bold text-ink">
                {formatINR(todaySpend)} / {formatINR(dailyBudget)}
              </span>
            </div>
            <div className="h-2.5 bg-line rounded-full overflow-hidden border border-ink/20">
              <div
                style={{ width: `${Math.min(100, pacingPct)}%` }}
                className={`h-full rounded-full transition-all ${
                  pacingPct > 100 ? "bg-danger" : pacingPct > 80 ? "bg-[#f59e0b]" : "bg-brand"
                }`}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-sub mt-1.5">
              <span>{pacingPct}% daily budget consumed</span>
              <span>Refill Est: <strong className="text-ink">{formatINR(recommendedRefill)}</strong></span>
            </div>
          </div>

          {/* Quick Insights Chip */}
          <div className="text-[11px] text-sub flex items-center justify-between pt-1">
            <span>Billing: <strong className="text-ink capitalize">{snap?.accountType || "prepaid"}</strong></span>
            <span>Month: <strong className="text-ink">{formatINR(snap?.monthlySpend || 0)}</strong></span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div>
      {/* Back button */}
      <Link
        to="/"
        className="inline-flex items-center text-[13px] font-medium tracking-8 uppercase text-sub hover:text-ink mb-6 transition-colors"
      >
        <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Dashboard
      </Link>

      <FundsProblems
        problems={[...fundsProblems(client, "google", googleSnap), ...fundsProblems(client, "meta", metaSnap)]}
        className="mb-4"
      />

      {/* Header Panel */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between mb-6 sm:mb-8 gap-4">
        <div>
          <h1 className="text-2xl sm:text-[32px] leading-tight font-extrabold sm:font-semibold tracking-2 text-ink">{client.name}</h1>
          <p className="text-xs sm:text-sm font-normal tracking-2 text-sub mt-1">
            Detailed breakdown of ad spend channels and available capital projection.
          </p>
        </div>
        <div className="mt-2 lg:mt-0 flex flex-wrap items-center gap-2 sm:gap-3">
          {syncStatus && (
            <span
              className={`text-xs sm:text-[13px] font-medium tracking-3 w-full sm:w-auto ${
                syncStatus.kind === "ok" ? "text-sub" : "text-danger"
              }`}
            >
              {syncStatus.msg}
            </span>
          )}
          <button onClick={handleManualSync} disabled={isSyncing} className="btn-secondary text-xs py-2 px-3">
            <RefreshCw className={`w-4 h-4 mr-2 ${isSyncing ? "animate-spin" : ""}`} />
            {isSyncing ? "Syncing..." : "Sync Now"}
          </button>
          <Link
            to={`/add-client?id=${client.id}&from=client`}
            state={{ returnTo: `/clients/${client.slug || client.id}` }}
            className="btn-secondary text-xs py-2 px-3 flex items-center gap-1.5"
            title="Edit client credentials, email recipients, and alert contacts"
          >
            <Edit className="w-4 h-4 mr-1 text-ink" />
            <span>Edit Client Info</span>
          </Link>
          {/* Status Badge with 3-Dots Dropdown Menu */}
          <div className="relative shrink-0" ref={menuRef}>
            <div className="inline-flex items-center rounded-md border-1.5 border-ink bg-white p-0.5 shadow-xs">
              {/* Current Status Indicator Pill */}
              <span
                className={`px-3 py-1.5 text-xs font-bold tracking-3 uppercase rounded flex items-center gap-1.5 ${
                  detailStatus === "active"
                    ? "bg-[#15803d] text-white"
                    : detailStatus === "paused"
                    ? "bg-[#f59e0b] text-ink font-extrabold"
                    : "bg-ink text-white"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    detailStatus === "active"
                      ? "bg-white animate-pulse"
                      : detailStatus === "paused"
                      ? "bg-ink"
                      : "bg-white"
                  }`}
                />
                {detailStatus === "active" ? "Active" : detailStatus === "paused" ? "Pause" : "Deactive"}
              </span>

              {/* 3 Dots Menu Button beside status */}
              <button
                type="button"
                onClick={() => setIsMenuOpen((prev) => !prev)}
                disabled={isUpdatingStatus}
                className="p-1.5 hover:bg-off rounded text-ink transition-colors ml-0.5"
                title="Options: Change client status"
                aria-label="Status options"
              >
                <MoreVertical className="w-4 h-4" />
              </button>
            </div>

            {/* Dropdown Menu for choosing Active / Pause / Deactive */}
            {isMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-48 bg-white border-2 border-ink rounded-lg shadow-[3px_3px_0px_#111827] py-1.5 z-30 animate-in fade-in zoom-in-95 duration-100">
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
                    detailStatus === "active"
                      ? "bg-[#f0fdf4] text-[#15803d]"
                      : "hover:bg-off text-ink"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#15803d]" />
                    <span>Active</span>
                  </span>
                  {detailStatus === "active" && (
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
                    detailStatus === "paused"
                      ? "bg-[#fffbeb] text-[#92400e]"
                      : "hover:bg-off text-ink"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#f59e0b]" />
                    <span>Pause</span>
                  </span>
                  {detailStatus === "paused" && (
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
                    detailStatus === "deactivated"
                      ? "bg-off text-ink font-bold"
                      : "hover:bg-off text-ink"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-sub" />
                    <span>Deactive</span>
                  </span>
                  {detailStatus === "deactivated" && (
                    <Check className="w-3.5 h-3.5 text-ink" />
                  )}
                </button>

                <div className="border-t border-line my-1" />
                <Link
                  to={`/add-client?id=${client.id}&from=client`}
                  state={{ returnTo: `/clients/${client.slug || client.id}` }}
                  className="w-full text-left px-3 py-2 text-xs font-semibold flex items-center gap-2 hover:bg-off text-ink"
                >
                  <Edit className="w-3.5 h-3.5 text-sub" />
                  <span>Edit Client Settings</span>
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Status Warning Banner if Paused or Deactivated */}
      {detailStatus === "paused" && (
        <div className="mb-6 p-4 bg-[#fffbeb] border-1.5 border-[#f59e0b] rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm font-semibold text-[#92400e]">
          <span className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b] animate-ping shrink-0"></span>
            Client is currently Paused — Daily digest reports, runway alerts, and email notifications are suspended.
          </span>
          <button
            disabled={isUpdatingStatus}
            onClick={() => requestStatusChange("active")}
            className="btn-primary text-xs py-1.5 px-3 shrink-0"
          >
            Resume Active
          </button>
        </div>
      )}

      {detailStatus === "deactivated" && (
        <div className="mb-6 p-4 bg-off border-1.5 border-sub/40 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm font-semibold text-sub">
          <span>
            Client is currently Deactivated — Automated report generation and alert checks are disabled.
          </span>
          <button
            disabled={isUpdatingStatus}
            onClick={() => requestStatusChange("active")}
            className="btn-primary text-xs py-1.5 px-3 shrink-0"
          >
            Re-activate
          </button>
        </div>
      )}

      {/* Section: Automated Monthly Performance Reports */}
      <div className="card p-5 sm:p-6 mb-6 bg-white border-2 border-ink shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between pb-4 border-b-1.5 border-line gap-4">
          <div className="flex items-start space-x-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-off border border-line flex items-center justify-center shrink-0 mt-0.5">
              <Mail className="w-4 h-4 text-ink" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-extrabold uppercase tracking-wider text-ink">
                  Automated Monthly Performance Reports
                </h2>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-sub bg-off border border-line px-2 py-0.5 rounded-full">
                  <Calendar className="w-3 h-3 text-sub shrink-0" />
                  Scheduled: 30th monthly
                </span>
              </div>
              <p className="text-xs text-sub mt-1 leading-relaxed max-w-2xl">
                On the 30th of each month (strictly 28th in February), an executive performance &amp; budget report containing <strong>ONLY {client.name}'s data</strong> is automatically dispatched to the client recipient emails below.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 flex-wrap sm:flex-nowrap pt-1 lg:pt-0">
            <button
              type="button"
              onClick={() => setShowMonthlyPreview(true)}
              className="btn-secondary text-xs py-2 px-3.5 flex items-center gap-1.5 shadow-xs cursor-pointer"
              title="Preview executive monthly report"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview Report</span>
            </button>
            <button
              type="button"
              onClick={handleSendMonthlyReport}
              disabled={isSendingReport}
              className="btn-primary text-xs py-2 px-3.5 flex items-center gap-1.5 shadow-xs cursor-pointer"
              title="Test & dispatch this client's monthly report right now"
            >
              <Send className={`w-3.5 h-3.5 ${isSendingReport ? "animate-pulse" : ""}`} />
              <span>{isSendingReport ? "Dispatching..." : "Send Monthly Report Now"}</span>
            </button>
          </div>
        </div>

        {/* Status Feedback Messages */}
        {emailSaveSuccess && (
          <div className="mt-3.5 p-3 rounded-lg bg-[#f0fdf4] border border-[#16a34a] text-xs font-semibold text-[#166534] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{emailSaveSuccess}</span>
          </div>
        )}

        {reportSendStatus && (
          <div
            className={`mt-3.5 p-3 rounded-lg border text-xs font-semibold flex items-center gap-2 ${
              reportSendStatus.success
                ? "bg-[#f0fdf4] border-[#16a34a] text-[#166534]"
                : "bg-[#fef2f2] border-danger text-danger"
            }`}
          >
            {reportSendStatus.success ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{reportSendStatus.msg}</span>
          </div>
        )}

        {/* Recipients Display & Quick-Edit Form */}
        <div className="mt-4">
          {!isEditingEmails ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-off p-4 rounded-lg border border-line">
              <div className="space-y-1.5 min-w-0">
                <span className="text-[11px] font-bold uppercase tracking-6 text-sub block">
                  Configured Client Recipient Emails:
                </span>
                {client.clientEmails && client.clientEmails.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {client.clientEmails.map((email, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white border border-ink text-ink shadow-xs"
                      >
                        <Mail className="w-3.5 h-3.5 text-sub" />
                        {email}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs text-sub italic block">
                    ⚠️ No client email addresses configured. Click 'Add Emails' so this client receives their monthly performance report.
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsEditingEmails(true)}
                  className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit className="w-3.5 h-3.5 mr-1" />
                  <span>{client.clientEmails?.length ? "Edit Emails" : "Add Emails"}</span>
                </button>
                <Link
                  to={`/add-client?id=${client.id}&from=client`}
                  state={{ returnTo: `/clients/${client.slug || client.id}` }}
                  className="p-1.5 hover:bg-white rounded border border-line text-sub hover:text-ink transition-colors text-xs font-semibold"
                  title="Open full client settings form"
                >
                  Full Settings
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSaveEmails} className="p-4 bg-off rounded-lg border-2 border-ink space-y-3">
              <div>
                <label className="text-xs font-bold text-ink block mb-1">
                  Client Notification Emails (Comma-separated)
                </label>
                <input
                  type="text"
                  placeholder="user2@example.com, user3@example.com, user4@example.com"
                  value={clientEmailsInput}
                  onChange={(e) => setClientEmailsInput(e.target.value)}
                  className="input-field text-xs bg-white font-medium w-full"
                  autoFocus
                />
                <p className="text-[11px] text-sub mt-1">
                  Automated monthly performance reports containing <strong>ONLY {client.name}'s performance metrics</strong> will be sent to these email addresses.
                </p>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={isSavingEmails}
                  className="btn-primary text-xs py-1.5 px-4 flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingEmails ? "Saving..." : "Save Emails"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingEmails(false);
                    setClientEmailsInput((client.clientEmails || []).join(", "));
                  }}
                  className="btn-secondary text-xs py-1.5 px-3 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      <BudgetThresholdSection client={client} payments={payments} googleSnapshot={googleSnap} metaSnapshot={metaSnap} onSaved={() => setBudgetTick((t) => t + 1)} />

      {/* Switcher Tabs */}
      <div className="flex border-1.5 border-ink mb-6 bg-off p-1.5 rounded-lg">
        <button
          onClick={() => setActiveTab("google")}
          className={`flex-1 lg:flex-none text-center py-2 sm:py-2.5 px-2 sm:px-6 text-xs sm:text-[13px] tracking-wider sm:tracking-8 uppercase rounded-md transition-colors truncate ${
            activeTab === "google" ? "bg-brand text-ink font-semibold" : "text-sub font-medium hover:bg-brand-soft hover:text-ink"
          }`}
        >
          Google Ads Account
        </button>
        <button
          onClick={() => setActiveTab("meta")}
          className={`flex-1 lg:flex-none text-center py-2 sm:py-2.5 px-2 sm:px-6 text-xs sm:text-[13px] tracking-wider sm:tracking-8 uppercase rounded-md transition-colors truncate ${
            activeTab === "meta" ? "bg-meta text-white font-semibold" : "text-sub font-medium hover:bg-brand-soft hover:text-ink"
          }`}
        >
          Meta Ads Account
        </button>
      </div>

      {/* Cross-Platform Channel Comparison Graph (Shown when both ad channels are connected) */}
      {client.googleAdsCustomerId && client.metaAdAccountIds && client.metaAdAccountIds.length > 0 && googleSnap && metaSnap && (
        <div className="card p-5 mb-8">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-4 gap-1">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-4 text-ink flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-brand-dark" />
                Cross-Platform Channel Comparison
              </h3>
              <p className="text-xs text-sub">
                Side-by-side comparison of capital and daily budget allocation across Google Ads vs Meta Ads
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-semibold">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#ffc61a] border border-ink" />
                Google Ads
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#0866FF] border border-ink" />
                Meta Ads
              </span>
            </div>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={[
                  {
                    metric: "Available Funds",
                    Google: displayGoogleFunds,
                    Meta: displayMetaFunds,
                  },
                  {
                    metric: "Daily Allocation",
                    Google: googleSnap.dailyBudget,
                    Meta: metaSnap.dailyBudget,
                  },
                  {
                    metric: "Month Spend",
                    Google: googleSnap.monthlySpend,
                    Meta: metaSnap.monthlySpend,
                  },
                ]}
                margin={{ top: 8, right: 16, bottom: 0, left: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e5e5" vertical={false} />
                <XAxis dataKey="metric" stroke="#666666" fontSize={12} fontWeight={600} tickLine={false} />
                <YAxis
                  stroke="#999999"
                  fontSize={11}
                  fontWeight={500}
                  tickLine={false}
                  axisLine={{ stroke: "#e5e5e5" }}
                  tickFormatter={(v) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`}
                  width={60}
                />
                <Tooltip
                  formatter={(value: any, name: string) => [
                    formatINR(Number(value)),
                    name === "Google" ? "Google Ads" : "Meta Ads",
                  ]}
                  contentStyle={TOOLTIP_PROPS.contentStyle}
                  labelStyle={TOOLTIP_PROPS.labelStyle}
                  cursor={{ fill: "rgba(0,0,0,0.04)" }}
                />
                <Bar dataKey="Google" fill="#ffc61a" stroke="#111827" strokeWidth={1.5} radius={[3, 3, 0, 0]} />
                <Bar dataKey="Meta" fill="#0866FF" stroke="#111827" strokeWidth={1.5} radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Tab Contents */}
      <div className="mb-8">
        {activeTab === "google" && (
          <div className="space-y-8">
            {googleSnap ? (
              <>
                {/* Google Main KPI Stats Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 sm:gap-4 lg:gap-6">
                  <div className="card p-5 relative group">
                    <p className="text-xs font-semibold text-sub uppercase tracking-8">Available Funds</p>
                    <div className="flex items-baseline space-x-2 mt-2">
                      <p className="text-2xl font-semibold text-ink">
                        {googleSnap.accountType === "postpaid" && (displayGoogleDays === null || displayGoogleDays === undefined) ? "Postpaid" : formatINR(displayGoogleFunds)}
                      </p>
                      <button
                        onClick={() => {
                          setAdjustAmount(displayGoogleFunds.toString());
                          setShowAdjustBalanceModal(true);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 hover:bg-off rounded text-sub hover:text-sub transition-opacity transition-colors"
                        title="Adjust available funds"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <span className="text-[10px] font-semibold text-sub mt-1 block">Account type: {googleSnap.accountType}</span>
                  </div>

                  <div className="card p-5">
                    <p className="text-xs font-semibold text-sub uppercase tracking-8">Daily Allocation Rate</p>
                    <p className="text-2xl font-semibold text-ink mt-2">{formatINR(googleSnap.dailyBudget)}/d</p>
                    <span className="text-[10px] font-semibold text-sub mt-1 block">Configured daily limits</span>
                  </div>

                  <div className="card p-5">
                    <p className="text-xs font-semibold text-sub uppercase tracking-8">Today's Spend</p>
                    <p className="text-2xl font-semibold text-ink mt-2">
                      {formatINR(googleSnap.campaigns?.reduce((acc: number, c: any) => acc + (c.spent || 0), 0) || 0)}
                    </p>
                    <span className="text-[10px] font-semibold text-sub mt-1 block">Updated via API sync</span>
                  </div>

                  <div className="card p-5">
                    <p className="text-xs font-semibold text-sub uppercase tracking-8">Month Spend (To Date)</p>
                    <p className="text-2xl font-semibold text-ink mt-2">{formatINR(googleSnap.monthlySpend)}</p>
                    <span className="text-[10px] font-semibold text-sub mt-1 block">Spent since 1st of month</span>
                  </div>

                  <div className="card p-5">
                    <p className="text-xs font-semibold text-sub uppercase tracking-8">Run Rate Lifetime</p>
                    <div className={`text-2xl font-semibold mt-2 ${
                      getDaysRemainingStatus(displayGoogleDays).color
                    }`}>
                      {displayGoogleDays !== null ? `${displayGoogleDays} days` : "N/A"}
                    </div>
                    <span className="text-[10px] font-semibold text-sub mt-1 block">Time to budget depletion</span>
                  </div>
                </div>

                {/* Visual Analytics & Performance Graphs for Google Ads */}
                {renderVisualAnalytics("google", googleSnap, displayGoogleFunds, displayGoogleDays)}

                {/* Google Billing Details */}
                {googleSnap.billing && (
                  <div className="card p-5">
                    <h3 className="text-sm font-semibold text-ink mb-4 flex items-center">
                      <ReceiptText className="w-4 h-4 mr-2 text-sub" /> Billing Order Configuration
                    </h3>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs font-medium text-ink">
                      <div className="bg-off p-3 rounded-lg border border-line">
                        <p className="text-[10px] font-semibold text-sub uppercase tracking-8">Billing ID</p>
                        <p className="font-semibold text-ink mt-1">{googleSnap.billing.billingAccountId}</p>
                      </div>
                      <div className="bg-off p-3 rounded-lg border border-line">
                        <p className="text-[10px] font-semibold text-sub uppercase tracking-8">PO Number</p>
                        <p className="font-semibold text-ink mt-1">{googleSnap.billing.poNumber}</p>
                      </div>
                      <div className="bg-off p-3 rounded-lg border border-line">
                        <p className="text-[10px] font-semibold text-sub uppercase tracking-8">Contract Start</p>
                        <p className="font-semibold text-ink mt-1">
                          {typeof googleSnap.billing.start === 'object' ? `${(googleSnap.billing.start as any).year}-${(googleSnap.billing.start as any).month}-${(googleSnap.billing.start as any).day}` : googleSnap.billing.start}
                        </p>
                      </div>
                      <div className="bg-off p-3 rounded-lg border border-line">
                        <p className="text-[10px] font-semibold text-sub uppercase tracking-8">Contract End</p>
                        <p className="font-semibold text-ink mt-1">
                          {typeof googleSnap.billing.end === 'object' ? `${(googleSnap.billing.end as any).year}-${(googleSnap.billing.end as any).month}-${(googleSnap.billing.end as any).day}` : googleSnap.billing.end}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Google Campaign-Level Performance Breakdown */}
                {googleSnap.campaigns && googleSnap.campaigns.length > 0 ? (
                  <div className="card overflow-hidden">
                    <div className="p-6 border-b border-line bg-off flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-ink flex items-center">
                        <FolderKanban className="w-4 h-4 mr-2 text-ink" /> Active Campaigns Performance Breakdown
                      </h3>
                      <span className="text-[11px] font-semibold text-sub bg-off border px-2 py-0.5 rounded">Today</span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-brand text-ink text-[13px] font-semibold uppercase tracking-10">
                            <th className="py-3 px-6">Campaign Name</th>
                            <th className="py-3 px-4 text-right">Spend</th>
                            <th className="py-3 px-4 text-right">Clicks</th>
                            <th className="py-3 px-4 text-right">Impressions</th>
                            <th className="py-3 px-4 text-right">CTR</th>
                            <th className="py-3 px-4 text-right">Avg CPC</th>
                            <th className="py-3 px-4 text-right">Conversions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line font-medium text-ink">
                          {(() => {
                            const maxSpend = Math.max(...googleSnap.campaigns.map((c) => c.spent || 0), 1);
                            return googleSnap.campaigns.map((c, idx) => (
                              <tr key={idx} className="hover:bg-off transition-colors">
                                <td className="py-3.5 px-6 font-semibold text-ink">{c.name}</td>
                                <td className="py-3.5 px-4 text-right">
                                  <div className="flex items-center justify-end gap-2">
                                    <div className="w-16 bg-line h-1.5 rounded-full overflow-hidden hidden sm:block">
                                      <div
                                        style={{ width: `${Math.round(((c.spent || 0) / maxSpend) * 100)}%` }}
                                        className="bg-brand h-full rounded-full"
                                      />
                                    </div>
                                    <span className="font-semibold text-ink">{formatINR(c.spent)}</span>
                                  </div>
                                </td>
                                <td className="py-3.5 px-4 text-right text-sub">{c.clicks.toLocaleString()}</td>
                                <td className="py-3.5 px-4 text-right text-sub">{c.impressions.toLocaleString()}</td>
                                <td className="py-3.5 px-4 text-right text-sub">
                                  <span className="inline-flex items-center">
                                    {c.ctr}% <Percent className="w-3 h-3 ml-0.5 text-sub" />
                                  </span>
                                </td>
                                <td className="py-3.5 px-4 text-right text-sub">{formatINR(c.cpc)}</td>
                                <td className="py-3.5 px-4 text-right">
                                  <span className="badge bg-emerald-50 text-emerald-800 border border-emerald-300 font-bold">
                                    {c.conversions}
                                  </span>
                                </td>
                              </tr>
                            ));
                          })()}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="bg-off rounded-lg border border-dashed border-ink p-8 text-center text-sub font-medium">
                    No active campaign cost metadata logged for the current billing cycle.
                  </div>
                )}

                {/* Google Billing & Payments History */}
                <div className="card overflow-hidden">
                  <div className="p-6 border-b border-line bg-off flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-ink flex items-center">
                      <ReceiptText className="w-4 h-4 mr-2 text-ink" />
                      Payments & Top-Up History
                    </h3>
                    <button
                      onClick={() => setShowAddPaymentModal(true)}
                      className="btn-primary text-xs px-3 py-1.5"
                    >
                      <Plus className="w-3.5 h-3.5 mr-1" /> Log Payment
                    </button>
                  </div>
                  {filteredPayments.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-brand text-ink text-[13px] font-semibold uppercase tracking-10">
                            <th className="py-3 px-6">Payment Date</th>
                            <th className="py-3 px-4 text-right">Amount</th>
                            <th className="py-3 px-4">Payment Method</th>
                            <th className="py-3 px-4">Notes</th>
                            <th className="py-3 px-4">Logged By</th>
                            <th className="py-3 px-6 text-center">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line font-medium text-ink">
                          {filteredPayments.map((payment) => (
                            <tr key={payment.id} className="hover:bg-off transition-colors">
                              <td className="py-3.5 px-6 font-semibold text-ink">{payment.date}</td>
                              <td className="py-3.5 px-4 text-right font-semibold text-emerald-600">{formatINR(payment.amount)}</td>
                              <td className="py-3.5 px-4 text-sub">{payment.method}</td>
                              <td className="py-3.5 px-4 text-sub max-w-xs truncate" title={payment.notes}>{payment.notes || "—"}</td>
                              <td className="py-3.5 px-4 text-sub whitespace-nowrap">{payment.createdBy || "—"}</td>
                              <td className="py-3.5 px-6 text-center">
                                <div className="flex items-center justify-center gap-1.5">
                                  <button
                                    onClick={() => openEditPayment(payment)}
                                    className="p-1.5 rounded border border-ink/20 hover:border-ink hover:bg-brand text-ink transition-colors cursor-pointer"
                                    title="Edit payment log"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={() => handleDeletePayment(payment)}
                                    disabled={deletingPaymentId === payment.id}
                                    className="text-danger hover:text-white hover:bg-danger p-1.5 rounded border border-danger/30 hover:border-danger transition-colors cursor-pointer disabled:opacity-50"
                                    title="Delete payment log"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-8 text-center text-sub font-medium bg-off">
                      <p className="text-xs">No manual payment transactions logged for this platform.</p>
                      <button
                        onClick={() => setShowAddPaymentModal(true)}
                        className="text-xs font-semibold tracking-6 uppercase text-ink hover:text-sub mt-2 block mx-auto"
                      >
                        Log your first payment now &rarr;
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px] text-sub font-medium pt-2">
                  <span>Google Ads ID: {client.googleAdsCustomerId}</span>
                  <span>Last synced: {formatDateTime(googleSnap.updatedAt)}</span>
                </div>
              </>
            ) : (
              <div className="bg-white rounded-lg border-1.5 border-ink p-12 text-center">
                <p className="text-sub font-semibold mb-2">No Google Ads Sync logs</p>
                <p className="text-xs text-sub max-w-sm mx-auto font-medium">Please trigger your Google Ads MCC script to fetch budget and active performance metadata.</p>
              </div>
            )}
          </div>
        )}

        {activeTab === "meta" && (
          <div className="space-y-8">
            {metaSnap ? (
              <>
                {/* Meta Main KPI Stats Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 sm:gap-4 lg:gap-6">
                  <div className="card p-5 relative group">
                    <p className="text-xs font-semibold text-sub uppercase tracking-8">Available Funds</p>
                    <div className="flex items-baseline space-x-2 mt-2">
                      <p className="text-2xl font-semibold text-ink">
                        {metaSnap.accountType === "postpaid" && (displayMetaDays === null || displayMetaDays === undefined) ? "Postpaid" : formatINR(displayMetaFunds)}
                      </p>
                      <button
                        onClick={() => {
                          setAdjustAmount(displayMetaFunds.toString());
                          setShowAdjustBalanceModal(true);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 hover:bg-off rounded text-sub hover:text-sub transition-opacity transition-colors"
                        title="Adjust available funds"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <span className="text-[10px] font-semibold text-sub mt-1 block">Account type: {metaSnap.accountType}</span>
                  </div>

                  <div className="card p-5">
                    <p className="text-xs font-semibold text-sub uppercase tracking-8">Daily Allocation Rate</p>
                    <p className="text-2xl font-semibold text-ink mt-2">{formatINR(metaSnap.dailyBudget)}/d</p>
                    <span className="text-[10px] font-semibold text-sub mt-1 block">Configured daily limits</span>
                  </div>

                  <div className="card p-5">
                    <p className="text-xs font-semibold text-sub uppercase tracking-8">Today's Spend</p>
                    <p className="text-2xl font-semibold text-ink mt-2">
                      {formatINR(metaSnap.todaySpend !== undefined ? metaSnap.todaySpend : (metaSnap.campaigns?.reduce((acc: number, c: any) => acc + (c.spent || 0), 0) || 0))}
                    </p>
                    <span className="text-[10px] font-semibold text-sub mt-1 block">Updated via API sync</span>
                  </div>

                  <div className="card p-5">
                    <p className="text-xs font-semibold text-sub uppercase tracking-8">Month Spend (To Date)</p>
                    <p className="text-2xl font-semibold text-ink mt-2">{formatINR(metaSnap.monthlySpend)}</p>
                    <span className="text-[10px] font-semibold text-sub mt-1 block">Spent since 1st of month</span>
                  </div>

                  <div className="card p-5">
                    <p className="text-xs font-semibold text-sub uppercase tracking-8">Run Rate Lifetime</p>
                    <div className={`text-2xl font-semibold mt-2 ${
                      getDaysRemainingStatus(displayMetaDays).color
                    }`}>
                      {displayMetaDays !== null ? `${displayMetaDays} days` : "N/A"}
                    </div>
                    <span className="text-[10px] font-semibold text-sub mt-1 block">Time to budget depletion</span>
                  </div>
                </div>

                {/* Visual Analytics & Performance Graphs for Meta Ads */}
                {renderVisualAnalytics("meta", metaSnap, displayMetaFunds, displayMetaDays)}

                {/* Meta Active Campaigns Performance Breakdown */}
                {metaSnap.campaigns && metaSnap.campaigns.length > 0 ? (
                  <div className="card overflow-hidden">
                    <div className="p-6 border-b border-line bg-off flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-ink flex items-center">
                        <FolderKanban className="w-4 h-4 mr-2 text-ink" /> Active Campaigns Performance Breakdown
                      </h3>
                      <span className="text-[11px] font-semibold text-sub bg-off border px-2 py-0.5 rounded">Today</span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-brand text-ink text-[13px] font-semibold uppercase tracking-10">
                            <th className="py-3 px-6">Campaign Name</th>
                            <th className="py-3 px-4 text-right">Spend</th>
                            <th className="py-3 px-4 text-right">Clicks</th>
                            <th className="py-3 px-4 text-right">Impressions</th>
                            <th className="py-3 px-4 text-right">CTR</th>
                            <th className="py-3 px-4 text-right">Avg CPC</th>
                            <th className="py-3 px-4 text-right">Conversions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line font-medium text-ink">
                          {(() => {
                            const maxSpend = Math.max(...metaSnap.campaigns.map((c: any) => c.spent || 0), 1);
                            return metaSnap.campaigns.map((c: any, idx: number) => (
                              <tr key={idx} className="hover:bg-off transition-colors">
                                <td className="py-3.5 px-6 font-semibold text-ink">{c.name}</td>
                                <td className="py-3.5 px-4 text-right">
                                  <div className="flex items-center justify-end gap-2">
                                    <div className="w-16 bg-line h-1.5 rounded-full overflow-hidden hidden sm:block">
                                      <div
                                        style={{ width: `${Math.round(((c.spent || 0) / maxSpend) * 100)}%` }}
                                        className="bg-[#0866FF] h-full rounded-full"
                                      />
                                    </div>
                                    <span className="font-semibold text-ink">{formatINR(c.spent)}</span>
                                  </div>
                                </td>
                                <td className="py-3.5 px-4 text-right text-sub">{c.clicks.toLocaleString()}</td>
                                <td className="py-3.5 px-4 text-right text-sub">{c.impressions.toLocaleString()}</td>
                                <td className="py-3.5 px-4 text-right text-sub">
                                  <span className="inline-flex items-center">
                                    {c.ctr}% <Percent className="w-3 h-3 ml-0.5 text-sub" />
                                  </span>
                                </td>
                                <td className="py-3.5 px-4 text-right text-sub">{formatINR(c.cpc)}</td>
                                <td className="py-3.5 px-4 text-right">
                                  <span className="badge bg-emerald-50 text-emerald-800 border border-emerald-300 font-bold">
                                    {c.conversions}
                                  </span>
                                </td>
                              </tr>
                            ));
                          })()}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="bg-off rounded-lg border border-dashed border-ink p-8 text-center text-sub font-medium">
                    No active campaign cost metadata logged for today.
                  </div>
                )}

                {/* Meta Billing & Payments History */}
                <div className="card overflow-hidden">
                  <div className="p-6 border-b border-line bg-off flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-ink flex items-center">
                      <ReceiptText className="w-4 h-4 mr-2 text-ink" />
                      Payments & Top-Up History
                    </h3>
                    <button
                      onClick={() => setShowAddPaymentModal(true)}
                      className="btn-primary text-xs px-3 py-1.5"
                    >
                      <Plus className="w-3.5 h-3.5 mr-1" /> Log Payment
                    </button>
                  </div>
                  {filteredPayments.length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-brand text-ink text-[13px] font-semibold uppercase tracking-10">
                            <th className="py-3 px-6">Payment Date</th>
                            <th className="py-3 px-4 text-right">Amount</th>
                            <th className="py-3 px-4">Payment Method</th>
                            <th className="py-3 px-4">Notes</th>
                            <th className="py-3 px-4">Logged By</th>
                            <th className="py-3 px-6 text-center">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line font-medium text-ink">
                          {filteredPayments.map((payment) => (
                            <tr key={payment.id} className="hover:bg-off transition-colors">
                              <td className="py-3.5 px-6 font-semibold text-ink">{payment.date}</td>
                              <td className="py-3.5 px-4 text-right font-semibold text-emerald-600">{formatINR(payment.amount)}</td>
                              <td className="py-3.5 px-4 text-sub">{payment.method}</td>
                              <td className="py-3.5 px-4 text-sub max-w-xs truncate" title={payment.notes}>{payment.notes || "—"}</td>
                              <td className="py-3.5 px-4 text-sub whitespace-nowrap">{payment.createdBy || "—"}</td>
                              <td className="py-3.5 px-6 text-center">
                                <div className="flex items-center justify-center gap-1.5">
                                  <button
                                    onClick={() => openEditPayment(payment)}
                                    className="p-1.5 rounded border border-ink/20 hover:border-ink hover:bg-brand text-ink transition-colors cursor-pointer"
                                    title="Edit payment log"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={() => handleDeletePayment(payment)}
                                    disabled={deletingPaymentId === payment.id}
                                    className="text-danger hover:text-white hover:bg-danger p-1.5 rounded border border-danger/30 hover:border-danger transition-colors cursor-pointer disabled:opacity-50"
                                    title="Delete payment log"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-8 text-center text-sub font-medium bg-off">
                      <p className="text-xs">No manual payment transactions logged for this platform.</p>
                      <button
                        onClick={() => setShowAddPaymentModal(true)}
                        className="text-xs font-semibold tracking-6 uppercase text-ink hover:text-sub mt-2 block mx-auto"
                      >
                        Log your first payment now &rarr;
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px] text-sub font-medium pt-2">
                  <span>Meta Accounts Linked: {client.metaAdAccountIds?.length || 0}</span>
                  <div className="flex items-center space-x-3">
                    <span>Last synced: {formatDateTime(metaSnap.updatedAt)}</span>
                    <button 
                      onClick={handleManualSync} 
                      disabled={isSyncing}
                      className="text-meta hover:text-meta-hover font-semibold tracking-6 uppercase disabled:opacity-50"
                    >
                      {isSyncing ? "Syncing..." : "Sync Now"}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="bg-white rounded-lg border-1.5 border-ink p-12 text-center">
                <p className="text-sub font-semibold mb-2">No Meta Ads Sync logs</p>
                <p className="text-xs text-sub max-w-sm mx-auto font-medium mb-4">Meta Sync is scheduled on daily intervals or can be triggered manually.</p>
                <button
                  onClick={handleManualSync}
                  disabled={isSyncing}
                  className="btn-meta disabled:opacity-50"
                >
                  {isSyncing ? "Syncing..." : "Sync Now"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Historical charts section */}
      {chartData.length > 0 ? (
        <div className="grid grid-cols-1 gap-4">
          {/* Chart 1: Available Capital depletion trend */}
          <div className="card p-5">
            <h2 className="text-xl font-semibold tracking-4 text-ink mb-6 flex items-center">
              <TrendingDown className="w-5 h-5 mr-2" />
              Available Funds Trend
            </h2>
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={CHART_MARGIN}>
                  <CartesianGrid {...GRID_PROPS} />
                  <XAxis dataKey="date" {...AXIS_PROPS} />
                  <YAxis {...AXIS_PROPS} tickFormatter={(v) => `₹${v}`} width={70} />
                  <Tooltip formatter={(value) => formatINR(Number(value))} {...TOOLTIP_PROPS} />
                  <Legend {...LEGEND_PROPS} />
                  <Line
                    type="monotone"
                    dataKey="googleFunds"
                    name="Google Available Funds"
                    stroke={SERIES.google}
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: SERIES.google, stroke: "#111827", strokeWidth: 1.5 }}
                    activeDot={{ r: 6, fill: SERIES.google, stroke: "#111827", strokeWidth: 2 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="metaFunds"
                    name="Meta Available Funds"
                    stroke={SERIES.meta}
                    strokeWidth={2}
                    strokeDasharray={META_DASH}
                    dot={{ r: 4, fill: SERIES.meta, stroke: "#ffffff", strokeWidth: 2 }}
                    activeDot={{ r: 6, fill: SERIES.meta, stroke: "#ffffff", strokeWidth: 2 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 2: Daily budget scale comparison */}
          <div className="card p-5">
            <h2 className="text-xl font-semibold tracking-4 text-ink mb-6 flex items-center">
              <BarChart3 className="w-5 h-5 mr-2" />
              Configured Daily Budget
            </h2>
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={CHART_MARGIN}>
                  <CartesianGrid {...GRID_PROPS} />
                  <XAxis dataKey="date" {...AXIS_PROPS} />
                  <YAxis {...AXIS_PROPS} tickFormatter={(v) => `₹${v}`} width={70} />
                  <Tooltip formatter={(value) => formatINR(Number(value))} {...TOOLTIP_PROPS} />
                  <Legend {...LEGEND_PROPS} />
                  <Line
                    type="monotone"
                    dataKey="googleSpend"
                    name="Google Daily Budget"
                    stroke={SERIES.google}
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: SERIES.google, stroke: "#111827", strokeWidth: 1.5 }}
                    activeDot={{ r: 6, fill: SERIES.google, stroke: "#111827", strokeWidth: 2 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="metaSpend"
                    name="Meta Daily Budget"
                    stroke={SERIES.meta}
                    strokeWidth={2}
                    strokeDasharray={META_DASH}
                    dot={{ r: 4, fill: SERIES.meta, stroke: "#ffffff", strokeWidth: 2 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      ) : (
        <div className="card p-8 text-center text-sm font-medium tracking-3 text-sub">
          Insufficient historical logs to draw visual graphics. Daily spend data starts appearing once cron schedules sync.
        </div>
      )}

      {/* Add Payment Modal */}
      {showAddPaymentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 animate-fade-in">
          <div className="bg-white rounded-lg border-2 border-ink max-w-md w-full overflow-hidden animate-scale-up">
            <div className="flex items-center justify-between px-5 py-4 bg-brand border-b-2 border-ink">
              <h2 className="text-xl font-semibold tracking-4 text-ink flex items-center">
                <ReceiptText className="w-4 h-4 mr-2 text-ink" />
                Log Manual Payment ({activeTab === "google" ? "Google Ads" : "Meta Ads"})
              </h2>
              <button
                onClick={() => setShowAddPaymentModal(false)}
                className="p-1 rounded text-ink hover:bg-ink hover:text-brand transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddPayment} className="p-5 space-y-4">
              <div>
                <label className="form-label">Payment Amount (INR)</label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sub font-semibold">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="20,000.00"
                    required
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    className="input-field pl-8 font-semibold"
                  />
                </div>
              </div>
              <div>
                <label className="form-label">Payment Date</label>
                <input
                  type="date"
                  required
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="input-field font-semibold"
                />
              </div>
              <div>
                <label className="form-label">Payment Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="input-field font-semibold"
                >
                  <option value="NetBanking">NetBanking</option>
                  <option value="Credit Card">Credit Card</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="UPI">UPI</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="form-label">Reference Notes</label>
                <textarea
                  placeholder="Reference details, transaction ID, billing cycles..."
                  rows={2}
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  className="input-field"
                />
              </div>
              <div className="flex space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddPaymentModal(false)}
                  className="btn-secondary flex-1 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPayment}
                  className="btn-primary flex-1 text-xs"
                >
                  {isSubmittingPayment ? "Saving log..." : "Log Payment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Payment Modal */}
      {editingPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 animate-fade-in">
          <div className="bg-white rounded-lg border-2 border-ink max-w-md w-full overflow-hidden animate-scale-up">
            <div className="flex items-center justify-between px-5 py-4 bg-brand border-b-2 border-ink">
              <h2 className="text-xl font-semibold tracking-4 text-ink flex items-center">
                <Edit2 className="w-4 h-4 mr-2 text-ink" />
                Edit Payment Log ({editingPayment.platform === "google" ? "Google Ads" : "Meta Ads"})
              </h2>
              <button
                onClick={() => setEditingPayment(null)}
                className="p-1 rounded text-ink hover:bg-ink hover:text-brand transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleUpdatePayment} className="p-5 space-y-4">
              <div>
                <label className="form-label">Payment Amount (INR)</label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sub font-semibold">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="20,000.00"
                    required
                    value={editPaymentAmount}
                    onChange={(e) => setEditPaymentAmount(e.target.value)}
                    className="input-field pl-8 font-semibold"
                  />
                </div>
              </div>
              <div>
                <label className="form-label">Payment Date</label>
                <input
                  type="date"
                  required
                  value={editPaymentDate}
                  onChange={(e) => setEditPaymentDate(e.target.value)}
                  className="input-field font-semibold"
                />
              </div>
              <div>
                <label className="form-label">Payment Method</label>
                <select
                  value={editPaymentMethod}
                  onChange={(e) => setEditPaymentMethod(e.target.value)}
                  className="input-field font-semibold"
                >
                  <option value="NetBanking">NetBanking</option>
                  <option value="Credit Card">Credit Card</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="UPI">UPI</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="form-label">Reference Notes</label>
                <textarea
                  placeholder="Reference details, transaction ID, billing cycles..."
                  rows={2}
                  value={editPaymentNotes}
                  onChange={(e) => setEditPaymentNotes(e.target.value)}
                  className="input-field"
                />
              </div>
              <div className="flex space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingPayment(null)}
                  className="btn-secondary flex-1 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingPayment}
                  className="btn-primary flex-1 text-xs"
                >
                  {isUpdatingPayment ? "Saving changes..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Adjust Balance Modal */}
      {showAdjustBalanceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 animate-fade-in">
          <div className="bg-white rounded-lg border-1.5 border-ink max-w-sm w-full overflow-hidden animate-scale-up">
            <div className="flex items-center justify-between px-5 py-4 bg-brand border-b-2 border-ink">
              <h2 className="text-xl font-semibold tracking-4 text-ink flex items-center">
                <Edit2 className="w-4 h-4 mr-2 text-ink" />
                Adjust Available Funds
              </h2>
              <button
                onClick={() => setShowAdjustBalanceModal(false)}
                className="p-1 rounded text-ink hover:bg-ink hover:text-brand transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAdjustBalance} className="p-5 space-y-4">
              <p className="text-xs text-sub font-medium">
                Directly override the client's current available funds balance. Real-time advertising spend will continue subtracting from this new figure.
              </p>
              <div>
                <label className="form-label">Available Funds (INR)</label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sub font-semibold">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={adjustAmount}
                    onChange={(e) => setAdjustAmount(e.target.value)}
                    className="input-field pl-8 font-semibold"
                  />
                </div>
              </div>
              <div className="flex space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAdjustBalanceModal(false)}
                  className="btn-secondary flex-1 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingAdjust}
                  className="btn-primary flex-1 text-xs"
                >
                  {isSubmittingAdjust ? "Updating..." : "Save Balance"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation modal before updating client status */}
      <StatusConfirmModal
        isOpen={pendingStatus !== null}
        clientName={client?.name || ""}
        currentStatus={detailStatus}
        targetStatus={pendingStatus}
        isUpdating={isUpdatingStatus}
        onConfirm={handleConfirmStatusChange}
        onCancel={() => setPendingStatus(null)}
      />

      {/* Monthly Performance Review Modal with Example Agency Branding */}
      {showMonthlyPreview && client && (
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
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="bg-brand text-ink text-[10px] font-extrabold px-2 py-0.5 rounded uppercase tracking-wider">
                      EXECUTIVE MONTHLY REPORT
                    </span>
                    <span className="text-white/70 text-[11px] font-semibold">
                      {monthTitle}
                    </span>
                    {client.googleAdsCustomerId && <PlatformBadge platform="google" />}
                    {client.metaAdAccountIds && client.metaAdAccountIds.length > 0 && (
                      <PlatformBadge platform="meta" />
                    )}
                  </div>
                  <h3 className="font-extrabold text-base sm:text-lg text-white tracking-tight truncate">
                    {client.name} — Monthly Performance &amp; Budget Review
                  </h3>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => downloadMonthlyReportPdf(client, googleSnap, metaSnap)}
                  className="btn-primary text-xs py-1.5 px-3 flex items-center gap-1.5 shadow-[2px_2px_0px_#EAF937] cursor-pointer"
                  title="Download Executive Monthly PDF"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Download PDF</span>
                </button>
                <button
                  onClick={() => setShowMonthlyPreview(false)}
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

              {/* Active Campaigns Breakdown */}
              <div className="card p-4 border-1.5 border-ink">
                <h4 className="font-extrabold text-xs uppercase tracking-4 text-ink mb-3 flex items-center justify-between">
                  <span>Active Marketing Campaigns Breakdown</span>
                  <span className="text-sub font-semibold">{campaignsList.length} Campaigns</span>
                </h4>

                {campaignsList.length === 0 ? (
                  <div className="text-center py-6 text-xs text-sub italic">
                    No individual campaign breakdown available for this billing period.
                  </div>
                ) : (
                  <div className="border border-line rounded-md overflow-hidden text-xs">
                    <table className="w-full text-left">
                      <thead className="bg-off border-b border-line font-bold text-[11px] text-sub uppercase">
                        <tr>
                          <th className="py-2 px-3">Campaign</th>
                          <th className="py-2 px-3">Platform</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3 text-right">Month Spend</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {campaignsList.map((c, i) => (
                          <tr key={i} className="hover:bg-off/50">
                            <td className="py-2 px-3 font-semibold text-ink">{c.name}</td>
                            <td className="py-2 px-3">
                              <span className={`badge border text-[10px] uppercase font-bold ${c.platform === "google" ? "bg-amber-100 text-amber-900 border-amber-300" : "bg-blue-100 text-blue-900 border-blue-300"}`}>
                                {c.platform}
                              </span>
                            </td>
                            <td className="py-2 px-3 capitalize text-sub">{c.status || "active"}</td>
                            <td className="py-2 px-3 text-right font-bold text-ink">{formatINR(c.spent)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Automated Schedule Notice */}
              <div className="p-3.5 bg-off rounded-lg border border-line text-xs flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sub">
                  <Mail className="w-4 h-4 text-ink shrink-0" />
                  <span>
                    Auto-dispatches on month-end to:{" "}
                    <strong className="text-ink">
                      {client.clientEmails && client.clientEmails.length > 0
                        ? client.clientEmails.join(", ")
                        : "No emails configured yet"}
                    </strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowMonthlyPreview(false);
                    setIsEditingEmails(true);
                  }}
                  className="text-xs font-bold text-ink underline cursor-pointer shrink-0"
                >
                  Edit Emails
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default ClientDetail;
