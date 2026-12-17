// The booking and payment statuses the API returns. backend/src/modules/bookings/lifecycle.ts owns
// the real lists; frontend/tests/booking/bookingStatus.test.ts fails if these drift from it.
export const BOOKING_STATUSES = ['pending_payment', 'confirmed', 'completed', 'cancelled'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const PAYMENT_STATUSES = ['pending', 'succeeded', 'failed', 'expired'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
