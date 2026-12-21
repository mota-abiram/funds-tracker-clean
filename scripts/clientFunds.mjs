// scripts/clientFunds.mjs
//
// Private, read-only funds view for ONE client, shown inside the trackr (QC
// Sheet) dashboard. Unlike runwayStatus.mjs this returns real balances, so the
// route requires FUNDS_TRACKER_API_KEY; only trackr's server-side function
// holds it, never a browser.

const digits = (v) => String(v ?? "").replace(/\D/g, "");
const normaliseName = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const num = (v) => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));

/** Same match order as the /open page (frontend/src/pages/OpenClient.tsx). */
export const findClient = (clients, { google, meta, names }) => {
  const g = digits(google);
  const m = digits(meta);
  const wanted = (names || []).map(normaliseName).filter(Boolean);
  const nameMatches = (c) => wanted.includes(normaliseName(c.name));

  if (g) {
    const byGoogle = clients.find((c) => digits(c.google_ads_customer_id) === g);
    if (byGoogle) return byGoogle;
  }
  const byMeta = m ? clients.filter((c) => (c.meta_ad_account_ids || []).some((id) => digits(id) === m)) : [];
  return byMeta.find(nameMatches) ?? clients.find(nameMatches) ?? (byMeta.length === 1 ? byMeta[0] : undefined);
};

/** One platform's card from the client row + its newest snapshot. */
export const platformFunds = (client, platform, snapshot) => {
  if (!snapshot) return null;
  const billing = platform === "google" ? client.google_billing_type : client.meta_billing_type;
  const postpaid = billing === "postpaid" || snapshot.account_type === "postpaid";
  // The manual balance on the client row supersedes the synced figure, as in SpendFlow's UI.
  const override = num(platform === "google" ? client.google_available_funds : client.meta_available_funds);
  const availableFunds = postpaid ? null : override ?? num(snapshot.available_funds);
  const dailyBudget = num(snapshot.daily_budget);
  const burn = num(snapshot.effective_daily_burn) > 0 ? num(snapshot.effective_daily_burn) : dailyBudget;
  let daysRemaining = null;
  if (!postpaid) {
    daysRemaining =
      availableFunds !== null && burn > 0
        ? Math.round((availableFunds / burn) * 10) / 10
        : num(snapshot.days_remaining);
  }
  return {
    postpaid,
    availableFunds,
    dailyBudget,
    daysRemaining,
    todaySpend: num(snapshot.today_spend),
    monthlySpend: num(snapshot.monthly_spend),
    updatedAt: snapshot.updated_at ?? null,
  };
};

export const loadClientFunds = async (fetchSupabase, query) => {
  const get = async (path) => {
    const res = await fetchSupabase(path);
    if (!res.ok) throw new Error(`Supabase query failed: ${res.status}`);
    return res.json();
  };

  const clients = await get(
    "/clients?select=id,name,slug,google_ads_customer_id,meta_ad_account_ids,google_available_funds,meta_available_funds,google_billing_type,meta_billing_type"
  );
  const client = findClient(clients, query);
  if (!client) return { matched: false };

  const id = encodeURIComponent(client.id);
  const latest = (platform) =>
    get(`/spend_snapshots?client_id=eq.${id}&platform=eq.${platform}&order=updated_at.desc&limit=1`);
  const [google, meta, payments] = await Promise.all([
    latest("google"),
    latest("meta"),
    get(`/payments?client_id=eq.${id}&select=platform,amount,date,method&order=date.desc,created_at.desc&limit=5`),
  ]);

  return {
    matched: true,
    name: client.name,
    platforms: {
      google: platformFunds(client, "google", google[0]),
      meta: platformFunds(client, "meta", meta[0]),
    },
    payments: payments.map((p) => ({ platform: p.platform, amount: num(p.amount), date: p.date, method: p.method ?? null })),
  };
};
