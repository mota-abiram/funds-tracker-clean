// Keyword & Budget Planner Engine for Example Agency SpendFlow
// Uses Anthropic Claude + Live Google Ads Keyword Planner API (v23)

const FX_TO_INR = {
  INR: 1,
  USD: 84,
  AED: 22.9,
  GBP: 106,
  EUR: 91,
  SGD: 62.5,
  AUD: 55,
  CAD: 61,
};

const r2 = (n) => Math.round(n * 100) / 100;

function convertFx(amount, from, to) {
  if (!Number.isFinite(amount) || from === to) return amount;
  const f = FX_TO_INR[from] ?? 1;
  const t = FX_TO_INR[to] ?? 1;
  return (amount * f) / t;
}

async function getGoogleAccessToken(clientId, clientSecret, refreshToken) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Google OAuth answered ${res.status}`);
  const j = await res.json();
  if (!j.access_token) throw new Error("Google OAuth returned no access token");
  return j.access_token;
}

function getGoogleAdsProvider() {
  const devToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN || process.env.GOOGLE_DEVELOPER_TOKEN;
  const clientId = process.env.GOOGLE_ADS_CLIENT_ID || process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_ADS_REFRESH_TOKEN || process.env.GOOGLE_REFRESH_TOKEN;
  const customerId = (process.env.GOOGLE_ADS_CUSTOMER_ID || process.env.GOOGLE_CUSTOMER_ID || "").replace(/\D/g, "");
  const loginCustomerId = (process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID || process.env.GOOGLE_MCC_ID || "").replace(/\D/g, "");
  const apiVersion = process.env.GOOGLE_ADS_API_VERSION || "v23";

  if (!devToken || !clientId || !clientSecret || !refreshToken || !customerId) {
    return null;
  }

  return {
    name: "google-ads",
    async metrics(keywords, currency) {
      const out = {};
      const token = await getGoogleAccessToken(clientId, clientSecret, refreshToken);
      const accCur = process.env.GOOGLE_ADS_ACCOUNT_CURRENCY || "INR";
      const geo = process.env.PLANNER_GEO_ID || "2356";
      const lang = process.env.GOOGLE_ADS_LANGUAGE_ID || "1000";

      for (let i = 0; i < keywords.length; i += 700) {
        const chunk = keywords.slice(i, i + 700);
        const res = await fetch(
          `https://googleads.googleapis.com/${apiVersion}/customers/${customerId}:generateKeywordHistoricalMetrics`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "developer-token": devToken,
              ...(loginCustomerId ? { "login-customer-id": loginCustomerId } : {}),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              keywords: chunk,
              language: `languageConstants/${lang}`,
              geoTargetConstants: [`geoTargetConstants/${geo}`],
              keywordPlanNetwork: "GOOGLE_SEARCH",
            }),
            signal: AbortSignal.timeout(60_000),
          }
        );
        if (!res.ok) {
          const t = await res.text();
          throw new Error(`Google Ads answered ${res.status}: ${t.slice(0, 200)}`);
        }
        const j = await res.json();
        for (const r of j.results || []) {
          if (!r.text) continue;
          const m = r.keywordMetrics || {};
          const bid = (v) =>
            v === undefined || v === null || v === "" ? null : r2(convertFx(Number(v) / 1e6, accCur, currency));
          out[r.text.toLowerCase()] = {
            volume: m.avgMonthlySearches === undefined ? null : Number(m.avgMonthlySearches),
            low: bid(m.lowTopOfPageBidMicros),
            high: bid(m.highTopOfPageBidMicros),
          };
        }
      }
      return out;
    },
  };
}

