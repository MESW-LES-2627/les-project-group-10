# Manual mentor payouts

Administrators can open **Payouts** in the dashboard to see completed sessions with a successful payment that have not already been paid. Amounts use the service price saved on the booking; platform fees are excluded. Totals are grouped by mentor and currency. Payment retries do not add sessions twice.

Select sessions for one mentor and currency, enter the date and reference of a payment already made, and record it. The history retains the reference, date, total and individual bookings. This is bookkeeping only: it does not send money or call Stripe. The server validates eligibility again inside a transaction, and a unique booking constraint prevents duplicate payouts. Existing payment rows marked paid are excluded.

The payment date cannot be later than the current UTC date.
