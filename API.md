# Example Agency Funds Tracker: REST API Documentation

The **Funds Tracker Public REST API** enables external applications, CRMs, Slack bots, mobile apps, and automated workflows to interact with your agency ad spend metrics, runway warnings, client status, and refill payments.

---

## 1. Base URLs

| Environment | Base URL |
| :--- | :--- |
| **Production Domain** | `https://spendflow.example.com/api/v1` |
| **Local Standalone Server** | `http://localhost:4000/api/v1` |
| **Vite Dev Server (Frontend)** | `http://localhost:3000/api/v1` |
| **Cloud Functions (Serverless)** | `https://<region>-<project-id>.cloudfunctions.net/api/v1` |

---

## 2. Authentication

All protected endpoints require an API Key. You can provide it via:
1. **HTTP Header (Recommended)**:
   ```http
   x-api-key: YOUR_FUNDS_TRACKER_API_KEY
   ```
2. **Bearer Authorization Header**:
   ```http
   Authorization: Bearer YOUR_FUNDS_TRACKER_API_KEY
   ```
3. **Query Parameter (Useful for quick browser testing)**:
   ```
   ?api_key=YOUR_FUNDS_TRACKER_API_KEY
   ```

> [!NOTE]
> Configure or change the API Key in your `.env` file via `FUNDS_TRACKER_API_KEY`.

---

## 3. Endpoints Overview

| Method | Endpoint | Description | Auth Required |
| :--- | :--- | :--- | :---: |
| `GET` | `/api/v1/health` | Service health status & connection check | No |
| `GET` | `/api/v1/overview` | Overall agency finances, total funds, runway & critical alerts | **Yes** |
| `GET` | `/api/v1/clients` | List all configured clients with runway & budget status | **Yes** |
| `GET` | `/api/v1/clients/:id` | Single client details, snapshots, ad accounts & recent refills | **Yes** |
| `POST` | `/api/v1/clients` | Create a new client profile | **Yes** |
| `PATCH`| `/api/v1/clients/:id` | Update client status (`active`, `paused`, `deactivated`), budgets | **Yes** |
| `GET` | `/api/v1/payments` | List recorded wallet refills and payments | **Yes** |
| `POST` | `/api/v1/payments` | Record a new wallet refill / payment (also updates funds and evaluates budget alerts) | **Yes** |
| `PUT` | `/api/v1/payments/:id` | Edit a payment (`amount`, `date`, `method`, `notes`); adjusts client funds | **Yes** |
| `DELETE` | `/api/v1/payments/:id` | Delete a payment; subtracts it from client funds | **Yes** |
| `GET` | `/api/v1/clients/:id/budget` | This month's budget added vs thresholds (google / meta / combined) | **Yes** |
| `GET` | `/api/v1/clients/:id/budget-logs` | Latest 10 threshold changes | **Yes** |
| `PUT` | `/api/v1/clients/:id/budget-thresholds` | Body `{google?, meta?, warnPercent?, changedBy?}`; logs changes (max 10 kept), emails on warn/exceeded | **Yes** |
| `POST` | `/api/v1/sync` | Trigger an on-demand sync from Google Ads / Meta Ads | **Yes** |
| `POST` | `/api/v1/reports/digest`| Trigger daily morning executive digest email | **Yes** |
| `POST` | `/api/v1/reports/monthly`| Trigger monthly client performance PDF & HTML reports | **Yes** |

---

## 4. Endpoints & Examples

### 1. Health Check
```bash
curl -X GET "https://spendflow.example.com/api/v1/health"
```
**Response (200 OK):**
```json
{
  "status": "ok",
  "service": "Example Agency Funds Tracker API",
  "version": "1.0.0",
  "timestamp": "2026-11-04T09:45:00.000Z",
  "supabaseConnected": true
}
```

---

