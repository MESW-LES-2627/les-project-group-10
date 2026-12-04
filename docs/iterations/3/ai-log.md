# Iteration 3 AI log

## How we used AI

We used AI to generate code, write unit tests, write tests for edge cases, and help run end-to-end testing. The user story's acceptance criteria decided what to test. Every AI output was validated, reviewed and checked agains our definitions of done and acceptance criteria.

## Examples from this iteration

- **Session reviews: unit tests.** For the story "leave a rating and review for a completed session", AI wrote the unit tests. On the backend, they check the input rules for a review (`backend/tests/reviews/reviews.schemas.test.ts`). On the frontend (`frontend/tests/review/`), they cover form validation, error messages, the review section on the booking details page, and reviews on the mentor's public profile.
- **Session reviews: edge cases.** AI wrote database integration tests (`backend/tests/reviews/reviews.integration.test.ts`) for the edge cases in the acceptance criteria. They cover:
  - a review of someone else's booking
  - an unknown booking, or a signed-out request
  - bookings that are pending, confirmed or cancelled
  - bookings with no payment, or only a pending, failed or expired payment
  - a missing rating, or one that is 0, 6 or 2.5
  - blank review text
  - a second review of the same booking
  - five tabs submitting at the same moment

  The simultaneous-submission test confirmed that only one review is saved and the other tabs get a `409`.

- **Session reviews: end-to-end testing in the browser.** AI helped run end-to-end tests of every UI scenario. It started the backend and frontend and drove a real browser (Playwright with Chromium) as a new student. It covered:
  - logging in and opening a completed, paid session
  - submitting an empty form
  - choosing a rating with blank text
  - submitting a valid review
  - refreshing the page
  - submitting again from a second tab that was still showing the form
  - opening a completed session without a payment
  - checking the review, count and average on the mentor's public profile while signed out

  All 18 checks passed. AI also took screenshots at each step.

- **Checking AI's test results.** The first browser runs reported failures that were not bugs. One check did not wait for the page to update. Another matched two identical reviews written by different test students. A third treated the expected `409` and the signed-out `401` from `/api/me` as errors. We confirmed this from the screenshots before fixing the checks.

- **Session chat inbox.** AI's first chat version assumed users would only open a chat from a booking's page, so it had no inbox page. The sidebar's Messages link still led to a placeholder, and a message sent by a mentor never reached the student. We decided on one conversation per paid session, listed on a Messages page, with the chat closing when the session ends and the history kept. AI built the inbox, made the server refuse messages after the session ends, and wrote the tests. Live delivery also needed the browser's Pusher keys, which were missing from the local `.env`.
