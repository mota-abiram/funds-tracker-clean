import {
  ClientReportData,
  UntouchedFundsReportData,
  DigestReportData,
  ClientMonthlyReportData,
} from "./reportTemplates";
import { EXAMPLE_AGENCY_LOGO_JPG_BASE64 } from "./logoBase64";

// Format currency for Type-1 PDF font compatibility (Helvetica standard charset)
function formatCurrency(val: number | null | undefined): string {
  if (val === null || val === undefined) return "INR 0";
  return "INR " + Math.round(val).toLocaleString("en-IN");
}

function escapeText(str: string): string {
  if (!str) return "";
  return str
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/₹/g, "INR ");
}

/**
 * Lightweight, zero-dependency, pure-vector PDF document engine.
 * Generates ISO 32000-1 (PDF-1.4) multi-page documents with exact RGB palettes and vector shapes.
 */
class PdfDocument {
  private pages: string[] = [""];
  private currentPage = 0;
  public width = 595.28; // Standard A4 width in points
  public height = 841.89; // Standard A4 height in points

  public get pageCount(): number {
    return this.pages.length;
  }

  public get pageIndex(): number {
    return this.currentPage;
  }

  public addPage(): void {
    this.pages.push("");
    this.currentPage = this.pages.length - 1;
  }

  public setPage(index: number): void {
    if (index >= 0 && index < this.pages.length) {
      this.currentPage = index;
    }
  }

  // Top-down coordinate converter (intuitive 0 at top to 841.89 at bottom)
  private top(y: number): number {
    return this.height - y;
  }

  // Draw rectangle with fill, stroke, stroke width
  public rect(
    x: number,
    y: number,
    w: number,
    h: number,
    fillColor?: string | null,
    strokeColor?: string | null,
    strokeWidth: number = 1
  ): void {
    const pdfY = this.top(y + h);
    let op = "";
    if (fillColor) {
      op += `${fillColor} rg\n`;
    }
    if (strokeColor) {
      op += `${strokeColor} RG\n${strokeWidth.toFixed(2)} w\n`;
    }
    op += `${x.toFixed(2)} ${pdfY.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re\n`;
    if (fillColor && strokeColor) {
      op += "B\n";
    } else if (fillColor) {
      op += "f\n";
    } else if (strokeColor) {
      op += "S\n";
    }
    this.pages[this.currentPage] += op;
  }

  // Draw crisp text
  public text(
    str: string,
    x: number,
    y: number,
    font: "/F1" | "/F2" = "/F1",
    size: number = 10,
    fillColor: string = "0 0 0"
  ): void {
    const pdfY = this.top(y);
    const clean = escapeText(str);
    this.pages[this.currentPage] += `BT ${font} ${size.toFixed(2)} Tf ${fillColor} rg ${x.toFixed(2)} ${pdfY.toFixed(2)} Td (${clean}) Tj ET\n`;
  }

  // Draw horizontal rule
  public hline(
    x: number,
    y: number,
    w: number,
    strokeColor: string = "0.898 0.906 0.922",
    strokeWidth: number = 1
  ): void {
    const pdfY = this.top(y);
    this.pages[this.currentPage] += `${strokeColor} RG\n${strokeWidth.toFixed(2)} w\n${x.toFixed(2)} ${pdfY.toFixed(2)} m ${(x + w).toFixed(2)} ${pdfY.toFixed(2)} l S\n`;
  }

  public image(x: number, y: number, w: number, h: number): void {
    const pdfY = this.top(y + h);
    this.pages[this.currentPage] += `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${pdfY.toFixed(2)} cm /Im1 Do Q\n`;
  }

  // Compile full binary multi-page PDF compliant with ISO 32000-1
  public toBuffer(): Buffer {
    const N = this.pages.length;

    const font1Id = 3;
    const font2Id = 4;
    const imageId = 5;

    const font1Obj = `${font1Id} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`;
    const font2Obj = `${font2Id} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`;

    const imgBuf = Buffer.from(EXAMPLE_AGENCY_LOGO_JPG_BASE64, "base64");
    const imgHeadStr = `${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width 240 /Height 240 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBuf.length} >>\nstream\n`;
    const imgFootStr = `\nendstream\nendobj\n`;

    const pageObjIds: number[] = [];
    const pageAndContentChunks: (Buffer | string)[] = [];
    const pageAndContentLengths: number[] = [];

    for (let i = 0; i < N; i++) {
      const pageId = 6 + i * 2;
      const contentId = 6 + i * 2 + 1;
      pageObjIds.push(pageId);

      const contentBuf = Buffer.from(this.pages[i]);
      const pageObj = `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 ${font1Id} 0 R /F2 ${font2Id} 0 R >> /XObject << /Im1 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`;
      const contentHead = `${contentId} 0 obj\n<< /Length ${contentBuf.length} >>\nstream\n`;
      const contentFoot = `\nendstream\nendobj\n`;

      pageAndContentChunks.push(pageObj);
      pageAndContentLengths.push(Buffer.byteLength(pageObj));

      pageAndContentChunks.push(contentHead);
      pageAndContentLengths.push(Buffer.byteLength(contentHead));

      pageAndContentChunks.push(contentBuf);
      pageAndContentLengths.push(contentBuf.length);

      pageAndContentChunks.push(contentFoot);
      pageAndContentLengths.push(Buffer.byteLength(contentFoot));
    }

    const obj1 = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
    const obj2 = `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${N} >>\nendobj\n`;

    const totalObjectsCount = 1 + 5 + N * 2;
    const offsets: number[] = [0];
    let offset = 9; // "%PDF-1.4\n"

    offsets.push(offset);
    offset += Buffer.byteLength(obj1);

    offsets.push(offset);
    offset += Buffer.byteLength(obj2);

    offsets.push(offset);
    offset += Buffer.byteLength(font1Obj);

    offsets.push(offset);
    offset += Buffer.byteLength(font2Obj);

    offsets.push(offset);
    offset += Buffer.byteLength(imgHeadStr) + imgBuf.length + Buffer.byteLength(imgFootStr);

    for (let i = 0; i < N; i++) {
      const pIdx = i * 4;
      offsets.push(offset);
      offset += pageAndContentLengths[pIdx];

      offsets.push(offset);
      offset += pageAndContentLengths[pIdx + 1] + pageAndContentLengths[pIdx + 2] + pageAndContentLengths[pIdx + 3];
    }

    const startxref = offset;
    let xref = `xref\n0 ${totalObjectsCount}\n0000000000 65535 f \n`;
    for (let i = 1; i < totalObjectsCount; i++) {
      xref += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    }
    const trailer = `trailer\n<< /Size ${totalObjectsCount} /Root 1 0 R >>\nstartxref\n${startxref}\n%%EOF\n`;

    const bufParts: Buffer[] = [
      Buffer.from("%PDF-1.4\n"),
      Buffer.from(obj1),
      Buffer.from(obj2),
      Buffer.from(font1Obj),
      Buffer.from(font2Obj),
      Buffer.from(imgHeadStr),
      imgBuf,
      Buffer.from(imgFootStr),
      ...pageAndContentChunks.map((c) => (Buffer.isBuffer(c) ? c : Buffer.from(c))),
      Buffer.from(xref),
      Buffer.from(trailer),
    ];

    return Buffer.concat(bufParts);
  }
}

