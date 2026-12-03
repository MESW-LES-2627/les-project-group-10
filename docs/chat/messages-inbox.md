# Messages inbox and session chat

## What users see

Students and mentors open **Messages** from the dashboard sidebar (`/dashboard/messages`). The page lists one conversation per paid session.

Each row shows:

- the service name and the other person, for example `Object-Oriented Design - Diogo Brandão`
- the last message, starting with `You:` when you sent it
- the date of that message
- **Session ended** once the chat is closed

The other person is the mentor when you're the student, and the student when you're the mentor. Someone who is both sees both kinds of session, each row named from their side.

Rows are sorted by their latest message. Sessions with no messages yet still appear, marked **No messages yet**, so you can start the chat from the inbox. They sort by when they were booked.

Clicking a row opens the chat at `/dashboard/messages/:bookingId`. On a small screen the list and the chat take turns filling the page. The old link `/dashboard/bookings/:bookingId/chat` still works.

The list refreshes when you open another conversation. It doesn't update live and has no unread counters.

## When the chat is open

A chat belongs to one booking. Only two people can use it: the student who booked and the mentor who owns the booked service.

| State                                           | Read history | Send     |
| ----------------------------------------------- | ------------ | -------- |
| Booking not confirmed, or payment not succeeded | No (403)     | No       |
| Paid, before the session ends                   | Yes          | Yes      |
| Paid, after the session ended                   | Yes          | No (409) |

The session ends at `scheduled_at` plus `service_duration_minutes`. Both columns live on the booking. The duration is copied at booking time (migration 009), so a mentor who edits the service later can't move the end of an old session. The check uses the database clock, not the browser's.

Once the session ends, the send box is replaced with: "This session has ended, so you can no longer send messages. The history is kept." A page left open switches to this notice when the end time passes.

The frontend only displays this rule. The server enforces it: after the end, `POST /api/bookings/:bookingId/messages` returns `409` with error code `chat_closed`, and nothing is saved or pushed. The chat then shows the notice and drops the unsent text. There's no retry button, because a retry would fail the same way.

## API

Every route needs a signed-in user. Queries are in [queries.ts](../../backend/src/modules/chat/queries.ts), routes in [routes.ts](../../backend/src/modules/chat/routes.ts).

| Endpoint                                 | Response                                                                                                 |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `GET /api/chats`                         | `{ conversations }`: `bookingId`, `title`, `otherName`, `scheduledAt`, `endsAt`, `isOpen`, `lastMessage` |
| `GET /api/bookings/:bookingId/messages`  | `{ messages, chat: { isOpen, endsAt } }`, also after the session ended                                   |
| `POST /api/bookings/:bookingId/messages` | `201` with `{ message }`, `403` without access, `409 chat_closed` after the end                          |

Migration `013_message.sql` adds the message table. A booking with status `completed` stays readable.

## Live updates

Messages arrive live through Pusher. For that, the browser needs `VITE_PUSHER_KEY` and `VITE_PUSHER_CLUSTER` in the root `.env`, with the same values as `PUSHER_KEY` and `PUSHER_CLUSTER` (see `.env.example`).

Without them the chat still works. The other person just won't see a new message until they reload, and the chat shows "Live updates are unavailable right now".

Vite restarts on its own when `.env` changes. Tabs that were already open keep the old build without the key, so reload every open tab, the sender's and the receiver's, after editing `.env`.

## Tests

Backend integration tests are in [chat.integration.test.ts](../../backend/tests/chat/chat.integration.test.ts). They cover:

- sending while a session is running
- the 409 after it ends, and reading the history afterwards
- the end time using the booking's stored duration, even after the service changes
- the inbox: login required, unpaid and other people's sessions left out, row names, a user who is both student and mentor, last message and order

Frontend tests are in [BookingChat.test.tsx](../../frontend/tests/chat/BookingChat.test.tsx) and [MessagesPage.test.tsx](../../frontend/tests/chat/MessagesPage.test.tsx). They cover the closed notice, a send refused as closed, the chat closing when the end time passes, and listing and opening conversations.