function getDataForSeoProvider() {
  const login = process.env.DATAFORSEO_LOGIN;
  const password = process.env.DATAFORSEO_PASSWORD;
  if (!login || !password) return null;

  return {
    name: "dataforseo",
    async metrics(keywords, currency) {
      const out = {};
      const loc = Number(process.env.PLANNER_GEO_ID || 2356);
      const lang = process.env.PLANNER_LANGUAGE_CODE || "en";
      const bidCur = process.env.DATAFORSEO_CURRENCY || "USD";
      for (let i = 0; i < keywords.length; i += 1000) {
        const chunk = keywords.slice(i, i + 1000);
        const res = await fetch(
          `${process.env.DATAFORSEO_BASE_URL || "https://api.dataforseo.com"}/v3/keywords_data/google_ads/search_volume/live`,
          {
            method: "POST",
            headers: {
              Authorization: "Basic " + Buffer.from(`${login}:${password}`).toString("base64"),
              "Content-Type": "application/json",
            },
            body: JSON.stringify([{ keywords: chunk, location_code: loc, language_code: lang }]),
            signal: AbortSignal.timeout(60_000),
          }
        );
        if (!res.ok) throw new Error(`DataForSEO answered ${res.status}`);
        const json = await res.json();
        const task = json.tasks?.[0];
        if (!task || task.status_code !== 20000) {
          throw new Error(`DataForSEO: ${task?.status_message || json.status_message || "no task result"}`);
        }
        for (const r of task.result || []) {
          if (!r.keyword) continue;
          const bid = (v) => (v === null || v === undefined ? null : r2(convertFx(v, bidCur, currency)));
          out[r.keyword.toLowerCase()] = {
            volume: r.search_volume ?? null,
            low: bid(r.low_top_of_page_bid),
            high: bid(r.high_top_of_page_bid),
          };
        }
      }
      return out;
    },
  };
}

function pickProvider() {
  const want = process.env.KEYWORD_PROVIDER;
  if (want === "google-ads") return getGoogleAdsProvider();
  if (want === "dataforseo") return getDataForSeoProvider();
  return getGoogleAdsProvider() || getDataForSeoProvider();
}

const SYSTEM = `You plan Google Search campaigns. From the client brief, design the campaign structure and pick keywords using real Keyword Planner data.
Process: draft 10-14 realistic buyer-intent search keywords per service (service + location, near me, best, cost and price variants, and the local language mix the market really uses). Call keyword_metrics with ALL drafted keywords at once. Then keep keywords that have search volume, replace dead ones (no data or zero volume) with better variants and check those with another keyword_metrics call (at most 3 calls in total). Keep 6-12 keywords per ad group.
Structure: one ad group per service or product in the brief. If the brief has several locations make one campaign per location and put that location in the keywords, otherwise one campaign.
Finish with ONLY valid JSON, no prose, no code fences: {"campaigns":[{"name":"string","adGroups":[{"name":"string","keywords":["string"]}]}]}. Lowercase keywords, no duplicates inside an ad group.`;

const TOOLS = [
  {
    name: "keyword_metrics",
    description:
      "Look up Google Keyword Planner data for keywords: average monthly searches and low/high top-of-page bid in the client's currency. Keywords missing from the result have no data.",
    input_schema: {
      type: "object",
      properties: {
        keywords: { type: "array", items: { type: "string" }, description: "Keywords to look up, max 300." },
      },
      required: ["keywords"],
    },
  },
];