### 2. Agency Overview
Get total available funds, daily burn rate, monthly ad spend, and critical runway alerts.
```bash
curl -X GET "https://spendflow.example.com/api/v1/overview" \
  -H "x-api-key: YOUR_FUNDS_TRACKER_API_KEY"
```
**Response (200 OK):**
```json
{
  "summary": {
    "totalAvailableFunds": 3430742,
    "totalDailyBudget": 278125,
    "totalMonthlySpend": 548363,
    "estimatedDaysOfRunway": 12.3,
    "recommendedAgencyRefill": 4913008
  },
  "counts": {
    "total": 33,
    "active": 33,
    "paused": 0,
    "deactivated": 0,
    "critical": 12,
    "warning": 3,
    "healthy": 18
  },
  "criticalClients": [
    {
      "id": "3QP9ziPRNUBFRKN5hOJt",
      "name": "Amara",
      "daysRemaining": 1.8,
      "availableFunds": 8500,
      "dailyBudget": 4800
    }
  ],
  "generatedAt": "2026-11-04T09:45:00.000Z"
}
```

---

### 3. List Clients
Query clients with optional filters: `?status=active|paused|deactivated` or `?search=amara`.
```bash
curl -X GET "https://spendflow.example.com/api/v1/clients?status=active" \
  -H "x-api-key: YOUR_FUNDS_TRACKER_API_KEY"
```
**Response (200 OK):**
```json
{
  "total": 33,
  "clients": [
    {
      "id": "3QP9ziPRNUBFRKN5hOJt",
      "name": "Amara",
      "slug": "amara",
      "status": "active",
      "availableFunds": 48131,
      "dailyBudget": 4300,
      "daysRemaining": 9.5,
      "healthStatus": "warning",
      "platforms": {
        "google": {
          "active": true,
          "customerId": "9999999999",
          "billingType": "prepaid",
          "funds": 48131,
          "spend": 124500
        },
        "meta": {
          "active": false,
          "accountIds": [],
          "billingType": "prepaid",
          "funds": 0,
          "spend": 0
        }
      },
      "lastTopUpDate": null,
      "updatedAt": "2026-11-04T05:17:35.000Z"
    }
  ]
}
```

---

### 4. Single Client Details
```bash
curl -X GET "https://spendflow.example.com/api/v1/clients/3QP9ziPRNUBFRKN5hOJt" \
  -H "x-api-key: YOUR_FUNDS_TRACKER_API_KEY"
```

---

### 5. Record a Refill / Payment
Log a top-up or wallet refill from a CRM or accounting tool.
```bash
curl -X POST "https://spendflow.example.com/api/v1/payments" \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_FUNDS_TRACKER_API_KEY" \
  -d '{
    "client_id": "3QP9ziPRNUBFRKN5hOJt",
    "amount": 50000,
    "platform": "google",
    "date": "2026-11-04",
    "method": "Net Banking",
    "notes": "Refill via client request"
  }'
```

---

### 6. Trigger On-Demand Platform Sync
Trigger an immediate pull from Google Ads and Meta Ads APIs.
```bash
curl -X POST "https://spendflow.example.com/api/v1/sync" \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_FUNDS_TRACKER_API_KEY" \
  -d '{"clientId": "all"}'
```

---

### 7. Trigger Scheduled Reports
* **Daily Digest**:
  ```bash
  curl -X POST "https://spendflow.example.com/api/v1/reports/digest" \
    -H "x-api-key: YOUR_FUNDS_TRACKER_API_KEY"
  ```
* **Monthly Report (Single Client or All)**:
  ```bash
  curl -X POST "https://spendflow.example.com/api/v1/reports/monthly" \
    -H "Content-Type: application/json" \
    -H "x-api-key: YOUR_FUNDS_TRACKER_API_KEY" \
    -d '{"clientId": "3QP9ziPRNUBFRKN5hOJt"}'
  ```

---

## 5. Running the API Server Locally

### Standalone Server:
```bash
npm run api
```
Starts on `http://localhost:4000`. You can configure the port using `API_PORT=5000 npm run api`.

### Integrated with Frontend:
Whenever `npm run dev` is running, the API is available directly at `http://localhost:3000/api/v1/*`.

