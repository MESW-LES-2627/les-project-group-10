# Platform fee

The platform fee is a percentage of the session price, set by an administrator (issue #62). It is
added on top of the price the mentor chose. The student pays the total, and the mentor is owed the
service price without the fee. The design reasoning is in
[design.md, section 4.1](../design.md#41-scenario-1-a-platform-fee-written-twice-iteration-1).

## Rules

- The fee is `service price × rate`, rounded to the nearest cent (a half cent rounds up). The total
  is the service price plus the fee. This is the total Stripe charges.
- The rate is between 0 % and 100 %, with at most two decimals (for example `12.5`).
- A new database starts at **10 %**. Change it on the settings screen.
- Every payment stores the fee it charged (`payment.fee_cents`). Changing the rate never changes a
  payment that already exists, and the booking views show the stored fee, not today's rate.
- A student already in checkout pays the total they were shown. The payment is created with its
  amount, and a retry after a failed payment copies the same amount and fee.
- The mentor payout is the service price stored on the booking (`payoutFor`), without the fee.
  The payout screen of #38 should call it instead of working the amount out itself.

## Where the rule lives

Only the `pricing` module (`backend/src/modules/pricing/`) knows the rule and the stored rate.

| File                 | What it does                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| `pricing.ts`         | The rule, with no database: `calculateQuote(price, basisPoints)`, `payoutFor(booking)`, unit conversions. |
| `pricing.queries.ts` | Reads and writes the stored rate. `quote(price, db)` and `quoteMany(prices, db)` return the quote.        |
| `pricing.schemas.ts` | Validates the admin request: a number from 0 to 100 with at most two decimals. Text is rejected.          |
| `pricing.routes.ts`  | The admin settings route.                                                                                 |

Other modules call `quote` or `quoteMany` and never read the settings table. `createPendingBooking`
(`bookings.queries.ts`) calls it through `chargeFor` and stores `amount_cents` and `fee_cents`. The
public mentor profile (`GET /api/mentors`, `GET /api/mentors/:id`) adds a `quote` to each service:

```json
{ "priceCents": 3000, "quote": { "servicePriceCents": 3000, "feeCents": 360, "totalCents": 3360 } }
```

The frontend has no fee constant and no fee maths. The booking panel shows `service.quote`. The
checkout page and the booking details show `fee_cents` and `amount_cents` from the backend.

## Storage

Migration `016_platform_fee.sql`:

- `platform_fee_setting`: one row (a `CHECK` on its key keeps it to one) with `fee_basis_points`
  (1 basis point is 0.01 %, so 12.5 % is 1250), who changed it last and when. Whole numbers keep the
  fee exact. 12.5 % is shown and sent as `12.5`.
- `payment.fee_cents`: the fee that was charged. Payments that existed before the migration were all
  charged the flat EUR 1.50, so they get `150`. The column is `NOT NULL` with no default, so a new
  code path that creates a payment must say what fee it charged.

## API

Both routes are admin-only. A student, a mentor and a logged-out request are refused (`403` or `401`)
for reading as well as changing.

| Method | Path                               | Body                     | Response                                            |
| ------ | ---------------------------------- | ------------------------ | --------------------------------------------------- |
| GET    | `/api/admin/settings/platform-fee` |                          | `{ "feePercent": 12.5 }`                            |
| PUT    | `/api/admin/settings/platform-fee` | `{ "feePercent": 12.5 }` | `{ "feePercent": 12.5 }`, or `400 validation_error` |

A negative, non-numeric, over-100 or more-than-two-decimals value gets a `400` with a message in
`error.fields.feePercent`, and the stored fee does not change.

## Settings screen

An administrator opens **Settings** in the sidebar (`/dashboard/admin/settings`). The page shows the
current fee, a field and a **Save platform fee** button. A valid value is saved and confirmed with a
message. An invalid value shows an error, nothing is sent (or the server refuses it) and the shown
fee stays the one that is stored. The check in the browser (`lib/platformFee.ts`) only explains the
problem sooner. The backend decides.

## Limits

- There is one rate for the whole platform. A fee that depends on more than the price (a discount
  for some students, a promotion) would need `quote` to take more input.
- The booking panel shows the quote from when the profile was loaded. If the rate changes before the
  student continues, the checkout page shows the new total before they pay. The student sees the
  amount in the checkout page, and that is the amount they pay.
- Stripe is only used in test mode in this project.

## Tests

- Unit: `backend/tests/pricing/pricing.test.ts` (rounding, 0 %, 100 %, invalid input, payout) and
  `pricing.schemas.test.ts`; `frontend/tests/admin/platformFee.test.ts`.
- Integration: `backend/tests/pricing/pricing.integration.test.ts` covers who may read or change
  the fee, valid and invalid values, the quote on the mentor profile, the amount sent to Stripe, an
  earlier payment keeping its fee, a student already in checkout, and a retry.
- Screens: `frontend/tests/admin/AdminSettingsPage.test.tsx`, `tests/booking/BookingPanel.test.tsx`,
  `tests/booking/CheckoutPage.test.tsx` and `tests/booking/studentBookingHistory.test.tsx`.
