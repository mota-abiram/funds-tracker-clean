import React, { useEffect, useState, useCallback } from "react";
import { PieChart, Pie, Cell } from "recharts";
import { AlertTriangle, AlertOctagon, Edit2, History } from "lucide-react";
import { Client, SpendSnapshot } from "../hooks/useClients";
import { formatINR } from "../lib/formatters";
import {
  BudgetLevel,
  budgetLevel,
  currentMonthKey,
  monthKey,
  sumAddedInMonth,
  usagePercent,
} from "../lib/budgetThreshold";
import { BudgetThresholdLog, getBudgetLogs, saveBudgetThresholds } from "../lib/supabase";
import { getLocalAuthUser } from "../lib/supabaseAuth";
import AddBudgetMenu from "./AddBudgetMenu";

interface PaymentLite {
  platform: string;
  amount: number;
  date: string;
}

interface Props {
  client: Client;
  payments: PaymentLite[];
  googleSnapshot?: SpendSnapshot;
  metaSnapshot?: SpendSnapshot;
  onSaved: () => void;
}

const COLORS: Record<BudgetLevel, string> = { none: "#16a34a", warn: "#f59e0b", exceeded: "#dc2626" };

const Row: React.FC<{ label: string; value: string; className?: string }> = ({ label, value, className = "text-ink" }) => (
  <div className="flex justify-between gap-3">
    <dt className="text-sub">{label}</dt>
    <dd className={`font-semibold ${className}`}>{value}</dd>
  </div>
);

