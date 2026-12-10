# Mentor payout tracking

Mentors can view their completed sessions and track whether each manual payout is **Pending** or **Paid** under **Payouts** in the dashboard (`/dashboard/payouts`, linked from the mentor sidebar).

## Eligibility and amounts

A session appears in the mentor's payout list when:

- The booking belongs to one of the signed-in mentor's services (`service.mentor_id`),
- The booking status is `completed`, and
- The booking has a payment record with status `succeeded`.

Each row displays:

- **Booking reference** (`booking.id`)
- **Service** (`booking.service_title`) and **Student** (`user.username`)
- **Session date** (`booking.scheduled_at`)
- **Amount owed** and **Currency** (`booking.service_price_cents` and `payment.currency`)
- **Payout status** (`Pending` or `Paid`)
- When **Paid**: the recorded payout date (`payment.paid_out_at`) and reference (`payment.payout_reference`).

`booking.service_price_cents` stores the service fee agreed at booking time, excluding the €1.50 platform fee (`payment.amount_cents`), so later price edits on the mentor's service do not alter completed session payouts. Only sessions with `payout_status = 'pending'` contribute to the mentor's **Pending total**.

When a mentor has no eligible completed sessions, the page displays an empty state and a `EUR 0.00` pending total.

## Access control

Manual payout records are bookkeeping entries recorded by administrators and do not initiate Stripe transfers:

- `GET /api/mentors/me/payouts` (`Cache-Control: no-store`) requires a signed-in mentor account and returns only that mentor's eligible completed sessions and totals.
- Requests from unauthenticated users (`401`), non-mentors such as students or admins (`403 not_a_mentor`), requests to `GET /api/mentors/:id/payouts` for another mentor (`403 forbidden`), and any mentor write attempt (`POST`/`PUT`/`PATCH`/`DELETE` on payout routes, `403 forbidden`) are rejected without modifying any payout record.

## Local checks

```bash
npm --prefix backend test
npm --prefix backend run test:integration
npm --prefix frontend test
```
