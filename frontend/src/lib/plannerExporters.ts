import { buildRows, kwCpc, money, summarise, AllocMode, CpcMethod, Plan } from "./plannerCalc";

type Opts = { plan: Plan; method: CpcMethod; mode: AllocMode; manual: Record<string, number> };

const slug = (s: string) =>
  (s || "ads-plan").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "ads-plan";

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function fileBase(plan: Plan) {
  return `${slug(plan.brief.business || plan.brief.niche)}-google-ads-plan`;
}

export function exportCsv({ plan }: Opts) {
  const cur = plan.brief.currency;
  const esc = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [["Campaign", "Ad group", "Keyword", "Currency", "Volume", "Low bid", "Top bid", "Avg CPC"].join(",")];
  for (const c of plan.campaigns)
    for (const g of c.adGroups)
      for (const k of g.keywords)
        lines.push([c.name, g.name, k.keyword, cur, k.volume, k.low, k.high, kwCpc(k)].map(esc).join(","));
  save(new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" }), `${fileBase(plan)}.csv`);
}

export async function exportXlsx({ plan, method, mode, manual }: Opts) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const cur = plan.brief.currency;
  const rows = buildRows(plan, method, mode, manual);
  const s = summarise(plan, rows, method);
  const k = plan.brief.clicksPerLead;
  const yellow = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFFFC61A" } };
  const grey = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFF5F5F5" } };

  const ws = wb.addWorksheet("Keyword Research");
  ws.columns = [
    { width: 30 },
    { width: 28 },
    { width: 46 },
    { width: 10 },
    { width: 10 },
    { width: 10 },
    { width: 10 },
    { width: 12 },
  ];
  ws.mergeCells("A1:H1");
  ws.getCell("A1").value = "Example Agency · Keyword Research & Ads Budget Report";
  ws.getCell("A1").font = { bold: true, size: 16 };
  ws.getCell("A2").value = `${plan.brief.business || plan.brief.niche} | ${plan.brief.locations.join(", ")}`;
  if (plan.source === "sample") {
    ws.getCell("A3").value = "Sample numbers, not Keyword Planner data.";
    ws.getCell("A3").font = { italic: true, color: { argb: "FFB00020" } };
  }
  const head = ws.addRow(["Campaign", "Ad group", "Keywords", "Currency", "Volume", "Low bid", "Top bid", "Avg CPC"]);
  head.font = { bold: true };
  head.eachCell((c) => (c.fill = yellow));
  for (const c of plan.campaigns) {
    for (const g of c.adGroups) {
      g.keywords.forEach((kw, i) => {
        const avg = kwCpc(kw);
        const r = ws.addRow([
          i === 0 ? c.name : "",
          i === 0 ? g.name : "",
          kw.keyword,
          cur,
          kw.volume,
          kw.low,
          kw.high,
          avg ?? "N/A",
        ]);
        if (avg === null) r.getCell(8).font = { color: { argb: "FF999999" } };
      });
      const row = rows.find((x) => x.groupId === g.id);
      const label = (t: string, v: number | string | null) => {
        const r = ws.addRow(["", "", "", t, "", "", "", v ?? "N/A"]);
        r.font = { bold: true };
        r.eachCell((cc) => (cc.fill = grey));
      };
      label("Avg. CPC", row?.cpc ?? null);
      label(`Cost of ${k} clicks`, row?.cpl ?? null);
      label(`Expected 1 lead from every ${k} clicks`, row?.cpl ?? null);
      ws.addRow([]);
    }
  }

  const bp = wb.addWorksheet("Budget Plan");
  bp.columns = [
    { width: 30 },
    { width: 28 },
    { width: 12 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
  ];
  bp.addRow(["Client budget", money(plan.brief.budgetAmount, cur), plan.brief.budgetPeriod]).font = { bold: true };
  bp.addRow(["Daily budget", s.dailyBudget]);
  bp.addRow(["Target leads per day", plan.brief.leadsPerDay]);
  bp.addRow(["Daily budget needed for target", s.dailyNeeded ?? "N/A"]);
  bp.addRow(["Leads per day at client budget", s.leadsAtBudget ?? "N/A"]);
  bp.addRow([`Allocation: ${mode}`]);
  bp.addRow([]);
  const bh = bp.addRow(["Campaign", "Ad group", "Share", "Daily budget", "Avg CPC", "CPL", "Clicks / day", "Leads / day"]);
  bh.font = { bold: true };
  bh.eachCell((c) => (c.fill = yellow));
  for (const r of rows)
    bp.addRow([
      r.campaignName,
      r.groupName,
      Math.round(r.share * 10000) / 10000,
      r.dailyBudget,
      r.cpc ?? "N/A",
      r.cpl ?? "N/A",
      r.clicksPerDay ?? "N/A",
      r.leadsPerDay ?? "N/A",
    ]);
  bp.getColumn(3).numFmt = "0.0%";

  const buf = await wb.xlsx.writeBuffer();
  save(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `${fileBase(plan)}.xlsx`,
  );
}

export async function exportPdf({ plan, method, mode, manual }: Opts) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const cur = plan.brief.currency;
  const rows = buildRows(plan, method, mode, manual);
  const s = summarise(plan, rows, method);
  const W = doc.internal.pageSize.getWidth();
  const m = 40;
  const m2 = (n: number | null, d = 0) =>
    n === null
      ? "n/a"
      : money(n, cur, d).replace(/[^\x20-\x7E]/g, (c) => (c === "₹" ? "Rs " : c === "€" ? "EUR " : c === "£" ? "GBP " : ""));

  doc.setFillColor(17, 16, 19);
  doc.rect(0, 0, W, 110, "F");
  doc.setFillColor(255, 198, 26);
  doc.roundedRect(m, 24, 178, 18, 9, 9, "F");
  doc.setTextColor(17, 16, 19);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text("Example Agency · GOOGLE ADS PLAN", m + 10, 36);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(22);
  doc.text(plan.brief.business || plan.brief.niche || "Campaign plan", m, 74);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(
    [plan.brief.niche, plan.brief.locations.join(", ")].filter(Boolean).join("  |  ") +
      `  |  ${new Date(plan.generatedAt).toLocaleDateString("en-GB")}`,
    m,
    94,
  );

  let y = 134;
  doc.setTextColor(17, 16, 19);
  const tiles: [string, string][] = [
    ["Average CPC", m2(s.cpc, 2)],
    ["Cost per lead", m2(s.cpl, 2)],
    ["Daily budget needed", m2(s.dailyNeeded)],
    ["Client daily budget", m2(s.dailyBudget)],
    ["Leads/day at budget", s.leadsAtBudget === null ? "n/a" : String(s.leadsAtBudget)],
  ];
  const tw = (W - 2 * m - 4 * 8) / 5;
  tiles.forEach(([l, v], i) => {
    const x = m + i * (tw + 8);
    doc.setFillColor(i === 2 ? 255 : 245, i === 2 ? 198 : 245, i === 2 ? 26 : 245);
    doc.roundedRect(x, y, tw, 56, 8, 8, "F");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(l, x + 8, y + 16);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(v, x + 8, y + 38);
  });
  y += 76;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const target = s.leadsAtBudget !== null && s.leadsAtBudget >= s.targetLeads;
  doc.text(
    target
      ? `The client budget covers the target of ${s.targetLeads} leads per day.`
      : `The client budget buys about ${s.leadsAtBudget ?? 0} leads per day against a target of ${s.targetLeads}.`,
    m,
    y,
  );
  y += 14;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text(`Budget split (${mode})`, m, y + 10);
  autoTable(doc, {
    startY: y + 18,
    margin: { left: m, right: m },
    head: [["Campaign", "Ad group", "Share", "Daily", "CPC", "CPL", "Leads/day"]],
    body: rows.map((r) => [
      r.campaignName,
      r.groupName,
      `${(r.share * 100).toFixed(1)}%`,
      m2(r.dailyBudget),
      m2(r.cpc, 2),
      m2(r.cpl, 2),
      r.leadsPerDay === null ? "n/a" : String(r.leadsPerDay),
    ]),
    headStyles: { fillColor: [255, 198, 26], textColor: [0, 0, 0] },
    styles: { fontSize: 8.5, cellPadding: 5 },
  });

  for (const c of plan.campaigns) {
    for (const g of c.adGroups) {
      doc.addPage();
      const yy = 50;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(120, 120, 130);
      doc.text(c.name.toUpperCase(), m, yy);
      doc.setTextColor(17, 16, 19);
      doc.setFontSize(15);
      doc.text(g.name, m, yy + 20);
      const row = rows.find((x) => x.groupId === g.id);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(
        `Avg CPC ${m2(row?.cpc ?? null, 2)}  |  CPL ${m2(row?.cpl ?? null, 2)}  |  Daily budget ${m2(row?.dailyBudget ?? 0)}  |  Leads/day ${row?.leadsPerDay ?? "n/a"}`,
        m,
        yy + 36,
      );
      autoTable(doc, {
        startY: yy + 48,
        margin: { left: m, right: m },
        head: [["Keyword", "Volume", "Low", "Top", "Avg CPC"]],
        body: g.keywords.map((k) => [k.keyword, k.volume ?? "n/a", m2(k.low, 2), m2(k.high, 2), m2(kwCpc(k), 2)]),
        headStyles: { fillColor: [17, 16, 19], textColor: [255, 198, 26] },
        styles: { fontSize: 8.5, cellPadding: 4 },
      });
    }
  }
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(130, 130, 140);
    doc.text("Example Agency Performance Marketing · spendflow.example.com", m, doc.internal.pageSize.getHeight() - 20);
    doc.text(`Page ${p} of ${pages}`, W - m - 50, doc.internal.pageSize.getHeight() - 20);
  }
  doc.save(`${fileBase(plan)}.pdf`);
}
