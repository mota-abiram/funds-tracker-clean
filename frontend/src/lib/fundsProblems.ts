// Why a client's funds are missing or can't be trusted, in words the page shows.
// Type-only imports so scripts can test this file with plain node.
import type { Client, SpendSnapshot } from "../hooks/useClients";

export interface FundsProblem {
  severity: "error" | "warning";
  message: string;
}

/** The sync runs every 3 hours; two missed runs means something is broken. */
export const STALE_AFTER_HOURS = 7;

const when = (ms: number) =>
  new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function snapshotTime(snap: SpendSnapshot): number {
  return snap.updatedAt?.toDate ? snap.updatedAt.toDate().getTime() : NaN;
}

export function fundsProblems(
  client: Client,
  platform: "google" | "meta",
  snap: SpendSnapshot | undefined,
  now: number = Date.now()
): FundsProblem[] {
  const configured = platform === "google" ? !!client.googleAdsCustomerId : (client.metaAdAccountIds?.length ?? 0) > 0;
  const deactivated = client.status === "deactivated" || (!client.status && client.isActive === false);
  if (!configured || deactivated) return [];

  const name = platform === "google" ? "Google Ads" : "Meta Ads";
  if (!snap) {
    return [{ severity: "error", message: `No ${name} funds data: this account has not been synced. Check the account ID and its access; the sync runs every 3 hours.` }];
  }

  const info = snap.syncInfo;
  const at = snapshotTime(snap);
  if (info?.status === "failed") {
    const reason = info.errors?.[0]?.message || "the account could not be read";
    const shown = info.neverSynced ? "No figures have ever been read for it." : `The figures shown are old (last good sync ${when(at)}) and may be wrong.`;
    return [{ severity: "error", message: `${name} sync failed: ${reason.replace(/\.$/, "")}. ${shown}` }];
  }

  const problems: FundsProblem[] = [];
  const hours = (now - at) / 3_600_000;
  if (hours > STALE_AFTER_HOURS) {
    const age = hours < 48 ? `${Math.floor(hours)} hours` : `${Math.floor(hours / 24)} days`;
    problems.push({ severity: "error", message: `${name} figures are ${age} old (last sync ${when(at)}). The scheduled sync is not updating this account.` });
  }
  if (info?.status === "partial") {
    problems.push({ severity: "warning", message: `${info.errors.length} ${name} account(s) failed to sync, so funds may be understated: ${info.errors[0]?.message ?? ""}` });
  }
  for (const issue of info?.issues ?? []) {
    problems.push({ severity: "error", message: `${name} payment issue: ${issue.label}. Ads may stop.` });
  }

  const manual = platform === "google" ? client.googleAvailableFunds : client.metaAvailableFunds;
  const funds = manual ?? snap.availableFunds ?? 0;
  if (info?.fundsUnknown) {
    problems.push({
      severity: "warning",
      message: `${name} reports no account budget, so funds can't be read automatically. ${funds > 0 ? "The figure shown was entered manually." : "Add the balance manually."}`,
    });
  } else if (funds <= 0 && snap.accountType !== "postpaid") {
    problems.push({ severity: "warning", message: `No funds left: ${name} reports ₹0 available.` });
  }
  return problems;
}
