import type { PayoutStatus } from '@/api/mentorPayouts';
import { formatHistoryDate } from './bookingHistory';

export const payoutStatusLabels: Record<PayoutStatus, string> = {
  pending: 'Pending',
  paid: 'Paid',
};

export function formatPayoutCurrency(currency: string): string {
  return currency.trim().toUpperCase() || 'EUR';
}

export function formatPayoutAmount(amountCents: number, currency: string): string {
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: formatPayoutCurrency(currency),
    currencyDisplay: 'code',
  }).format(amountCents / 100);
}

export function formatPayoutDate(timestamp: string): string {
  return formatHistoryDate(timestamp);
}
