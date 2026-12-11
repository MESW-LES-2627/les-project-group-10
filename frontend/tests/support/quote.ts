import type { ServiceQuote } from '@/api/mentors';

/** A quote as the backend would return it. The tests choose the fee, so they hold no fee rule. */
export function fixtureQuote(servicePriceCents: number, feeCents = 150): ServiceQuote {
  return { servicePriceCents, feeCents, totalCents: servicePriceCents + feeCents };
}
