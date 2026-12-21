/**
 * Both platforms report campaign spend PRE-TAX, but debit the account
 * TAX-INCLUSIVE. Runway must therefore divide by a grossed-up daily burn.
 *
 * Measured, not assumed:
 *  - Google: billing "net cost" vs metrics.cost_micros ran +17.13% (July) and
 *    +17.22% (Aug 1-8) — 18% GST less small credits.
 *  - Meta: wallet balance fell 1.1807x faster than reported spend across 14
 *    consecutive half-hourly snapshots for Rubrick Exit -14.
 *
 * 18% is the statutory GST rate on ads in India and is marginally
 * conservative, which is the safe direction for a low-balance alert.
 */
export const GST_RATE = 0.18;
export const TAX_MULTIPLIER = 1 + GST_RATE;
