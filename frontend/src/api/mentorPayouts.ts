import { apiGet } from './client';

export type PayoutStatus = 'pending' | 'paid';

export interface MentorPayoutRecord {
  bookingId: string;
  paymentId: string;
  serviceTitle: string;
  scheduledAt: string;
  studentName: string;
  amountOwedCents: number;
  currency: string;
  payoutStatus: PayoutStatus;
  paidOutAt: string | null;
  payoutReference: string | null;
}

export interface MentorPayoutsSummary {
  payouts: MentorPayoutRecord[];
  totalsByCurrency: PayoutCurrencyTotals[];
}

export interface PayoutCurrencyTotals {
  pendingTotalCents: number;
  paidTotalCents: number;
  pendingCount: number;
  paidCount: number;
  currency: string;
}

export function getMentorPayouts(): Promise<MentorPayoutsSummary> {
  return apiGet('/api/mentors/me/payouts');
}
