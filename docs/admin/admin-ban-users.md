# Banning and unbanning users

Issue #37. An admin bans or unbans a student or a mentor from the admin Users page. A banned user
cannot sign in, and a session that was open before the ban is rejected on its next request.

## Data model

Migration `backend/db/migrations/018_ban.sql` adds a `ban` table. The ban table is the source of
truth. The old `"user".is_banned` column stays, as a copy kept in sync by a trigger (see below).

| Column        | Meaning                                                                  |
| ------------- | ------------------------------------------------------------------------ |
| `id`          | UUID primary key                                                         |
| `user_id`     | The banned user (`REFERENCES "user" (id) ON DELETE CASCADE`)             |
| `reason`      | Why the user was banned, 1 to 500 characters after trimming              |
| `banned_by`   | The admin who banned (`NULL` for bans that existed before migration 018) |
| `banned_at`   | When the ban started                                                     |
| `unbanned_at` | When the ban was lifted, `NULL` while it is active                       |

- **A user is banned while they have a ban row with `unbanned_at IS NULL`.**
- Unbanning sets `unbanned_at`. The row is kept, so past bans and their reasons stay as history.
- The partial unique index `ban_one_active_per_user` allows at most one active ban per user. If two
  admins ban the same user at the same moment, one gets `409 already_banned`.
- The migration copies every user who had `is_banned = true` into a ban row with the reason
  "Banned before ban reasons were recorded".

### `"user".is_banned` is a copy kept in sync by a trigger

The deploy workflow runs migrations before it publishes the new code, so for a moment the release
deployed before this one runs against the new schema, and it does again after a rollback. That
release reads the bare column (`SELECT ..., is_banned FROM "user"`), so migration 018 cannot drop
it. This is the "expand" half of an expand and contract change:

- The trigger `ban_sync_user_is_banned` runs after every insert, delete and change of `unbanned_at`
  or `user_id` on `ban`. It does not set `true` or `false`: it recomputes the flag as "this user has
  an active ban row", so ban, unban, a second ban and a row deleted by hand all give the right value.
- Never write `is_banned` directly. To ban or unban, insert or close a `ban` row. A flag set by
  hand has no ban row, so the admin page cannot unban it (`409 not_banned`).
- New code writes `"user".is_banned` or `u.is_banned`, always with the table name or alias.

**Contract step (later, its own issue).** Once no release we could roll back to reads the bare
column, a new migration drops the trigger and the column and creates a function
`is_banned(u "user") RETURNS boolean` that checks the ban table. PostgreSQL lets a function whose
only argument is a table row be called like a column ("functional notation"): `u.is_banned` means
`is_banned(u)`. Queries that write the table name or alias then keep working unchanged, but a bare
`is_banned` will fail, which is why new code always qualifies it.

## API

Both routes are under the admin router, which already requires a signed-in, non-banned admin
(`requireAuth` + `requireAdmin`).

### `POST /api/admin/users/:id/ban`

Body: `{ "reason": "Abusive messages" }`. The reason is trimmed and must be 1 to 500 characters.

`201` response:

```json
{
  "ban": {
    "userId": "uuid",
    "reason": "Abusive messages",
    "bannedAt": "2026-12-15T10:00:00.000Z"
  }
}
```

### `DELETE /api/admin/users/:id/ban`

Lifts the active ban. `204` with no body.

### Errors

| Case                                    | Response                                    |
| --------------------------------------- | ------------------------------------------- |
| Not logged in                           | `401 unauthenticated`                       |
| Logged in, not an admin                 | `403 not_an_admin` (nothing changes)        |
| Unknown, malformed or soft-deleted id   | `404 user_not_found`                        |
| Target is an admin (including yourself) | `400 cannot_ban_admin`                      |
| Missing, empty or too long reason       | `400 validation_error` with `fields.reason` |
| Ban a user who is already banned        | `409 already_banned`                        |
| Unban a user who is not banned          | `409 not_banned`                            |

### What a ban blocks

These checks existed before this issue and read `is_banned`, which now follows the ban table:

- `POST /api/auth/login` answers `403 banned` ("This account has been banned") and sets no cookie.
- `requireAuth` answers `403 banned` on every protected request. The session cookie is stateless,
  so it stays validly signed; the server-side check is what rejects an already open tab.
- Banned mentors disappear from mentor search, their public profile and posts, and cannot be booked.

### An open tab is sent to login

A banned user's open tab is logged out on its next API request:

1. `frontend/src/api/client.ts` (the only place that calls `fetch`) sees the error code `banned`
   and reports a session end through `frontend/src/lib/sessionEvents.ts`. The code
   `unauthenticated` (expired cookie, deleted account) is reported the same way, as `expired`.
   Other errors, such as `not_an_admin` or `invalid_credentials`, are not. The calling page still
   receives the `ApiError`.
2. `AuthProvider` listens. If someone is logged in, it disconnects Pusher, records the reason and
   sets the user to `null`. When nobody is logged in (for example a failed login), it does nothing.
3. `RequireAuth` redirects to `/login?next=<page>&reason=banned` (or `reason=expired`).
4. `LoginPage` shows "Your account has been banned, so you were signed out." or "Your session
   ended. Please log in again." The reason is display text only. The next login clears it.

A page that makes no request stays open until the user does something that calls the API.

## Page

On `/dashboard/admin/users` each row has an **Action** column with **Ban** or **Unban**. A banned
row shows the ban reason under the Banned status.

- **Ban** opens a dialog with a required reason (with a character counter). **Unban** opens a
  confirmation dialog.
- The list changes only after the API succeeds: the dialog closes, a message says "X was banned" (or
  unbanned), and the current page is reloaded from the server. There is no optimistic update.
- On failure the dialog stays open and shows the API message (or a connection message), and the row
  keeps its old status.
- Escape or Cancel closes the dialog without calling the API.

## Not in this issue

What happens to the bookings of a banned user (cancelling them and notifying the other party) is a
separate sub-issue of #37. Until then a ban does not touch bookings, payments or chats. Refunds are
outside the MVP.

## Code map

| Part     | Files                                                                                                                                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Database | `backend/db/migrations/018_ban.sql`, ban section of `backend/db/seed.sql` (Carlos Mendes)                                                                                                                          |
| Backend  | `backend/src/modules/admin/` (routes, queries, schemas), `backend/src/db/errors.ts`                                                                                                                                |
| Frontend | `frontend/src/api/admin.ts`, `frontend/src/components/admin/BanUserDialog.tsx`, `AdminUsersPage.tsx`, `frontend/src/lib/sessionEvents.ts`, `api/client.ts`, `AuthProvider.tsx`, `RequireAuth.tsx`, `LoginPage.tsx` |
| Tests    | `backend/tests/admin/admin.ban.integration.test.ts`, `admin.schemas.test.ts`, `frontend/tests/admin/AdminUsersPage.test.tsx`, `frontend/tests/auth/sessionEnd.test.tsx`                                            |
