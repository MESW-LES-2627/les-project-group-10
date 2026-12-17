// The platform fee rule. This file is the only place the fee is calculated and rounded.
// It has no database access, so it can be tested on its own. pricing.queries.ts reads the rate.

export const BASIS_POINTS_PER_PERCENT = 100;
export const MAX_FEE_BASIS_POINTS = 100 * BASIS_POINTS_PER_PERCENT;

export type Quote = {
  /** What the mentor set for the session. */
  servicePriceCents: number;
  /** The platform fee, added on top of the service price. */
  feeCents: number;
  /** What the student pays, and what Stripe charges. */
  totalCents: number;
};

/**
 * The fee is the service price times the rate, rounded to the nearest cent (halves round up).
 * Whole-number arithmetic only, so the result never depends on floating point.
 */
export function calculateQuote(servicePriceCents: number, feeBasisPoints: number): Quote {
  if (!Number.isSafeInteger(servicePriceCents) || servicePriceCents < 0) {
    throw new RangeError('The service price must be a whole number of cents, zero or more');
  }
  if (
    !Number.isSafeInteger(feeBasisPoints) ||
    feeBasisPoints < 0 ||
    feeBasisPoints > MAX_FEE_BASIS_POINTS
  ) {
    throw new RangeError('The fee rate must be between 0 and 10000 basis points');
  }
  const scale = MAX_FEE_BASIS_POINTS;
  const feeCents = Math.floor((servicePriceCents * feeBasisPoints + scale / 2) / scale);
  return { servicePriceCents, feeCents, totalCents: servicePriceCents + feeCents };
}

/**
 * What the mentor is owed for a session: the service price agreed at booking, without the
 * platform fee. It reads the price stored on the booking, so later price or rate changes
 * do not affect it.
 */
export function payoutFor(booking: { servicePriceCents: number }): number {
  return booking.servicePriceCents;
}

/** True when the percentage has at most two decimals, so it maps to whole basis points. */
export function isWholeBasisPoints(percent: number) {
  const basisPoints = percent * BASIS_POINTS_PER_PERCENT;
  return Math.abs(basisPoints - Math.round(basisPoints)) < 1e-6;
}

export function percentToBasisPoints(percent: number) {
  return Math.round(percent * BASIS_POINTS_PER_PERCENT);
}

export function basisPointsToPercent(basisPoints: number) {
  return basisPoints / BASIS_POINTS_PER_PERCENT;
}
