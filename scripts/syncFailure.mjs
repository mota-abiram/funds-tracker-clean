// When an ad account cannot be read, record why and keep the last good figures.
// Never save 0 for "unknown": the page shows sync_info as an error instead.

/** google-ads-api errors carry the text in errors[], not in message. */
export const adsErrorMessage = (err) =>
  err?.errors?.map((e) => e.message).join("; ") || err?.message || String(err);

/** Turns Google's wording into what the team needs to do. */
export const explainGoogleError = (message, mccId) => {
  if (/permission to access customer/i.test(message)) {
    return `Google Ads account is not linked to the manager account (${mccId}) or the ID is wrong`;
  }
  if (/not yet enabled|deactivated/i.test(message)) return "Google Ads account is deactivated or not yet enabled";
  return String(message).slice(0, 200);
};

export const recordSyncFailure = async ({ url, key, clientId, platform, syncInfo, today, now, fetchImpl = fetch }) => {
  const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  const base = `${url}/rest/v1/spend_snapshots`;
  const found = await fetchImpl(`${base}?client_id=eq.${clientId}&platform=eq.${platform}&select=id,sync_info&order=updated_at.desc&limit=1`, { headers });
  if (!found.ok) throw new Error(`could not record sync failure: HTTP ${found.status}`);
  const [last] = await found.json();

  // updated_at is left alone on an existing row, so "Updated" stays the last good sync.
  const res = last
    ? await fetchImpl(`${base}?id=eq.${last.id}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ sync_info: { ...syncInfo, neverSynced: last.sync_info?.neverSynced === true } }),
      })
    : await fetchImpl(base, {
        method: "POST",
        headers: { ...headers, Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify({
          id: `snap_${platform}_${clientId}_${today}`,
          client_id: clientId,
          platform,
          date: today,
          available_funds: null,
          daily_budget: null,
          monthly_spend: null,
          today_spend: null,
          days_remaining: null,
          sync_info: { ...syncInfo, neverSynced: true },
          updated_at: now,
        }),
      });
  if (!res.ok) throw new Error(`could not record sync failure: HTTP ${res.status}`);
};
