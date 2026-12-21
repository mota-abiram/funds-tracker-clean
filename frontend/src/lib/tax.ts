/**
 * Runway in days for a given balance.
 *
 * `availableFunds` and `effectiveDailyBurn` are always written by the sync in
 * the same terms — both grossed up for a prepaid wallet, both pre-tax for a
 * monthly invoice cap — so this is a plain division. Applying a tax factor
 * here would double-count it, since it has already cancelled out.
 *
 * Older snapshots predate `effectiveDailyBurn`; those fall back to the raw
 * daily budget, which is correct for monthly-invoice accounts and understates
 * runway slightly for prepaid ones until the next sync overwrites them.
 */
export const computeDaysRemaining = (
  availableFunds: number | null | undefined,
  dailyBudget: number | null | undefined,
  effectiveDailyBurn?: number | null
): number | null => {
  if (availableFunds === null || availableFunds === undefined) return null;
  const burn = effectiveDailyBurn && effectiveDailyBurn > 0 ? effectiveDailyBurn : dailyBudget;
  if (!burn || burn <= 0) return null;
  return Math.round((availableFunds / burn) * 10) / 10;
};
