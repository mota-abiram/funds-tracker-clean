# Example Agency - SpendFlow (Funds Tracker)
### Enterprise Ad Budget Monitoring & Automated Runway Management Platform

---

## 1. Executive Summary

**SpendFlow (Example Agency Funds Tracker)** is an internal agency platform built to solve ad budget exhaustion, pacing oversights, and manual client reporting across multiple advertising platforms.

By integrating directly with **Google Ads MCC** and **Meta Ads (Facebook / Instagram)** APIs, SpendFlow continuously tracks live balances, daily burn rates, and projected runway days across 30+ enterprise client accounts. It automatically notifies Account Managers, Media Buyers, and Leadership before accounts run out of funds.

* **Live Production URL:** `https://spendflow.example.com`
* **Target Audience:** Account Managers, PPC / Performance Marketers, Pod Managers, Agency Leadership

---

## 2. Core Business Problems Solved

| Problem | Traditional Agency Workflow | SpendFlow Solution |
| :--- | :--- | :--- |
| **Silent Campaign Stops** | Media buyers manually log in to each Google / Meta dashboard daily. Surprise zero-balance halts campaigns. | Real-time runway engine calculates exact days remaining; flags Critical (< 5 days) and Warning (< 10 days) statuses automatically. |
| **Manual Executive Reports** | Account managers spend 1 to 2 hours every morning compiling budget summaries into spreadsheets. | Automated Daily Digest sent at 9:00 AM IST with a vector PDF summary attached. |
| **Scattered Client Data** | Prepaid balances, postpaid limits, and GST overhead calculations are tracked across multiple sheets. | Single unified dashboard with 18% GST auto-factored into net ad runway. |
| **Credential & Link Failures** | Expired tokens or unlinked MCC accounts are only caught after campaigns stop spending. | Automated Sync & Credential Health Audit alerts Account Managers to token expirations and permission blockers. |

---

## 3. High-Level Architecture

```mermaid
flowchart TD
    subgraph Data Sources
        G[Google Ads MCC API] --> S[Sync Engine]
        M[Meta Graph API v19.0] --> S[Sync Engine]
    end

    subgraph Backend & Database
        S -->|Every 3 Hours / Manual| DB[(Supabase PostgreSQL)]
        DB --> API[Node.js REST API Server]
        CRON[Linux Cron / PM2] --> S
        CRON --> DIGEST[Daily Digest & PDF Generator]
    end

    subgraph Notification Engine
        DIGEST --> ZEPTO[Zoho ZeptoMail]
        ZEPTO --> EMAIL[Executive Email + Vector PDF]
    end

    subgraph Frontend Dashboard
        DB -->|Realtime / REST| SPA[React 18 + Vite SPA]
        API --> SPA
        SPA --> USERS[PPC Teams, AMs & Leadership]
    end
```

---

## 4. Key Platform Features

### A. Real-Time Unified Dashboard
* **Client Cards & Platform Segregation:** Instant view of Google Ads and Meta Ads wallets, daily burn rates, and days of runway left.
* **Smart Filtering:** Tabs for All Accounts, Critical Runway, Warning, Active, Paused, Deactivated, Google Only, and Meta Only.
* **10-Day / 15-Day Zero-Funds Detection:** Highlights accounts sitting at zero funds with no active campaigns for clean pipeline audits.
* **One-Click Live Sync:** Triggers immediate ad platform data refresh directly from the browser.

### B. Automated Executive Daily Digest (9:00 AM IST)
* Dispatched every morning to agency management and performance leads.
* Evaluates all client ad accounts into three tiers:
  * **Critical (< 5 days remaining):** Urgent top-up needed.
  * **Warning (5 to 10 days remaining):** Pacing on watch.
  * **Healthy (> 10 days remaining):** Budget runway intact.
* Attaches an auto-generated, executive vector PDF report sorted by urgency.

### C. Client & Performance Reports Hub
* **Branded PDF Export:** Single-client or whole-agency PDF reports formatted with Example Agency branding.
* **Quick Report Generation:** Instant single-click modal to generate custom date-range performance summaries.
* **Runway Gauge:** Interactive visual gauge reflecting current burn vs remaining balance.

### D. Account Manager Health & Credential Audits
* Dedicated audit script scans all accounts for:
  * Expired or invalid Meta access tokens.
  * Google Ads IDs not properly linked under the agency MCC (`9999999999`).
  * Missing client notification emails or WhatsApp alert numbers.

### E. Multi-Tier Role-Based Access Control (RBAC)
* **Admin / Management:** Full system access, agency settings, team invitations, and threshold configuration.
* **PPC / Performance Marketers / Account Managers:** Client creation, budget updates, report generation, and campaign monitoring.
* **Viewers / New Staff:** Read-only access with a built-in "Request Access" workflow notifying management via email upon sign-up.

---

## 5. Technology Stack

| Layer | Technologies Used |
| :--- | :--- |
| **Frontend UI** | React 18, TypeScript, Vite, Tailwind CSS, Lucide Icons, Recharts |
| **Database & Auth** | Supabase (PostgreSQL, Row Level Security, Realtime Subscriptions, GoTrue Auth) |
| **Backend & APIs** | Node.js (ESM), Express-style REST API server, PM2 cluster mode |
| **Ad Integrations** | Google Ads REST API v17 (via MCC `9999999999`), Meta Graph API v19.0 |
| **Email Delivery** | Zoho ZeptoMail API with transactional TLS authentication |
| **PDF Generation** | Custom low-level vector PDF builder (zero bloated headless browser dependencies) |
| **Hosting & Infra** | Dedicated Linux VPS (Ubuntu), Nginx Reverse Proxy, SSL via Let's Encrypt |

---

## 6. Security & Hardening Highlights

* **Row Level Security (RLS):** Sensitive tables (`agency_settings`, `team_members`) are protected from unauthorized public queries.
* **Subresource Integrity (SRI):** Automated SHA-384 cryptographic hashing on all frontend bundle assets.
* **OWASP Security Headers:** Enforced `Content-Security-Policy` (CSP), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Strict-Transport-Security`.
* **Zero Secret Leakage:** Service role keys and ad platform developer tokens are isolated in server environment files and never exposed to client-side code.

---

## 7. Operational Schedules (VPS Crontab)

| Schedule | Frequency | Task Description |
| :--- | :--- | :--- |
| `0 */3 * * *` | Every 3 hours | Full master sync of all Google Ads & Meta Ads accounts to Supabase. |
| `0 9 * * *` | Daily at 9:00 AM IST | Morning executive digest email dispatch with attached PDF summary. |
| `0 20 28,30 * *` | End of month (8:00 PM IST) | Monthly performance report generation and archiving. |

---

## 8. Presentation Talking Points for the Team

1. **Automation Over Manual Overhead:** Eliminates 30 to 45 minutes of manual checking per Account Manager every morning.
2. **Revenue Protection:** Prevents ad campaign pauses during peak client conversion hours.
3. **Transparency:** Gives leadership instant, real-time visibility into overall agency ad spend across platforms with one click.
4. **Reliability:** Built with lightweight vector PDF generators and multi-level fallbacks so daily reporting never breaks.
