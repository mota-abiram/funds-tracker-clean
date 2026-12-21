// Lightweight, zero-dependency, pure-vector Multi-Page PDF document generator for the browser.
// Uses the exact Example Agency brand palette and neo-brutalist styling.
// Fully supports multi-page reports with automatic page continuity, repeated headers, and zero overlap.

import { EXAMPLE_AGENCY_LOGO_JPG_BASE64 } from "../assets/logoBase64";

function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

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

export class BrowserPdfDocument {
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

  private top(y: number): number {
    return this.height - y;
  }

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

  public toBlob(): Blob {
    const N = this.pages.length;
    const encoder = new TextEncoder();

    const font1Id = 3;
    const font2Id = 4;
    const imageId = 5;

    const font1Obj = `${font1Id} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`;
    const font2Obj = `${font2Id} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`;

    const imgBytes = base64ToUint8Array(EXAMPLE_AGENCY_LOGO_JPG_BASE64);
    const imgHeadStr = `${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width 240 /Height 240 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`;
    const imgFootStr = `\nendstream\nendobj\n`;

    const pageObjIds: number[] = [];
    const pageAndContentChunks: (string | ArrayBuffer)[] = [];
    const pageAndContentLengths: number[] = [];

    for (let i = 0; i < N; i++) {
      const pageId = 6 + i * 2;
      const contentId = 6 + i * 2 + 1;
      pageObjIds.push(pageId);

      const contentBytes = encoder.encode(this.pages[i]);
      const pageObj = `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 ${font1Id} 0 R /F2 ${font2Id} 0 R >> /XObject << /Im1 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`;
      const contentHead = `${contentId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`;
      const contentFoot = `\nendstream\nendobj\n`;

      pageAndContentChunks.push(pageObj);
      pageAndContentLengths.push(encoder.encode(pageObj).length);

      pageAndContentChunks.push(contentHead);
      pageAndContentLengths.push(encoder.encode(contentHead).length);

      pageAndContentChunks.push(contentBytes.buffer as ArrayBuffer);
      pageAndContentLengths.push(contentBytes.length);

      pageAndContentChunks.push(contentFoot);
      pageAndContentLengths.push(encoder.encode(contentFoot).length);
    }

    const obj1 = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
    const obj2 = `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${N} >>\nendobj\n`;

    const totalObjectsCount = 1 + 5 + N * 2;
    const offsets: number[] = [0];
    let offset = 9;

    offsets.push(offset);
    offset += encoder.encode(obj1).length;

    offsets.push(offset);
    offset += encoder.encode(obj2).length;

    offsets.push(offset);
    offset += encoder.encode(font1Obj).length;

    offsets.push(offset);
    offset += encoder.encode(font2Obj).length;

    offsets.push(offset);
    offset += encoder.encode(imgHeadStr).length + imgBytes.length + encoder.encode(imgFootStr).length;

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

    const blobParts: BlobPart[] = [
      "%PDF-1.4\n",
      obj1,
      obj2,
      font1Obj,
      font2Obj,
      imgHeadStr,
      imgBytes.buffer as ArrayBuffer,
      imgFootStr,
      ...pageAndContentChunks,
      xref,
      trailer,
    ];

    return new Blob(blobParts, { type: "application/pdf" });
  }
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Draw standardized footer across all generated pages
function drawAllFooters(doc: BrowserPdfDocument, subtitle: string, brandYellow: string, ink: string): void {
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

export function downloadClientReportPdf(row: any): void {
  const doc = new BrowserPdfDocument();
  const isUntouched = row.severity === "untouched";
  const isCrit = row.severity === "critical";
  const isHealthy = row.severity === "healthy";

  const ink = "0.067 0.094 0.153"; // #111827
  const brandYellow = "1.0 0.776 0.102"; // #ffc61a
  const metaBlue = "0.031 0.400 1.0"; // #0866FF
  const purple = "0.486 0.227 0.929"; // #7c3aed
  const emerald = "0.082 0.502 0.239"; // #15803d
  const danger = "0.863 0.149 0.149"; // #dc2626
  const warning = "0.961 0.620 0.043"; // #f59e0b

  const platformColor = row.platform === "google" ? brandYellow : metaBlue;
  const platformText = row.platform === "google" ? "0 0 0" : "1 1 1";
  const platformLabel = row.platform === "google" ? "Google Ads" : "Meta Ads";

  const statusColor = isUntouched
    ? purple
    : isCrit
    ? danger
    : isHealthy
    ? emerald
    : warning;
  const statusBg = isUntouched
    ? "0.976 0.957 1.0"
    : isCrit
    ? "0.996 0.949 0.949"
    : isHealthy
    ? "0.941 0.992 0.957"
    : "1.0 0.984 0.922";

  const todayStr = new Date().toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  // ── Page 1: Executive Overview & Visual Metrics ───────────────────────────
  // 1. Header Banner
  doc.rect(0, 0, 595.28, 74, ink, null);
  doc.hline(0, 73, 595.28, brandYellow, 1.5);
  doc.rect(36, 14, 46, 46, "0 0 0", brandYellow, 1.5);
  doc.image(38, 16, 42, 42);
  doc.rect(92, 14, 150, 15, brandYellow, null);
  doc.text("Example Agency AGENCY REPORT", 97, 25, "/F2", 7.5, ink);
  doc.text(`Accounts Report: ${row.client.name}`, 92, 48, "/F2", 13.5, "1 1 1");
  doc.text(
    `Channel: ${platformLabel}  |  Billing: ${row.accountType.toUpperCase()}  |  Lead: ${escapeText(row.accountManager)}`,
    92,
    60,
    "/F1",
    7.5,
    "0.75 0.75 0.75"
  );
  doc.rect(445, 14, 114.28, 15, "0.15 0.20 0.30", "0.3 0.35 0.45", 1);
  doc.text(`AUDIT: ${todayStr}`, 455, 25, "/F2", 7.5, "0.9 0.9 0.9");
  doc.text("CONFIDENTIAL", 495, 48, "/F2", 8, brandYellow);

  // 2. Alert Severity Banner
  doc.rect(36, 84, 523.28, 40, statusBg, statusColor, 1.5);
  doc.rect(48, 93, 130, 22, statusColor, null);
  doc.text(
    isUntouched
      ? "UNTOUCHED FUNDS"
      : isCrit
      ? "CRITICAL ALERT"
      : isHealthy
      ? "HEALTHY ACCOUNT"
      : "WARNING ALERT",
    54,
    108,
    "/F2",
    8.5,
    "1 1 1"
  );
  doc.text(
    isUntouched
      ? `Funds Idle for ${row.daysUntouched} Days — Zero active ad burn detected`
      : isHealthy
      ? row.accountType === "postpaid"
        ? "Postpaid Unlimited — Account operating with continuous unlimited billing"
        : `${row.daysRemaining} Days Runway Remaining — Operating within safe agency thresholds`
      : `${row.daysRemaining} Days Runway Remaining — Depletion Projected for ${row.depletionDate || "N/A"}`,
    190,
    108,
    "/F2",
    9.5,
    statusColor
  );

  // 3. Platform & Subhead
  doc.rect(36, 134, 70, 16, platformColor, ink, 1);
  doc.text(platformLabel, 44, 145, "/F2", 8.5, platformText);
  doc.text(
    `Billing Model: ${row.accountType.toUpperCase()} | Formal Accounts & Management Directive`,
    115,
    145,
    "/F1",
    9,
    "0.4 0.4 0.4"
  );

  // 4. Financial KPI Row
  const kpis = [
    {
      title: isUntouched ? "UNTOUCHED WALLET" : "AVAILABLE FUNDS",
      val: row.accountType === "postpaid" ? "Unlimited" : formatCurrency(row.availableFunds),
      color: platformColor,
    },
    {
      title: "DAILY BURN RATE",
      val: isUntouched ? "INR 0/d (Idle)" : `${formatCurrency(row.dailyBudget)}/d`,
      color: ink,
    },
    {
      title: isUntouched ? "INACTIVE DURATION" : "DEPLETION DATE",
      val: isUntouched ? `${row.daysUntouched} Days` : row.depletionDate || "N/A",
      color: statusColor,
    },
    {
      title: isUntouched ? "STATUS" : "30D REFILL NEEDED",
      val: isUntouched ? "Dormant Funds" : formatCurrency(row.recommendedRefill || 0),
      color: isUntouched ? purple : isCrit ? danger : warning,
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = 36 + idx * (122 + 11.76);
    doc.rect(x, 158, 122, 54, "0.976 0.980 0.984", "0.8 0.8 0.8", 1);
    doc.text(kpi.title, x + 8, 172, "/F2", 7.5, "0.4 0.4 0.4");
    doc.text(kpi.val, x + 8, 192, "/F2", 9.5, ink);
    doc.rect(x + 8, 200, 106, 4, "0.9 0.9 0.9", null);
    doc.rect(x + 8, 200, 106, 4, kpi.color, null);
  });

  // 5. Visual Runway Countdown Gauge
  doc.rect(36, 222, 523.28, 48, "1 1 1", ink, 1.5);
  doc.text(isUntouched ? "STAGNANCY TIMELINE (DAYS IDLE)" : "RUNWAY EXHAUSTION COUNTDOWN GAUGE", 48, 235, "/F2", 8.5, ink);

  if (isUntouched) {
    doc.text("Day 0 (Active Ad Spend)", 48, 246, "/F1", 7, "0.4 0.4 0.4");
    doc.text("Day 10 (Threshold Reached)", 250, 246, "/F2", 7, purple);
    doc.text(`Day ${row.daysUntouched} (Current Status)`, 450, 246, "/F2", 7, purple);
    doc.rect(48, 250, 499.28, 10, purple, ink, 1);
  } else {
    doc.text("0d (Exhaustion)", 48, 246, "/F2", 7, danger);
    doc.text("5d (Critical)", 200, 246, "/F2", 7, danger);
    doc.text("10d (Warning)", 360, 246, "/F2", 7, warning);
    doc.text("10d+ (Safe)", 500, 246, "/F2", 7, emerald);

    doc.rect(48, 250, 499.28, 10, "0.9 0.9 0.9", null);
    const runwayW = Math.min(499.28, Math.max(20, (499.28 * (row.daysRemaining || 0)) / 10));
    doc.rect(48, 250, runwayW, 10, statusColor, ink, 1);
  }

  // 6. Visual Graph: Capital Balance vs 30-Day Top-Up Required Bar Chart
  doc.rect(36, 280, 523.28, 100, "0.976 0.980 0.984", ink, 1.5);
  doc.text(
    isUntouched
      ? "DORMANT CAPITAL INACTIVITY GRAPH"
      : "CAPITAL BALANCE VS. 30-DAY TOP-UP REQUIREMENT (VISUAL COMPARISON)",
    48,
    296,
    "/F2",
    9,
    ink
  );

  const maxVal = Math.max(row.availableFunds || 0, row.recommendedRefill || 1, row.monthlySpend || 1, 1);

  // Bar 1: Available
  doc.text(isUntouched ? "Untouched Balance" : "Available Wallet", 48, 318, "/F1", 8.5, "0.3 0.3 0.3");
  doc.rect(170, 308, 260, 14, "0.9 0.9 0.9", null);
  const w1 = Math.min(260, Math.max(12, Math.round(((row.availableFunds || 0) / maxVal) * 260)));
  doc.rect(170, 308, w1, 14, isUntouched ? purple : platformColor, ink, 1);
  doc.text(formatCurrency(row.availableFunds), 440, 318, "/F2", 8.5, ink);

  // Bar 2: Refill
  doc.text(isUntouched ? "Daily Ad Burn" : "30d Refill Needed", 48, 342, "/F2", 8.5, isUntouched ? "0.3 0.3 0.3" : danger);
  doc.rect(170, 332, 260, 14, "0.9 0.9 0.9", null);
  if (!isUntouched) {
    const w2 = Math.min(260, Math.max(12, Math.round(((row.recommendedRefill || 0) / maxVal) * 260)));
    doc.rect(170, 332, w2, 14, danger, ink, 1);
    doc.text(formatCurrency(row.recommendedRefill), 440, 342, "/F2", 8.5, danger);
  } else {
    doc.text("INR 0/day (Zero Spend)", 440, 342, "/F1", 8.5, danger);
  }

  // Bar 3: Monthly Spend
  doc.text("Month Total Spend", 48, 366, "/F1", 8.5, "0.3 0.3 0.3");
  doc.rect(170, 356, 260, 14, "0.9 0.9 0.9", null);
  const w3 = Math.min(260, Math.max(12, Math.round(((row.monthlySpend || 0) / maxVal) * 260)));
  doc.rect(170, 356, w3, 14, ink, ink, 1);
  doc.text(formatCurrency(row.monthlySpend), 440, 366, "/F2", 8.5, ink);

  // Helper to draw the Directives Card
  const drawDirectivesCard = (startY: number) => {
    doc.rect(36, startY, 523.28, 85, "0.98 0.98 0.98", "0.8 0.8 0.8", 1);
    doc.text("ASSIGNED ACCOUNT CONTACTS & DIRECTIVES", 48, startY + 15, "/F2", 8.5, ink);
    doc.text(`Account Manager: ${row.accountManager}`, 48, startY + 32, "/F2", 8, ink);
    doc.text(`Contacts: ${row.contacts?.[0] || "—"}`, 250, startY + 32, "/F1", 8, "0.3 0.3 0.3");

    doc.hline(48, startY + 40, 499.28, "0.9 0.9 0.9", 0.5);
    if (isUntouched) {
      doc.text(
        "DIRECTIVE: Accounts team must confirm client wallet records and validate deposit legitimacy.",
        48,
        startY + 54,
        "/F2",
        8,
        purple
      );
      doc.text(
        "Performance team must contact client to reactivate ad campaigns or process capital reallocation.",
        48,
        startY + 68,
        "/F1",
        8,
        "0.4 0.4 0.4"
      );
    } else if (isHealthy) {
      doc.text(
        "DIRECTIVE: Account operates within safe agency guidelines. No immediate top-up invoice required.",
        48,
        startY + 54,
        "/F2",
        8,
        emerald
      );
      doc.text(
        "Performance team should maintain regular campaign optimization and monitor ongoing daily pacing.",
        48,
        startY + 68,
        "/F1",
        8,
        "0.4 0.4 0.4"
      );
    } else {
      doc.text(
        `DIRECTIVE: Accounts team must issue top-up invoice of ${formatCurrency(
          row.recommendedRefill
        )} before ${row.depletionDate || "upcoming days"}.`,
        48,
        startY + 54,
        "/F2",
        8,
        danger
      );
      doc.text(
        "Performance team must monitor ad pacing to prevent campaign stall upon wallet exhaustion.",
        48,
        startY + 68,
        "/F1",
        8,
        "0.4 0.4 0.4"
      );
    }
  };

  const campaigns = row.snapshot?.campaigns || [];
  const maxCampSpend = Math.max(...campaigns.map((c: any) => c.spent || 0), 1);

  if (campaigns.length <= 6) {
    // ── Single-page layout for campaigns <= 6 ───────────────────────────────
    let yPos = 390;
    if (campaigns.length > 0) {
      const tableHeight = 44 + campaigns.length * 26 + 6;
      doc.rect(36, yPos, 523.28, tableHeight, "1 1 1", ink, 1.5);
      doc.text("ACTIVE CAMPAIGN SPEND & RESULTS BREAKDOWN", 48, yPos + 16, "/F2", 9, ink);

      doc.rect(48, yPos + 26, 499.28, 16, "0.95 0.95 0.95", null);
      doc.text("CAMPAIGN NAME", 52, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("SPEND & SHARE", 260, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("CLICKS", 370, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("CTR", 430, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("CONVERSIONS", 480, yPos + 38, "/F2", 7.5, "0.3 0.3 0.3");

      campaigns.forEach((c: any, idx: number) => {
        const rowY = yPos + 46 + idx * 26;
        const cName = c.name.length > 28 ? c.name.slice(0, 26) + ".." : c.name;
        doc.text(cName, 52, rowY + 12, "/F1", 8, ink);

        doc.text(formatCurrency(c.spent), 260, rowY + 12, "/F2", 8, ink);
        doc.rect(260, rowY + 15, 80, 3, "0.9 0.9 0.9", null);
        doc.rect(260, rowY + 15, (80 * (c.spent || 0)) / maxCampSpend, 3, platformColor, null);

        doc.text((c.clicks || 0).toLocaleString("en-IN"), 370, rowY + 12, "/F1", 8, "0.4 0.4 0.4");
        doc.text(`${c.ctr || 0}%`, 430, rowY + 12, "/F1", 8, "0.4 0.4 0.4");
        doc.text((c.conversions || 0).toString(), 495, rowY + 12, "/F2", 8.5, emerald);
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

    page1Campaigns.forEach((c: any, idx: number) => {
      const rowY = 436 + idx * 26;
      const cName = c.name.length > 28 ? c.name.slice(0, 26) + ".." : c.name;
      doc.text(cName, 52, rowY + 12, "/F1", 8, ink);

      doc.text(formatCurrency(c.spent), 260, rowY + 12, "/F2", 8, ink);
      doc.rect(260, rowY + 15, 80, 3, "0.9 0.9 0.9", null);
      doc.rect(260, rowY + 15, (80 * (c.spent || 0)) / maxCampSpend, 3, platformColor, null);

      doc.text((c.clicks || 0).toLocaleString("en-IN"), 370, rowY + 12, "/F1", 8, "0.4 0.4 0.4");
      doc.text(`${c.ctr || 0}%`, 430, rowY + 12, "/F1", 8, "0.4 0.4 0.4");
      doc.text((c.conversions || 0).toString(), 495, rowY + 12, "/F2", 8.5, emerald);
      doc.hline(48, rowY + 22, 499.28, "0.92 0.92 0.92", 0.5);
    });

    // Page 2 and subsequent pages
    let remaining = campaigns.slice(6);
    while (remaining.length > 0) {
      doc.addPage();
      const currentBatch = remaining.slice(0, 18);
      remaining = remaining.slice(18);

      // Header Banner on continuation page
      doc.rect(0, 0, 595.28, 56, ink, null);
      doc.hline(0, 55, 595.28, brandYellow, 1);
      doc.rect(36, 8, 38, 38, "0 0 0", brandYellow, 1.5);
      doc.image(38, 10, 34, 34);
      doc.rect(84, 9, 145, 14, brandYellow, null);
      doc.text("Example Agency AGENCY REPORT", 89, 19.5, "/F2", 7, ink);
      doc.text(`${row.client.name} — Campaign Audit (Continued)`, 84, 38, "/F2", 11.5, "1 1 1");
      doc.rect(445, 9, 114.28, 14, "0.15 0.20 0.30", "0.3 0.35 0.45", 1);
      doc.text(`AUDIT: ${todayStr}`, 458, 19.5, "/F2", 7, "0.9 0.9 0.9");

      // Table Card Container
      const contHeight = 44 + currentBatch.length * 26 + 6;
      doc.rect(36, 70, 523.28, contHeight, "1 1 1", ink, 1.5);
      doc.text("ACTIVE CAMPAIGN SPEND & RESULTS BREAKDOWN (CONTINUED)", 48, 86, "/F2", 9, ink);

      doc.rect(48, 96, 499.28, 16, "0.95 0.95 0.95", null);
      doc.text("CAMPAIGN NAME", 52, 108, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("SPEND & SHARE", 260, 108, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("CLICKS", 370, 108, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("CTR", 430, 108, "/F2", 7.5, "0.3 0.3 0.3");
      doc.text("CONVERSIONS", 480, 108, "/F2", 7.5, "0.3 0.3 0.3");

      currentBatch.forEach((c: any, idx: number) => {
        const rowY = 116 + idx * 26;
        const cName = c.name.length > 28 ? c.name.slice(0, 26) + ".." : c.name;
        doc.text(cName, 52, rowY + 12, "/F1", 8, ink);

        doc.text(formatCurrency(c.spent), 260, rowY + 12, "/F2", 8, ink);
        doc.rect(260, rowY + 15, 80, 3, "0.9 0.9 0.9", null);
        doc.rect(260, rowY + 15, (80 * (c.spent || 0)) / maxCampSpend, 3, platformColor, null);

        doc.text((c.clicks || 0).toLocaleString("en-IN"), 370, rowY + 12, "/F1", 8, "0.4 0.4 0.4");
        doc.text(`${c.ctr || 0}%`, 430, rowY + 12, "/F1", 8, "0.4 0.4 0.4");
        doc.text((c.conversions || 0).toString(), 495, rowY + 12, "/F2", 8.5, emerald);
        doc.hline(48, rowY + 22, 499.28, "0.92 0.92 0.92", 0.5);
      });

      // If this is the last page, draw directives
      if (remaining.length === 0) {
        const dirY = 70 + contHeight + 14;
        if (dirY + 85 <= 800) {
          drawDirectivesCard(dirY);
        } else {
          doc.addPage();
          doc.rect(0, 0, 595.28, 56, ink, null);
          doc.hline(0, 55, 595.28, brandYellow, 1);
          doc.rect(36, 8, 38, 38, "0 0 0", brandYellow, 1.5);
          doc.image(38, 10, 34, 34);
          doc.rect(84, 9, 145, 14, brandYellow, null);
          doc.text("Example Agency AGENCY REPORT", 89, 19.5, "/F2", 7, ink);
          doc.text(`${row.client.name} — Directives`, 84, 38, "/F2", 11.5, "1 1 1");
          doc.rect(445, 9, 114.28, 14, "0.15 0.20 0.30", "0.3 0.35 0.45", 1);
          doc.text(`AUDIT: ${todayStr}`, 458, 19.5, "/F2", 7, "0.9 0.9 0.9");
          drawDirectivesCard(70);
        }
      }
    }
  }

  // Draw standardized footer across all pages with Page X of Y
  drawAllFooters(doc, `${platformLabel} Audit Briefing`, brandYellow, ink);

  const blob = doc.toBlob();
  const slug = row.client.slug || row.client.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  triggerDownload(blob, `${slug}_${row.platform}_budget_report.pdf`);
}

export function downloadPortfolioPdf(rows: any[]): void {
  const doc = new BrowserPdfDocument();

  const ink = "0.067 0.094 0.153"; // #111827
  const brandYellow = "1.0 0.776 0.102"; // #ffc61a
  const danger = "0.863 0.149 0.149";
  const warning = "0.961 0.620 0.043";
  const purple = "0.486 0.227 0.929";

  const critical = rows.filter((r) => r.severity === "critical");
  const warn = rows.filter((r) => r.severity === "warning");
  const untouched = rows.filter((r) => r.severity === "untouched");
  const total = rows.length;

  const todayStr = new Date().toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  // ── Page 1: Portfolio Executive Overview & Initial Clients ────────────────
  // 1. Header Banner
  doc.rect(0, 0, 595.28, 74, ink, null);
  doc.hline(0, 73, 595.28, brandYellow, 1.5);
  doc.rect(36, 14, 46, 46, "0 0 0", brandYellow, 1.5);
  doc.image(38, 16, 42, 42);
  doc.rect(92, 14, 165, 15, brandYellow, null);
  doc.text("AGENCY MANAGEMENT DIGEST", 97, 25, "/F2", 7.5, ink);
  doc.text("Daily Budget & Runway Executive Briefing", 92, 48, "/F2", 13.5, "1 1 1");
  doc.text(
    `Portfolio Overview  |  Total Actionable: ${total}  |  Critical: ${critical.length}  |  Warning: ${warn.length}`,
    92,
    60,
    "/F1",
    7.5,
    "0.75 0.75 0.75"
  );
  doc.rect(445, 14, 114.28, 15, "0.15 0.20 0.30", "0.3 0.35 0.45", 1);
  doc.text(`DIGEST: ${todayStr}`, 452, 25, "/F2", 7.5, "0.9 0.9 0.9");
  doc.text("PORTFOLIO AUDIT", 475, 48, "/F2", 8, brandYellow);

  // 2. Summary KPI Row
  const kpis = [
    { title: "TOTAL ACTIONABLE", val: total.toString(), color: ink },
    { title: "CRITICAL (<5 DAYS)", val: critical.length.toString(), color: danger },
    { title: "WARNING (5-10 DAYS)", val: warn.length.toString(), color: warning },
    { title: "UNTOUCHED (>15 DAYS)", val: untouched.length.toString(), color: purple },
  ];
  kpis.forEach((kpi, idx) => {
    const x = 36 + idx * (122 + 11.76);
    doc.rect(x, 80, 122, 50, "0.976 0.980 0.984", "0.8 0.8 0.8", 1);
    doc.text(kpi.title, x + 8, 94, "/F2", 7.5, "0.4 0.4 0.4");
    doc.text(kpi.val, x + 8, 114, "/F2", 14, kpi.color);
  });

  // 3. Visual Executive Runway Distribution Bar
  doc.rect(36, 138, 523.28, 50, "1 1 1", ink, 1.5);
  doc.text("PORTFOLIO ALERT DISTRIBUTION (VISUAL HEALTH GAUGE)", 48, 152, "/F2", 8.5, ink);

  const critPct = total > 0 ? (critical.length / total) * 100 : 0;
  const warnPct = total > 0 ? (warn.length / total) * 100 : 0;
  const untouchPct = total > 0 ? (untouched.length / total) * 100 : 0;

  doc.rect(48, 160, 499.28, 12, "0.9 0.9 0.9", null);
  let curX = 48;
  if (critPct > 0) {
    const w = (499.28 * critPct) / 100;
    doc.rect(curX, 160, w, 12, danger, ink, 0.5);
    curX += w;
  }
  if (warnPct > 0) {
    const w = (499.28 * warnPct) / 100;
    doc.rect(curX, 160, w, 12, warning, ink, 0.5);
    curX += w;
  }
  if (untouchPct > 0) {
    const w = (499.28 * untouchPct) / 100;
    doc.rect(curX, 160, w, 12, purple, ink, 0.5);
  }

  doc.text(`Critical: ${critical.length} (${Math.round(critPct)}%)`, 48, 182, "/F2", 7.5, danger);
  doc.text(`Warning: ${warn.length} (${Math.round(warnPct)}%)`, 220, 182, "/F2", 7.5, warning);
  doc.text(`Untouched: ${untouched.length} (${Math.round(untouchPct)}%)`, 380, 182, "/F2", 7.5, purple);

  // 4. Portfolio Client Table Pagination (First 20 on Page 1, remaining on Page 2+)
  const page1Rows = rows.slice(0, 20);
  const cardHeight1 = 44 + page1Rows.length * 24 + 8;
  doc.rect(36, 196, 523.28, cardHeight1, "1 1 1", ink, 1.5);
  doc.text("ACTIVE RUNWAY ALERT ACCOUNTS TABLE", 48, 212, "/F2", 9, ink);

  // Table header
  doc.rect(48, 222, 499.28, 16, "0.95 0.95 0.95", null);
  doc.text("CLIENT NAME", 52, 234, "/F2", 7.5, "0.3 0.3 0.3");
  doc.text("CHANNEL", 210, 234, "/F2", 7.5, "0.3 0.3 0.3");
  doc.text("RUNWAY", 270, 234, "/F2", 7.5, "0.3 0.3 0.3");
  doc.text("AVAILABLE FUNDS", 350, 234, "/F2", 7.5, "0.3 0.3 0.3");
  doc.text("DAILY BURN", 440, 234, "/F2", 7.5, "0.3 0.3 0.3");
  doc.text("ACCOUNTS LEAD", 500, 234, "/F2", 7.5, "0.3 0.3 0.3");

  page1Rows.forEach((r, idx) => {
    const rowY = 242 + idx * 24;
    const isC = r.severity === "critical";
    const statusCol = isC ? danger : r.severity === "warning" ? warning : purple;

    doc.text(r.client.name.length > 22 ? r.client.name.slice(0, 20) + ".." : r.client.name, 52, rowY + 12, "/F2", 8, ink);
    doc.text(r.platform === "google" ? "Google" : "Meta", 210, rowY + 12, "/F1", 7.5, "0.4 0.4 0.4");

    doc.rect(270, rowY + 2, 50, 14, isC ? "0.996 0.949 0.949" : "1.0 0.984 0.922", statusCol, 1);
    doc.text(r.severity === "untouched" ? `${r.daysUntouched}d Idle` : `${r.daysRemaining} Days`, 274, rowY + 12, "/F2", 7.5, statusCol);

    doc.text(r.accountType === "postpaid" ? "Unlimited" : formatCurrency(r.availableFunds), 350, rowY + 12, "/F1", 7.5, ink);
    doc.text(r.severity === "untouched" ? "INR 0/d" : `${formatCurrency(r.dailyBudget)}/d`, 440, rowY + 12, "/F1", 7.5, "0.4 0.4 0.4");
    doc.text((r.accountManager || "—").slice(0, 9), 500, rowY + 12, "/F1", 7.5, "0.4 0.4 0.4");

    doc.hline(48, rowY + 18, 499.28, "0.93 0.93 0.93", 0.5);
  });

  // ── Subsequent Pages (Page 2, 3...) ───────────────────────────────────────
  let remainingRows = rows.slice(20);
  while (remainingRows.length > 0) {
    doc.addPage();
    const batch = remainingRows.slice(0, 26);
    remainingRows = remainingRows.slice(26);

    // Continuation Header Banner
    doc.rect(0, 0, 595.28, 56, ink, null);
    doc.hline(0, 55, 595.28, brandYellow, 1);
    doc.rect(36, 8, 38, 38, "0 0 0", brandYellow, 1.5);
    doc.image(38, 10, 34, 34);
    doc.rect(84, 9, 160, 14, brandYellow, null);
    doc.text("AGENCY MANAGEMENT DIGEST", 89, 19.5, "/F2", 7, ink);
    doc.text("Daily Budget & Runway Executive Briefing (Continued)", 84, 38, "/F2", 11.5, "1 1 1");
    doc.rect(445, 9, 114.28, 14, "0.15 0.20 0.30", "0.3 0.35 0.45", 1);
    doc.text(`DIGEST: ${todayStr}`, 452, 19.5, "/F2", 7, "0.9 0.9 0.9");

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

      doc.text(r.client.name.length > 22 ? r.client.name.slice(0, 20) + ".." : r.client.name, 52, rowY + 12, "/F2", 8, ink);
      doc.text(r.platform === "google" ? "Google" : "Meta", 210, rowY + 12, "/F1", 7.5, "0.4 0.4 0.4");

      doc.rect(270, rowY + 2, 50, 14, isC ? "0.996 0.949 0.949" : "1.0 0.984 0.922", statusCol, 1);
      doc.text(r.severity === "untouched" ? `${r.daysUntouched}d Idle` : `${r.daysRemaining} Days`, 274, rowY + 12, "/F2", 7.5, statusCol);

      doc.text(r.accountType === "postpaid" ? "Unlimited" : formatCurrency(r.availableFunds), 350, rowY + 12, "/F1", 7.5, ink);
      doc.text(r.severity === "untouched" ? "INR 0/d" : `${formatCurrency(r.dailyBudget)}/d`, 440, rowY + 12, "/F1", 7.5, "0.4 0.4 0.4");
      doc.text((r.accountManager || "—").slice(0, 9), 500, rowY + 12, "/F1", 7.5, "0.4 0.4 0.4");

      doc.hline(48, rowY + 18, 499.28, "0.93 0.93 0.93", 0.5);
    });
  }

  // Draw standardized footer across all pages with Page X of Y
  drawAllFooters(doc, "Portfolio PDF Briefing", brandYellow, ink);

  const blob = doc.toBlob();
  triggerDownload(blob, `Example_Agency_Portfolio_Report_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function buildMonthlyReportPdfBlob(client: any, googleSnap?: any, metaSnap?: any): Blob {
  const doc = new BrowserPdfDocument();

  const ink = "0.067 0.094 0.153"; // #111827
  const brandYellow = "1.0 0.816 0.157"; // #ffd028
  const googleBlue = "0.259 0.522 0.957"; // #4285F4
  const metaBlue = "0.031 0.400 1.0"; // #0866FF
  const successGreen = "0.086 0.396 0.204"; // #166534
  const offWhite = "0.973 0.973 0.980";
  const borderGrey = "0.85 0.85 0.85";

  const targetDate = new Date();
  const monthName = targetDate.toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });

  const year = targetDate.getFullYear();
  const month = targetDate.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  const periodStart = firstDay.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const periodEnd = lastDay.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

  const googleMonthlySpend = Number(googleSnap?.monthlySpend || 0);
  const metaMonthlySpend = Number(metaSnap?.monthlySpend || 0);
  const totalMonthlySpend = googleMonthlySpend + metaMonthlySpend;

  const googleAvailableFunds = Number(googleSnap?.availableFunds || 0);
  const metaAvailableFunds = Number(metaSnap?.availableFunds || 0);
  const totalAvailableFunds = googleAvailableFunds + metaAvailableFunds;

  const googleDailyBudget = Number(googleSnap?.dailyBudget || 0);
  const metaDailyBudget = Number(metaSnap?.dailyBudget || 0);
  const totalDailyBudget = googleDailyBudget + metaDailyBudget;

  const effectiveDailyBurn = Math.round(
    Number(googleSnap?.effectiveDailyBurn || googleDailyBudget) +
    Number(metaSnap?.effectiveDailyBurn || metaDailyBudget)
  );

  const googleDays = googleSnap?.daysRemaining ?? null;
  const metaDays = metaSnap?.daysRemaining ?? null;
  const estimatedDays = (googleDays !== null && metaDays !== null)
    ? Math.min(googleDays, metaDays)
    : googleDays !== null
    ? googleDays
    : metaDays;

  // ── Header Banner ──
  doc.rect(0, 0, 595.28, 74, ink, null);
  doc.hline(0, 73, 595.28, brandYellow, 1.5);
  doc.rect(36, 14, 46, 46, "0 0 0", brandYellow, 1.5);
  doc.image(38, 16, 42, 42);
  doc.rect(92, 14, 85, 15, brandYellow, null);
  doc.text("Example Agency", 97, 25, "/F2", 7.5, ink);
  doc.rect(182, 14, 245, 15, "0.15 0.20 0.30", "0.3 0.35 0.45", 1);
  doc.text("MONTHLY AD SPEND & BUDGET REPORT", 190, 25, "/F2", 7.5, "1 1 1");
  doc.text(escapeText(client.name), 92, 48, "/F2", 14, "1 1 1");
  doc.text(
    escapeText(`Review Period: ${periodStart} – ${periodEnd}  |  Performance & Budget Delivery`),
    92,
    60,
    "/F1",
    7.5,
    "0.75 0.75 0.75"
  );
  doc.rect(445, 14, 114.28, 15, brandYellow, ink, 1);
  doc.text(escapeText(monthName.toUpperCase()), 452, 25, "/F2", 7.5, ink);
  doc.text("AUTHORIZED REPORT", 455, 48, "/F2", 7.5, brandYellow);

  // ── Client Overview Bar ──
  doc.rect(36, 82, 523.28, 40, offWhite, ink, 1.5);
  doc.text(escapeText(client.name), 46, 102, "/F2", 14, ink);

  doc.rect(460, 92, 88, 18, "0.86 0.98 0.90", successGreen, 1);
  doc.text("ACTIVE ACCOUNT", 468, 104, "/F2", 7.5, successGreen);

  let accountsSub = "";
  if (client.googleAdsCustomerId) accountsSub += `Google Ads: ${client.googleAdsCustomerId}  `;
  if (client.metaAdAccountIds && client.metaAdAccountIds.length > 0) accountsSub += `Meta: ${client.metaAdAccountIds.length} ad accounts`;
  if (accountsSub) {
    doc.text(escapeText(accountsSub), 46, 114, "/F1", 7.5, "0.4 0.4 0.4");
  }

  // ── 4 KPI Cards ──
  const kpiY = 130;
  const kpiW = 124.82;
  const kpiH = 55;

  doc.rect(36, kpiY, kpiW, kpiH, offWhite, ink, 1.5);
  doc.text("TOTAL MONTH SPEND", 44, kpiY + 14, "/F2", 7, "0.4 0.4 0.4");
  doc.text(formatCurrency(totalMonthlySpend), 44, kpiY + 32, "/F2", 12, ink);
  doc.text(`G: ${formatCurrency(googleMonthlySpend)} | M: ${formatCurrency(metaMonthlySpend)}`, 44, kpiY + 45, "/F1", 6.5, "0.3 0.3 0.3");

  doc.rect(168.82, kpiY, kpiW, kpiH, offWhite, ink, 1.5);
  doc.text("CLOSING BALANCE", 176.82, kpiY + 14, "/F2", 7, "0.4 0.4 0.4");
  doc.text(formatCurrency(totalAvailableFunds), 176.82, kpiY + 32, "/F2", 12, successGreen);
  doc.text(`G: ${formatCurrency(googleAvailableFunds)} | M: ${formatCurrency(metaAvailableFunds)}`, 176.82, kpiY + 45, "/F1", 6.5, "0.3 0.3 0.3");

  doc.rect(301.64, kpiY, kpiW, kpiH, offWhite, ink, 1.5);
  doc.text("DAILY BURN RATE", 309.64, kpiY + 14, "/F2", 7, "0.4 0.4 0.4");
  doc.text(`${formatCurrency(effectiveDailyBurn)}/d`, 309.64, kpiY + 32, "/F2", 12, ink);
  doc.text(`Budgeted: ${formatCurrency(totalDailyBudget)}/d`, 309.64, kpiY + 45, "/F1", 6.5, "0.4 0.4 0.4");

  doc.rect(434.46, kpiY, kpiW, kpiH, offWhite, ink, 1.5);
  doc.text("ESTIMATED RUNWAY", 442.46, kpiY + 14, "/F2", 7, "0.4 0.4 0.4");
  const runwayStr = estimatedDays !== null ? `${estimatedDays} Days` : "Postpaid";
  doc.text(runwayStr, 442.46, kpiY + 32, "/F2", 12, (estimatedDays ?? 99) < 10 ? "0.8 0.1 0.1" : ink);
  doc.text((estimatedDays ?? 99) < 10 ? "Action Recommended" : "Healthy Pace", 442.46, kpiY + 45, "/F2", 6.5, (estimatedDays ?? 99) < 10 ? "0.8 0.1 0.1" : successGreen);

  // ── Channel Breakdown ──
  const chanY = 196;
  doc.text("CHANNEL & PLATFORM BREAKDOWN", 36, chanY, "/F2", 9, ink);

  doc.rect(36, chanY + 6, 523.28, 16, ink, null);
  doc.text("PLATFORM", 44, chanY + 17, "/F2", 7.5, "1 1 1");
  doc.text("MONTH SPEND", 180, chanY + 17, "/F2", 7.5, "1 1 1");
  doc.text("AVAILABLE BALANCE", 310, chanY + 17, "/F2", 7.5, "1 1 1");
  doc.text("DAILY BUDGET", 450, chanY + 17, "/F2", 7.5, "1 1 1");

  doc.rect(36, chanY + 22, 523.28, 20, "1 1 1", borderGrey, 0.5);
  doc.text("Google Ads", 44, chanY + 35, "/F2", 8.5, googleBlue);
  doc.text(formatCurrency(googleMonthlySpend), 180, chanY + 35, "/F2", 8.5, ink);
  doc.text(formatCurrency(googleAvailableFunds), 310, chanY + 35, "/F1", 8.5, successGreen);
  doc.text(`${formatCurrency(googleDailyBudget)}/d`, 450, chanY + 35, "/F1", 8.5, "0.3 0.3 0.3");

  doc.rect(36, chanY + 42, 523.28, 20, offWhite, borderGrey, 0.5);
  doc.text("Meta Ads", 44, chanY + 55, "/F2", 8.5, metaBlue);
  doc.text(formatCurrency(metaMonthlySpend), 180, chanY + 55, "/F2", 8.5, ink);
  doc.text(formatCurrency(metaAvailableFunds), 310, chanY + 55, "/F1", 8.5, successGreen);
  doc.text(`${formatCurrency(metaDailyBudget)}/d`, 450, chanY + 55, "/F1", 8.5, "0.3 0.3 0.3");

  doc.rect(36, chanY + 62, 523.28, 20, "1.0 0.984 0.922", borderGrey, 0.5);
  doc.text("Total Portfolio", 44, chanY + 75, "/F2", 8.5, ink);
  doc.text(formatCurrency(totalMonthlySpend), 180, chanY + 75, "/F2", 8.5, ink);
  doc.text(formatCurrency(totalAvailableFunds), 310, chanY + 75, "/F2", 8.5, successGreen);
  doc.text(`${formatCurrency(totalDailyBudget)}/d`, 450, chanY + 75, "/F2", 8.5, ink);

  // ── Campaigns ──
  const campY = 286;
  doc.text("TOP CAMPAIGNS BREAKDOWN", 36, campY, "/F2", 9, ink);

  doc.rect(36, campY + 6, 523.28, 16, ink, null);
  doc.text("CAMPAIGN NAME", 44, campY + 17, "/F2", 7.5, "1 1 1");
  doc.text("PLATFORM", 250, campY + 17, "/F2", 7.5, "1 1 1");
  doc.text("SPEND", 320, campY + 17, "/F2", 7.5, "1 1 1");
  doc.text("CLICKS", 390, campY + 17, "/F2", 7.5, "1 1 1");
  doc.text("CTR", 450, campY + 17, "/F2", 7.5, "1 1 1");
  doc.text("CONVERSIONS", 500, campY + 17, "/F2", 7.5, "1 1 1");

  const campaignsList: any[] = [];
  if (googleSnap?.campaigns) {
    googleSnap.campaigns.forEach((c: any) => campaignsList.push({ ...c, platform: "google" }));
  }
  if (metaSnap?.campaigns) {
    metaSnap.campaigns.forEach((c: any) => campaignsList.push({ ...c, platform: "meta" }));
  }
  campaignsList.sort((a, b) => (b.spent || 0) - (a.spent || 0));

  const campaigns = campaignsList.slice(0, 8);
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

  // ── Agency Contacts Card ──
  const teamY = 740;
  doc.rect(36, teamY, 523.28, 48, offWhite, ink, 1.5);
  doc.text("Example Agency AGENCY CONTACTS & SUPPORT", 44, teamY + 14, "/F2", 8, ink);
  doc.text(`Account Manager: ${escapeText(client.alertContacts?.accountManager || "Accounts Lead")}`, 44, teamY + 28, "/F1", 7.5, "0.3 0.3 0.3");
  doc.text(`Pod Strategy Lead: ${escapeText(client.alertContacts?.podManager || "Example Agency Pod")}`, 44, teamY + 38, "/F1", 7.5, "0.3 0.3 0.3");
  doc.text("Email: user3@example.com", 300, teamY + 28, "/F1", 7.5, "0.3 0.3 0.3");
  doc.text(`Client Notification Recipients: ${client.clientEmails?.length || 0} emails`, 300, teamY + 38, "/F1", 7.5, "0.4 0.4 0.4");

  drawAllFooters(doc, "Monthly Client Performance Briefing", brandYellow, ink);

  return doc.toBlob();
}

export function downloadMonthlyReportPdf(client: any, googleSnap?: any, metaSnap?: any): void {
  const blob = buildMonthlyReportPdfBlob(client, googleSnap, metaSnap);
  const clientSlug = client.slug || client.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  triggerDownload(blob, `ExampleAgency_${clientSlug}_Monthly_Report_${new Date().toISOString().slice(0, 7)}.pdf`);
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  let binary = "";
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}