const Doughnut: React.FC<{
  title: string;
  /** Month-to-date ad spend from the latest sync; null when there is no sync for this month. */
  spent: number | null;
  /** Funds added this month (logged payments). */
  added: number;
  cap: number | null | undefined;
  warnPercent: number;
}> = ({ title, spent, added, cap, warnPercent }) => {
  const hasCap = cap !== null && cap !== undefined && cap > 0;
  const limit = hasCap ? (cap as number) : 0;
  const level = budgetLevel(spent ?? 0, cap, warnPercent);
  const hasChart = hasCap && spent !== null;
  const data = hasChart
    ? [
        { name: "Used", value: Math.min(spent as number, limit) },
        { name: "Remaining", value: Math.max(limit - (spent as number), 0) },
      ]
    : [{ name: "None", value: 1 }];
  return (
    <div className="card p-4 flex flex-col items-center">
      <p className="text-xs font-semibold text-sub uppercase tracking-8 mb-2">{title}</p>
      <div className="relative" style={{ width: 150, height: 150 }}>
        <PieChart width={150} height={150}>
          <Pie data={data} dataKey="value" innerRadius={50} outerRadius={70} startAngle={90} endAngle={-270} stroke="none" isAnimationActive={false}>
            {data.map((_, i) => (
              <Cell key={i} fill={hasChart && i === 0 ? COLORS[level] : "#e5e7eb"} />
            ))}
          </Pie>
        </PieChart>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-lg font-semibold text-ink">{hasChart ? `${Math.round(usagePercent(spent as number, cap))}%` : "—"}</span>
          {hasChart && <span className="text-[10px] font-semibold uppercase text-sub">used</span>}
        </div>
      </div>
      <dl className="w-full mt-3 pt-3 border-t border-line space-y-1 text-xs">
        <Row label="Threshold" value={hasCap ? formatINR(limit) : "No cap set"} />
        <Row label="Used (ad spend)" value={spent === null ? "No sync data" : formatINR(spent)} />
        {hasChart &&
          ((spent as number) > limit ? (
            <Row label="Over by" value={formatINR((spent as number) - limit)} className="text-danger" />
          ) : (
            <Row label="Remaining" value={formatINR(limit - (spent as number))} className="text-emerald-600" />
          ))}
      </dl>
      {hasChart && level !== "none" && (
        <div
          role="alert"
          className={`w-full mt-2 p-2 rounded-md border-1.5 border-ink text-xs font-semibold flex items-start gap-1.5 ${
            level === "exceeded" ? "bg-danger text-white" : "bg-amber-100 text-ink"
          }`}
        >
          {level === "exceeded" ? <AlertOctagon className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span>
            {level === "exceeded"
              ? `Threshold exceeded: ad spend is ${formatINR((spent as number) - limit)} over.`
              : `Close to threshold: ${Math.round(usagePercent(spent as number, cap))}% spent.`}
          </span>
        </div>
      )}
      <dl className="w-full mt-2 pt-2 border-t border-line space-y-1 text-xs">
        <Row label="Funds added" value={formatINR(added)} />
        {hasCap &&
          (added > limit ? (
            <Row label="Added over cap by" value={formatINR(added - limit)} className="text-danger" />
          ) : (
            <Row label="You can still add" value={formatINR(limit - added)} className="text-emerald-600" />
          ))}
      </dl>
    </div>
  );
};

export const BudgetThresholdSection: React.FC<Props> = ({ client, payments, googleSnapshot, metaSnapshot, onSaved }) => {
  const month = currentMonthKey();
  const warn = client.budgetWarnPercent ?? 90;
  const gCap = client.googleBudgetThreshold ?? null;
  const mCap = client.metaBudgetThreshold ?? null;
  const combinedCap = gCap !== null || mCap !== null ? (gCap || 0) + (mCap || 0) : null;

  const gAdded = sumAddedInMonth(payments, "google", month);
  const mAdded = sumAddedInMonth(payments, "meta", month);
  const monthSpend = (s?: SpendSnapshot) => (s && monthKey(s.date) === month ? s.monthlySpend : null);
  const gSpent = monthSpend(googleSnapshot);
  const mSpent = monthSpend(metaSnapshot);
  const cSpent = gSpent === null && mSpent === null ? null : (gSpent || 0) + (mSpent || 0);

  const [logs, setLogs] = useState<BudgetThresholdLog[]>([]);
  const [logsError, setLogsError] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [editing, setEditing] = useState(false);
  const [gInput, setGInput] = useState("");
  const [mInput, setMInput] = useState("");
  const [warnInput, setWarnInput] = useState("90");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  const loadLogs = useCallback(async () => {
    try {
      setLogs(await getBudgetLogs(client.id));
      setLogsError("");
    } catch (e: any) {
      setLogsError(e.message || "Could not load history");
    }
  }, [client.id]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const openEdit = () => {
    setGInput(gCap === null ? "" : String(gCap));
    setMInput(mCap === null ? "" : String(mCap));
    setWarnInput(String(warn));
    setSaveError("");
    setEditing(true);
  };

  const parseCap = (v: string): number | null | "bad" => {
    if (v.trim() === "") return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : "bad";
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const g = parseCap(gInput);
    const m = parseCap(mInput);
    const w = Number(warnInput);
    if (g === "bad" || m === "bad" || !(w >= 1 && w <= 100)) {
      alert("Enter valid amounts (or leave blank for no cap) and a warning level between 1 and 100.");
      return;
    }
    setSaving(true);
    setSaveError("");
    try {
      const user = getLocalAuthUser();
      await saveBudgetThresholds(client.id, {
        google: g,
        meta: m,
        warnPercent: w,
        changedBy: user?.email || "staff",
      });
      client.googleBudgetThreshold = g === null ? undefined : g;
      client.metaBudgetThreshold = m === null ? undefined : m;
      client.budgetWarnPercent = w;
      setEditing(false);
      onSaved();
      loadLogs();
    } catch (err: any) {
      setSaveError(`Not saved. ${err.message || "Failed to save thresholds"}`);
    } finally {
      setSaving(false);
    }
  };

  // Banner covers funds added; ad-spend alerts sit on each card next to the numbers.
  const alerts = [
    { key: "google-added", what: "Google funds added", level: budgetLevel(gAdded, gCap, warn) },
    { key: "meta-added", what: "Meta funds added", level: budgetLevel(mAdded, mCap, warn) },
  ].filter((a) => a.level !== "none");

  const fmtVal = (v: number | null) => (v === null ? "no cap" : formatINR(v));

  return (
    <div className="card p-5 mb-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
        <div>
          <h3 className="text-sm font-bold uppercase tracking-4 text-ink">Monthly Budget Threshold</h3>
          <p className="text-xs text-sub">{month}: Used = synced ad spend. Funds added = logged payments. Warning at {warn}%.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AddBudgetMenu googleAdsCustomerId={client.googleAdsCustomerId} metaAdAccountIds={client.metaAdAccountIds} />
          <button onClick={openEdit} className="text-xs font-semibold uppercase px-2.5 py-1.5 border-1.5 border-ink rounded-md hover:bg-off flex items-center">
            <Edit2 className="w-3 h-3 mr-1" /> Edit thresholds
          </button>
          <button onClick={() => setShowHistory((v) => !v)} className="text-xs font-semibold uppercase px-2.5 py-1.5 border-1.5 border-ink rounded-md hover:bg-off flex items-center">
            <History className="w-3 h-3 mr-1" /> History
          </button>
        </div>
      </div>

      {alerts.map((a) => (
        <div
          key={a.key}
          className={`mb-3 p-3 rounded-md border-1.5 border-ink text-xs font-semibold flex items-center gap-2 ${
            a.level === "exceeded" ? "bg-danger text-white" : "bg-amber-100 text-ink"
          }`}
        >
          {a.level === "exceeded" ? <AlertOctagon className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {a.level === "exceeded"
            ? `${a.what}: monthly threshold exceeded.`
            : `${a.what}: at ${warn}% or more of the monthly threshold.`}
        </div>
      ))}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Doughnut title="Combined" spent={cSpent} added={gAdded + mAdded} cap={combinedCap} warnPercent={warn} />
        <Doughnut title="Google Ads" spent={gSpent} added={gAdded} cap={gCap} warnPercent={warn} />
        <Doughnut title="Meta Ads" spent={mSpent} added={mAdded} cap={mCap} warnPercent={warn} />
      </div>

      {showHistory && (
        <div className="mt-4 border-t border-line pt-3">
          <p className="text-xs font-semibold uppercase tracking-8 text-sub mb-2">Threshold history (latest 10)</p>
          {logsError && <p className="text-xs text-danger">{logsError}</p>}
          {!logsError && logs.length === 0 && <p className="text-xs text-sub">No changes yet.</p>}
          <ul className="space-y-1">
            {logs.map((l) => (
              <li key={l.id} className="text-xs text-ink flex flex-wrap gap-x-2">
                <span className="font-semibold">{l.platform === "google" ? "Google" : "Meta"}:</span>
                <span>
                  {fmtVal(l.oldValue)} → {fmtVal(l.newValue)}
                </span>
                <span className="text-sub">
                  by {l.changedBy} · {new Date(l.createdAt).toLocaleString("en-IN")}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="card p-5 w-full max-w-sm space-y-3 bg-white">
            <h4 className="text-sm font-bold uppercase tracking-4">Edit monthly thresholds</h4>
            <div>
              <label className="form-label">Google monthly cap (₹)</label>
              <input type="number" min="0" value={gInput} onChange={(e) => setGInput(e.target.value)} placeholder="No cap" className="input-field font-semibold" />
            </div>
            <div>
              <label className="form-label">Meta monthly cap (₹)</label>
              <input type="number" min="0" value={mInput} onChange={(e) => setMInput(e.target.value)} placeholder="No cap" className="input-field font-semibold" />
            </div>
            <div>
              <label className="form-label">Warning level (% of cap)</label>
              <input type="number" min="1" max="100" value={warnInput} onChange={(e) => setWarnInput(e.target.value)} className="input-field font-semibold" />
            </div>
            <p className="text-[11px] text-sub">Combined cap = Google + Meta. Changes are logged (latest 10 kept).</p>
            {saveError && <p className="text-xs font-semibold text-danger">{saveError}</p>}
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setEditing(false)} className="text-xs font-semibold uppercase px-3 py-2 border-1.5 border-ink rounded-md">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="text-xs font-semibold uppercase px-3 py-2 border-1.5 border-ink rounded-md bg-brand text-ink">
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default BudgetThresholdSection;
