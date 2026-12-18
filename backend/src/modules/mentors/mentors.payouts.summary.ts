export type PayoutStatus = 'pending' | 'paid';

export type MentorPayoutRow = {
  bookingId: string;
  paymentId: string;
  serviceTitle: string;
  scheduledAt: Date;
  studentName: string;
  amountOwedCents: number;
  currency: string;
  payoutStatus: PayoutStatus;
  paidOutAt: string | Date | null;
  payoutReference: string | null;
};

export type MentorPayoutSummary = {
  payouts: MentorPayoutRow[];
  totalsByCurrency: CurrencyTotals[];
};

export type CurrencyTotals = {
  pendingTotalCents: number;
  paidTotalCents: number;
  pendingCount: number;
  paidCount: number;
  currency: string;
};

export function summarizeMentorPayouts(payouts: MentorPayoutRow[]): MentorPayoutSummary {
  const totals = new Map<string, CurrencyTotals>();
  for (const payout of payouts) {
    const currency = payout.currency;
    const total = totals.get(currency) ?? {
      currency,
      pendingTotalCents: 0,
      paidTotalCents: 0,
      pendingCount: 0,
      paidCount: 0,
    };
    if (payout.payoutStatus === 'pending') {
      total.pendingTotalCents += payout.amountOwedCents;
      total.pendingCount += 1;
    } else {
      total.paidTotalCents += payout.amountOwedCents;
      total.paidCount += 1;
    }
    totals.set(currency, total);
  }
  if (totals.size === 0) {
    totals.set('eur', {
      currency: 'eur',
      pendingTotalCents: 0,
      paidTotalCents: 0,
      pendingCount: 0,
      paidCount: 0,
    });
  }
  return { payouts, totalsByCurrency: [...totals.values()] };
}