async function callClaude(messages) {
  const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
  const res = await fetch(`${process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com"}/v1/messages`, {
    method: "POST",
    headers: {
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({ model, max_tokens: 4000, system: SYSTEM, tools: TOOLS, messages }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`Anthropic answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

const norm = (k) => String(k).toLowerCase().replace(/\s+/g, " ").trim();

async function planWithProvider(brief, provider) {
  const cache = {};
  const lookup = async (kws) => {
    const need = Array.from(new Set(kws.map(norm).filter(Boolean)))
      .filter((k) => !(k in cache))
      .slice(0, 300);
    if (need.length) {
      const got = await provider.metrics(need, brief.currency);
      for (const k of need) cache[k] = got[k] ?? { volume: null, low: null, high: null };
    }
  };

  const messages = [{ role: "user", content: `Client brief:\n${JSON.stringify(brief)}` }];
  let text = "";
  for (let turn = 0; turn < 6; turn++) {
    const r = await callClaude(messages);
    messages.push({ role: "assistant", content: r.content });
    const uses = (r.content || []).filter((b) => b.type === "tool_use");
    if (!uses.length) {
      text = (r.content || []).map((b) => (b.type === "text" ? b.text : "")).join("");
      break;
    }
    const results = [];
    for (const u of uses) {
      const kws = Array.isArray(u.input?.keywords) ? u.input.keywords.map(norm) : [];
      await lookup(kws);
      const body = {};
      for (const k of kws) body[k] = cache[k] ?? null;
      results.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(body) });
    }
    messages.push({ role: "user", content: results });
  }

  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b < 0) throw new Error("Claude did not return a plan.");
  let parsed;
  try {
    parsed = JSON.parse(text.slice(a, b + 1));
  } catch {
    throw new Error("Claude returned invalid JSON.");
  }

  const final = (parsed.campaigns || []).map((c) => ({
    name: String(c.name || "Campaign"),
    adGroups: (c.adGroups || []).map((g) => ({
      name: String(g.name || "Ad group"),
      keywords: Array.from(new Set((g.keywords || []).map(norm).filter(Boolean))),
    })),
  }));
  await lookup(final.flatMap((c) => c.adGroups.flatMap((g) => g.keywords)));

  const campaigns = final.map((c, ci) => ({
    id: `c${ci}`,
    name: c.name,
    adGroups: c.adGroups.map((g, gi) => ({
      id: `g${ci}_${gi}`,
      name: g.name,
      keywords: g.keywords.map((k, ki) => ({
        id: `g${ci}_${gi}_k${ki}`,
        keyword: k,
        ...(cache[k] ?? { volume: null, low: null, high: null }),
      })),
    })),
  }));
  if (!campaigns.some((c) => c.adGroups.some((g) => g.keywords.length))) {
    throw new Error("No keywords were produced.");
  }
  return { brief, campaigns, source: "keyword-planner", generatedAt: new Date().toISOString() };
}

function cleanBrief(raw) {
  if (!raw || typeof raw !== "object") return "Missing brief.";
  const list = (v) =>
    Array.isArray(v)
      ? v
          .map((x) => String(x).trim())
          .filter(Boolean)
          .slice(0, 40)
      : [];
  const services = list(raw.services);
  if (!services.length) return "Add at least one service or product.";
  const n = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  return {
    business: String(raw.business ?? "").trim().slice(0, 120),
    niche: String(raw.niche ?? "").trim().slice(0, 120),
    services,
    locations: list(raw.locations).slice(0, 10),
    currency: /^[A-Z]{3}$/.test(String(raw.currency)) ? String(raw.currency) : "INR",
    budgetAmount: n(raw.budgetAmount, 60000),
    budgetPeriod: raw.budgetPeriod === "daily" ? "daily" : "monthly",
    leadsPerDay: n(raw.leadsPerDay, 4),
    clicksPerLead: n(raw.clicksPerLead, 10),
  };
}

export async function handlePlanRequest(rawBody) {
  const brief = cleanBrief(rawBody);
  if (typeof brief === "string") {
    return { status: 400, data: { error: brief } };
  }

  const provider = pickProvider();
  if (!provider) {
    return { status: 500, data: { error: "Keyword Planner provider credentials are not configured." } };
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return { status: 500, data: { error: "ANTHROPIC_API_KEY is not set." } };
  }

  try {
    const plan = await planWithProvider(brief, provider);
    return { status: 200, data: plan };
  } catch (e) {
    return {
      status: 502,
      data: { error: `Planning failed (${provider.name}): ${e instanceof Error ? e.message : "unknown error"}` },
    };
  }
}
