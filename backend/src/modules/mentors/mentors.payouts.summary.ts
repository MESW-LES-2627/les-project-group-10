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
  paidOutAt: Date | null;
  payoutReference: string | null;
};

export type MentorPayoutSummary = {
  payouts: MentorPayoutRow[];
  pendingTotalCents: number;
  paidTotalCents: number;
  pendingCount: number;
  paidCount: number;
  currency: string;
};

export function summarizeMentorPayouts(payouts: MentorPayoutRow[]): MentorPayoutSummary {
  let pendingTotalCents = 0;
  let paidTotalCents = 0;
  let pendingCount = 0;
  let paidCount = 0;

  for (const payout of payouts) {
    if (payout.payoutStatus === 'pending') {
      pendingTotalCents += payout.amountOwedCents;
      pendingCount += 1;
    } else {
      paidTotalCents += payout.amountOwedCents;
      paidCount += 1;
    }
  }

  return {
    payouts,
    pendingTotalCents,
    paidTotalCents,
    pendingCount,
    paidCount,
    currency: payouts[0]?.currency ?? 'eur',
  };
}