// Draw standardized footer across all generated pages
function drawAllFooters(doc: PdfDocument, subtitle: string, brandYellow: string, ink: string): void {
  const total = doc.pageCount;
  for (let p = 0; p < total; p++) {
    doc.setPage(p);
    doc.rect(0, 815, 595.28, 26.89, ink, null);
    doc.text(
      `Example Agency Agency Funds Tracker • ${subtitle}`,
      36,
      831,
      "/F1",
      7.5,
      "0.8 0.8 0.8"
    );
    doc.text(
      `Page ${p + 1} of ${total}`,
      280,
      831,
      "/F2",
      7.5,
      "0.9 0.9 0.9"
    );
    doc.text("Confidential & Proprietary", 475, 831, "/F2", 7.5, brandYellow);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Client Alert PDF Report (Critical / Warning)
// ─────────────────────────────────────────────────────────────────────────────
export function buildClientAlertPdf(data: ClientReportData): Buffer {
  const doc = new PdfDocument();
  const isCrit = data.severity === "critical";

  // Palette definitions
  const ink = "0.067 0.094 0.153"; // #111827
  const brandYellow = "1.0 0.776 0.102"; // #ffc61a
  const metaBlue = "0.031 0.400 1.0"; // #0866FF
  const platformColor = data.platform === "google" ? brandYellow : metaBlue;
  const platformText = data.platform === "google" ? "0 0 0" : "1 1 1";
  const platformLabel = data.platform === "google" ? "Google Ads" : "Meta Ads";

  const statusColor = isCrit ? "0.863 0.149 0.149" : "0.961 0.620 0.043"; // red vs amber
  const statusBg = isCrit ? "0.996 0.949 0.949" : "1.0 0.984 0.922";

  const depletionDate = new Date(Date.now() + data.daysRemaining * 86400000).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const recommendedRefill =
    data.accountType === "postpaid"
      ? null
      : Math.max(0, data.dailyBudget * 30 - (data.availableFunds || 0));

  // ── Page 1: Overview, KPIs, Charts & Top Campaigns ────────────────────────
  // 1. Top Header Banner (Ink Black #111827)
  doc.rect(0, 0, 595.28, 70, ink, null);
  doc.rect(36, 12, 46, 46, "0 0 0", brandYellow, 1.5);
  doc.image(38, 14, 42, 42);
  // Yellow Brand Badge
  doc.rect(92, 14, 160, 16, brandYellow, ink, 1);
  doc.text("Example Agency AGENCY REPORT", 98, 25, "/F2", 8, "0 0 0");
  // Header title & timestamp
  doc.text(`Budget & Runway Alert: ${data.clientName}`, 92, 50, "/F2", 14, "1 1 1");
  doc.text(data.date, 460, 50, "/F1", 9, "0.7 0.7 0.7");

  // 2. Alert Severity Banner
  doc.rect(36, 82, 523.28, 40, statusBg, statusColor, 1.5);
  doc.rect(48, 91, 100, 22, statusColor, null);
  doc.text(isCrit ? "CRITICAL ALERT" : "WARNING ALERT", 54, 106, "/F2", 9, "1 1 1");
  doc.text(
    `${data.daysRemaining} Days Runway Remaining — Depletion Projected for ${depletionDate}`,
    158,
    106,
    "/F2",
    10,
    statusColor
  );

  // 3. Platform & Client Subhead
  doc.rect(36, 132, 70, 16, platformColor, ink, 1);
  doc.text(platformLabel, 44, 143, "/F2", 8.5, platformText);
  doc.text(
    `Account Model: ${data.accountType.toUpperCase()} | Assigned Directive for Accounts Team`,
    115,
    143,
    "/F1",
    9,
    "0.4 0.4 0.4"
  );

  // 4. Financial KPI 4-Card Row with Visual Micro-Gauges
  const kpis = [
    {
      title: "AVAILABLE FUNDS",
      val: data.accountType === "postpaid" ? "Unlimited" : formatCurrency(data.availableFunds),
      pct: Math.min(100, Math.max(10, Math.round(((data.availableFunds || 0) / Math.max(data.availableFunds || 1, recommendedRefill || 1, 1)) * 100))),
      color: platformColor,
    },
    {
      title: "DAILY BURN RATE",
      val: `${formatCurrency(data.dailyBudget)}/d`,
      pct: Math.min(100, Math.max(15, Math.round(((data.dailyBudget * 10) / Math.max(data.availableFunds || 1, 1)) * 100))),
      color: ink,
    },
    {
      title: "DEPLETION DATE",
      val: depletionDate,
      pct: Math.min(100, Math.max(10, Math.round((data.daysRemaining / 10) * 100))),
      color: statusColor,
    },
    {
      title: "30D REFILL REQUIRED",
      val: recommendedRefill !== null ? formatCurrency(recommendedRefill) : "Invoiced Postpaid",
      pct: 100,
      color: "0.863 0.149 0.149",
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = 36 + idx * (122 + 11.76);
    doc.rect(x, 158, 122, 54, "0.976 0.980 0.984", "0.8 0.8 0.8", 1);
    doc.text(kpi.title, x + 8, 172, "/F2", 7.5, "0.4 0.4 0.4");
    doc.text(kpi.val, x + 8, 192, "/F2", 9.5, ink);
    // Micro visual gauge
    doc.rect(x + 8, 200, 106, 4, "0.9 0.9 0.9", null);
    doc.rect(x + 8, 200, (106 * kpi.pct) / 100, 4, kpi.color, null);
  });

  // 5. Visual Runway Countdown Gauge
  doc.rect(36, 222, 523.28, 48, "1 1 1", ink, 1.5);
  doc.text("RUNWAY EXHAUSTION COUNTDOWN GAUGE", 48, 235, "/F2", 8.5, ink);
  doc.text("0d (Exhaustion)", 48, 246, "/F2", 7, "0.863 0.149 0.149");
  doc.text("5d (Critical)", 200, 246, "/F2", 7, "0.863 0.149 0.149");
  doc.text("10d (Warning)", 360, 246, "/F2", 7, "0.961 0.620 0.043");
  doc.text("10d+ (Safe)", 500, 246, "/F2", 7, "0.082 0.502 0.239");

  // Gauge bar
  doc.rect(48, 250, 499.28, 10, "0.9 0.9 0.9", null);
  const runwayW = Math.min(499.28, Math.max(20, (499.28 * data.daysRemaining) / 10));
  doc.rect(48, 250, runwayW, 10, statusColor, ink, 1);

  // 6. Visual Graph: Capital Balance vs 30-Day Top-Up Required Bar Chart
  doc.rect(36, 280, 523.28, 100, "0.976 0.980 0.984", ink, 1.5);
  doc.text("CAPITAL BALANCE VS. 30-DAY TOP-UP REQUIREMENT (VISUAL COMPARISON)", 48, 296, "/F2", 9, ink);

  const maxVal = Math.max(data.availableFunds || 0, recommendedRefill || 1, data.monthlySpend || 1, 1);

  // Bar 1: Available Funds
  doc.text("Available Wallet", 48, 318, "/F1", 8.5, "0.3 0.3 0.3");
  doc.rect(170, 308, 260, 14, "0.9 0.9 0.9", null);
  const w1 = Math.min(260, Math.max(12, Math.round((((data.availableFunds || 0)) / maxVal) * 260)));
  doc.rect(170, 308, w1, 14, platformColor, ink, 1);
  doc.text(formatCurrency(data.availableFunds), 440, 318, "/F2", 8.5, ink);

  // Bar 2: 30-Day Refill
  doc.text("30d Refill Needed", 48, 342, "/F2", 8.5, "0.863 0.149 0.149");
  doc.rect(170, 332, 260, 14, "0.9 0.9 0.9", null);
  const w2 = Math.min(260, Math.max(12, Math.round(((recommendedRefill || 0) / maxVal) * 260)));
  doc.rect(170, 332, w2, 14, "0.863 0.149 0.149", ink, 1);
  doc.text(recommendedRefill !== null ? formatCurrency(recommendedRefill) : "N/A", 440, 342, "/F2", 8.5, "0.863 0.149 0.149");

  // Bar 3: Monthly Spend
  doc.text("Month Total Spend", 48, 366, "/F1", 8.5, "0.3 0.3 0.3");
  doc.rect(170, 356, 260, 14, "0.9 0.9 0.9", null);
  const w3 = Math.min(260, Math.max(12, Math.round(((data.monthlySpend || 0) / maxVal) * 260)));
  doc.rect(170, 356, w3, 14, ink, ink, 1);
  doc.text(formatCurrency(data.monthlySpend), 440, 366, "/F2", 8.5, ink);

  // Directives Renderer Helper
  const drawDirectivesCard = (startY: number) => {
    doc.rect(36, startY, 523.28, 85, "0.98 0.98 0.98", "0.8 0.8 0.8", 1);
    doc.text("ASSIGNED ACCOUNT CONTACTS & DIRECTIVES", 48, startY + 15, "/F2", 8.5, ink);

    const am = data.alertContacts?.accountManager || "Unassigned";
    const pod = data.alertContacts?.podManager || "Unassigned";
    const mark = data.alertContacts?.performanceMarketer || "Unassigned";

    doc.text(`Account Manager: ${am}`, 48, startY + 32, "/F2", 8, ink);
    doc.text(`Pod Manager: ${pod}`, 220, startY + 32, "/F2", 8, ink);
    doc.text(`Marketer: ${mark}`, 390, startY + 32, "/F2", 8, ink);

    doc.hline(48, startY + 40, 499.28, "0.9 0.9 0.9", 0.5);
    doc.text(
      `DIRECTIVE: Accounts team must issue a top-up invoice of ${
        recommendedRefill !== null ? formatCurrency(recommendedRefill) : "30-day requirement"
      } before ${depletionDate}.`,
      48,
      startY + 54,
      "/F2",
      8,
      "0.863 0.149 0.149"
    );
    doc.text(
      "Performance team must monitor ad pacing to ensure advertising continues without interruption.",
      48,
      startY + 68,
      "/F1",
      8,
      "0.4 0.4 0.4"
    );
  };

  const campaigns = data.campaigns || [];
  const maxCampSpend = Math.max(...campaigns.map((c) => c.spent), 1);

  if (campaigns.length <= 6) {
    // ── Single-page layout for campaigns <= 6 ───────────────────────────────
    let yPos = 390;
    if (campaigns.length > 0) {
      const tableHeight = 44 + campaigns.length * 26 + 6;
      doc.rect(36, yPos, 523.28, tableHeight, "1 1 1", ink, 1.5);
      doc.text("ACTIVE CAMPAIGN SPEND & RESULTS BREAKDOWN", 48, yPos + 16, "/F2", 9, ink);

      // Table Header
      doc.rect(48, yPos + 26, 499.28, 16, "0.95 0.95 0.95", null);
      doc.text("CAMPAIGN NAME", 52, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("SPEND & SHARE", 260, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("CLICKS", 370, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("CTR", 430, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("CONVERSIONS", 480, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");

      campaigns.forEach((c, idx) => {
        const rowY = yPos + 46 + idx * 26;
        const cName = c.name.length > 28 ? c.name.slice(0, 26) + ".." : c.name;
        doc.text(cName, 52, rowY + 12, "/F1", 8, ink);

        // Spend text + mini visual bar
        doc.text(formatCurrency(c.spent), 260, rowY + 12, "/F2", 8, ink);
        doc.rect(260, rowY + 15, 80, 3, "0.9 0.9 0.9", null);
        doc.rect(260, rowY + 15, (80 * c.spent) / maxCampSpend, 3, platformColor, null);

        doc.text(c.clicks.toLocaleString("en-IN"), 370, rowY + 12, "/F1", 8, "0.4 0.4 0.4");
        doc.text(`${c.ctr}%`, 430, rowY + 12, "/F1", 8, "0.4 0.4 0.4");
        doc.text(c.conversions.toString(), 495, rowY + 12, "/F2", 8.5, "0.082 0.502 0.239");
        doc.hline(48, rowY + 22, 499.28, "0.92 0.92 0.92", 0.5);
      });

      yPos += tableHeight + 14;
    }

    drawDirectivesCard(yPos);
  } else {
    // ── Multi-page layout: Page 1 holds top 6, Page 2+ continues cleanly ────
    const page1Campaigns = campaigns.slice(0, 6);
    const tableHeight1 = 44 + page1Campaigns.length * 26 + 6;
    doc.rect(36, 390, 523.28, tableHeight1, "1 1 1", ink, 1.5);
    doc.text("ACTIVE CAMPAIGN SPEND & RESULTS BREAKDOWN (PAGE 1)", 48, 406, "/F2", 9, ink);

    doc.rect(48, 416, 499.28, 16, "0.95 0.95 0.95", null);
    doc.text("CAMPAIGN NAME", 52, 428, "/F2", 7.5, "0.3 0.3 0.3");
    doc.text("SPEND & SHARE", 260, 428, "/F2", 7.5, "0.3 0.3 0.3");
    doc.text("CLICKS", 370, 428, "/F2", 7.5, "0.3 0.3 0.3");
    doc.text("CTR", 430, 428, "/F2", 7.5, "0.3 0.3 0.3");
    doc.text("CONVERSIONS", 480, 428, "/F2", 7.5, "0.3 0.3 0.3");

    page1Campaigns.forEach((c, idx) => {
      const rowY = 436 + idx * 26;
      const cName = c.name.length > 28 ? c.name.slice(0, 26) + ".." : c.name;
      doc.text(cName, 52, rowY + 12, "/F1", 8, ink);

      doc.text(formatCurrency(c.spent), 260, rowY + 12, "/F2", 8, ink);
      doc.rect(260, rowY + 15, 80, 3, "0.9 0.9 0.9", null);
      doc.rect(260, rowY + 15, (80 * c.spent) / maxCampSpend, 3, platformColor, null);

      doc.text(c.clicks.toLocaleString("en-IN"), 370, rowY + 12, "/F1", 8, "0.4 0.4 0.4");
      doc.text(`${c.ctr}%`, 430, rowY + 12, "/F1", 8, "0.4 0.4 0.4");
      doc.text(c.conversions.toString(), 495, rowY + 12, "/F2", 8.5, "0.082 0.502 0.239");
      doc.hline(48, rowY + 22, 499.28, "0.92 0.92 0.92", 0.5);
    });

    // Continuation pages (Page 2, 3...)
    let remaining = campaigns.slice(6);
    while (remaining.length > 0) {
      doc.addPage();
      const currentBatch = remaining.slice(0, 18);
      remaining = remaining.slice(18);

      // Header Banner on continuation page
      doc.rect(0, 0, 595.28, 60, ink, null);
      doc.rect(36, 10, 40, 40, "0 0 0", brandYellow, 1.5);
      doc.image(38, 12, 36, 36);
      doc.rect(86, 10, 160, 15, brandYellow, ink, 1);
      doc.text("Example Agency AGENCY REPORT", 92, 21, "/F2", 8, "0 0 0");
      doc.text(`${data.clientName} — Campaign Audit (Continued)`, 86, 46, "/F2", 12, "1 1 1");
      doc.text(data.date, 460, 46, "/F1", 9, "0.7 0.7 0.7");

      // Table Card Container
      const contHeight = 44 + currentBatch.length * 26 + 6;
      doc.rect(36, 70, 523.28, contHeight, "1 1 1", ink, 1.5);
      doc.text("ACTIVE CAMPAIGN SPEND & RESULTS BREAKDOWN (CONTINUED)", 48, 86, "/F2", 9, ink);

      // Column Headers matching page 1
      doc.rect(48, 96, 499.28, 16, "0.95 0.95 0.95", null);
      doc.text("CAMPAIGN NAME", 52, 108, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("SPEND & SHARE", 260, 108, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("CLICKS", 370, 108, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("CTR", 430, 108, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("CONVERSIONS", 480, 108, "/F2", 7.5, "0.3 0.3 0.3");

      currentBatch.forEach((c, idx) => {
        const rowY = 116 + idx * 26;
        const cName = c.name.length > 28 ? c.name.slice(0, 26) + ".." : c.name;
        doc.text(cName, 52, rowY + 12, "/F1", 8, ink);

        doc.text(formatCurrency(c.spent), 260, rowY + 12, "/F2", 8, ink);
        doc.rect(260, rowY + 15, 80, 3, "0.9 0.9 0.9", null);
        doc.rect(260, rowY + 15, (80 * c.spent) / maxCampSpend, 3, platformColor, null);

        doc.text(c.clicks.toLocaleString("en-IN"), 370, rowY + 12, "/F1", 8, "0.4 0.4 0.4");
        doc.text(`${c.ctr}%`, 430, rowY + 12, "/F1", 8, "0.4 0.4 0.4");
        doc.text(c.conversions.toString(), 495, rowY + 12, "/F2", 8.5, "0.082 0.502 0.239");
        doc.hline(48, rowY + 22, 499.28, "0.92 0.92 0.92", 0.5);
      });

      // If this is the last batch, append directives card
      if (remaining.length === 0) {
        const dirY = 70 + contHeight + 14;
        if (dirY + 85 <= 800) {
          drawDirectivesCard(dirY);
        } else {
          doc.addPage();
          doc.rect(0, 0, 595.28, 60, ink, null);
          doc.rect(36, 10, 40, 40, "0 0 0", brandYellow, 1.5);
          doc.image(38, 12, 36, 36);
          doc.rect(86, 10, 160, 15, brandYellow, ink, 1);
          doc.text("Example Agency AGENCY REPORT", 92, 21, "/F2", 8, "0 0 0");
          doc.text(`${data.clientName} — Directives`, 86, 46, "/F2", 12, "1 1 1");
          doc.text(data.date, 460, 46, "/F1", 9, "0.7 0.7 0.7");
          drawDirectivesCard(75);
        }
      }
    }
  }

  // Draw standardized footer across all pages with Page X of Y
  drawAllFooters(doc, `${platformLabel} Audit Briefing`, brandYellow, ink);

  return doc.toBuffer();
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Untouched Funds PDF Report (> 15 Days Zero Spend)
// ─────────────────────────────────────────────────────────────────────────────
export function buildUntouchedFundsPdf(data: UntouchedFundsReportData): Buffer {
  const doc = new PdfDocument();

  const ink = "0.067 0.094 0.153"; // #111827
  const brandYellow = "1.0 0.776 0.102"; // #ffc61a
  const metaBlue = "0.031 0.400 1.0"; // #0866FF
  const platformColor = data.platform === "google" ? brandYellow : metaBlue;
  const platformText = data.platform === "google" ? "0 0 0" : "1 1 1";
  const platformLabel = data.platform === "google" ? "Google Ads" : "Meta Ads";
  const purple = "0.486 0.227 0.929"; // #7c3aed

  // 1. Top Header Banner
  doc.rect(0, 0, 595.28, 70, ink, null);
  doc.rect(36, 12, 46, 46, "0 0 0", brandYellow, 1.5);
  doc.image(38, 14, 42, 42);
  doc.rect(92, 14, 160, 16, brandYellow, ink, 1);
  doc.text("Example Agency AGENCY REPORT", 98, 25, "/F2", 8, "0 0 0");
  doc.text(`Untouched Funds Briefing: ${data.clientName}`, 92, 50, "/F2", 14, "1 1 1");
  doc.text(data.date, 460, 50, "/F1", 9, "0.7 0.7 0.7");

  // 2. Severity Banner
  doc.rect(36, 82, 523.28, 40, "0.976 0.957 1.0", purple, 1.5);
  doc.rect(48, 91, 140, 22, purple, null);
  doc.text("DORMANT CAPITAL ALERT", 54, 106, "/F2", 8.5, "1 1 1");
  doc.text(
    `Funds Sitting Untouched for ${data.daysUntouched} Consecutive Days — Zero Ad Spend Detected`,
    200,
    106,
    "/F2",
    9.5,
    purple
  );

  // 3. Platform & Client Subhead
  doc.rect(36, 132, 70, 16, platformColor, ink, 1);
  doc.text(platformLabel, 44, 143, "/F2", 8.5, platformText);
  doc.text(
    `Billing Model: ${data.accountType.toUpperCase()} | Capital Stagnancy Investigation Directive`,
    115,
    143,
    "/F1",
    9,
    "0.4 0.4 0.4"
  );

  // 4. Financial KPI Row
  const kpis = [
    { title: "UNTOUCHED WALLET", val: formatCurrency(data.availableFunds), color: purple },
    { title: "CURRENT DAILY BURN", val: "INR 0/day (Idle)", color: "0.863 0.149 0.149" },
    { title: "INACTIVE DURATION", val: `${data.daysUntouched} Days`, color: purple },
    { title: "MONTH TOTAL SPEND", val: formatCurrency(data.monthlySpend), color: ink },
  ];
  kpis.forEach((kpi, idx) => {
    const x = 36 + idx * (122 + 11.76);
    doc.rect(x, 158, 122, 54, "0.976 0.980 0.984", "0.8 0.8 0.8", 1);
    doc.text(kpi.title, x + 8, 172, "/F2", 7.5, "0.4 0.4 0.4");
    doc.text(kpi.val, x + 8, 192, "/F2", 9.5, ink);
    doc.rect(x + 8, 200, 106, 4, "0.9 0.9 0.9", null);
    doc.rect(x + 8, 200, 106, 4, kpi.color, null);
  });

  // 5. Visual Inactive Milestone Timeline Graph
  doc.rect(36, 222, 523.28, 60, "1 1 1", ink, 1.5);
  doc.text("STAGNANCY MILESTONE TIMELINE (DAYS IDLE)", 48, 237, "/F2", 8.5, ink);
  doc.text("Day 0 (Active Ad Spend)", 48, 249, "/F1", 7.5, "0.4 0.4 0.4");
  doc.text("Day 15 (Threshold Reached)", 250, 249, "/F2", 7.5, purple);
  doc.text(`Day ${data.daysUntouched} (Current Status)`, 450, 249, "/F2", 7.5, purple);

  doc.rect(48, 255, 499.28, 12, "0.9 0.9 0.9", null);
  doc.rect(48, 255, 499.28, 12, purple, ink, 1);

  // 6. Visual Graph: Dormant Capital vs Monthly Budget Scale
  doc.rect(36, 292, 523.28, 100, "0.976 0.980 0.984", ink, 1.5);
  doc.text("DORMANT CAPITAL INACTIVITY GRAPH", 48, 308, "/F2", 9, ink);

  const maxVal = Math.max(data.availableFunds, data.monthlySpend || 1, 1);

  // Bar 1: Untouched Funds
  doc.text("Untouched Balance", 48, 330, "/F2", 8.5, purple);
  doc.rect(170, 320, 260, 14, "0.9 0.9 0.9", null);
  const w1 = Math.min(260, Math.max(15, Math.round((data.availableFunds / maxVal) * 260)));
  doc.rect(170, 320, w1, 14, purple, ink, 1);
  doc.text(formatCurrency(data.availableFunds), 440, 330, "/F2", 8.5, purple);

  // Bar 2: Daily Burn
  doc.text("Daily Ad Burn", 48, 354, "/F1", 8.5, "0.3 0.3 0.3");
  doc.rect(170, 344, 260, 14, "0.9 0.9 0.9", null);
  doc.text("INR 0/d (Campaigns Stalled)", 440, 354, "/F1", 8.5, "0.863 0.149 0.149");

  // Bar 3: Monthly Spend
  doc.text("Month Total Spend", 48, 378, "/F1", 8.5, "0.3 0.3 0.3");
  doc.rect(170, 368, 260, 14, "0.9 0.9 0.9", null);
  const w3 = Math.min(260, Math.max(10, Math.round(((data.monthlySpend || 0) / maxVal) * 260)));
  doc.rect(170, 368, w3, 14, ink, ink, 1);
  doc.text(formatCurrency(data.monthlySpend), 440, 378, "/F2", 8.5, ink);

  // 7. Assigned Team Contacts & Action Directive
  doc.rect(36, 402, 523.28, 90, "0.98 0.98 0.98", "0.8 0.8 0.8", 1);
  doc.text("ASSIGNED ACCOUNT CONTACTS & DIRECTIVES", 48, 418, "/F2", 8.5, ink);

  const am = data.alertContacts?.accountManager || "Unassigned";
  const pod = data.alertContacts?.podManager || "Unassigned";
  const mark = data.alertContacts?.performanceMarketer || "Unassigned";

  doc.text(`Account Manager: ${am}`, 48, 435, "/F2", 8, ink);
  doc.text(`Pod Manager: ${pod}`, 220, 435, "/F2", 8, ink);
  doc.text(`Marketer: ${mark}`, 390, 435, "/F2", 8, ink);

  doc.hline(48, 445, 499.28, "0.9 0.9 0.9", 0.5);
  doc.text(
    "DIRECTIVE: Accounts team must confirm validity of unutilized funds deposit and verify client billing status.",
    48,
    460,
    "/F2",
    8,
    purple
  );
  doc.text(
    "Performance team must identify why campaigns have zero spend and reach out to the client to reactivate ads.",
    48,
    474,
    "/F1",
    8,
    "0.4 0.4 0.4"
  );

  // Draw standardized footer across all pages with Page X of Y
  drawAllFooters(doc, "Untouched Funds Briefing", brandYellow, ink);

  return doc.toBuffer();
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Daily Executive Digest PDF Report
// ─────────────────────────────────────────────────────────────────────────────
interface DigestTableRow {
  clientName: string;
  platform: "google" | "meta";
  severity: "critical" | "warning" | "untouched";
  daysRemaining?: number;
  daysUntouched?: number;
  accountType: string;
  availableFunds: number | null;
  dailyBudget: number;
  lead: string;
}

export function buildDailyDigestPdf(data: DigestReportData): Buffer {
  const doc = new PdfDocument();

  const ink = "0.067 0.094 0.153"; // #111827
  const brandYellow = "1.0 0.776 0.102"; // #ffc61a
  const danger = "0.863 0.149 0.149";
  const warning = "0.961 0.620 0.043";
  const purple = "0.486 0.227 0.929";

  const totalCrit = data.criticalClients.length;
  const totalWarn = data.warningClients.length;
  const totalUntouch = (data.untouchedClients || []).length;
  const totalActionable = totalCrit + totalWarn + totalUntouch;

  // 1. Top Header Banner
  doc.rect(0, 0, 595.28, 70, ink, null);
  doc.rect(36, 12, 46, 46, "0 0 0", brandYellow, 1.5);
  doc.image(38, 14, 42, 42);
  doc.rect(92, 14, 180, 16, brandYellow, ink, 1);
  doc.text("AGENCY MANAGEMENT DIGEST", 98, 25, "/F2", 8, "0 0 0");
  doc.text("Daily Budget & Runway Executive Briefing", 92, 50, "/F2", 14, "1 1 1");
  doc.text(data.dateStr, 460, 50, "/F1", 9, "0.7 0.7 0.7");

  // 2. Summary KPI Row
  const kpis = [
    { title: "TOTAL ACTIONABLE", val: totalActionable.toString(), color: ink },
    { title: "CRITICAL (<5 DAYS)", val: totalCrit.toString(), color: danger },
    { title: "WARNING (5-10 DAYS)", val: totalWarn.toString(), color: warning },
    { title: "UNTOUCHED (>15 DAYS)", val: totalUntouch.toString(), color: purple },
  ];
  kpis.forEach((kpi, idx) => {
    const x = 36 + idx * (122 + 11.76);
    doc.rect(x, 82, 122, 50, "0.976 0.980 0.984", "0.8 0.8 0.8", 1);
    doc.text(kpi.title, x + 8, 96, "/F2", 7.5, "0.4 0.4 0.4");
    doc.text(kpi.val, x + 8, 116, "/F2", 14, kpi.color);
  });

  // 3. Visual Executive Runway Distribution Bar
  doc.rect(36, 140, 523.28, 50, "1 1 1", ink, 1.5);
  doc.text("PORTFOLIO ALERT DISTRIBUTION (VISUAL HEALTH GAUGE)", 48, 154, "/F2", 8.5, ink);

  const critPct = totalActionable > 0 ? (totalCrit / totalActionable) * 100 : 0;
  const warnPct = totalActionable > 0 ? (totalWarn / totalActionable) * 100 : 0;
  const untouchPct = totalActionable > 0 ? (totalUntouch / totalActionable) * 100 : 0;

  doc.rect(48, 162, 499.28, 12, "0.9 0.9 0.9", null);
  let curX = 48;
  if (critPct > 0) {
    const w = (499.28 * critPct) / 100;
    doc.rect(curX, 162, w, 12, danger, ink, 0.5);
    curX += w;
  }
  if (warnPct > 0) {
    const w = (499.28 * warnPct) / 100;
    doc.rect(curX, 162, w, 12, warning, ink, 0.5);
    curX += w;
  }
  if (untouchPct > 0) {
    const w = (499.28 * untouchPct) / 100;
    doc.rect(curX, 162, w, 12, purple, ink, 0.5);
  }

  doc.text(`Critical: ${totalCrit} (${Math.round(critPct)}%)`, 48, 184, "/F2", 7.5, danger);
  doc.text(`Warning: ${totalWarn} (${Math.round(warnPct)}%)`, 220, 184, "/F2", 7.5, warning);
  doc.text(`Untouched: ${totalUntouch} (${Math.round(untouchPct)}%)`, 380, 184, "/F2", 7.5, purple);

  // 4. Most Urgent Clients Ranking Bar Chart
  const topAtRisk = [...data.criticalClients, ...data.warningClients]
    .sort((a, b) => a.daysRemaining - b.daysRemaining)
    .slice(0, 6);

  let yPos = 200;
  if (topAtRisk.length > 0) {
    doc.rect(36, yPos, 523.28, 150, "0.976 0.980 0.984", ink, 1.5);
    doc.text("TOP AT-RISK CLIENT RUNWAY COUNTDOWN (VISUAL RANKING)", 48, yPos + 16, "/F2", 9, ink);

    topAtRisk.forEach((c, idx) => {
      const rowY = yPos + 26 + idx * 19;
      const cName = c.clientName.length > 20 ? c.clientName.slice(0, 18) + ".." : c.clientName;
      const isC = c.severity === "critical";
      const barColor = isC ? danger : warning;

      doc.text(`${cName} (${c.platform === "google" ? "Google" : "Meta"})`, 48, rowY + 10, "/F2", 8, ink);
      // Visual runway bar
      doc.rect(200, rowY + 2, 240, 10, "0.9 0.9 0.9", null);
      const bW = Math.min(240, Math.max(12, Math.round((c.daysRemaining / 10) * 240)));
      doc.rect(200, rowY + 2, bW, 10, barColor, ink, 0.5);

      doc.text(`${c.daysRemaining} Days`, 450, rowY + 10, "/F2", 8, barColor);
      doc.text(formatCurrency(c.availableFunds), 500, rowY + 10, "/F1", 7.5, "0.4 0.4 0.4");
    });

    yPos += 160;
  }

  // 5. Gather all client rows across categories
  const allRows: DigestTableRow[] = [
    ...data.criticalClients.map((c) => ({
      clientName: c.clientName,
      platform: c.platform,
      severity: "critical" as const,
      daysRemaining: c.daysRemaining,
      accountType: c.accountType,
      availableFunds: c.availableFunds,
      dailyBudget: c.dailyBudget,
      lead: c.alertContacts?.accountManager || "—",
    })),
    ...data.warningClients.map((c) => ({
      clientName: c.clientName,
      platform: c.platform,
      severity: "warning" as const,
      daysRemaining: c.daysRemaining,
      accountType: c.accountType,
      availableFunds: c.availableFunds,
      dailyBudget: c.dailyBudget,
      lead: c.alertContacts?.accountManager || "—",
    })),
    ...(data.untouchedClients || []).map((c) => ({
      clientName: c.clientName,
      platform: c.platform,
      severity: "untouched" as const,
      daysUntouched: c.daysUntouched,
      accountType: c.accountType,
      availableFunds: c.availableFunds,
      dailyBudget: c.dailyBudget,
      lead: c.alertContacts?.accountManager || "—",
    })),
  ];

  // Sort rows: Critical first, then Warning, ordered ascending by days remaining
  allRows.sort((a, b) => {
    const sevRank: Record<string, number> = { critical: 1, warning: 2, untouched: 3 };
    if ((sevRank[a.severity] || 99) !== (sevRank[b.severity] || 99)) {
      return (sevRank[a.severity] || 99) - (sevRank[b.severity] || 99);
    }
    return (a.daysRemaining ?? 999) - (b.daysRemaining ?? 999);
  });

  // 6. Portfolio Client Table Pagination
  // Page 1 holds up to 15 rows with room before the footer
  const page1Rows = allRows.slice(0, 15);
  const cardHeight1 = 44 + page1Rows.length * 24 + 8;
  doc.rect(36, yPos, 523.28, cardHeight1, "1 1 1", ink, 1.5);
  doc.text("ACTIVE RUNWAY ALERT ACCOUNTS TABLE", 48, yPos + 16, "/F2", 9, ink);

  // Table header on Page 1
  doc.rect(48, yPos + 26, 499.28, 16, "0.95 0.95 0.95", null);
  doc.text("CLIENT NAME", 52, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");
  doc.text("CHANNEL", 210, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");
  doc.text("RUNWAY", 270, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");
  doc.text("AVAILABLE FUNDS", 350, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");
  doc.text("DAILY BURN", 440, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");
  doc.text("ACCOUNTS LEAD", 500, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");

  page1Rows.forEach((r, idx) => {
    const rowY = yPos + 48 + idx * 24;
    const isC = r.severity === "critical";
    const statusCol = isC ? danger : r.severity === "warning" ? warning : purple;

    doc.text(r.clientName.length > 22 ? r.clientName.slice(0, 20) + ".." : r.clientName, 52, rowY + 12, "/F2", 8, ink);
    doc.text(r.platform === "google" ? "Google" : "Meta", 210, rowY + 12, "/F1", 7.5, "0.4 0.4 0.4");

    // Runway badge
    doc.rect(270, rowY + 2, 50, 14, isC ? "0.996 0.949 0.949" : "1.0 0.984 0.922", statusCol, 1);
    doc.text(
      r.severity === "untouched" ? `${r.daysUntouched}d Idle` : `${r.daysRemaining} Days`,
      274,
      rowY + 12,
      "/F2",
      7.5,
      statusCol
    );

    doc.text(r.accountType === "postpaid" ? "Unlimited" : formatCurrency(r.availableFunds), 350, rowY + 12, "/F1", 7.5, ink);
    doc.text(
      r.severity === "untouched" ? "INR 0/d" : `${formatCurrency(r.dailyBudget)}/d`,
      440,
      rowY + 12,
      "/F1",
      7.5,
      "0.4 0.4 0.4"
    );
    doc.text(r.lead.length > 10 ? r.lead.slice(0, 8) + ".." : r.lead, 500, rowY + 12, "/F1", 7.5, "0.4 0.4 0.4");

    doc.hline(48, rowY + 18, 499.28, "0.93 0.93 0.93", 0.5);
  });

  // Continuation Pages (Page 2, 3...)
  let remainingRows = allRows.slice(15);
  while (remainingRows.length > 0) {
    doc.addPage();
    const batch = remainingRows.slice(0, 26);
    remainingRows = remainingRows.slice(26);

    // Continuation Header Banner
    doc.rect(0, 0, 595.28, 60, ink, null);
    doc.rect(36, 10, 40, 40, "0 0 0", brandYellow, 1.5);
    doc.image(38, 12, 36, 36);
    doc.rect(86, 10, 180, 15, brandYellow, ink, 1);
    doc.text("AGENCY MANAGEMENT DIGEST", 92, 21, "/F2", 8, "0 0 0");
    doc.text("Daily Budget & Runway Executive Briefing (Continued)", 86, 46, "/F2", 12, "1 1 1");
    doc.text(data.dateStr, 460, 46, "/F1", 9, "0.7 0.7 0.7");

    // Table Container on Continuation Page
    const batchHeight = 44 + batch.length * 24 + 8;
    doc.rect(36, 70, 523.28, batchHeight, "1 1 1", ink, 1.5);
    doc.text("ACTIVE RUNWAY ALERT ACCOUNTS TABLE (CONTINUED)", 48, 86, "/F2", 9, ink);

    // Repeated Table Column Headers with identical alignment
    doc.rect(48, 96, 499.28, 16, "0.95 0.95 0.95", null);
    doc.text("CLIENT NAME", 52, 108, "/F2", 7.5, "0.3 0.3 0.3");
    doc.text("CHANNEL", 210, 108, "/F2", 7.5, "0.3 0.3 0.3");
    doc.text("RUNWAY", 270, 108, "/F2", 7.5, "0.3 0.3 0.3");
    doc.text("AVAILABLE FUNDS", 350, 108, "/F2", 7.5, "0.3 0.3 0.3");
    doc.text("DAILY BURN", 440, 108, "/F2", 7.5, "0.3 0.3 0.3");
    doc.text("ACCOUNTS LEAD", 500, 108, "/F2", 7.5, "0.3 0.3 0.3");

    batch.forEach((r, idx) => {
      const rowY = 118 + idx * 24;
      const isC = r.severity === "critical";
      const statusCol = isC ? danger : r.severity === "warning" ? warning : purple;

      doc.text(r.clientName.length > 22 ? r.clientName.slice(0, 20) + ".." : r.clientName, 52, rowY + 12, "/F2", 8, ink);
      doc.text(r.platform === "google" ? "Google" : "Meta", 210, rowY + 12, "/F1", 7.5, "0.4 0.4 0.4");

      doc.rect(270, rowY + 2, 50, 14, isC ? "0.996 0.949 0.949" : "1.0 0.984 0.922", statusCol, 1);
      doc.text(
        r.severity === "untouched" ? `${r.daysUntouched}d Idle` : `${r.daysRemaining} Days`,
        274,
        rowY + 12,
        "/F2",
        7.5,
        statusCol
      );

      doc.text(r.accountType === "postpaid" ? "Unlimited" : formatCurrency(r.availableFunds), 350, rowY + 12, "/F1", 7.5, ink);
      doc.text(
        r.severity === "untouched" ? "INR 0/d" : `${formatCurrency(r.dailyBudget)}/d`,
        440,
        rowY + 12,
        "/F1",
        7.5,
        "0.4 0.4 0.4"
      );
      doc.text(r.lead.length > 10 ? r.lead.slice(0, 8) + ".." : r.lead, 500, rowY + 12, "/F1", 7.5, "0.4 0.4 0.4");

      doc.hline(48, rowY + 18, 499.28, "0.93 0.93 0.93", 0.5);
    });
  }

  // Draw standardized footer across all pages with Page X of Y
  drawAllFooters(doc, "Daily Executive Digest Briefing", brandYellow, ink);

  return doc.toBuffer();
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Client Monthly Budget & Performance PDF Report
// ─────────────────────────────────────────────────────────────────────────────
export function buildClientMonthlyPdf(data: ClientMonthlyReportData): Buffer {
  const doc = new PdfDocument();

  // Palette definitions
  const ink = "0.067 0.094 0.153"; // #111827
  const brandYellow = "1.0 0.816 0.157"; // #ffd028
  const googleBlue = "0.259 0.522 0.957"; // #4285F4
  const metaBlue = "0.031 0.400 1.0"; // #0866FF
  const successGreen = "0.086 0.396 0.204"; // #166534
  const offWhite = "0.973 0.973 0.980"; // #f8f8fa
  const borderGrey = "0.85 0.85 0.85";

  // ── Header Banner ──
  doc.rect(0, 0, 595.28, 70, ink, null);
  doc.rect(36, 12, 46, 46, "0 0 0", brandYellow, 1.5);
  doc.image(38, 14, 42, 42);
  doc.rect(92, 14, 82, 16, brandYellow, null);
  doc.text("Example Agency", 98, 25, "/F2", 8.5, ink);

  doc.text(
    "MONTHLY CLIENT AD SPEND & BUDGET REPORT",
    184,
    25,
    "/F2",
    10.5,
    "1 1 1"
  );
  doc.text(
    escapeText(`${data.periodStart} - ${data.periodEnd} • Monthly Briefing`),
    92,
    48,
    "/F1",
    8.5,
    "0.8 0.8 0.8"
  );

  doc.text(escapeText(data.monthName), 480, 25, "/F2", 10, brandYellow);

  // ── Client Overview Bar ──
  doc.rect(36, 75, 523.28, 40, offWhite, ink, 1.5);
  doc.text(escapeText(data.clientName), 46, 95, "/F2", 14, ink);

  doc.rect(460, 85, 88, 18, "0.86 0.98 0.90", successGreen, 1);
  doc.text("ACTIVE ACCOUNT", 468, 97, "/F2", 7.5, successGreen);

  let accountsSub = "";
  if (data.googleAdsCustomerId) accountsSub += `Google Ads: ${data.googleAdsCustomerId}  `;
  if (data.metaAdAccountIds && data.metaAdAccountIds.length > 0) accountsSub += `Meta: ${data.metaAdAccountIds.length} ad accounts`;
  if (accountsSub) {
    doc.text(escapeText(accountsSub), 46, 107, "/F1", 7.5, "0.4 0.4 0.4");
  }

  // ── 4 Executive KPI Cards (Grid) ──
  const kpiY = 124;
  const kpiW = 124.82;
  const kpiH = 55;

  // Card 1: Total Spend
  doc.rect(36, kpiY, kpiW, kpiH, offWhite, ink, 1.5);
  doc.text("TOTAL MONTH SPEND", 44, kpiY + 14, "/F2", 7, "0.4 0.4 0.4");
  doc.text(formatCurrency(data.totalMonthlySpend), 44, kpiY + 32, "/F2", 12, ink);
  doc.text(`G: ${formatCurrency(data.googleMonthlySpend)} | M: ${formatCurrency(data.metaMonthlySpend)}`, 44, kpiY + 45, "/F1", 6.5, "0.3 0.3 0.3");

  // Card 2: Closing Balance
  doc.rect(168.82, kpiY, kpiW, kpiH, offWhite, ink, 1.5);
  doc.text("CLOSING BALANCE", 176.82, kpiY + 14, "/F2", 7, "0.4 0.4 0.4");
  doc.text(formatCurrency(data.totalAvailableFunds), 176.82, kpiY + 32, "/F2", 12, successGreen);
  doc.text(`G: ${formatCurrency(data.googleAvailableFunds)} | M: ${formatCurrency(data.metaAvailableFunds)}`, 176.82, kpiY + 45, "/F1", 6.5, "0.3 0.3 0.3");

  // Card 3: Daily Burn
  doc.rect(301.64, kpiY, kpiW, kpiH, offWhite, ink, 1.5);
  doc.text("DAILY BURN RATE", 309.64, kpiY + 14, "/F2", 7, "0.4 0.4 0.4");
  doc.text(`${formatCurrency(data.effectiveDailyBurn)}/d`, 309.64, kpiY + 32, "/F2", 12, ink);
  doc.text(`Budgeted: ${formatCurrency(data.totalDailyBudget)}/d`, 309.64, kpiY + 45, "/F1", 6.5, "0.4 0.4 0.4");

  // Card 4: Estimated Runway
  doc.rect(434.46, kpiY, kpiW, kpiH, offWhite, ink, 1.5);
  doc.text("ESTIMATED RUNWAY", 442.46, kpiY + 14, "/F2", 7, "0.4 0.4 0.4");
  const runwayStr = data.estimatedDaysRemaining !== null ? `${data.estimatedDaysRemaining} Days` : "Postpaid";
  doc.text(runwayStr, 442.46, kpiY + 32, "/F2", 12, (data.estimatedDaysRemaining ?? 99) < 10 ? "0.8 0.1 0.1" : ink);
  doc.text((data.estimatedDaysRemaining ?? 99) < 10 ? "Action Recommended" : "Healthy Pace", 442.46, kpiY + 45, "/F2", 6.5, (data.estimatedDaysRemaining ?? 99) < 10 ? "0.8 0.1 0.1" : successGreen);

  // ── Channel Breakdown Table ──
  const chanY = 192;
  doc.text("CHANNEL & PLATFORM BREAKDOWN", 36, chanY, "/F2", 9, ink);

  doc.rect(36, chanY + 6, 523.28, 16, ink, null);
  doc.text("PLATFORM", 44, chanY + 17, "/F2", 7.5, "1 1 1");
  doc.text("MONTH SPEND", 180, chanY + 17, "/F2", 7.5, "1 1 1");
  doc.text("AVAILABLE BALANCE", 310, chanY + 17, "/F2", 7.5, "1 1 1");
  doc.text("DAILY BUDGET", 450, chanY + 17, "/F2", 7.5, "1 1 1");

  // Google row
  doc.rect(36, chanY + 22, 523.28, 20, "1 1 1", borderGrey, 0.5);
  doc.text("Google Ads", 44, chanY + 35, "/F2", 8.5, googleBlue);
  doc.text(formatCurrency(data.googleMonthlySpend), 180, chanY + 35, "/F2", 8.5, ink);
  doc.text(formatCurrency(data.googleAvailableFunds), 310, chanY + 35, "/F1", 8.5, successGreen);
  doc.text(`${formatCurrency(data.googleDailyBudget)}/d`, 450, chanY + 35, "/F1", 8.5, "0.3 0.3 0.3");

  // Meta row
  doc.rect(36, chanY + 42, 523.28, 20, offWhite, borderGrey, 0.5);
  doc.text("Meta Ads", 44, chanY + 55, "/F2", 8.5, metaBlue);
  doc.text(formatCurrency(data.metaMonthlySpend), 180, chanY + 55, "/F2", 8.5, ink);
  doc.text(formatCurrency(data.metaAvailableFunds), 310, chanY + 55, "/F1", 8.5, successGreen);
  doc.text(`${formatCurrency(data.metaDailyBudget)}/d`, 450, chanY + 55, "/F1", 8.5, "0.3 0.3 0.3");

  // Total row
  doc.rect(36, chanY + 62, 523.28, 20, "1.0 0.984 0.922", borderGrey, 0.5);
  doc.text("Total Portfolio", 44, chanY + 75, "/F2", 8.5, ink);
  doc.text(formatCurrency(data.totalMonthlySpend), 180, chanY + 75, "/F2", 8.5, ink);
  doc.text(formatCurrency(data.totalAvailableFunds), 310, chanY + 75, "/F2", 8.5, successGreen);
  doc.text(`${formatCurrency(data.totalDailyBudget)}/d`, 450, chanY + 75, "/F2", 8.5, ink);

  // ── Top Campaigns Breakdown ──
  const campY = 286;
  doc.text("TOP CAMPAIGNS BREAKDOWN", 36, campY, "/F2", 9, ink);

  doc.rect(36, campY + 6, 523.28, 16, ink, null);
  doc.text("CAMPAIGN NAME", 44, campY + 17, "/F2", 7.5, "1 1 1");
  doc.text("PLATFORM", 250, campY + 17, "/F2", 7.5, "1 1 1");
  doc.text("SPEND", 320, campY + 17, "/F2", 7.5, "1 1 1");
  doc.text("CLICKS", 390, campY + 17, "/F2", 7.5, "1 1 1");
  doc.text("CTR", 450, campY + 17, "/F2", 7.5, "1 1 1");
  doc.text("CONVERSIONS", 500, campY + 17, "/F2", 7.5, "1 1 1");

  const campaigns = (data.topCampaigns || []).slice(0, 7);
  if (campaigns.length === 0) {
    doc.rect(36, campY + 22, 523.28, 24, "1 1 1", borderGrey, 0.5);
    doc.text("No campaign performance data available for this monthly review period.", 44, campY + 37, "/F1", 8, "0.5 0.5 0.5");
  } else {
    campaigns.forEach((c, idx) => {
      const rY = campY + 22 + idx * 18;
      const bg = idx % 2 === 0 ? "1 1 1" : offWhite;
      doc.rect(36, rY, 523.28, 18, bg, borderGrey, 0.5);

      const nameTrunc = c.name.length > 34 ? c.name.slice(0, 32) + ".." : c.name;
      doc.text(escapeText(nameTrunc), 44, rY + 12, "/F2", 7.5, ink);
      doc.text(c.platform === "google" ? "Google" : "Meta", 250, rY + 12, "/F1", 7.5, c.platform === "google" ? googleBlue : metaBlue);
      doc.text(formatCurrency(c.spent), 320, rY + 12, "/F2", 7.5, ink);
      doc.text((c.clicks || 0).toLocaleString("en-IN"), 390, rY + 12, "/F1", 7.5, "0.3 0.3 0.3");
      doc.text(`${c.ctr || 0}%`, 450, rY + 12, "/F1", 7.5, "0.3 0.3 0.3");
      doc.text((c.conversions || 0).toLocaleString("en-IN"), 500, rY + 12, "/F2", 7.5, ink);
    });
  }

  // ── Month Top-Ups & Fund Additions ──
  const topUpCount = Math.max(1, (campaigns.length || 1));
  const topUpY = campY + 22 + topUpCount * 18 + 14;

  if (data.recentTopUps && data.recentTopUps.length > 0) {
    doc.text("TOP-UPS CREDITED DURING MONTH", 36, topUpY, "/F2", 9, ink);
    doc.text(`Total Credited: ${formatCurrency(data.totalTopUps)}`, 440, topUpY, "/F2", 8, successGreen);

    doc.rect(36, topUpY + 6, 523.28, 14, "0.93 0.93 0.93", null);
    doc.text("DATE", 44, topUpY + 16, "/F2", 7, "0.3 0.3 0.3");
    doc.text("AMOUNT", 160, topUpY + 16, "/F2", 7, "0.3 0.3 0.3");
    doc.text("PLATFORM", 280, topUpY + 16, "/F2", 7, "0.3 0.3 0.3");
    doc.text("PAYMENT METHOD", 400, topUpY + 16, "/F2", 7, "0.3 0.3 0.3");

    data.recentTopUps.slice(0, 4).forEach((t, idx) => {
      const rY = topUpY + 20 + idx * 16;
      doc.rect(36, rY, 523.28, 16, idx % 2 === 0 ? "1 1 1" : offWhite, borderGrey, 0.5);
      doc.text(escapeText(t.date), 44, rY + 11, "/F1", 7.5, "0.3 0.3 0.3");
      doc.text(formatCurrency(t.amount), 160, rY + 11, "/F2", 7.5, ink);
      doc.text(t.platform.toUpperCase(), 280, rY + 11, "/F1", 7.5, "0.3 0.3 0.3");
      doc.text(escapeText(t.method || "Bank Transfer"), 400, rY + 11, "/F1", 7.5, "0.4 0.4 0.4");
    });
  }

  // ── Agency Contacts Card ──
  const teamY = 740;
  doc.rect(36, teamY, 523.28, 48, offWhite, ink, 1.5);
  doc.text("Example Agency AGENCY CONTACTS & SUPPORT", 44, teamY + 14, "/F2", 8, ink);
  doc.text(`Account Manager: ${escapeText(data.accountManager || "Accounts Lead")}`, 44, teamY + 28, "/F1", 7.5, "0.3 0.3 0.3");
  doc.text(`Pod Strategy Lead: ${escapeText(data.podManager || "Example Agency Pod")}`, 44, teamY + 38, "/F1", 7.5, "0.3 0.3 0.3");
  doc.text("Email: user3@example.com", 300, teamY + 28, "/F1", 7.5, "0.3 0.3 0.3");
  doc.text(`Report Generated: ${escapeText(data.generatedDate)}`, 300, teamY + 38, "/F1", 7.5, "0.4 0.4 0.4");

  // Footers
  drawAllFooters(doc, "Monthly Client Performance Briefing", brandYellow, ink);

  return doc.toBuffer();
}
