import React, { useMemo, useState } from "react";
import {
  Sparkles,
  Download,
  FileSpreadsheet,
  FileText,
  RotateCcw,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Building2,
} from "lucide-react";
import { useClients } from "../hooks/useClients";
import {
  AllocMode,
  Brief,
  buildRows,
  CpcMethod,
  CURRENCIES,
  GroupRow,
  hasBid,
  Keyword,
  kwCpc,
  money,
  num,
  Plan,
  summarise,
} from "../lib/plannerCalc";
import { exportCsv, exportPdf, exportXlsx } from "../lib/plannerExporters";

const COLORS = ["#FFC61A", "#111827", "#00A67E", "#FF6B6B", "#0064E0", "#8B5CF6", "#F2994A", "#6B7280"];

const parseLines = (s: string) =>
  s
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);

export const KeywordPlanner: React.FC = () => {
  const { clients, snapshots } = useClients();
  const activeClients = useMemo(
    () => (clients || []).filter((c) => c.status !== "deactivated" && c.isActive !== false),
    [clients]
  );

  const [selectedClientId, setSelectedClientId] = useState<string>("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [f, setF] = useState({
    business: "",
    niche: "",
    services: "",
    locations: "",
    currency: "INR",
    budgetAmount: "60000",
    budgetPeriod: "monthly" as "daily" | "monthly",
    leadsPerDay: "4",
    clicksPerLead: "10",
  });

  const setField = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  const handleSelectClient = (clientId: string) => {
    setSelectedClientId(clientId);
    if (!clientId) return;
    const found = activeClients.find((c) => c.id === clientId);
    if (!found) return;
    const googleSnap = (snapshots || []).find((s) => s.clientId === found.id && s.platform === "google");
    setF((prev) => ({
      ...prev,
      business: found.name,
      ...(googleSnap && googleSnap.dailyBudget > 0
        ? {
            budgetAmount: String(Math.round(googleSnap.dailyBudget)),
            budgetPeriod: "daily" as const,
          }
        : {}),
    }));
  };

  const buildPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    const brief: Brief = {
      business: f.business.trim(),
      niche: f.niche.trim(),
      services: parseLines(f.services),
      locations: parseLines(f.locations),
      currency: f.currency,
      budgetAmount: Number(f.budgetAmount) || 0,
      budgetPeriod: f.budgetPeriod,
      leadsPerDay: Number(f.leadsPerDay) || 1,
      clicksPerLead: Number(f.clicksPerLead) || 10,
    };

    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(brief),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
      setPlan(data as Plan);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const serviceCount = parseLines(f.services).length;

  return (
    <div className="space-y-6">
      {/* Page Header Banner */}
      <div className="bg-ink text-white border-1.5 border-ink rounded-xl p-6 sm:p-8">
        <div className="inline-flex items-center gap-1.5 bg-brand text-ink px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider mb-3">
          <Sparkles className="w-3.5 h-3.5" />
          <span>Example Agency · Performance Marketing</span>
        </div>
        <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight">
          {plan ? plan.brief.business || "Google Ads Campaign Plan" : "Plan the campaign before you spend a rupee."}
        </h1>
        <p className="text-sm sm:text-base text-gray-300 mt-2 max-w-2xl">
          {plan
            ? `${[plan.brief.niche, plan.brief.locations.join(", ")].filter(Boolean).join(" • ")}`
            : "Enter the client brief to generate campaign structures, ad groups, and live Google Keyword Planner search volumes & top-of-page bids."}
        </p>
      </div>

      {plan ? (
        <PlannerDashboard plan={plan} setPlan={setPlan} onReset={() => setPlan(null)} />
      ) : (
        <form onSubmit={buildPlan} className="card p-6 sm:p-8 space-y-6" aria-label="Client brief">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-line pb-4">
            <div>
              <h2 className="text-xl font-extrabold text-ink uppercase tracking-wide">Client Brief</h2>
              <p className="text-xs text-sub mt-0.5">
                Any business, any niche. Builds ad groups and keywords with live Google Ads Keyword Planner data, then splits the budget.
              </p>
            </div>

            {activeClients.length > 0 && (
              <div className="sm:w-72">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-sub mb-1">
                  <Building2 className="w-3 h-3 inline mr-1" />
                  Link Existing SpendFlow Client (Optional)
                </label>
                <select
                  value={selectedClientId}
                  onChange={(e) => handleSelectClient(e.target.value)}
                  className="input-field py-2 text-xs font-semibold"
                >
                  <option value="">-- Custom / New Prospect --</option>
                  {activeClients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="form-label">Business name</label>
              <input
                className="input-field"
                value={f.business}
                onChange={(e) => setField("business", e.target.value)}
                placeholder=""
              />
            </div>
            <div>
              <label className="form-label">Niche or industry</label>
              <input
                className="input-field"
                value={f.niche}
                onChange={(e) => setField("niche", e.target.value)}
                placeholder=""
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="form-label">
                Services or products{" "}
                <span className="text-[11px] font-normal normal-case text-sub">
                  (One per line or comma separated. Each becomes an ad group.)
                </span>
              </label>
              <textarea
                className="input-field min-h-[110px]"
                value={f.services}
                onChange={(e) => setField("services", e.target.value)}
                placeholder=""
                required
              />
              <span className="text-xs text-sub mt-1 block">
                {serviceCount} {serviceCount === 1 ? "ad group" : "ad groups"}
              </span>
            </div>

            <div>
              <label className="form-label">
                Locations{" "}
                <span className="text-[11px] font-normal normal-case text-sub">
                  (One per line. Multiple locations create one campaign per location.)
                </span>
              </label>
              <textarea
                className="input-field min-h-[110px]"
                value={f.locations}
                onChange={(e) => setField("locations", e.target.value)}
                placeholder=""
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div>
              <label className="form-label">Currency</label>
              <select
                className="input-field"
                value={f.currency}
                onChange={(e) => setField("currency", e.target.value)}
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} ({c.symbol})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="form-label">Client budget</label>
              <input
                type="number"
                min={1}
                step="any"
                className="input-field"
                value={f.budgetAmount}
                onChange={(e) => setField("budgetAmount", e.target.value)}
                required
              />
            </div>

            <div>
              <label className="form-label">Budget period</label>
              <div className="flex rounded-md border-1.5 border-ink overflow-hidden bg-off p-0.5">
                {(["daily", "monthly"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setField("budgetPeriod", p)}
                    className={`flex-1 py-2 text-xs font-bold uppercase tracking-wider rounded transition-colors cursor-pointer ${
                      f.budgetPeriod === p ? "bg-brand text-ink border border-ink" : "text-sub hover:text-ink"
                    }`}
                  >
                    {p === "daily" ? "Per day" : "Per month"}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="form-label">Leads wanted / day</label>
              <input
                type="number"
                min={1}
                step="any"
                className="input-field"
                value={f.leadsPerDay}
                onChange={(e) => setField("leadsPerDay", e.target.value)}
              />
            </div>

            <div>
              <label className="form-label">Clicks needed / lead</label>
              <input
                type="number"
                min={1}
                step="any"
                className="input-field"
                value={f.clicksPerLead}
                onChange={(e) => setField("clicksPerLead", e.target.value)}
              />
              <span className="text-[11px] text-sub mt-1 block">Higher for competitive niches.</span>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-[#fef2f2] border-1.5 border-danger text-danger text-xs font-bold flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center gap-3 pt-2">
            <button type="submit" disabled={busy} className="btn-primary cursor-pointer">
              {busy ? "Building plan with Google Ads API..." : "Build Campaign Plan"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

function PlannerDashboard({
  plan,
  setPlan,
  onReset,
}: {
  plan: Plan;
  setPlan: (p: Plan) => void;
  onReset: () => void;
}) {
  const [method, setMethod] = useState<CpcMethod>("simple");
  const [mode, setMode] = useState<AllocMode>("volume");
  const [manual, setManual] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [exportErr, setExportErr] = useState<string | null>(null);
  const cur = plan.brief.currency;

  const rows = useMemo(() => buildRows(plan, method, mode, manual), [plan, method, mode, manual]);
  const s = useMemo(() => summarise(plan, rows, method), [plan, rows, method]);
  const colorOf = useMemo(() => {
    const m = new Map<string, string>();
    rows.forEach((r, i) => m.set(r.groupId, COLORS[i % COLORS.length]));
    return m;
  }, [rows]);

  const mutate = (fn: (p: Plan) => void) => {
    const next = structuredClone(plan);
    fn(next);
    setPlan(next);
  };
  const setBrief = (patch: Partial<Plan["brief"]>) => mutate((p) => Object.assign(p.brief, patch));

  const switchMode = (m: AllocMode) => {
    if (m === "manual") {
      const seed: Record<string, number> = {};
      rows.forEach((r) => (seed[r.groupId] = Math.round(r.share * 1000) / 10));
      setManual(seed);
    }
    setMode(m);
  };

  const runExport = async (name: string, fn: () => Promise<void> | void) => {
    setBusy(name);
    setExportErr(null);
    try {
      await fn();
    } catch (e) {
      setExportErr(`${name} export failed: ${e instanceof Error ? e.message : "unknown error"}`);
    } finally {
      setBusy(null);
    }
  };
  const opts = { plan, method, mode, manual };

  const covered = s.leadsAtBudget !== null && s.leadsAtBudget >= s.targetLeads;
  const verdict =
    s.cpl === null
      ? "No keywords have bid data yet, so costs cannot be worked out."
      : covered
        ? "The client budget covers the target leads per day."
        : (s.leadsAtBudget ?? 0) < 1
          ? "The client budget is below one lead per day. Expect clicks and impressions but no conversions."
          : "The client budget falls short of the target leads per day.";

  return (
    <div className="space-y-6">
      {/* Action & Export Bar */}
      <div className="card p-4 flex flex-wrap items-center gap-3 justify-between bg-off">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!!busy}
            onClick={() => runExport("Excel", () => exportXlsx(opts))}
            className="btn-primary text-xs py-2 px-4 gap-2 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{busy === "Excel" ? "Preparing..." : "Download Excel"}</span>
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => runExport("PDF", () => exportPdf(opts))}
            className="btn-primary text-xs py-2 px-4 gap-2 cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            <span>{busy === "PDF" ? "Preparing..." : "Download PDF"}</span>
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => runExport("CSV", () => exportCsv(opts))}
            className="btn-secondary text-xs py-2 px-4 gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
        </div>

        <button type="button" onClick={onReset} className="btn-secondary text-xs py-2 px-4 gap-1.5 cursor-pointer">
          <RotateCcw className="w-3.5 h-3.5" />
          <span>New Brief</span>
        </button>
      </div>

      {exportErr && (
        <div className="p-3 rounded-lg bg-[#fef2f2] border-1.5 border-danger text-danger text-xs font-bold">
          {exportErr}
        </div>
      )}

      {/* Verdict Banner */}
      <div
        className={`card p-4 flex items-center gap-3 border-1.5 ${
          covered ? "bg-[#ecfdf5] border-[#059669]" : "bg-[#fef2f2] border-danger"
        }`}
      >
        {covered ? (
          <CheckCircle2 className="w-5 h-5 text-[#059669] shrink-0" />
        ) : (
          <AlertTriangle className="w-5 h-5 text-danger shrink-0" />
        )}
        <span className="text-sm font-bold text-ink" data-testid="verdict">
          {verdict}
        </span>
      </div>

      {/* Forecast KPI Tiles */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4" aria-label="Forecast">
        <div className="card p-4">
          <span className="text-xs font-bold uppercase tracking-wider text-sub">Average CPC</span>
          <b className="block text-2xl font-extrabold text-ink mt-1">{money(s.cpc, cur, 2)}</b>
          <div className="text-[11px] text-sub mt-1">{s.bidded} keywords with bid data</div>
        </div>
        <div className="card p-4">
          <span className="text-xs font-bold uppercase tracking-wider text-sub">Cost per lead</span>
          <b className="block text-2xl font-extrabold text-ink mt-1">{money(s.cpl, cur, 2)}</b>
          <div className="text-[11px] text-sub mt-1">CPC × {plan.brief.clicksPerLead} clicks</div>
        </div>
        <div className="card p-4 bg-brand border-1.5 border-ink">
          <span className="text-xs font-extrabold uppercase tracking-wider text-ink">Daily budget needed</span>
          <b className="block text-2xl font-extrabold text-ink mt-1" data-testid="need">
            {money(s.dailyNeeded, cur)}
          </b>
          <div className="text-[11px] font-semibold text-ink/80 mt-1">For {plan.brief.leadsPerDay} leads per day</div>
        </div>
        <div className="card p-4">
          <span className="text-xs font-bold uppercase tracking-wider text-sub">Client daily budget</span>
          <b className="block text-2xl font-extrabold text-ink mt-1" data-testid="daily">
            {money(s.dailyBudget, cur)}
          </b>
          <div className="text-[11px] text-sub mt-1">{money(s.monthlyBudget, cur)} per month</div>
        </div>
        <div className="card p-4">
          <span className="text-xs font-bold uppercase tracking-wider text-sub">Leads / day at budget</span>
          <b className="block text-2xl font-extrabold text-ink mt-1" data-testid="leads">
            {s.leadsAtBudget === null ? "n/a" : s.leadsAtBudget}
          </b>
          <div className="text-[11px] text-sub mt-1">Target {s.targetLeads}</div>
        </div>
      </section>

      {/* Budget Split Section */}
      <section className="card p-6 space-y-5">
        <div>
          <h2 className="text-lg font-extrabold uppercase tracking-wide text-ink">Budget Split</h2>
          <p className="text-xs text-sub mt-0.5">
            Adjust client budget, target leads, or allocation rules and all forecasts recalculate immediately.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div>
            <label className="form-label">Client budget</label>
            <input
              type="number"
              min={1}
              step="any"
              className="input-field"
              value={plan.brief.budgetAmount}
              onChange={(e) => setBrief({ budgetAmount: Math.max(0, Number(e.target.value) || 0) })}
            />
          </div>

          <div>
            <label className="form-label">Budget is</label>
            <div className="flex rounded-md border-1.5 border-ink overflow-hidden bg-off p-0.5">
              {(["daily", "monthly"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setBrief({ budgetPeriod: p })}
                  className={`flex-1 py-2 text-xs font-bold uppercase tracking-wider rounded transition-colors cursor-pointer ${
                    plan.brief.budgetPeriod === p ? "bg-brand text-ink border border-ink" : "text-sub hover:text-ink"
                  }`}
                >
                  {p === "daily" ? "Per day" : "Per month"}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="form-label">Leads wanted / day</label>
            <input
              type="number"
              min={1}
              step="any"
              className="input-field"
              value={plan.brief.leadsPerDay}
              onChange={(e) => setBrief({ leadsPerDay: Math.max(1, Number(e.target.value) || 1) })}
            />
          </div>

          <div>
            <label className="form-label">Clicks needed / lead</label>
            <input
              type="number"
              min={1}
              step="any"
              className="input-field"
              value={plan.brief.clicksPerLead}
              onChange={(e) => setBrief({ clicksPerLead: Math.max(1, Number(e.target.value) || 1) })}
            />
          </div>

          <div>
            <label className="form-label">Average CPC method</label>
            <div className="flex rounded-md border-1.5 border-ink overflow-hidden bg-off p-0.5">
              <button
                type="button"
                onClick={() => setMethod("simple")}
                className={`flex-1 py-2 text-xs font-bold uppercase tracking-wider rounded transition-colors cursor-pointer ${
                  method === "simple" ? "bg-brand text-ink border border-ink" : "text-sub hover:text-ink"
                }`}
              >
                Simple
              </button>
              <button
                type="button"
                onClick={() => setMethod("volume")}
                className={`flex-1 py-2 text-xs font-bold uppercase tracking-wider rounded transition-colors cursor-pointer ${
                  method === "volume" ? "bg-brand text-ink border border-ink" : "text-sub hover:text-ink"
                }`}
              >
                Volume
              </button>
            </div>
          </div>
        </div>

        <div>
          <label className="form-label">Share the budget by</label>
          <div className="inline-flex flex-wrap rounded-md border-1.5 border-ink overflow-hidden bg-off p-1 gap-1">
            {(
              [
                ["volume", "Search volume"],
                ["equal", "Equal"],
                ["cheapest", "Cheapest leads"],
                ["manual", "Manual"],
              ] as [AllocMode, string][]
            ).map(([m, label]) => (
              <button
                type="button"
                key={m}
                onClick={() => switchMode(m)}
                className={`px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider rounded transition-colors cursor-pointer ${
                  mode === m ? "bg-brand text-ink border border-ink" : "text-sub hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Share Bar */}
        <div>
          <div className="flex h-4 rounded-full overflow-hidden border border-ink bg-off">
            {rows
              .filter((r) => r.share > 0)
              .map((r) => (
                <span
                  key={r.groupId}
                  style={{ width: `${r.share * 100}%`, background: colorOf.get(r.groupId) }}
                  title={`${r.groupName} ${(r.share * 100).toFixed(1)}%`}
                />
              ))}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs font-semibold text-ink mt-2">
            {rows.map((r) => (
              <span key={r.groupId} className="inline-flex items-center gap-1.5">
                <i
                  className="inline-block w-2.5 h-2.5 rounded-xs border border-ink"
                  style={{ background: colorOf.get(r.groupId) }}
                />
                {r.groupName}
              </span>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse" data-testid="split-table">
            <thead>
              <tr className="border-b-2 border-ink text-xs font-extrabold uppercase tracking-wider text-ink">
                <th className="text-left py-2.5 px-2">Ad group</th>
                <th className="text-right py-2.5 px-2">Share</th>
                <th className="text-right py-2.5 px-2">Daily budget</th>
                <th className="text-right py-2.5 px-2">Avg CPC</th>
                <th className="text-right py-2.5 px-2">CPL</th>
                <th className="text-right py-2.5 px-2">Clicks / day</th>
                <th className="text-right py-2.5 px-2">Leads / day</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const low = r.leadsPerDay !== null && r.leadsPerDay < 1;
                return (
                  <tr key={r.groupId} className="border-b border-line">
                    <td className="py-2.5 px-2 font-semibold text-ink">
                      {plan.campaigns.length > 1 && <span className="text-sub">{r.campaignName} / </span>}
                      {r.groupName}
                    </td>
                    <td className="py-2.5 px-2 text-right">
                      {mode === "manual" && r.cpl !== null ? (
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="any"
                          className="input-field py-1 px-2 w-20 text-right inline-block"
                          value={manual[r.groupId] ?? 0}
                          onChange={(e) =>
                            setManual((m) => ({ ...m, [r.groupId]: Math.max(0, Number(e.target.value) || 0) }))
                          }
                        />
                      ) : (
                        `${(r.share * 100).toFixed(1)}%`
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right font-semibold">
                      {r.cpl === null ? "n/a" : money(r.dailyBudget, cur)}
                    </td>
                    <td className="py-2.5 px-2 text-right">{money(r.cpc, cur, 2)}</td>
                    <td className="py-2.5 px-2 text-right font-semibold">{money(r.cpl, cur, 2)}</td>
                    <td className="py-2.5 px-2 text-right">{r.clicksPerDay === null ? "n/a" : r.clicksPerDay}</td>
                    <td className="py-2.5 px-2 text-right font-bold">
                      {r.leadsPerDay === null ? (
                        <span className="badge bg-off border border-line text-sub">No bid data</span>
                      ) : (
                        <>
                          {r.leadsPerDay}{" "}
                          {low && (
                            <span className="badge bg-[#fef2f2] text-danger border border-danger ml-1">under 1</span>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* CPL Bar Chart */}
      <section className="card p-6 space-y-3">
        <div>
          <h2 className="text-lg font-extrabold uppercase tracking-wide text-ink">Cost Per Lead by Ad Group</h2>
          <p className="text-xs text-sub">Cheapest to costliest. Hover a bar for details.</p>
        </div>
        <CplChart rows={rows} cur={cur} colorOf={colorOf} />
      </section>

      {/* Editable Campaigns, Ad Groups & Keywords */}
      <section className="card p-6 space-y-5">
        <div>
          <h2 className="text-lg font-extrabold uppercase tracking-wide text-ink">Campaigns, Ad Groups &amp; Keywords</h2>
          <p className="text-xs text-sub">
            Fully editable. Rename, remove, or add keywords and override volumes or bids anytime.
          </p>
        </div>

        {plan.campaigns.map((c, ci) => (
          <div key={c.id} className="space-y-4 pt-2">
            <input
              className="input-field max-w-md font-extrabold text-base"
              aria-label="Campaign name"
              value={c.name}
              onChange={(e) => mutate((p) => (p.campaigns[ci].name = e.target.value))}
            />

            {c.adGroups.map((g, gi) => (
              <div key={g.id} className="border-1.5 border-ink rounded-lg p-4 bg-off/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    className="input-field max-w-xs font-bold"
                    aria-label="Ad group name"
                    value={g.name}
                    onChange={(e) => mutate((p) => (p.campaigns[ci].adGroups[gi].name = e.target.value))}
                  />
                  <button
                    type="button"
                    onClick={() => mutate((p) => p.campaigns[ci].adGroups.splice(gi, 1))}
                    className="text-xs font-bold text-danger hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove ad group</span>
                  </button>
                </div>

                <div className="overflow-x-auto bg-white border border-line rounded-md">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="border-b-1.5 border-ink text-xs font-extrabold uppercase tracking-wider text-ink bg-off">
                        <th className="text-left py-2 px-2.5">Keyword</th>
                        <th className="text-right py-2 px-2.5">Volume / mo</th>
                        <th className="text-right py-2 px-2.5">Low bid</th>
                        <th className="text-right py-2 px-2.5">Top bid</th>
                        <th className="text-right py-2 px-2.5">Avg CPC</th>
                        <th className="py-2 px-2.5" />
                      </tr>
                    </thead>
                    <tbody>
                      {g.keywords.map((k, ki) => (
                        <KwRow
                          key={k.id}
                          k={k}
                          onChange={(patch) =>
                            mutate((p) => Object.assign(p.campaigns[ci].adGroups[gi].keywords[ki], patch))
                          }
                          onRemove={() => mutate((p) => p.campaigns[ci].adGroups[gi].keywords.splice(ki, 1))}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    mutate((p) =>
                      p.campaigns[ci].adGroups[gi].keywords.push({
                        id: `k_${Math.random().toString(36).slice(2, 9)}`,
                        keyword: "",
                        volume: null,
                        low: null,
                        high: null,
                      })
                    )
                  }
                  className="btn-secondary text-xs py-1.5 px-3 gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add keyword</span>
                </button>
              </div>
            ))}

            <button
              type="button"
              onClick={() =>
                mutate((p) =>
                  p.campaigns[ci].adGroups.push({
                    id: `g_${Math.random().toString(36).slice(2, 9)}`,
                    name: "New ad group",
                    keywords: [],
                  })
                )
              }
              className="btn-secondary text-xs py-2 px-4 gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Ad Group</span>
            </button>
          </div>
        ))}
      </section>
    </div>
  );
}

function KwRow({
  k,
  onChange,
  onRemove,
}: {
  k: Keyword;
  onChange: (p: Partial<Keyword>) => void;
  onRemove: () => void;
}) {
  const parseNum = (v: string): number | null =>
    v.trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v);
  const avg = kwCpc(k);
  return (
    <tr className="border-b border-line">
      <td className="py-1.5 px-2">
        <input
          className="input-field py-1.5 px-2.5 min-w-[220px]"
          aria-label="Keyword"
          value={k.keyword}
          onChange={(e) => onChange({ keyword: e.target.value })}
        />
      </td>
      <td className="py-1.5 px-2 text-right">
        <input
          type="number"
          min={0}
          className="input-field py-1.5 px-2 w-28 text-right inline-block"
          aria-label="Volume"
          value={k.volume ?? ""}
          onChange={(e) => onChange({ volume: parseNum(e.target.value) })}
        />
      </td>
      <td className="py-1.5 px-2 text-right">
        <input
          type="number"
          min={0}
          step="any"
          className="input-field py-1.5 px-2 w-24 text-right inline-block"
          aria-label="Low bid"
          value={k.low ?? ""}
          onChange={(e) => onChange({ low: parseNum(e.target.value) })}
        />
      </td>
      <td className="py-1.5 px-2 text-right">
        <input
          type="number"
          min={0}
          step="any"
          className="input-field py-1.5 px-2 w-24 text-right inline-block"
          aria-label="Top bid"
          value={k.high ?? ""}
          onChange={(e) => onChange({ high: parseNum(e.target.value) })}
        />
      </td>
      <td className={`py-1.5 px-2.5 text-right font-bold ${hasBid(k) ? "text-ink" : "text-sub"}`}>
        {avg === null ? "no bid" : avg}
      </td>
      <td className="py-1.5 px-2 text-right">
        <button
          type="button"
          onClick={onRemove}
          className="text-xs font-bold text-danger hover:underline cursor-pointer"
        >
          Remove
        </button>
      </td>
    </tr>
  );
}

function CplChart({ rows, cur, colorOf }: { rows: GroupRow[]; cur: string; colorOf: Map<string, string> }) {
  const [tip, setTip] = useState<{ x: number; y: number; r: GroupRow } | null>(null);
  const data = rows.filter((r) => r.cpl !== null).sort((a, b) => (a.cpl as number) - (b.cpl as number));
  if (!data.length) return <p className="text-xs text-sub">No ad groups with bid data yet.</p>;
  const rowH = 38;
  const W = 760;
  const left = Math.min(240, Math.max(110, Math.max(...data.map((d) => d.groupName.length)) * 7.4));
  const right = 90;
  const max = Math.max(...data.map((d) => d.cpl as number));
  const H = data.length * rowH + 8;
  const x = (v: number) => left + (v / max) * (W - left - right);

  return (
    <div className="relative" onMouseLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img">
        {data.map((d, i) => (
          <g
            key={d.groupId}
            transform={`translate(0 ${4 + i * rowH})`}
            onMouseMove={(e) => {
              const b = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
              setTip({ x: e.clientX - b.left + 12, y: e.clientY - b.top + 12, r: d });
            }}
          >
            <rect x={0} y={0} width={W} height={rowH} fill="transparent" />
            <text
              x={left - 10}
              y={rowH / 2}
              textAnchor="end"
              dominantBaseline="middle"
              fontSize={13}
              fill="currentColor"
            >
              {d.groupName}
            </text>
            <rect
              x={left}
              y={7}
              height={rowH - 14}
              rx={6}
              width={Math.max(3, x(d.cpl as number) - left)}
              fill={colorOf.get(d.groupId)}
            />
            <text
              x={x(d.cpl as number) + 8}
              y={rowH / 2}
              dominantBaseline="middle"
              fontSize={13}
              fontWeight={700}
              fill="currentColor"
            >
              {money(d.cpl, cur)}
            </text>
          </g>
        ))}
      </svg>
      {tip && (
        <div
          className="absolute pointer-events-none bg-white border-1.5 border-ink rounded-lg p-3 text-xs z-20"
          style={{ left: Math.min(tip.x, 520), top: tip.y }}
        >
          <div className="font-extrabold text-ink mb-1">{tip.r.groupName}</div>
          <div>Searches / mo: {num(tip.r.volume)}</div>
          <div>Avg CPC: {money(tip.r.cpc, cur, 2)}</div>
          <div>CPL: {money(tip.r.cpl, cur, 2)}</div>
          <div>Daily budget: {money(tip.r.dailyBudget, cur)}</div>
        </div>
      )}
    </div>
  );
}

export default KeywordPlanner;
