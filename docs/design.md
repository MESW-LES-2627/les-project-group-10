# Design Report — FEUP Connect

## 1. Project overview

A student at FEUP can be stuck on one idea after the lecture and the notes. Someone else already understands it: a classmate, a teaching assistant, a graduate, or an engineer who uses the idea at work. FEUP Connect is how the student finds that person, sees what they offer, and books a session with them.

The platform serves two kinds of people. Students come to search for help on a subject, compare mentors by what they offer and what they charge, and book and pay for a session. Mentors come to be found: they build a profile, describe what they can help with, and publish the sessions they offer. The same person can be both at once, learning from one mentor while being booked by someone else as a mentor themselves.

It starts with students helping students, and it includes tutors from outside the university, so the audience ranges from peers who just finished the same course to outside professionals who use the subject at work. A third kind of user, the Admin, runs the platform: bans users, sets the platform fee and records what mentors are paid. An admin account cannot also be a student or a mentor.

The system's central responsibilities are to let mentors publish what they offer and when, let students find a mentor and book and pay for a slot without two students getting the same one, and keep track of what each mentor is owed.

Scope, constraints and external systems that shape the design:

- **Sessions happen outside the platform.** The mentor gives a meeting link or instructions, and FEUP Connect does not host video calls. It only provides the chat between the student and the mentor of a paid booking.
- **Payments go through Stripe, in test mode only.** The student pays in the browser with Stripe's Payment Element, so card details never reach our servers. The backend refuses to start with a live Stripe key. We check payment results by asking Stripe (polling) instead of receiving webhooks.
- **Mentors are paid by hand.** An Admin transfers the money outside the platform and records the payout in it. The platform takes a fee on top of the service price, as a percentage that an Admin sets. Refunds are part of the domain but not built yet.
- **Live updates go through Pusher**, a hosted service that pushes new chat messages and the mentor's booking notices to the browser. Notifications are in-app only; there is no email.
- **Hosting is serverless.** The frontend and the backend run on Vercel and the database is PostgreSQL on Neon. Nothing runs between requests and the database accepts few connections, which is why we poll Stripe and share one connection pool (see [section 3](#3-high-level-architecture) and patterns [5.5](#55-one-database-pool-and-one-pusher-connection-shared-by-every-module-singleton) and [5.6](#56-checking-stripe-payments-inside-each-request-facade)).
- **All times are Lisbon time.** Slots are stored as exact instants, but they are entered and shown in the Europe/Lisbon timezone, because the first users are at FEUP.

## 2. Domain discovery and modeling

### 2.1. EventStorming results

The EventStorming session covered the full flow, from mentor and student registration and finding a mentor through to booking, payment, sessions, payouts and refunds.

We first built the board on [Mural](https://app.mural.co/t/vuiworkspace8647/m/vuiworkspace8647/1792159724048/96beda2829dd92b771306787d9a867793835070d) and used it for iterations 0 to 2. The feedback on it said the exported image was too low-resolution to read, and that some stickies were the wrong type (see [Changes after feedback](#changes-after-feedback) below). We decided to move the board to FigJam, where we could fix both, and this is the board we use now.

The new board is on [FigJam](https://www.figma.com/board/pBuljtE2jxAnPxjw7zECSu). The dashed outlines are subdomains. Inside each one, time runs left to right and each row is one path through a process. A tall aggregate sticky is shared by all the rows beside it. Arrows appear only where a path branches or jumps to another row, and each one is labelled with when that happens. Red stickies are open questions.

![EventStorming board](../diagrams/eventstorming-board.png)

#### External systems

The board has one external system, **Stripe** (the pink stickies). It appears in two places:

- In _Booking and payment_, it takes the student's payment and reports whether it succeeded or was declined. Its result drives the booking policies ("when payment succeeds, confirm the booking", "when payment fails, let the student retry while the hold lasts").
- In _Refund_, an approved refund is paid back through it.

Two things outside the platform are deliberately not drawn as external systems. Paying a mentor is a bank transfer that an Admin makes by hand; the platform only records it, which is why `Payout` has a date and a reference but no payment provider. Pusher only delivers messages and notices that the platform has already saved, so it adds no events or rules to the domain. It appears in the architecture in [section 3](#3-high-level-architecture).

#### Subdomains

| Subdomain                    | Type       | Processes                                                                                  | Aggregates                                                      |
| ---------------------------- | ---------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| Finding a mentor and booking | Core       | Mentor profile and availability, student profile and finding a mentor, booking and payment | `MentorProfile`, `Post`, `StudentProfile`, `Booking`, `Payment` |
| After the booking            | Supporting | Session and payout, refund                                                                 | `Booking` (session steps), `Payout`, `Review`, `Refund`         |
| Accounts                     | Generic    | Registration, login, roles, banning                                                        | `User`                                                          |

The core subdomain is what makes FEUP Connect worth using: mentors publish what they offer, and students find the right one and book a paid slot. It gets most of our design effort and tests. The supporting subdomain is needed to run the marketplace, but it is not why students choose it. Its first parts were built in iteration 3 (joining details, chat and reviews), and manual payouts in iteration 4. Completing a session and refunds are still planned. Accounts are generic: any marketplace needs them, so we keep them simple and separate.

#### Main processes

1. **Accounts.** Anyone registers once, as a student, a mentor or both, on the `User` aggregate. A banned user is refused by every route that needs a login. An Admin bans and unbans users from the admin user list, with a reason (#37, built in iteration 4).
2. **Mentor profile and availability.** A mentor finishes onboarding in one step: subjects, services and a short bio. After that they can edit the profile, change services and publish availability slots, all through the `MentorProfile` aggregate. They can also publish free educational posts, each one a `Post`.
3. **Student profile and finding a mentor.** A student sets learning preferences (study level, budget, subjects) on the `StudentProfile` aggregate. Searching mentors, opening a profile with its reviews and rating, and reading a mentor's posts only read data, so they use read models, not an aggregate. Visitors who are not logged in can read profiles and posts too.
4. **Booking and payment.** The student books a slot. This creates a `Booking` that waits for payment and holds the slot. The student pays with Stripe's Payment Element. If the payment succeeds, the booking is confirmed and the mentor gets an in-app notification. The student gets a notification of every payment result: succeeded, failed or expired (#32, built in iteration 4). If the payment fails, the student can retry while the hold lasts. If the hold runs out, the booking is cancelled and the slot is free again.
5. **Session and payout.** Once a booking is paid, the mentor adds joining details (a meeting link or instructions), which only the student and the mentor can see. They can chat until the session ends. After the scheduled end, the mentor marks the session as completed (planned). The student can then review it, once. A completed, paid session is owed to the mentor until an Admin pays it. The Admin pays mentors outside the platform and records the payout: one payment date and reference for one or more of a mentor's sessions (#38). The mentor sees what is owed and what was paid (#39). Payouts were built in iteration 4, slightly differently from the board, as explained [below](#where-the-built-payouts-differ-from-the-board).
6. **Refund.** The student asks for a refund within 5 business days of the session's scheduled end. An Admin approves or rejects it. An approved refund is paid back through Stripe and cancels the mentor's pending payout.

#### Aggregates

| Aggregate        | Commands                                                                                   | Events                                                                                                                                      | Status                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `User`           | Register account, Ban or unban a user                                                      | Mentor registered, Student registered, User banned or unbanned                                                                              | Built. The Admin screen to ban and unban was added in iteration 4 (#37).                                         |
| `MentorProfile`  | Finish mentor onboarding, Edit profile, Add or change a service, Publish availability slot | Mentor onboarding finished, Mentor profile updated, Service added or changed, Availability slot published, Profile became searchable        | Built                                                                                                            |
| `Post`           | Publish, edit or delete a post                                                             | Post published, edited or deleted                                                                                                           | Built (iteration 3)                                                                                              |
| `StudentProfile` | Set learning preferences                                                                   | Learning preferences set                                                                                                                    | Built                                                                                                            |
| `Booking`        | Book session, Provide joining details, Send message, Mark session as completed             | Session booked, Slot held, Booking confirmed, Mentor notified, Booking cancelled, Joining details provided, Message sent, Session completed | Built, except marking a session as completed (planned)                                                           |
| `Payment`        | Start checkout, Retry checkout                                                             | Payment succeeded, Payment failed, Slot hold expired, New payment attempt started                                                           | Built                                                                                                            |
| `Payout`         | Record a payout (board: Create payout, Mark payout as paid)                                | Payout recorded (board: Payout pending, Payout paid, Payout cancelled)                                                                      | Built in iteration 4 (#38, #39), with one recorded payout per bank transfer. Cancelling is planned with refunds. |
| `Review`         | Rate mentor                                                                                | Mentor rated                                                                                                                                | Built (iteration 3). Only bookings already marked completed can be reviewed, so it waits for session completion. |
| `Refund`         | Request refund, Approve refund, Reject refund                                              | Refund requested, Refund approved, Refund rejected, Payment refunded                                                                        | Planned                                                                                                          |

#### Policies

Policies are the "when … then …" links on the board. The table shows which aggregate each one starts from and which one it acts on. A policy that stays inside one aggregate is a rule of that aggregate. A policy that crosses aggregates becomes a call between components in [section 3](#components).

| Policy                                                                                                                                            | From                   | To                                     | Status                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | -------------------------------------- | ---------------------------------------------------------------------------------- |
| When a user is banned, refuse every request that needs a login                                                                                    | `User`                 | `User`                                 | Built                                                                              |
| When onboarding is finished and the mentor is not banned, list the profile in search                                                              | `MentorProfile`        | `MentorProfile` (the mentor directory) | Built                                                                              |
| When a session is booked, hold the slot for 10 minutes                                                                                            | `Booking`              | `Payment`                              | Built                                                                              |
| When checkout starts, charge the service price plus the platform fee                                                                              | `Payment`              | `Payment`                              | Built. The fee is a percentage that an Admin sets (#62).                           |
| When payment succeeds, confirm the booking                                                                                                        | `Payment`              | `Booking`                              | Built                                                                              |
| When a booking is confirmed, notify the mentor                                                                                                    | `Booking`              | `Booking` (the mentor's notice)        | Built. The student is notified of every payment result (#32).                      |
| When payment fails, let the student retry while the hold lasts                                                                                    | `Payment`              | `Payment`                              | Built                                                                              |
| When the hold expires, release the slot and cancel the booking                                                                                    | `Payment`              | `Booking`                              | Built                                                                              |
| Show joining details only to the student and mentor of a confirmed, paid booking                                                                  | `Booking`              | `Booking`                              | Built                                                                              |
| Only the student and mentor of a paid booking can use its chat, and messages can be sent only while it is confirmed and the session has not ended | `Booking`              | `Booking`                              | Built                                                                              |
| When a session is completed, create the mentor's payout                                                                                           | `Booking`              | `Payout`                               | Changed: nothing is created. A completed, paid session in no payout is owed (#38). |
| When the refund window has closed, the payout can be paid                                                                                         | `Payout` (a time rule) | `Payout`                               | Not enforced yet: an Admin can record a payout before the window closes.           |
| When the request is within 5 business days of the session's scheduled end, send it to an Admin                                                    | `Refund`               | `Refund`                               | Planned                                                                            |
| When a refund is approved, refund the payment in Stripe and cancel the payout                                                                     | `Refund`               | `Payment`, `Payout`                    | Planned                                                                            |
| When a refund is decided, notify the student and the mentor                                                                                       | `Refund`               | Notifications                          | Planned                                                                            |

Three of the policies go back and forth between `Booking` and `Payment`. That is the main reason they are one component (see [Boundaries](#boundaries)).

#### Business rules

| Rule                                                                                                                                                                                                                                                                                                                                           | Where it applies | Status                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------- |
| Booking a slot holds it for 10 minutes while the student pays. When the hold runs out, the slot is released.                                                                                                                                                                                                                                   | Booking, Payment | Built. A pending payment's `reservationExpiresAt` is 10 minutes after it was created.           |
| A slot can have only one booking that is not cancelled.                                                                                                                                                                                                                                                                                        | Booking          | Built                                                                                           |
| Every payment attempt is kept, and a retry adds a new attempt to the same booking.                                                                                                                                                                                                                                                             | Payment          | Built                                                                                           |
| A mentor appears in search only after finishing onboarding, and not while banned.                                                                                                                                                                                                                                                              | MentorProfile    | Built                                                                                           |
| Only the student and the mentor of a booking with a succeeded payment can see its joining details or use its chat. Joining details are shown while the booking is confirmed. Messages can be sent while the booking is confirmed and the session has not ended, and the history stays readable after that, also once the booking is completed. | Booking          | Built (iteration 3)                                                                             |
| A booking can have at most one review, and only once it is completed and its payment has succeeded.                                                                                                                                                                                                                                            | Review           | Built (iteration 3)                                                                             |
| A mentor gets an in-app notification when one of their bookings is paid. It is shown as unread until they open the session from it.                                                                                                                                                                                                            | Booking          | Built (iteration 3). Student notifications for payment results were added in iteration 4 (#32). |
| The student pays the service price plus a platform fee. The fee is a percentage of the service price that an Admin sets (#62). It was a fixed €1.50 until iteration 4 (see [section 4.1](#41-scenario-1-a-platform-fee-written-twice-iteration-1)). This replaces the 70/30 split on the first board.                                          | Payment          | Built (iteration 4). Each payment stores the fee it charged.                                    |
| The mentor's payout is the service price agreed at booking, without the platform fee (#38, #39).                                                                                                                                                                                                                                               | Payout           | Built (iteration 4)                                                                             |
| Only the mentor marks a session as completed, and only after its scheduled end. Time passing alone does not complete a session (#26). Reviews and payouts both need a completed session.                                                                                                                                                       | Booking          | Planned                                                                                         |
| A student can request a refund up to 5 business days after the session's scheduled end. A student who disputes a session uses this instead of a separate confirmation step.                                                                                                                                                                    | Refund           | Planned                                                                                         |
| Mentor payouts are not automatic. Once the refund window has closed, an Admin pays the mentor outside the platform and records the payout, with the date and a reference. One payout can cover several of a mentor's sessions.                                                                                                                 | Payout           | Built (iteration 4), except the refund window: an Admin can record a payout before it closes.   |

#### Open questions

- **Refund after payout:** what happens when a refund is approved but the mentor has already been paid? Paying out only after the refund window closes should prevent this in normal cases. It can still happen if an Admin pays early or makes an exception, and we have not decided whether the platform takes the loss or recovers the money from the mentor.

#### How the rules shaped the domain model

- **Booking** has a status (`PendingPayment`, `Confirmed`, `Completed`, `Cancelled`), because the board showed a booking that exists before it is paid for and can still be dropped. It keeps its own copy of the service title, duration and price, so the history shows what the student paid for even if the mentor later changes the service. The one-active-booking-per-slot rule is the reason a booking points at its slot.
- **Payment** is one-to-many from Booking, because of the retry rule: failed and expired attempts are kept. The 10-minute hold lives on the payment as `reservationExpiresAt`, and the `Expired` status records a hold that ran out.
- **Refund** is its own class, separate from Payment. It has its own lifecycle (requested, approved or rejected) and its own actor (the Admin), and it can only be requested within 5 business days of the session's scheduled end.
- **Payout** is its own class too. Its amount is the agreed service price without the platform fee, it is paid by hand by an Admin, and a refund will be able to cancel it. That lifecycle is different from the student's payment. As built in iteration 4, one payout records one bank transfer and covers one or more completed sessions of the same mentor (`manual_payout` and `manual_payout_booking`).

#### Where the built payouts differ from the board

The board shows a payout that is created when a session is completed, waits as "Payout pending", and is later marked as paid or cancelled. Payouts were built in iteration 4 (#38, #39, [PR #88](https://github.com/MESW-LES-2627/les-project-group-10/pull/88), [PR #92](https://github.com/MESW-LES-2627/les-project-group-10/pull/92)) in a simpler way:

- **Nothing is created when a session is completed.** A completed session with a succeeded payment that is in no payout is owed to the mentor. "Pending" and "paid" are worked out from the data, so they cannot get out of step with it.
- **One payout covers several sessions.** An Admin usually pays a mentor once for several sessions, so a payout records one bank transfer (date and reference) and the sessions it paid for. A session can only be in one payout.
- **"Payout cancelled" is not built.** It belongs to refunds, which are still planned.
- **The refund window is not enforced.** An Admin can record a payout before the 5 business days have passed. This makes the open question above more likely.
- **Sessions are not marked as completed by the app yet.** It has no issue in the backlog yet. Until that is built, only completed bookings that already exist in the database, such as the seed data, can be paid out.

We kept the board as it was drawn, because it records what the team agreed in the session. The [domain model](#22-domain-model) shows the payout as built.

#### Changes after feedback

Compared with the Mural board, the FigJam board changes the following:

- Every event is now in the past tense. "Search for Mentors" and "Viewing a Mentor's profile" became the events "Mentors searched" and "Mentor profile viewed", each with a command and a read model before it.
- "Profile became searchable" is now an event. The policy before it says when this happens.
- The payout command ("Create payout") now comes before the "Payout pending" event.
- Registration and the profile flow now go through `User`, `MentorProfile` and `StudentProfile` aggregates. Registration has its own Accounts lane.
- The lanes are grouped into core, supporting and generic subdomains, and an aggregate shared by several rows is drawn once, as a tall sticky.
- The unlabelled arrows around the Session aggregate are gone. The session steps now sit on the `Booking` aggregate, which matches the domain model, and the only arrows left are labelled branches.
- The open questions are on the board as red hotspot stickies.
- The exported image is now high-resolution.

### 2.2. Domain model

The domain model covers the main concepts of the problem domain. We updated it at the end of iteration 4 (the [`iter-4`](https://github.com/MESW-LES-2627/les-project-group-10/tree/iter-4) release) so it matches what the product stores now. Classes marked «planned» are part of the domain but have not been built yet.

```mermaid
classDiagram
  direction TB

  class User {
    username
    email
    isBanned
    isDeleted
  }
  class Student {
    programme
    enrollmentYear
    studyLevel
    budgetMin
    budgetMax
  }
  class Mentor {
    headline
    bio
    professionalBackground
    skills
    languages
    location
    linkedinUrl
    onboardingFinished
  }
  class Admin
  class SubjectArea {
    name
  }
  class Service {
    title
    description
    price
    duration
    isActive
  }
  class AvailabilitySlot {
    start
    end
  }
  class Booking {
    scheduledAt
    bookedTitle
    bookedDuration
    bookedPrice
    joiningInstructions
    meetingUrl
  }
  class BookingNotification {
    createdAt
    readAt
  }
  class BookingStatus {
    <<enumeration>>
    PendingPayment
    Confirmed
    Completed
    Cancelled
  }
  class Payment {
    amount
    fee
    currency
    reservationExpiresAt
  }
  class PlatformFeeSetting {
    feeRate
    updatedAt
  }
  class StudentPaymentNotification {
    outcome
    createdAt
    readAt
  }
  class Ban {
    reason
    bannedAt
    unbannedAt
  }
  class PaymentStatus {
    <<enumeration>>
    Pending
    Succeeded
    Failed
    Expired
  }
  class Post {
    title
    body
    publishedAt
    updatedAt
  }
  class Message {
    body
    sentAt
  }
  class Review {
    rating
    comment
    createdAt
  }
  class Refund {
    <<planned>>
    amount
    requestedAt
    decidedAt
  }
  class RefundStatus {
    <<enumeration>>
    Requested
    Approved
    Rejected
  }
  class Payout {
    amount
    currency
    paymentDate
    reference
  }

  User "1" -- "0..1" Student : acts as
  User "1" -- "0..1" Mentor : acts as
  User "1" -- "0..1" Admin : acts as
  Student "*" -- "*" SubjectArea : interested in
  Mentor "*" -- "1..4" SubjectArea : teaches
  Mentor "1" *-- "*" Service : offers
  Mentor "1" *-- "*" AvailabilitySlot : publishes
  AvailabilitySlot "*" --> "1" Service : for
  Student "1" -- "*" Booking : books
  Booking "*" --> "1" Service : of
  Booking "*" --> "0..1" AvailabilitySlot : reserves
  Booking "1" *-- "1..*" Payment : paid through
  Booking --> BookingStatus : status
  Payment --> PaymentStatus : status
  Mentor "1" -- "*" Post : publishes
  User "1" -- "*" Message : sends
  Booking "1" -- "*" Message : opens chat
  Booking "1" -- "0..1" BookingNotification : announced by
  Mentor "1" -- "*" BookingNotification : receives
  Booking "1" -- "0..1" Review : rated by
  Booking "1" -- "0..1" Refund : refunded by
  Payout "0..1" -- "1..*" Booking : pays out
  Mentor "1" -- "*" Payout : receives
  Refund --> RefundStatus : status
  Admin "0..1" -- "*" Refund : decides
  Admin "1" -- "*" Payout : records
  Payment "1" -- "0..1" StudentPaymentNotification : announced by
  Student "1" -- "*" StudentPaymentNotification : receives
  Payment "*" ..> "1" PlatformFeeSetting : fee taken from
  Admin "0..1" -- "*" PlatformFeeSetting : sets
  User "1" -- "*" Ban : banned through
  Admin "0..1" -- "*" Ban : issues

  style User fill:#E6E6E6,color:#000
  style Admin fill:#E6E6E6,color:#000
  style Mentor fill:#A8DAFF,color:#000
  style Service fill:#A8DAFF,color:#000
  style AvailabilitySlot fill:#A8DAFF,color:#000
  style Student fill:#B3EFBD,color:#000
  style Booking fill:#FFE299,color:#000
  style BookingStatus fill:#FFE299,color:#000
  style Message fill:#FFE299,color:#000
  style Payment fill:#FFD3A8,color:#000
  style PaymentStatus fill:#FFD3A8,color:#000
  style Payout fill:#D3BDFF,color:#000
  style StudentPaymentNotification fill:#FFD3A8,color:#000
  style Ban fill:#E6E6E6,color:#000
  style Refund fill:#FFB8A8,color:#000
  style RefundStatus fill:#FFB8A8,color:#000
  style Review fill:#B3F4EF,color:#000
  style BookingNotification fill:#FFE299,color:#000
  style Post fill:#FFD1E8,color:#000
```

Each class is coloured by the aggregate it belongs to on the EventStorming board, so the classes with the same colour change together. `SubjectArea` is left white, because subject areas are a shared list used by both mentors and students. `PlatformFeeSetting` is also left white: it is one platform-wide value that the Admin sets, not part of any aggregate on the board.

Key choices:

- `Booking` is a class of its own, not an association class between `Student` and `Service`. It has its own status, payments, messages, review, refund and payout, which an association class cannot easily hold.
- An active booking reserves its slot, and a slot can have only one active booking. The multiplicity is `0..1` because once a booking is cancelled, the mentor may delete the slot. The booking then keeps its own `scheduledAt` as the record of when the session was (`ON DELETE SET NULL` in `009_mentor_slot_management.sql`).
- `Refund` and `Payout` are separate from `Payment`. They have a different actor (the Admin), happen at a different time (a refund up to 5 business days after the session, a payout only after that window closes) and have their own lifecycle. [Section 2.1](#how-the-rules-shaped-the-domain-model) explains this in more detail.
- The filled diamonds are composition. A service, a slot or a payment cannot exist without the mentor or booking it belongs to. The other links are plain associations.
- One `Payout` covers one or more bookings of the same mentor. Admins pay mentors by hand, usually for several sessions at once, so a payout records one bank transfer (its date and reference) and the bookings it paid for. A booking's payout status is not stored: a completed, paid booking with no payout is still owed.
- A payment keeps the `fee` it charged. `PlatformFeeSetting` holds the current rate, and the dashed arrow shows that a new payment reads it once. Changing the rate later never changes an earlier payment.

How the names map to the [EventStorming board](#21-eventstorming-results):

| Aggregate on the board | Colour | Classes in the domain model                                                                                                                                                                                                                                  |
| ---------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `User`                 | Grey   | `User`, the `Admin` role (the Admin actor on the board) and `Ban`                                                                                                                                                                                            |
| `MentorProfile`        | Blue   | `Mentor`, `Service`, `AvailabilitySlot`                                                                                                                                                                                                                      |
| `StudentProfile`       | Green  | `Student`                                                                                                                                                                                                                                                    |
| `Booking`              | Yellow | `Booking` (with its joining details), `BookingStatus`, `Message` (the chat) and `BookingNotification` (the mentor's notice that the booking was paid). The board's session steps happen on the booking. Completing a session sets its status to `Completed`. |
| `Post`                 | Pink   | `Post`                                                                                                                                                                                                                                                       |
| `Payment`              | Orange | `Payment`, `PaymentStatus` and `StudentPaymentNotification` (the student's notice of a payment result)                                                                                                                                                       |
| `Payout`               | Violet | `Payout`                                                                                                                                                                                                                                                     |
| `Refund`               | Red    | `Refund`, `RefundStatus`                                                                                                                                                                                                                                     |
| `Review`               | Teal   | `Review`                                                                                                                                                                                                                                                     |

The read models on the board (the mentor directory, the public mentor profile and the public mentor posts) are not domain classes. They are read-only views of `Mentor`, `Service`, `AvailabilitySlot`, `Review` and `Post`.

Rules the diagram cannot show:

- An admin cannot also be a student or a mentor. A database trigger enforces this (`011_admin_role_exclusive.sql`).
- A slot can have many cancelled bookings, but only one booking that is not cancelled.
- A mentor's slots cannot overlap, and a slot must last at least as long as its service.
- A user has at most one active ban: a ban whose `unbannedAt` is empty (`ban_one_active_per_user` in `018_ban.sql`).
- A booking is in at most one payout, and a payout's bookings are all completed, paid, and of the same mentor and currency (`017_manual_payouts.sql` and `createPayout` in `admin/payouts.queries.ts`).
- The fee rate is between 0 % and 100 %, and there is only one `PlatformFeeSetting` row (`016_platform_fee.sql`).

What changed in iteration 4:

- `Payout` is built (#38, #39). It is no longer «planned», and it now covers one or more bookings instead of exactly one. It lost its `PayoutStatus`, because "pending" and "paid" are worked out from whether a booking is in a payout. A payout cannot be cancelled yet, because refunds are not built. It gained `currency` and `paymentDate`, the fields of `017_manual_payouts.sql`. The older payout columns on `payment` are still read for bookings paid out before this table existed. The table does not store which Admin recorded a payout; the association shows that only an Admin can record one (the screen is behind `requireAdmin`).
- `Payment` gained `fee`, and `PlatformFeeSetting` was added (#62). The fee used to be a flat EUR 1.50 written in two places (scenario [4.1](#41-scenario-1-a-platform-fee-written-twice-iteration-1)). It is now a percentage that the Admin sets, and each payment stores the fee it charged (`016_platform_fee.sql`).
- `Ban` was added (#37). A ban now has a reason, the admin who issued it, and the time it ended. Unbanning closes the ban instead of deleting it, so past bans are kept. `User.isBanned` stays as a copy of "has an active ban", kept in step by a database trigger.
- `StudentPaymentNotification` was added (#32). It tells the student whether a payment succeeded, failed or expired, and it is saved in the same transaction that records the payment result.
- `Refund` is still «planned».

What changed in iteration 3:

- `Student` and `Mentor` used to be subclasses of `User`. They are now roles a user can have, and we added `Admin` as a third one. The same person can learn from one mentor and also be booked as a mentor by someone else, which the inheritance version could not show.
- `TimeSlot` is now `AvailabilitySlot`, and each slot belongs to one service. This came with the availability story (#23): a mentor publishes a slot for a specific service, and the slot has to be long enough for it.
- A booking now keeps its own copy of the service title, duration and price. Mentors can edit or switch off a service later, and the booking history still has to show what the student actually paid for.
- A booking can have more than one payment, and a payment can now be `Expired`. Since the checkout retries story (#24), failed and expired attempts are kept, and a retry adds a new attempt to the same booking. A pending attempt holds the slot for 10 minutes.
- Students now have learning preferences (study level, budget, subjects they are interested in), from the student profile story (#20). Mentors have the fields from onboarding and profile editing, and must pick between 1 and 4 subjects.
- `Refund` and `Payout` now have a status and an `Admin` who decides or records them, after we settled the refund and payout rules (see [section 2.1](#business-rules)). A refund is requested, then approved or rejected. A payout is pending, then paid, or cancelled by a refund. Payout's `paidAt` and `reference` match the `paid_out_at` and `payout_reference` columns the `payment` table already has. Its `payout_status` column only allows `pending` and `paid`, so `Cancelled` will need a migration.
- A booking has at most one `Review`, and only a completed booking with a succeeded payment can be reviewed, from the session reviews story. A `UNIQUE` booking id enforces the limit, also for simultaneous submissions (`012_session_review.sql`).
- `Message`, `Post` and `BookingNotification` were built in iteration 3, from the chat (#29), free posts (#34, #35) and mentor notification (#33) stories. A booking also gained its joining details, `joiningInstructions` and `meetingUrl` (#27, #28). Messages are stored before they are sent live, and a retried message is never stored twice (`013_message.sql`).
- `Refund` and `Payout` are still marked «planned». They are part of the domain, as the EventStorming board shows, but nothing in the code uses them yet. The `payment` table does have payout columns, but no code reads or writes them.

#### Previous versions

The diagram above is the iteration 4 version. The earlier versions are kept below so the changes can be compared.

**Iteration 3.** The version from the [`iter-3`](https://github.com/MESW-LES-2627/les-project-group-10/tree/iter-3) release, before payouts, the platform fee setting, bans and student notifications were built.

```mermaid
classDiagram
  direction TB

  class User {
    username
    email
    isBanned
    isDeleted
  }
  class Student {
    programme
    enrollmentYear
    studyLevel
    budgetMin
    budgetMax
  }
  class Mentor {
    headline
    bio
    professionalBackground
    skills
    languages
    location
    linkedinUrl
    onboardingFinished
  }
  class Admin
  class SubjectArea {
    name
  }
  class Service {
    title
    description
    price
    duration
    isActive
  }
  class AvailabilitySlot {
    start
    end
  }
  class Booking {
    scheduledAt
    bookedTitle
    bookedDuration
    bookedPrice
    joiningInstructions
    meetingUrl
  }
  class BookingNotification {
    createdAt
    readAt
  }
  class BookingStatus {
    <<enumeration>>
    PendingPayment
    Confirmed
    Completed
    Cancelled
  }
  class Payment {
    amount
    currency
    reservationExpiresAt
  }
  class PaymentStatus {
    <<enumeration>>
    Pending
    Succeeded
    Failed
    Expired
  }
  class Post {
    title
    body
    publishedAt
    updatedAt
  }
  class Message {
    body
    sentAt
  }
  class Review {
    rating
    comment
    createdAt
  }
  class Refund {
    <<planned>>
    amount
    requestedAt
    decidedAt
  }
  class RefundStatus {
    <<enumeration>>
    Requested
    Approved
    Rejected
  }
  class Payout {
    <<planned>>
    amount
    paidAt
    reference
  }
  class PayoutStatus {
    <<enumeration>>
    Pending
    Paid
    Cancelled
  }

  User "1" -- "0..1" Student : acts as
  User "1" -- "0..1" Mentor : acts as
  User "1" -- "0..1" Admin : acts as
  Student "*" -- "*" SubjectArea : interested in
  Mentor "*" -- "1..4" SubjectArea : teaches
  Mentor "1" *-- "*" Service : offers
  Mentor "1" *-- "*" AvailabilitySlot : publishes
  AvailabilitySlot "*" --> "1" Service : for
  Student "1" -- "*" Booking : books
  Booking "*" --> "1" Service : of
  Booking "*" --> "0..1" AvailabilitySlot : reserves
  Booking "1" *-- "1..*" Payment : paid through
  Booking --> BookingStatus : status
  Payment --> PaymentStatus : status
  Mentor "1" -- "*" Post : publishes
  User "1" -- "*" Message : sends
  Booking "1" -- "*" Message : opens chat
  Booking "1" -- "0..1" BookingNotification : announced by
  Mentor "1" -- "*" BookingNotification : receives
  Booking "1" -- "0..1" Review : rated by
  Booking "1" -- "0..1" Refund : refunded by
  Booking "1" -- "0..1" Payout : paid out by
  Refund --> RefundStatus : status
  Payout --> PayoutStatus : status
  Admin "0..1" -- "*" Refund : decides
  Admin "0..1" -- "*" Payout : records

  style User fill:#E6E6E6,color:#000
  style Admin fill:#E6E6E6,color:#000
  style Mentor fill:#A8DAFF,color:#000
  style Service fill:#A8DAFF,color:#000
  style AvailabilitySlot fill:#A8DAFF,color:#000
  style Student fill:#B3EFBD,color:#000
  style Booking fill:#FFE299,color:#000
  style BookingStatus fill:#FFE299,color:#000
  style Message fill:#FFE299,color:#000
  style Payment fill:#FFD3A8,color:#000
  style PaymentStatus fill:#FFD3A8,color:#000
  style Payout fill:#D3BDFF,color:#000
  style PayoutStatus fill:#D3BDFF,color:#000
  style Refund fill:#FFB8A8,color:#000
  style RefundStatus fill:#FFB8A8,color:#000
  style Review fill:#B3F4EF,color:#000
  style BookingNotification fill:#FFE299,color:#000
  style Post fill:#FFD1E8,color:#000
```

**Iterations 0 to 2.** The source of this version is on [diagrams.net](https://viewer.diagrams.net/?tags=%7B%7D&lightbox=1&highlight=0000ff&edit=_blank&layers=1&nav=1&title=Domain%20model%20and%20Component%20diagrams&page-id=f70IJ6838qOr__fpMa-q&dark=auto#R%3Cmxfile%20pages%3D%222%22%3E%3Cdiagram%20name%3D%22Domain%20model%20diagram%22%20id%3D%22f70IJ6838qOr__fpMa-q%22%3E7Z1dk6I4FIZ%2FjTdbNRaETy%2B77ZndrZqu6tre2Y9LlKjsAHEBu3V%2B%2FQZMFAgtSBJotzM1VSOHBCXn5fHkJTgTYx7tf0687eYR%2BTCcAM3fT4yHCQC6Y9r4nzxyOEZmrnYMrJPAJ43OgefgByRB2mwX%2BDCtNMwQCrNgWw0uURzDZVaJeUmCXqvNViisvuvWW0Mm8Lz0Qjb6Z%2BBnm2PUtbRz%2FBcYrDf0nXWN7Ik82pgE0o3no9dSyPg8MeYJQtnxVbSfwzAfPDoux35f3th7%2BmAJjLMuHX799sf8j2%2FGQ5TE%2B%2F0%2BDcCj8e8niz0KOXCaHegYpK9BFHox3rpfoTh7JnsMvO2FwTrGr5e4O0xw4AUmWYCH747syNAWR5ebIPS%2Fege0y98kzbzld7p1v0FJ8AMf1gvxLh0H8O4kI0ow7KlWafOc98U78mgCU9zqiX52vRZ69PaVhl%2B9NCOBJQpDb5sGi%2BJE8kjkJesgvkdZhiIS2mQR%2FUirIAznKERJMSDGl%2BIPjh%2BH6sULd2SovqV4FI5BPBBwXxpSkpWfIYpglhxwk01JODOiktezyE7XADmKo4Epydeh2skjIl%2Bfjn3WAX5BpHCFLGxWFpfkU9IKPuesyGGCvkM6ZDE6iqc0iiRE9RPCVfametKttwzi9deizYN9jvxGxs%2FEIYT7rsLiAtsEvg%2FjPO8o8zLvnOQtCuKsGCvrHv%2FFozfX8JBa%2BIPP8bZ%2B3sZ%2F8%2BZJNkcxPhcvKIYBYgW9wjSrioMRQexFcALsMG%2B3wHKw1%2FkrGHlB2Esblvm2NogSDFuSEhwOQOgKEIw2nneLf%2FD31F0CvV5asGeMFvSZVeGE4Va1IY0SbkdKOIoSb1KihwQM420JyMbBTOFAKA4e8fsiYRVDGwlw3SpJF7rGCuOSgBQLKjJYBGidz58ODWXDfguTAMbLfrBoqB0Gg4XeMEdRtOCgxRPC79FHBTpNRVkGrjOt4sK2q8KQiAvQERc6qxfFCzwGQRY2TDGWWMT5eDI7trtFiM86C1D84GX9SOJYlyQknSWGYonYiUi28wutyJmE6Lo9WO1hdoWJoWDSoISbm4ToPK6lYgGrgN%2BDCD6HqB8MesxDzJk0FnR1LnVlXTYpoVBxwyQk9m9v9qGsS8EVA0xegp7T0H4TEImc6Opd6sq8vGIC4sN0mQTbfJ7B7lzBm5x4KMtTLEYeYZrmN90l1RrMxEMeREBX01NXrmcjRPIxYDCR4rG861eKjlluNC3IUJzg4MQ9Qt%2BxdvuVG6AdFDO9vpzClnanlE6yW0nRIBlFCgD8wrRkXM2kbznqjgkKHidTGwAUlnNboJjMweQOT1F3EUwKizsP3N%2BzejlFaIAgBp9ftkvpXpzUxblHH%2FhYF7yxt6oUiezpao8CZY82yesJxj7%2BdE%2FeIWq8t4KPuQqSCPpNu6JtCLPGXV68xMmD%2FXyVmd3KL8uRpSflvorl10lZw5ivM0Maabqar0CZr01C8CK0ayKM3%2FeW7ajzIWW%2FisXEb3C162nDN1Gi1XyVyImu5itQ5utonBjOYQXKYRVeUORnJameYH0TeaQwujqsQDms%2F%2FuKwlAOq%2BiK4iWAr7I4wVgcEjHR1V41lL3aJITcNsuddnY9adR7ZjoqKYiTBX3m4V4WHWiXLOGFg7HfLKWhTDBffeiTdOXvR4GDU7FBaxR74edzNF9Ic5c%2FlYwbLEKUwyEPfQny8zseIqYPQesg39wH2V%2F5rqljkM2%2FaUv8%2BmFf3jicjoEH8djLopt%2Fkw9cbJy7FVu03%2FFEMdDW8NJFZDH6aVZDAkOsq5dqBppyXXTFw%2BIdSg2I9M9HfsoDZ7xYoF6GALP2AHSth6vVS9paD%2Fzi%2BCnOyjudDocYTYFibFjCOooaLSXGsrR0YLVo692o0boBNJLv2qK2ojE%2FwMVs7P%2B%2BCWK6qyTUchmm2xWpgl7gPPYSLFaHEWu6hcsA1xQ%2FYJpnLuYUL9%2B3Jvk6Jj%2BlQcqQCei8zMVgbd087V%2B9BQxpYVsqbkpaaamqFqTSZSuXnzrXJo1jSLp8auMBc%2FXalSv3E6j2R6tVCjMmISIuX2f0HCXHGu%2BKJOnTqZg8XZ2mT6Plyb0dzFJU6mVOnr7h20hZxqQ2NcWAkq4WLomoeIQt3cD0CtmIR%2BSM9%2FJzB0ckHcqPgkhSRY2Zo%2BsR%2BdH4aOq3w8eOZWjdDbxUhuod4VorQzVBdGUnTRtvVK6agPOapXpSXJV3yRqj50hxtTVJIs2mm%2BCqq%2FfhqiUDq%2Bz0HicaJrxk7WePGnV7yTSpYfqWJeVY7uUeciwp0%2BIFi6ngL5srvN4Qf44U%2FFuT5AiEv7Q7DTXXQZv0cB30iRTXgQX4AqHvo%2FBb15hfezVAG8AbOllD3FQwXV46sAv9lHMsOEe81hV%2FjhTB25JEf1ZcDMEH8o2rd4M7l%2BCOI6EGPxVm7%2B5%2BsG2109tmnkitd5LDb0vnZAPVreK3PDTwWmT8Oepx5%2B%2Bj8VvkwrOh%2BN3rvl%2B9Agdi%2BM0602mxAFFbHK7QjTiOG7OWgrpLFx04g1Dc5CUEO%2BVTFBecI16viz9HiuKtSbJFUpxdcPOOqvAqxYElhuINVTgWJkxe8sfdR0K56dQrcgcMYI1YvAu2qBiVuS3veue1r%2FhzdD2Uten0w3F5JpDLDY%2BODVBdG06%2FdXWGIDAbjI5S8uM34y3%2BsHkXbFnsREnVrWIvPZvbIeLOkapbW5MEbpCPtft%2FNugKyDMTRfrH7%2BN5IpMuYqWlqjWIg2DzLvGiClTFqryLnNfl4c%2BRegKkS55EPmg3DozdzsWqlPV0gF2OMQaL66vinNkQJOZdb2UP%2FyzehyMxr7XDnyNlG3TJk8hn8QYjcb9FFVI4PBPNYT67gHchk62ewZN9yTm8lg5%2FjhQau%2BRJ5GN4w6HRdd8LG%2BkPSo293kxzq%2Fe2XLdlrRm7QK3WRU5d6wBOMDisyBS8BeeI1wXiz5GCd5c8iXzW7zK8WRj7XropaK5XyKyVyXz5x3akgJPJzgzUOUcXcJ0OcoQ86XdNmvBmglBWbp7%2FJ%2B6PyM91%2Fvk%2F%3C%2Fdiagram%3E%3Cdiagram%20id%3D%22Pc_xOG8s3eQwtYZtFQck%22%20name%3D%22Component%20diagram%22%3E7Z1bd6M2EIB%2FjR%2B7h7vNozfJbh%2By2zTenj72yCDbagBRIcfJ%2FvrqyiUQYmwCXjt5SGCQBZ5vRpfRiEzsq%2FjpKwHp5hsOYTSxjPBpYl9PLMucGg77wyXPUuK7UylYExSqQoVggX5CJTSUdItCmFUKUowjitKqMMBJAgNakQFC8K5abIWj6l1TsIY1wSIAUV36NwrpRkpnrlHIf4dovdF3Ng11JQa6sBJkGxDiXUlk30zsK4IxlUfx0xWMuPK0XuTnvrxyNX8wAhO6zwfo2qRT%2BnP643pjfvkR%2FmPde9Fvs4ZqlCijz1oJ7NFTfriNo3lAMZnYn3cbROEiBQGX7xh7JtvQOGJnJjt8hIQipsVbsITRHc4QRThh15aYUhyXCswjtOYXKOY1RLz4ZxA8rAneJuEVjvjN2CPYK%2FHDimSU4AdYumKIH3ZlhaKo6RMrnNCm8vJrPoJoq77mgm5DrgUpZw8In0oaUVr9CnEMKXlmRTYl8J6ivCuMxFYiVYk9Mz4ZBpNOPV%2F8lleVX1gGv2q69szx%2BG9bmbAy33V%2B14IwO1CQuwC3PoDnwL8xFbBSY%2FC2rYF42x%2B8c97zMEbJO%2BE2LafVv6cD8Xa68A5wnOJEFHwLOFAcA1YakgbAMQpDXv%2BrmFrA7gtwYnkglnb03xazv%2FcQsE7fMhZ38%2FwaUdeYgFVm8ormaXoQdr%2BO3XSr3F2jFftQbu7ug134HOT1GG8DD0G2EWXNF0wTZjEH4WxuErRhRXDFzTBjD4SS9a04uxb0lOgHL37tqRss1Ncym%2ByEtzAwCZlwcmNNZsbEd7gmWCXsM5bxnQ1TP%2F2b8ctM65Zx85QSmPHzlOBAHB1gLO60bi3WtGot09ZGwvQHshbvnBuJ%2BZZu2P3ZbUWfxBoHSB4Re%2BKeGv58RK%2BZeq0tgOkOw3R6zkz1SO0olu6xLO2hBumzc2b5GeMH1hKL1ld12ez4DjzHYvI1rrvKUfsAiP1zRny1AceSPNpZnYFG3L5xziTv4SOCu7FZuu5ALDuFw341lqyJxVv6ot29h6utGCmPCtgbaJ7kdwp%2F%2FWqAv2OKVv2Me48nOtBcxt8rwMUqQmkG3%2BbYnU6NwkH6Np2avrUonzo6beMWczaMuveKL529uh3DHkbde8V1zl%2Fds4Gse6%2FAyNmr2%2FUGUvdeMYtC3Xm%2FHOFt%2BB7q77BUSBB7lCLCXItMwyc2DkhA1BCWPmRe69aJvlyAMNzWie10mDiUv1fs4hSZfsVYhoevQASTEJCJjg9%2Fg5COy9rtxNrxBhp77RXEOEXWNzFA%2FOulBD%2BikA3Yh6PbsKTkdKLr%2BcN4cp7Ksudk6TlCCVOl%2FTbYpVyHul3mgnxF%2BI8tZdXohZ1M5gOZ7jtPjHFG1wQu%2Frw9rLs1G5ganZaHHXMYjzWNs45w1HyX54q1LQyn615zAmrttGW29skDhbVMQ40jYVjLdqubAd6SALbUNmto4lm9ekEWE7rBa8wazJtC%2Brm69FyyG9bTznmeHjtdRjh4kKIvKNIFupuFWB5WLUdhJhSQNaRt38up2dM80KvBdVMgMAIUPVb1%2BQ7o7D7RWR%2FoBkTn9InOPk90eY9UYheDZAvE8ExErGWiRhGyJiJkPTJbt0%2B2zjuxxSlMKmh50Upiz3Au6tUw5%2Fm2Fbpqqd%2BeC5hrlPHhhJ6JRZivG8sOezz23gf7Tux1jL6BvcCcQUCCzQs7UOuOsTCHrDRmKxsIayl4Ar%2BYyLFxJTu6EvWJhY9MnOWfA49szgeWKEL0%2BcW9UjYBGLk9mfZoU357X6ES%2BJrNJs%2FuA4TWZO1hy7fbgOm4Op59%2BG03v60Pqyp%2Bu8T4QXoc66jzNjoASSB2AWVsACZWIhtdV%2Fn3UmYDSV%2FNP1v2Wz4JjSCF5RrHtCK%2FT09tt6LxPHU2qo51QOXDU%2Ff1VLf76Cp3sEylSgvvJRCEotvNMtazjtspmmafruaeqKv54%2Bq419DQJbja6xMZOWcBoquK871l46HtM3Skv%2FapuY9vjKvjXmM8s%2FN3H71PoZItDIOHF%2F3Uhm%2FUZtWhWIz7IkzHxdxruOcSMPs1zH8lItLIBvkyOxysZGQn1Zn%2FY%2FLtNaTjnz9fnfVe7gX15MzQM7ZiVCnndRGXjEm51yCLcQGU67H5YvdOgJMVIvHpUe4zzKM1cNaUrRrl0lYBOSlUmwRCPmobFW6f0ZdhO%2BLK8FeVELLxDeCVMVnZBHZwuRHhvhHhW72GhS5gFKaTMctgCdQTVEhlQx6hZGSuvcZ5rAvgWh9dL2QQD8rExjFh9hpQao86nAXMPFWwYUq8zcQUKQQUFKMs7cHy4pioe81Nml4m6gXFpLSCnbUtYZfCIarc%2BCvX1kcErD8jKFZDq%2FkJMkQyMuheY2AXECNpA30S62tWn1GvS4iHtBEl4k0JIwPtNcB1AaGP1g656XUJeSSEwACTkZNQrT4jXXki7knx7sZxPBJdwlIHrKB2TdJuVkZl05J8mEb9lHa06A0tTSpTN7jDSKSZ6K3FVtuWl5nTuuVFWqmqsYBSv8n0iJtIa6rdRJDPtXWEMeiNue3sKXyiVd7lNqy8pUq9GXH%2Fzck4QryJEmdGiAgU78gEgXyFGuIbtNiJSqTrvO9JR%2BHKrwbRe6E0ntZ3387sgbY92V3iSgd45bEN22l6qNe6vbQnD22%2Fybt7qDWuh15LG8ldFDJDCmESFEm0KuKzirBIkoV0B6FeWhU7Mg97R2mD79ovX%2BvT7rvusZuP2Wnx0ntJtPjXAfbN%2Fw%3D%3D%3C%2Fdiagram%3E%3C%2Fmxfile%3E).

![Domain model, iterations 0 to 2](../diagrams/history/domain-model-iter-0-2.png)

## 3. High level architecture

This is the system as it runs at the end of iteration 4 (the [`iter-4`](https://github.com/MESW-LES-2627/les-project-group-10/tree/iter-4) release). The frontend is a React single page app, and the backend is one Express app split into feature modules (`backend/src/modules/*`). Both are deployed on Vercel, and the database is PostgreSQL on Neon (see [Deployment](deployment.md)).

The outermost box, drawn with an orange line and labelled "FEUP Connect: system boundary", is the boundary of the system. Everything inside it is FEUP Connect: our frontend, our backend and our database. The database runs on Neon, but it holds our data and only our backend uses it, so it is inside. The three kinds of users, Stripe and Pusher are outside: we do not build or run them, and we only talk to them. Pusher is a hosted service that delivers chat messages and notifications to the browser as soon as they are saved. Dashed boxes and arrows are planned and not built yet.

```mermaid
flowchart LR
  studentActor(["Student"])
  mentorActor(["Mentor"])
  adminActor(["Admin"])
  stripeApi{{"Stripe API<br/>test mode<br/>(external)"}}
  pusherApi{{"Pusher<br/>live events<br/>(external)"}}

  subgraph system["FEUP Connect: system boundary"]
    direction LR

    subgraph browser["Frontend: React SPA in the browser"]
      pages["Pages and components"]
      authCtx["AuthProvider and RequireAuth<br/>current user, page guard"]
      apiClient["API client<br/>api/client.ts"]
      sessionEvents["Session events<br/>lib/sessionEvents.ts"]
      stripeJs["Stripe.js<br/>Payment Element"]
      pusherJs["Pusher client<br/>live chat and notices"]
    end

    subgraph server["Backend: Express app on Vercel"]
      middleware["Middleware<br/>requireAuth, requireRole,<br/>parseBody, errorHandler"]
      authMod["Auth<br/>register, login, logout, session"]
      mentorsMod["Mentors<br/>onboarding, profile, services,<br/>slots, posts, mentor search in SQL,<br/>payouts owed to the mentor"]
      studentsMod["Student profile"]
      categoriesMod["Categories"]
      bookingsMod["Bookings and payments<br/>checkout, retry,<br/>Stripe reconciliation,<br/>lifecycle rules"]
      pricingMod["Pricing<br/>platform fee rate and quote"]
      historyMod["Booking history<br/>student history, mentor sessions,<br/>joining details"]
      reviewsMod["Reviews<br/>session rating and review"]
      chatMod["Chat<br/>messages of a paid booking"]
      notifyMod["Notifications<br/>mentor notices for paid bookings,<br/>student notices for payment results"]
      adminMod["Admin<br/>student and mentor lists, bans,<br/>manual mentor payouts"]

      subgraph planned["Planned modules"]
        refundsMod["Refunds"]
      end
    end

    db[("PostgreSQL<br/>Neon")]
  end

  studentActor --> pages
  mentorActor --> pages
  adminActor --> pages
  pages --> authCtx
  authCtx --> apiClient
  pages --> apiClient
  pages --> stripeJs
  pages --> pusherJs
  apiClient -- "banned or<br/>session expired" --> sessionEvents
  sessionEvents -- "log this tab out" --> authCtx
  stripeJs -- "confirm payment<br/>with client secret" --> stripeApi
  pusherJs -- "subscribe to private channels:<br/>booking chats, mentor notices" --> pusherApi
  apiClient -- "HTTPS JSON,<br/>HttpOnly session cookie" --> middleware
  middleware --> authMod & mentorsMod & studentsMod & categoriesMod & bookingsMod & pricingMod & historyMod & reviewsMod & chatMod & notifyMod & adminMod
  bookingsMod -- "create, read, cancel<br/>PaymentIntents (polling,<br/>no webhooks)" --> stripeApi
  bookingsMod -- "quote the fee<br/>for a checkout" --> pricingMod
  bookingsMod -- "payment result:<br/>save the notices" --> notifyMod
  mentorsMod & historyMod -- "rating summary,<br/>review status" --> reviewsMod
  chatMod & notifyMod -- "publish live<br/>events" --> pusherApi
  authMod & mentorsMod & studentsMod & categoriesMod & bookingsMod & pricingMod & historyMod & reviewsMod & chatMod & notifyMod & adminMod --> db
  refundsMod -. "cancel the payout<br/>of a refunded booking" .-> adminMod
  refundsMod -. "refund outcomes" .-> notifyMod
  refundsMod -. "refund a payment" .-> stripeApi
  refundsMod -.-> db

  classDef plannedStyle stroke-dasharray: 5 5
  class refundsMod plannedStyle
  style system fill:none,stroke:#d97706,stroke-width:4px
```

#### Components

| Component                    | Responsibility                                                                                                                             | Key interactions                                                                                                                                                                                                                                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pages and components         | Screens for students, mentors and admins                                                                                                   | Read the current user from AuthProvider. Call the backend through the API client. Show the Stripe Payment Element at checkout.                                                                                                                                                                                                 |
| AuthProvider and RequireAuth | Know who is signed in and keep signed-out users away from private pages                                                                    | Ask the backend for `/api/me` when the app loads                                                                                                                                                                                                                                                                               |
| API client                   | The single place where the frontend calls the backend                                                                                      | Sends JSON over HTTPS with the session cookie. Turns error responses into one error shape. Reports a `banned` or `unauthenticated` answer to Session events.                                                                                                                                                                   |
| Session events               | Tells the rest of the frontend that the server ended the session                                                                           | The API client reports a ban or an expired session. AuthProvider listens and logs the tab out, and RequireAuth then sends the user to the login page with the reason (pattern [5.4](#54-ending-the-session-everywhere-when-the-server-says-so-observer)).                                                                      |
| Stripe.js                    | Collects card details and confirms the payment                                                                                             | Talks to Stripe directly with the client secret from the backend, so card data never reaches our servers                                                                                                                                                                                                                       |
| Pusher client                | Shows new chat messages and booking notices without reloading the page                                                                     | Subscribes to private Pusher channels: one per booking chat the user takes part in, and one per mentor for notices. The backend's chat module decides who may subscribe.                                                                                                                                                       |
| Middleware                   | Checks every request before it reaches a module: signed in, has the right role, valid body. Turns errors into JSON responses.              | Runs in front of every module. `requireRole(role)` is the one role check for students, mentors and admins.                                                                                                                                                                                                                     |
| Auth                         | Registration, login, logout and the session cookie                                                                                         | Writes users and roles to the database. The middleware uses its session check, and the `/api/me` route (defined in `app.ts`) uses its role query.                                                                                                                                                                              |
| Mentors                      | Mentor onboarding, profile, services, availability slots, free educational posts, the public mentor directory and the mentor's own payouts | Reads and writes mentor, service, slot and post tables. Searches, filters, sorts and pages the directory in SQL (`GET /api/mentors`). Asks Reviews for each mentor's rating. Shows a mentor what they are owed and what was paid.                                                                                              |
| Student profile              | Learning preferences (study level, budget, subjects)                                                                                       | Reads and writes the student table                                                                                                                                                                                                                                                                                             |
| Categories                   | The list of subject areas                                                                                                                  | Read by onboarding, profiles and search                                                                                                                                                                                                                                                                                        |
| Bookings and payments        | Starts a checkout, holds the slot, retries failed payments and keeps payment results in step with Stripe                                   | Asks Pricing for the fee. Creates and checks PaymentIntents with Stripe. Writes bookings and payments in one transaction. When a payment finishes, saves the student's notice (and, on success, the mentor's) in the same transaction, and asks Notifications to publish the mentor's. The status rules are in `lifecycle.ts`. |
| Pricing                      | The platform fee: the current rate and how a fee is worked out                                                                             | Admins read and change the rate (`/api/admin/settings/platform-fee`). Bookings and payments asks it for a quote at checkout. The fee rule has no database access and is tested on its own.                                                                                                                                     |
| Booking history              | The student's bookings and payments, the mentor's upcoming and past sessions, and the joining details                                      | Reads bookings and payments written by Bookings and payments. Lets the mentor save joining details for a confirmed, paid booking. Asks Reviews which bookings are reviewed.                                                                                                                                                    |
| Reviews                      | One review per completed, paid booking, and each mentor's rating                                                                           | Checks the booking before accepting a review. Read by Mentors and Booking history.                                                                                                                                                                                                                                             |
| Chat                         | The messages between the student and the mentor of a paid booking                                                                          | Checks the booking on every request. Saves each message, then publishes it to Pusher. Authorizes the browser's Pusher subscriptions.                                                                                                                                                                                           |
| Notifications                | The mentor's notices for paid bookings, the student's notices for payment results, and marking them as read                                | Its notices are saved by Bookings and payments. Publishes each mentor notice to Pusher. Student notices are read when the dashboard loads; they are not sent live.                                                                                                                                                             |
| Admin                        | Lists of students and mentors, banning and unbanning users, and recording manual mentor payouts                                            | Only reachable through `requireAdmin`. A ban takes effect on the user's next request, because `requireAuth` rejects banned accounts. A payout links the completed, paid bookings it covers.                                                                                                                                    |
| PostgreSQL                   | Stores all of the system's data                                                                                                            | Used only by backend modules                                                                                                                                                                                                                                                                                                   |
| Planned: Refunds             | Refund requests and the Admin's decisions                                                                                                  | Will ask Stripe to refund a payment, stop a refunded booking from being paid out, and tell Notifications about the outcomes                                                                                                                                                                                                    |

#### How the components match the EventStorming board

Each backend component works on one or more aggregates from the [board](#aggregates). `Booking` is the largest aggregate, so its parts are handled by four components: Bookings and payments (the booking and its payments), Booking history (the joining details), Chat (the messages) and Notifications (the mentor's notice). All four check the same booking rules, which is why smell [6.2](#62-shotgun-surgery-the-booking-lifecycle-is-spread-out) matters.

| Component                    | Aggregates                                                                                                                                    | Subdomain                        |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Auth, Admin (users and bans) | `User`, including `Ban`                                                                                                                       | Generic                          |
| Admin (payouts)              | `Payout`                                                                                                                                      | Supporting                       |
| Pricing                      | None. It owns the platform fee setting that `Payment` reads.                                                                                  | Supporting                       |
| Mentors                      | `MentorProfile`, `Post`, the mentor directory read model and the mentor's payout view                                                         | Core                             |
| Student profile              | `StudentProfile`                                                                                                                              | Core                             |
| Bookings and payments        | `Booking`, `Payment`                                                                                                                          | Core                             |
| Booking history              | The joining details of `Booking`. Otherwise a read model over `Booking` and `Payment`.                                                        | Core (session steps: supporting) |
| Categories                   | None. It serves the shared list of subject areas.                                                                                             | Shared                           |
| Chat                         | `Message`, part of `Booking`                                                                                                                  | Supporting                       |
| Reviews                      | `Review`                                                                                                                                      | Supporting                       |
| Notifications                | `BookingNotification`, part of `Booking`, and `StudentPaymentNotification`, part of `Payment`. It reacts to the outcomes of other components. | Supporting                       |
| Planned: Refunds             | `Refund`                                                                                                                                      | Supporting                       |

The [policies](#policies) on the board decide where components call each other. A policy inside one component's aggregates stays inside that component. For example, "when payment succeeds, confirm the booking" never leaves Bookings and payments. A policy that crosses components becomes a call between them:

- "When a booking is confirmed, notify the mentor" stays inside the `Booking` aggregate: the notice is saved in the same transaction that confirms the booking. It still crosses components, because the Notifications module owns how notices are stored and delivered. So Bookings and payments calls Notifications (built).
- "When a payment finishes, notify the student" works the same way (built in iteration 4): the student's notice is saved in the transaction that records the payment result.
- "When a session is completed, the mentor is owed a payout" needs no call. Admin and Mentors both read the completed, paid bookings that are not in a payout yet, and the Admin records the payout by hand.
- "When a refund is approved, refund the payment in Stripe" will be the call from Refunds to Stripe.
- "When a refund is decided, notify the student and the mentor" will be the call from Refunds to Notifications.

The chat and joining-details rules ("only the student and mentor of a paid booking") are rules of the `Booking` aggregate. Chat and Booking history each check them against the booking before they answer.

#### Boundaries

**Why bookings and payments are one component.** A booking and its first payment attempt are created together, in one database transaction. The 10-minute slot hold is stored on the payment, and a payment's result decides the booking's status: when Stripe reports success or failure, the payment and the booking are updated in the same transaction (`applyOutcome` in `bookings.queries.ts`). These rules change together. Splitting them into two components would mean keeping two components in step across a boundary for every booking. Since iteration 4 their status rules are in one place, `bookings/lifecycle.ts` (#78, see smell [6.2](#62-shotgun-surgery-the-booking-lifecycle-is-spread-out)).

**Why payouts and refunds are kept out of Bookings and payments, and why the Admin does not use pgAdmin.** Payouts and refunds happen at a different time from checkout: a refund up to 5 business days after a session, and a payout only after that window closes (see [Business rules](#business-rules)). They have a different user (the Admin) and change for different reasons. So they do not grow Bookings and payments. When payouts were built in iteration 4 (#38, #39), recording them went into the Admin module, next to the other admin screens, and the mentor's view of their own payouts went into Mentors. Both only read bookings and payments; they never change them. Refunds are still planned as their own module. The Admin records payouts, and will decide refunds, through screens in the app. That way every change goes through the same checks: who is allowed to do it, valid dates and references, and never paying the same session twice. Editing the tables by hand in pgAdmin would skip all of those checks, which is why the iteration 0 diagram's pgAdmin link is gone.

**Polling, not webhooks.** We intend to keep polling Stripe. The browser confirms a payment directly with Stripe, then asks the backend for the result. The backend checks pending attempts with Stripe inside the requests that read them (`synchronizeStripePayments` in [`payments.ts`](../backend/src/modules/bookings/payments.ts)). The backend runs as serverless functions on Vercel, which do not keep running between requests, and polling needs no public webhook endpoint or signature handling. The iteration 0 diagram showed a webhook, but we never built one.

What changed in iteration 4:

- **Pricing** is a new module (#62). The fee used to be a constant written in the backend and again in the frontend (scenario [4.1](#41-scenario-1-a-platform-fee-written-twice-iteration-1)). Now the rate is stored in the database, an Admin changes it from a settings screen, and Bookings and payments asks Pricing for the fee at checkout.
- **Payouts** are built (#38, #39), so the planned module is now only **Refunds**. The Admin module records manual payouts, and the Mentors module shows each mentor what they are owed. The diagram no longer has a call from Bookings and payments to a payouts module: a completed, paid booking that is in no payout is owed, so nothing has to be sent.
- **Admin** can ban and unban users (#37), and **Notifications** now also keeps the student's notices for payment results (#32).
- **Mentors** searches, filters, sorts and pages the directory in SQL (#87). Before, the browser downloaded every mentor and filtered them itself (scenario [4.2](#42-scenario-2-mentor-search-that-runs-entirely-in-the-browser-iteration-2)).
- The middleware box shows `requireRole` instead of `requireAdmin`: one role check now serves students, mentors and admins (smell [6.1](#61-duplicated-code-four-ways-to-check-a-role)).
- The frontend has a new **Session events** box. When the server answers that the account is banned or the session expired, the API client reports it, and AuthProvider logs the tab out (pattern [5.4](#54-ending-the-session-everywhere-when-the-server-says-so-observer)).

What changed in iteration 3:

- The backend boxes now match the code in `backend/src/modules`. We also added the ones that were missing: student profile, categories, booking history (its own router inside the `bookings` folder) and admin, along with an admin actor.
- The old diagram showed chat, reviews, payouts and refunds, and notifications as if they were built. Chat, reviews and mentor notifications were built in iteration 3 and are now drawn as normal modules, together with Pusher, the external service they use to deliver live events. Mentor posts live in the Mentors module and joining details in Booking history, so they did not need new boxes. Payouts and refunds are the only planned module left.
- Stripe is drawn the way we actually use it: PaymentIntents, with Stripe.js in the browser. There is no redirect to a Stripe Checkout page and no webhook.
- We removed Google Calendar / Meet and the email provider, because nothing uses them. Mentors paste their own meeting link as joining details, and notifications are in-app only. We also removed pgAdmin, for the reason under [Boundaries](#boundaries).
- The middleware has its own box now, since every module goes through it.
- An outer box with an orange line now marks the boundary of the system, so it is clear what is FEUP Connect and what is outside (the users, Stripe and Pusher).
- The planned module sits inside the backend, where it will run. Its dashed arrows are labelled, and it has a link to the database.
- Each component's responsibility and key interactions are now described in a table, and the reasons for the component boundaries are written out.

#### Previous versions

The diagram above is the iteration 4 version. The earlier versions are kept below so the changes can be compared.

**Iteration 3.** The version from the [`iter-3`](https://github.com/MESW-LES-2627/les-project-group-10/tree/iter-3) release, before the Pricing module, bans, payouts and the session events were built. Payouts and refunds were still one planned module.

```mermaid
flowchart LR
  studentActor(["Student"])
  mentorActor(["Mentor"])
  adminActor(["Admin"])
  stripeApi{{"Stripe API<br/>test mode<br/>(external)"}}
  pusherApi{{"Pusher<br/>live events<br/>(external)"}}

  subgraph system["FEUP Connect: system boundary"]
    direction LR

    subgraph browser["Frontend: React SPA in the browser"]
      pages["Pages and components"]
      authCtx["AuthProvider and RequireAuth<br/>current user, page guard"]
      apiClient["API client<br/>api/client.ts"]
      stripeJs["Stripe.js<br/>Payment Element"]
      pusherJs["Pusher client<br/>live chat and notices"]
    end

    subgraph server["Backend: Express app on Vercel"]
      middleware["Middleware<br/>requireAuth, requireAdmin,<br/>parseBody, errorHandler"]
      authMod["Auth<br/>register, login, logout, session"]
      mentorsMod["Mentors<br/>onboarding, profile, services,<br/>slots, posts, public directory"]
      studentsMod["Student profile"]
      categoriesMod["Categories"]
      bookingsMod["Bookings and payments<br/>checkout, retry,<br/>Stripe reconciliation"]
      historyMod["Booking history<br/>student history, mentor sessions,<br/>joining details"]
      reviewsMod["Reviews<br/>session rating and review"]
      chatMod["Chat<br/>messages of a paid booking"]
      notifyMod["Notifications<br/>mentor notices for paid bookings<br/>(student notices planned)"]
      adminMod["Admin<br/>student and mentor lists"]

      subgraph planned["Planned modules"]
        payoutsMod["Payouts and refunds"]
      end
    end

    db[("PostgreSQL<br/>Neon")]
  end

  studentActor --> pages
  mentorActor --> pages
  adminActor --> pages
  pages --> authCtx
  authCtx --> apiClient
  pages --> apiClient
  pages --> stripeJs
  pages --> pusherJs
  stripeJs -- "confirm payment<br/>with client secret" --> stripeApi
  pusherJs -- "subscribe to private channels:<br/>booking chats, mentor notices" --> pusherApi
  apiClient -- "HTTPS JSON,<br/>HttpOnly session cookie" --> middleware
  middleware --> authMod & mentorsMod & studentsMod & categoriesMod & bookingsMod & historyMod & reviewsMod & chatMod & notifyMod & adminMod
  bookingsMod -- "create, read, cancel<br/>PaymentIntents (polling,<br/>no webhooks)" --> stripeApi
  bookingsMod -- "paid booking:<br/>save a notice" --> notifyMod
  mentorsMod & historyMod -- "rating summary,<br/>review status" --> reviewsMod
  chatMod & notifyMod -- "publish live<br/>events" --> pusherApi
  authMod & mentorsMod & studentsMod & categoriesMod & bookingsMod & historyMod & reviewsMod & chatMod & notifyMod & adminMod --> db
  bookingsMod -. "completed, paid booking<br/>is owed a payout" .-> payoutsMod
  payoutsMod -. "payout and<br/>refund outcomes" .-> notifyMod
  payoutsMod -. "refund a payment" .-> stripeApi
  payoutsMod -.-> db

  classDef plannedStyle stroke-dasharray: 5 5
  class payoutsMod plannedStyle
  style system fill:none,stroke:#d97706,stroke-width:4px
```

The source of the iteration 0 to 2 versions is on [diagrams.net](https://viewer.diagrams.net/?tags=%7B%7D&lightbox=1&highlight=0000ff&edit=_blank&layers=1&nav=1&title=Untitled%20Diagram.drawio&page-id=Pc_xOG8s3eQwtYZtFQck&dark=auto#R%3Cmxfile%20pages%3D%222%22%3E%3Cdiagram%20name%3D%22Domain%20model%20diagram%22%20id%3D%22f70IJ6838qOr__fpMa-q%22%3E7Z1dk6I4FIZ%2FjTdbNRaETy%2B77ZndrZqu6tre2Y9LlKjsAHEBu3V%2B%2FQZMFAgtSBJotzM1VSOHBCXn5fHkJTgTYx7tf0687eYR%2BTCcAM3fT4yHCQC6Y9r4nzxyOEZmrnYMrJPAJ43OgefgByRB2mwX%2BDCtNMwQCrNgWw0uURzDZVaJeUmCXqvNViisvuvWW0Mm8Lz0Qjb6Z%2BBnm2PUtbRz%2FBcYrDf0nXWN7Ik82pgE0o3no9dSyPg8MeYJQtnxVbSfwzAfPDoux35f3th7%2BmAJjLMuHX799sf8j2%2FGQ5TE%2B%2F0%2BDcCj8e8niz0KOXCaHegYpK9BFHox3rpfoTh7JnsMvO2FwTrGr5e4O0xw4AUmWYCH747syNAWR5ebIPS%2Fege0y98kzbzld7p1v0FJ8AMf1gvxLh0H8O4kI0ow7KlWafOc98U78mgCU9zqiX52vRZ69PaVhl%2B9NCOBJQpDb5sGi%2BJE8kjkJesgvkdZhiIS2mQR%2FUirIAznKERJMSDGl%2BIPjh%2BH6sULd2SovqV4FI5BPBBwXxpSkpWfIYpglhxwk01JODOiktezyE7XADmKo4Epydeh2skjIl%2Bfjn3WAX5BpHCFLGxWFpfkU9IKPuesyGGCvkM6ZDE6iqc0iiRE9RPCVfametKttwzi9deizYN9jvxGxs%2FEIYT7rsLiAtsEvg%2FjPO8o8zLvnOQtCuKsGCvrHv%2FFozfX8JBa%2BIPP8bZ%2B3sZ%2F8%2BZJNkcxPhcvKIYBYgW9wjSrioMRQexFcALsMG%2B3wHKw1%2FkrGHlB2Esblvm2NogSDFuSEhwOQOgKEIw2nneLf%2FD31F0CvV5asGeMFvSZVeGE4Va1IY0SbkdKOIoSb1KihwQM420JyMbBTOFAKA4e8fsiYRVDGwlw3SpJF7rGCuOSgBQLKjJYBGidz58ODWXDfguTAMbLfrBoqB0Gg4XeMEdRtOCgxRPC79FHBTpNRVkGrjOt4sK2q8KQiAvQERc6qxfFCzwGQRY2TDGWWMT5eDI7trtFiM86C1D84GX9SOJYlyQknSWGYonYiUi28wutyJmE6Lo9WO1hdoWJoWDSoISbm4ToPK6lYgGrgN%2BDCD6HqB8MesxDzJk0FnR1LnVlXTYpoVBxwyQk9m9v9qGsS8EVA0xegp7T0H4TEImc6Opd6sq8vGIC4sN0mQTbfJ7B7lzBm5x4KMtTLEYeYZrmN90l1RrMxEMeREBX01NXrmcjRPIxYDCR4rG861eKjlluNC3IUJzg4MQ9Qt%2BxdvuVG6AdFDO9vpzClnanlE6yW0nRIBlFCgD8wrRkXM2kbznqjgkKHidTGwAUlnNboJjMweQOT1F3EUwKizsP3N%2BzejlFaIAgBp9ftkvpXpzUxblHH%2FhYF7yxt6oUiezpao8CZY82yesJxj7%2BdE%2FeIWq8t4KPuQqSCPpNu6JtCLPGXV68xMmD%2FXyVmd3KL8uRpSflvorl10lZw5ivM0Maabqar0CZr01C8CK0ayKM3%2FeW7ajzIWW%2FisXEb3C162nDN1Gi1XyVyImu5itQ5utonBjOYQXKYRVeUORnJameYH0TeaQwujqsQDms%2F%2FuKwlAOq%2BiK4iWAr7I4wVgcEjHR1V41lL3aJITcNsuddnY9adR7ZjoqKYiTBX3m4V4WHWiXLOGFg7HfLKWhTDBffeiTdOXvR4GDU7FBaxR74edzNF9Ic5c%2FlYwbLEKUwyEPfQny8zseIqYPQesg39wH2V%2F5rqljkM2%2FaUv8%2BmFf3jicjoEH8djLopt%2Fkw9cbJy7FVu03%2FFEMdDW8NJFZDH6aVZDAkOsq5dqBppyXXTFw%2BIdSg2I9M9HfsoDZ7xYoF6GALP2AHSth6vVS9paD%2Fzi%2BCnOyjudDocYTYFibFjCOooaLSXGsrR0YLVo692o0boBNJLv2qK2ojE%2FwMVs7P%2B%2BCWK6qyTUchmm2xWpgl7gPPYSLFaHEWu6hcsA1xQ%2FYJpnLuYUL9%2B3Jvk6Jj%2BlQcqQCei8zMVgbd087V%2B9BQxpYVsqbkpaaamqFqTSZSuXnzrXJo1jSLp8auMBc%2FXalSv3E6j2R6tVCjMmISIuX2f0HCXHGu%2BKJOnTqZg8XZ2mT6Plyb0dzFJU6mVOnr7h20hZxqQ2NcWAkq4WLomoeIQt3cD0CtmIR%2BSM9%2FJzB0ckHcqPgkhSRY2Zo%2BsR%2BdH4aOq3w8eOZWjdDbxUhuod4VorQzVBdGUnTRtvVK6agPOapXpSXJV3yRqj50hxtTVJIs2mm%2BCqq%2FfhqiUDq%2Bz0HicaJrxk7WePGnV7yTSpYfqWJeVY7uUeciwp0%2BIFi6ngL5srvN4Qf44U%2FFuT5AiEv7Q7DTXXQZv0cB30iRTXgQX4AqHvo%2FBb15hfezVAG8AbOllD3FQwXV46sAv9lHMsOEe81hV%2FjhTB25JEf1ZcDMEH8o2rd4M7l%2BCOI6EGPxVm7%2B5%2BsG2109tmnkitd5LDb0vnZAPVreK3PDTwWmT8Oepx5%2B%2Bj8VvkwrOh%2BN3rvl%2B9Agdi%2BM0602mxAFFbHK7QjTiOG7OWgrpLFx04g1Dc5CUEO%2BVTFBecI16viz9HiuKtSbJFUpxdcPOOqvAqxYElhuINVTgWJkxe8sfdR0K56dQrcgcMYI1YvAu2qBiVuS3veue1r%2FhzdD2Uten0w3F5JpDLDY%2BODVBdG06%2FdXWGIDAbjI5S8uM34y3%2BsHkXbFnsREnVrWIvPZvbIeLOkapbW5MEbpCPtft%2FNugKyDMTRfrH7%2BN5IpMuYqWlqjWIg2DzLvGiClTFqryLnNfl4c%2BRegKkS55EPmg3DozdzsWqlPV0gF2OMQaL66vinNkQJOZdb2UP%2FyzehyMxr7XDnyNlG3TJk8hn8QYjcb9FFVI4PBPNYT67gHchk62ewZN9yTm8lg5%2FjhQau%2BRJ5GN4w6HRdd8LG%2BkPSo293kxzq%2Fe2XLdlrRm7QK3WRU5d6wBOMDisyBS8BeeI1wXiz5GCd5c8iXzW7zK8WRj7XropaK5XyKyVyXz5x3akgJPJzgzUOUcXcJ0OcoQ86XdNmvBmglBWbp7%2FJ%2B6PyM91%2Fvk%2F%3C%2Fdiagram%3E%3Cdiagram%20id%3D%22Pc_xOG8s3eQwtYZtFQck%22%20name%3D%22Component%20diagram%22%3E7Z1bd6M2EIB%2FjR%2B7h7vNozfJbh%2By2zTenj72yCDbagBRIcfJ%2FvrqyiUQYmwCXjt5SGCQBZ5vRpfRiEzsq%2FjpKwHp5hsOYTSxjPBpYl9PLMucGg77wyXPUuK7UylYExSqQoVggX5CJTSUdItCmFUKUowjitKqMMBJAgNakQFC8K5abIWj6l1TsIY1wSIAUV36NwrpRkpnrlHIf4dovdF3Ng11JQa6sBJkGxDiXUlk30zsK4IxlUfx0xWMuPK0XuTnvrxyNX8wAhO6zwfo2qRT%2BnP643pjfvkR%2FmPde9Fvs4ZqlCijz1oJ7NFTfriNo3lAMZnYn3cbROEiBQGX7xh7JtvQOGJnJjt8hIQipsVbsITRHc4QRThh15aYUhyXCswjtOYXKOY1RLz4ZxA8rAneJuEVjvjN2CPYK%2FHDimSU4AdYumKIH3ZlhaKo6RMrnNCm8vJrPoJoq77mgm5DrgUpZw8In0oaUVr9CnEMKXlmRTYl8J6ivCuMxFYiVYk9Mz4ZBpNOPV%2F8lleVX1gGv2q69szx%2BG9bmbAy33V%2B14IwO1CQuwC3PoDnwL8xFbBSY%2FC2rYF42x%2B8c97zMEbJO%2BE2LafVv6cD8Xa68A5wnOJEFHwLOFAcA1YakgbAMQpDXv%2BrmFrA7gtwYnkglnb03xazv%2FcQsE7fMhZ38%2FwaUdeYgFVm8ormaXoQdr%2BO3XSr3F2jFftQbu7ug134HOT1GG8DD0G2EWXNF0wTZjEH4WxuErRhRXDFzTBjD4SS9a04uxb0lOgHL37tqRss1Ncym%2ByEtzAwCZlwcmNNZsbEd7gmWCXsM5bxnQ1TP%2F2b8ctM65Zx85QSmPHzlOBAHB1gLO60bi3WtGot09ZGwvQHshbvnBuJ%2BZZu2P3ZbUWfxBoHSB4Re%2BKeGv58RK%2BZeq0tgOkOw3R6zkz1SO0olu6xLO2hBumzc2b5GeMH1hKL1ld12ez4DjzHYvI1rrvKUfsAiP1zRny1AceSPNpZnYFG3L5xziTv4SOCu7FZuu5ALDuFw341lqyJxVv6ot29h6utGCmPCtgbaJ7kdwp%2F%2FWqAv2OKVv2Me48nOtBcxt8rwMUqQmkG3%2BbYnU6NwkH6Np2avrUonzo6beMWczaMuveKL529uh3DHkbde8V1zl%2Fds4Gse6%2FAyNmr2%2FUGUvdeMYtC3Xm%2FHOFt%2BB7q77BUSBB7lCLCXItMwyc2DkhA1BCWPmRe69aJvlyAMNzWie10mDiUv1fs4hSZfsVYhoevQASTEJCJjg9%2Fg5COy9rtxNrxBhp77RXEOEXWNzFA%2FOulBD%2BikA3Yh6PbsKTkdKLr%2BcN4cp7Ksudk6TlCCVOl%2FTbYpVyHul3mgnxF%2BI8tZdXohZ1M5gOZ7jtPjHFG1wQu%2Frw9rLs1G5ganZaHHXMYjzWNs45w1HyX54q1LQyn615zAmrttGW29skDhbVMQ40jYVjLdqubAd6SALbUNmto4lm9ekEWE7rBa8wazJtC%2Brm69FyyG9bTznmeHjtdRjh4kKIvKNIFupuFWB5WLUdhJhSQNaRt38up2dM80KvBdVMgMAIUPVb1%2BQ7o7D7RWR%2FoBkTn9InOPk90eY9UYheDZAvE8ExErGWiRhGyJiJkPTJbt0%2B2zjuxxSlMKmh50Upiz3Au6tUw5%2Fm2Fbpqqd%2BeC5hrlPHhhJ6JRZivG8sOezz23gf7Tux1jL6BvcCcQUCCzQs7UOuOsTCHrDRmKxsIayl4Ar%2BYyLFxJTu6EvWJhY9MnOWfA49szgeWKEL0%2BcW9UjYBGLk9mfZoU357X6ES%2BJrNJs%2FuA4TWZO1hy7fbgOm4Op59%2BG03v60Pqyp%2Bu8T4QXoc66jzNjoASSB2AWVsACZWIhtdV%2Fn3UmYDSV%2FNP1v2Wz4JjSCF5RrHtCK%2FT09tt6LxPHU2qo51QOXDU%2Ff1VLf76Cp3sEylSgvvJRCEotvNMtazjtspmmafruaeqKv54%2Bq419DQJbja6xMZOWcBoquK871l46HtM3Skv%2FapuY9vjKvjXmM8s%2FN3H71PoZItDIOHF%2F3Uhm%2FUZtWhWIz7IkzHxdxruOcSMPs1zH8lItLIBvkyOxysZGQn1Zn%2FY%2FLtNaTjnz9fnfVe7gX15MzQM7ZiVCnndRGXjEm51yCLcQGU67H5YvdOgJMVIvHpUe4zzKM1cNaUrRrl0lYBOSlUmwRCPmobFW6f0ZdhO%2BLK8FeVELLxDeCVMVnZBHZwuRHhvhHhW72GhS5gFKaTMctgCdQTVEhlQx6hZGSuvcZ5rAvgWh9dL2QQD8rExjFh9hpQao86nAXMPFWwYUq8zcQUKQQUFKMs7cHy4pioe81Nml4m6gXFpLSCnbUtYZfCIarc%2BCvX1kcErD8jKFZDq%2FkJMkQyMuheY2AXECNpA30S62tWn1GvS4iHtBEl4k0JIwPtNcB1AaGP1g656XUJeSSEwACTkZNQrT4jXXki7knx7sZxPBJdwlIHrKB2TdJuVkZl05J8mEb9lHa06A0tTSpTN7jDSKSZ6K3FVtuWl5nTuuVFWqmqsYBSv8n0iJtIa6rdRJDPtXWEMeiNue3sKXyiVd7lNqy8pUq9GXH%2Fzck4QryJEmdGiAgU78gEgXyFGuIbtNiJSqTrvO9JR%2BHKrwbRe6E0ntZ3387sgbY92V3iSgd45bEN22l6qNe6vbQnD22%2Fybt7qDWuh15LG8ldFDJDCmESFEm0KuKzirBIkoV0B6FeWhU7Mg97R2mD79ovX%2BvT7rvusZuP2Wnx0ntJtPjXAfbN%2Fw%3D%3D%3C%2Fdiagram%3E%3C%2Fmxfile%3E).

**Iteration 2.** All backend services were grouped inside one box, to show that they run in a single Node.js / Express process.

![Component diagram, iteration 2](../diagrams/history/component-diagram-iter-2.png)

**Iterations 0 and 1.** The first version, made after the EventStorming session. Each service was drawn on its own.

![Component diagram, iterations 0 and 1](../diagrams/history/component-diagram-iter-0-1.png)

## 4. Future change scenarios: coupling, cohesion, and design decisions

A change scenario is a plausible future change to the product. Scenario 1 is the one for iteration 1 and scenario 2 the one for iteration 2. Each one states the date it was written, taken from the commit that first added it. Iteration 3 covers the existing design patterns and code smells instead ([sections 5](#5-existing-design-pattern-instances) and [6](#6-existing-code-smells-and-possible-refactorings)). Each scenario looks at the parts of the code the change would touch, rates how they are coupled, and records the design we chose for the change and the options we rejected.

We rate each coupling on three dimensions:

- **Integration strength:** how much one part has to know about the other. From strongest to weakest: _intrusive_ (it uses the other part's internals), _functional_ (both implement the same business rule), _model_ (it depends on the other part's data model) and _contract_ (it only knows an agreed interface).
- **Distance:** how far apart the two parts are in our code, from D1 to D5:
  - D1: the same function.
  - D2: the same file.
  - D3: another module of the same program, for example two folders under `backend/src/modules`.
  - D4: another top-level area of the same program, for example `backend/src/middleware` and `backend/src/modules`, or the code and its database migrations.
  - D5: another program: the frontend and the backend, which are different runtimes and only talk over HTTP.
- **Volatility:** how often the shared knowledge is expected to change, from V1 to V4:
  - V1: never, once written.
  - V2: rarely, with no change planned.
  - V3: now and then, when a new feature touches it.
  - V4: often (monthly or more), because it is a business rule that is still being decided, or part of the core subdomain.

Strong coupling is fine at a short distance, and a long distance is fine with weak coupling. The combination to watch is **strong, distant and volatile**.

| Scenario                                                                                                       | Written          | Decision                                                                           | Status                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [4.1](#41-scenario-1-a-platform-fee-written-twice-iteration-1) A platform fee written twice                    | 9 November 2026  | A backend pricing module owns the fee, and the frontend only shows what it returns | Built in [#62](https://github.com/MESW-LES-2627/les-project-group-10/issues/62)                                                                                              |
| [4.2](#42-scenario-2-mentor-search-that-runs-entirely-in-the-browser-iteration-2) Mentor search in the browser | 27 November 2026 | Search, filters and pagination move into one backend query                         | Built, see the [update](#42-scenario-2-mentor-search-that-runs-entirely-in-the-browser-iteration-2) ([#63](https://github.com/MESW-LES-2627/les-project-group-10/issues/63)) |

### 4.1. Scenario 1: A platform fee written twice (Iteration 1)

_Written on 9 November 2026 ([`6dcbc3a`](https://github.com/MESW-LES-2627/les-project-group-10/blob/6dcbc3a/docs/design.md#L27-L31)). Restructured to the course template on 17 November 2026 ([`888f7c5`](https://github.com/MESW-LES-2627/les-project-group-10/commit/888f7c5)) and analysis rewritten on 6 December 2026 ([`2411b76`](https://github.com/MESW-LES-2627/les-project-group-10/commit/2411b76)); the decision did not change._

#### Change scenario and design context

Every booking costs the student the service price plus a fixed €1.50 platform fee. The rule is written twice, with nothing connecting the two copies:

- The backend adds `PLATFORM_FEE_CENTS = 150` to the service price in `createPendingBooking` ([`bookings.queries.ts`](../backend/src/modules/bookings/bookings.queries.ts)). That total is what Stripe charges.
- The frontend has its own `PLATFORM_FEE = 1.5` in [`lib/booking.ts`](../frontend/src/lib/booking.ts). It uses it to work out the total, and the booking panel shows it in the checkout preview (`BookingPanel.tsx`).

The plausible change is issue [#62](https://github.com/MESW-LES-2627/les-project-group-10/issues/62): an Admin sets the fee as a percentage of the session price, for example 12%, on a settings screen, and can change it without a new release. The issue also says that the preview must match what Stripe charges, and that a booking paid before a change keeps showing the fee charged at the time. Two rules from [section 2.1](#business-rules) also apply: the fee is added on top of the service price, and the mentor's payout is the agreed service price without the fee (#38, #39).

The change would touch `createPendingBooking`, the booking panel and `lib/booking.ts` in the frontend, a new settings screen with somewhere to store the rate, and, later, the payout amounts of #38.

#### Coupling and cohesion analysis

| Relationship | Integration strength | Evidence for strength                                                                                                                                                       | Distance | Evidence for distance                                                                                                          | Volatility | Evidence for volatility                                                                                                                     |
| ------------ | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| A            | Functional coupling  | Both the frontend preview and the backend logic independently handle the same fee rule. Neither depends on the other's internals, but both hold the same business knowledge | D5       | The frontend and the backend are separate programs that run in different places (the browser and the server) and share no code | V4         | Under the proposed change, the fee becomes a percentage an Admin sets, expected to change about monthly                                     |
| B            | Model coupling       | The function that creates a pending booking reads and depends on the structure of the stored session price record directly                                                  | D2       | The price is read and the charge is computed within the same file and the same module                                          | V2         | The mechanism of reading the price and computing a charge is itself stable, only the externally configured rate value it references changes |
| C            | Model coupling       | A straightforward implementation would have the booking module query the settings table directly, requiring it to know that table's schema                                  | D3       | The setting would live in a new module under `backend/src/modules`, separate from the booking module                           | V4         | The entire purpose of this feature is to let administrators change the fee often, expected approximately monthly                            |

**Relationship A: Fee in the checkout preview**

Classification: Functional coupling / D5 / V4

Both the frontend and the backend need to know the fee rule. This is therefore more than simply knowing an interface or sharing a domain data structure. The shared knowledge is highly volatile, and the coupling is also very distant: the two copies are not just in different modules but in different programs.

Assessment: This is not well balanced and deserves design attention. The combination of functional knowledge, large distance, and high volatility means a frequently changing business rule can easily become inconsistent across the system. If an Admin changes the fee from 12% to 15%, one implementation could be updated while the other remains unchanged.

**Relationship B: Fee calculation**

Classification: Model coupling / D2 / V2

The checkout function depends on the structure of the stored session price, which is more than a narrow contract but less than depending on behavior or business rules spread elsewhere. The shared knowledge is close: both the read and the computation happen in the same file.

Assessment: This is an appropriately balanced coupling. The coupling is local, and the knowledge involved is stable. There is no pressing reason to redesign this relationship on its own.

**Relationship C: Fee rate configuration**

Classification: Model coupling / D3 / V4

If implemented naively, the booking module would understand the structure of the settings table directly, which is more than simply calling a function and receiving a rate. The shared knowledge sits in another module, and it is highly volatile, since frequent administrator changes are the entire point of the feature.

Assessment: This is not well balanced and needs a deliberate design before it is built. Distance and volatility are both fixed by the nature of the feature, so the only dimension left to improve is integration strength. This relationship should be designed as contract coupling from the start, not model coupling.

Cohesion here means keeping strongly coupled, volatile, shared knowledge at a short distance rather than scattered apart.

Relationship A is not cohesive: the fee rule is strongly coupled and highly volatile, yet it is split across the greatest possible distance. The same kind of knowledge sharing can be well designed when it is kept in one module at a short distance, as Relationship B shows. Here it is simply in the wrong place.

So fixing Relationship A is a cohesion fix, not only a decoupling fix. Bringing the rule into a single module moves the volatile knowledge back to one place.

At the level of the business domain, the fee rules (what the student pays, what the platform keeps, what the mentor is owed) form a small set of related use cases inside the core subdomain, booking and payment (see [Subdomains](#subdomains)). Today they have no home of their own: they are split between the booking module and the frontend. Giving them a dedicated module, with its own words such as "fee rate", "platform fee", "quote" and "payout amount", is the natural counterpart to the coupling fix above.

#### Alternatives, decision, and consequences

We considered four options.

| Option                                                                                                            | Effect on strength, distance and volatility                                                                                                                                 | Cost                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| (a) Do nothing: the frontend and the backend each read the rate from the settings and work out the fee themselves | Relationship A stays functional at D5, and the rule becomes V4. Relationship C is model coupling.                                                                           | Cheapest now. Two copies of the percentage maths can round differently, so the preview could disagree with what Stripe charges, which #62 forbids. |
| (b) Put the fee rule in a package shared by the frontend and the backend                                          | Removes the copy, but the rate is now data in the database, so the frontend still has to fetch it and compute with it. Relationship A stays functional, only better hidden. | A shared workspace package and build setup, which we do not have.                                                                                  |
| (c) The booking module reads the settings table and computes the fee itself                                       | Fixes the frontend copy only if the backend also returns the fee. Relationship C is model coupling at D3 and V4.                                                            | Small now, but every change to how the rate is stored also changes the booking module.                                                             |
| (d) A backend pricing module owns the rule, and the frontend only shows the numbers it returns (chosen)           | A goes from functional coupling to plain data crossing D5. B and C become contract coupling. Volatility stays V4 but is kept in one module.                                 | One new module, and the preview needs the quote from the backend before checkout.                                                                  |

**Decision: option (d).** A new `pricing` module in `backend/src/modules` owns everything about the fee:

- `quote(servicePriceCents)` returns `{ servicePriceCents, feeCents, totalCents }`. The rounding rule (to the nearest cent) is written once, here.
- `payoutFor(booking)` returns what the mentor is owed: the agreed service price, without the fee (#38).
- The fee rate is stored in a settings table that only `pricing` reads or writes. The Admin settings screen of #62 changes it through the pricing module's own route, never through the booking module.

`createPendingBooking` calls `quote` instead of adding `PLATFORM_FEE_CENTS` itself. This is the `chargeFor(service)` step proposed in smell [6.4](#64-long-method-creatependingbooking). The payment stores the `feeCents` it actually charged, so a booking paid before a change keeps showing its old fee. The frontend drops `PLATFORM_FEE`. The booking panel shows the breakdown that the backend returns with each service, and the checkout page shows the one returned by the checkout response.

**Why this is better balanced, not only more decoupled.** The distance in Relationship A cannot be reduced: the frontend and the backend will always be separate programs. So the design does not try to fight distance. It moves the volatile, strongly shared knowledge into one place, which restores cohesion. For Relationship C, whose distance and volatility are both fixed, it chooses the weakest integration strength available. When distance and volatility cannot change, integration strength is the only thing left worth spending design effort on.

**Costs and risks.**

- One more module, and one more call during checkout.
- The services in the mentor profile response need a quote each, so the API response changes and the frontend tests that check the fee must change with it.
- The payment needs a new column for the fee it charged, so this comes with a migration. Existing payments get `150` (€1.50), the fee they were actually charged.
- Changing the rate while a student is already in checkout: the pending payment keeps the quote it was created with, so the student pays what they were shown.

**When to revisit.**

- The fee starts to depend on more than the price, for example a lower fee for FEUP students or a promotion. `quote` would then take more input, and the different fee rules could become strategies inside the pricing module.
- The payout rule changes so that the platform takes its share from the mentor instead of on top, like the 70/30 split on the first EventStorming board. Only `payoutFor` and `quote` would change. The booking module and the frontend would not.

**Status (9 December 2026).** Built in [#62](https://github.com/MESW-LES-2627/les-project-group-10/issues/62), as decided above. The guide is [platform-fee.md](pricing/platform-fee.md). Details that were settled while building it:

- The rate is stored in basis points (1 basis point is 0.01 %), so the fee is worked out with whole numbers, and a half cent rounds up. A new database starts at 5 %.
- `quote(servicePriceCents)` reads the rate itself. The calculation is a separate function without database access, `calculateQuote(servicePriceCents, feeBasisPoints)`, so the rule can be tested alone.
- The `quote` of each service is part of the mentor profile response. The checkout response returns `fee_cents` with the booking.
- A retry of a failed payment copies the amount and fee of the failed attempt, so it never charges a different total than the one the student was shown.
- Smell [6.4](#64-long-method-creatependingbooking) was done in the same pull request, as suggested.

### 4.2. Scenario 2: Mentor search that runs entirely in the browser (Iteration 2)

_Written on 27 November 2026 ([`813f712`](https://github.com/MESW-LES-2627/les-project-group-10/blob/813f712/docs/design.md#L95)). It replaced a first scenario 2 about the hard-coded Europe/Lisbon timezone, written on 22 November 2026 ([`5c20cb1`](https://github.com/MESW-LES-2627/les-project-group-10/blob/5c20cb1/docs/design.md#L95)). Analysis rewritten on 6 December 2026 ([`2411b76`](https://github.com/MESW-LES-2627/les-project-group-10/commit/2411b76)); the decision did not change._

#### Change scenario and design context

Right now, the backend does no searching. `GET /api/mentors` (`findPublicMentors`) returns every completed, non banned mentor with their full public profile: bio, skills, subjects, every service and every future availability slot. To build that list, it loads each mentor separately (one query for the list, then three queries per mentor for the profile, services and availability). The frontend then does all of the search work on that full list:

- `matchesMentorSearch` (`frontend/src/lib/mentorSearch.ts`) decides which fields are searchable (name, skills, subjects, service titles and descriptions) and how text matches: accent-insensitive, every word must appear somewhere.
- `MentorDirectory` (`frontend/src/components/mentors/MentorDirectory.tsx`) applies the filters: subject, minimum rating, language, and a price range checked against the mentor's cheapest service.
- The filter options and limits are hardcoded in the frontend: the three languages in `LANGUAGE_CODES` and the default price range of €10–€50.

The plausible future change is that search has to work on the server. FEUP Connect's purpose is helping a student find the right person. As more students, teaching assistants, graduates and outside tutors join, the product will need paginated results, ranking (by relevance, rating, price or the soonest available slot) and new filters such as "available this week". None of this can work while the browser has to download every mentor, including every future slot, before it can show a single result. Once results come back one page at a time, a filter running in the browser can only see the current page, so the search rules cannot stay where they are.

The current placement is already causing errors:

- The language filter never matches. Mentors store language names (`'Portuguese'`, `'English'`), and the frontend joins them into one string, `"Portuguese, English"`. The filter then looks for codes such as `'PT'` in that string, so choosing any language returns no mentors.
- The default price range is €10–€50, but the backend accepts service prices from €0.50 to €1000. A mentor whose cheapest service costs €5 or €60 is hidden from the directory until the student moves the price slider.
- `rating` is always `0` (it is set in `toMentor`, because there are no reviews yet), so the rating filter has no data to work with.

#### Coupling and cohesion analysis

| Relationship | Integration strength | Evidence for strength                                                                                                                                                                                                                               | Distance | Evidence for distance                                                                                                              | Volatility | Evidence for volatility                                                                                                                                                                   |
| ------------ | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A            | Model coupling       | To search, the mentor directory depends on the backend's full public profile model: services with prices, subjects, skills and bio. It derives search facts from that model itself, for example "the lowest price" as the minimum over all services | D5       | The directory runs in the browser and the profile model is built by SQL in the backend: different runtimes and different languages | V4         | Searching and ranking are how the product delivers its core value. New filters, ranking rules and pagination are among the first things expected to change as the number of mentors grows |
| B            | Functional coupling  | The frontend holds its own copy of rules the backend owns: which languages exist and how they are written, and what price range is allowed. These copies have already drifted, which caused the broken language filter and the hidden mentors       | D5       | The rules are enforced in backend validation and stored data, and copied into constants in a React component                       | V3         | Mentors choose languages from an external list (LibreTranslate), and each new mentor or price change can fall outside the hardcoded options                                               |
| C            | Contract coupling    | `findPublicMentors` builds the list by calling `findPublicMentor` once for each mentor, reusing its public interface without knowing how it works inside                                                                                            | D2       | Both functions are in the same file, `mentors.queries.ts`                                                                          | V2         | The public profile page needs a single profile, and how it is loaded rarely changes                                                                                                       |

**Relationship A: The directory searches the backend's profile model**

Classification: Model coupling / D5 / V4

The frontend does not ask the backend a question such as "which mentors teach databases for under €20?". Instead, it downloads the backend's profile model and works out the answer itself. That gives the browser two responsibilities: knowing the structure of a mentor's profile, and owning the search rules applied to it. The model is shared across the largest possible distance, and the rules on top of it are the most likely part of the product to change.

Assessment: This is not well balanced and needs design attention. As long as the list is small and the rules are simple, the cost is hidden. However, every planned change (pagination, ranking, an availability filter) needs the search rule to see all mentors, which only the database can do. The payload also grows with every mentor and every slot, even though the result card shows only a small part of it.

**Relationship B: Filter options copied into the frontend**

Classification: Functional coupling / D5 / V3

The filter panel only works if its options match the values the backend actually stores. That knowledge is written twice: once by the backend (stored language names, price validation from €0.50 to €1000) and again in frontend constants (`LANGUAGE_CODES`, the €10–€50 default range). Nothing connects the two copies.

Assessment: This is not well balanced, and the current bugs show the cost: duplicated knowledge at a large distance that has already drifted apart, with no error raised. Students simply see fewer mentors, or none at all.

**Relationship C: Building the list from the single-profile query**

Classification: Contract coupling / D2 / V2

Reusing `findPublicMentor` is good design from a coupling point of view: it is weak integration, close by, and stable.

Assessment: In terms of coupling, this is well balanced and should not be redesigned for its own sake. The problem is cost, not coupling: about three queries per mentor on every directory visit. Search should not be built on top of it. A search query should be a separate read path that fetches only what a result card needs, while `findPublicMentor` stays as it is for the profile page.

Cohesion here means that the rules for finding a mentor should live together, next to the data they search.

Today, search knowledge is split across three places: the matching rule lives in `mentorSearch.ts`, the filters and their limits in `MentorDirectory.tsx`, and the data they depend on in the database. Even the frontend part is not cohesive, because the filter constants copy rules from backend validation. Moving the search rules to the backend brings this volatile knowledge together in one place, next to the data, where a single SQL query can filter, rank and paginate all mentors at once.

At the level of business domain analysis, matching a student with the right mentor is FEUP Connect's core subdomain. The vision describes the product as "how the student finds that person". Core subdomains change the most and deserve the most care, so the search rules should not live inside a UI component. They belong in a dedicated discovery area in the backend, with its own language: "search criteria", "search result", "relevance" and "starting price". That area should have a read model built for discovery, separate from the profile model used for editing and display.

#### Alternatives, decision, and consequences

We considered three options.

1. **Keep search in the browser, but fix it.** Make the language filter compare names, remove the hardcoded price defaults, hide the rating filter until reviews exist, and return a smaller list. This is the cheapest option and fixes today's bugs. However, it does not support pagination or ranking, and Relationships A and B stay as they are.
2. **Use a dedicated search engine (Meilisearch, Elasticsearch or Algolia).** This would give typo tolerance and better ranking. We rejected it for now: it adds another service to run, and the index has to be kept in sync with PostgreSQL. That sync would create a new distant, volatile coupling, which is too much for FEUP's scale. It could be reconsidered if relevance ranking becomes a real differentiator.
3. **Move search into a backend query (chosen).** The backend owns the search criteria, filtering, ranking and pagination, and the frontend only sends the criteria and shows the results.

Under the chosen design, `GET /api/mentors` would accept the search criteria as validated query parameters (`q`, `subjects`, `languages`, `priceMin`, `priceMax`, `sort`, `page`, `pageSize`) and run a single SQL query.

- **Matching:** the query would match text against the same fields as today, keeping matching accent-insensitive with PostgreSQL's `unaccent` extension (added in a migration).
- **Price:** it would compute each mentor's starting price in SQL.
- **Response:** it would return one page of result cards plus the total count: `{ results: [{ id, name, headline, subjects, skills, languages, startingPriceCents }], total, page }`.
- **Filter options:** subjects and languages, with their counts and the actual price range, would come from the backend rather than frontend constants, for example from a `GET /api/mentors/search/options` endpoint. Subjects can reuse the existing categories endpoint.

This changes Relationship A from model coupling to contract coupling: the frontend sends criteria and receives a read model designed for search, and it no longer knows how profiles, services or slots are structured. Relationship B is removed, because the filter options are read from the data instead of copied. Relationship C stays as it is and is used only by the profile page.

The consequences are not all positive:

- Every search or filter change becomes a request. The directory needs debounced input, loading and error states, and the search state should be kept in the URL so results can be shared and the back button works.
- The search tests move. The unit tests for `matchesMentorSearch` become backend integration tests against PostgreSQL, and they must cover accents, multi-word queries and every filter.
- The API changes shape. `MentorDirectory` is used by both the public mentors page and the signed-in dashboard, so both must move to the new API at the same time.
- Ranking by soonest available slot and filtering by rating stay out of scope until those concepts exist in the data: there is no reviews table yet. The rating filter should be hidden until there is data behind it rather than shown with no effect.

This is better balanced, not just more decoupled. The frontend and backend distance does not change, but what crosses it changes from a whole domain model plus the rules applied to it, to a small set of criteria going out and a small read model coming back. The search rules, the most likely part of the product to change, now live in one place next to the data they search. The reuse in Relationship C, which was already balanced, is left alone.

**Status (6 December 2026).** Not built. It is planned in [#63](https://github.com/MESW-LES-2627/les-project-group-10/issues/63), which follows this decision. Since this scenario was written, iteration 3 fixed the three problems listed above, all of them in the frontend:

- the price filter now runs from €0 to €50 or more ([#69](https://github.com/MESW-LES-2627/les-project-group-10/pull/69))
- the language filter compares language names
- the rating filter uses real ratings, now that reviews exist ([#65](https://github.com/MESW-LES-2627/les-project-group-10/pull/65), [#66](https://github.com/MESW-LES-2627/les-project-group-10/pull/66))

Each fix added another frontend copy of knowledge the backend owns: a starting list of languages (`BASE_LANGUAGES`) and a fixed price range. So Relationship B is unchanged. The directory has also become more expensive: `findPublicMentor` now runs five queries per mentor instead of three, because profiles gained posts and reviews. The decision still stands. Only the step in #63 that hides the rating filter is no longer needed.

**Update (11 December 2026).** Built in [PR #87](https://github.com/MESW-LES-2627/les-project-group-10/pull/87), which closed [#63](https://github.com/MESW-LES-2627/les-project-group-10/issues/63) (merged on 17 December 2026). `GET /api/mentors` now takes the search criteria, runs one SQL query and returns one page of result cards with the total. `GET /api/mentors/search/options` returns the subjects, languages and price range from the stored data. The frontend no longer holds the search rules, `BASE_LANGUAGES` or a price range, so Relationship B is gone and Relationship A is now contract coupling. See [Mentor search](mentors/mentor-search.md). Two points differ from the decision above:

- The filter options come from their own endpoint, not from the categories endpoint. A subject nobody teaches would be a filter that returns nothing, so only subjects that a listed mentor has are offered.
- The rating filter is hidden after all. A filter running in the browser would only see one page of results, and the result card does not carry a rating. It returns when ratings can be filtered by the backend ([#31](https://github.com/MESW-LES-2627/les-project-group-10/issues/31)).

## 5. Existing design pattern instances

We found seven design patterns in the code: Strategy, Adapter, Chain of Responsibility, Observer, Singleton, Facade and Proxy. Sections 5.1 to 5.3 were written in iteration 3. Sections 5.4 to 5.7 are new in iteration 4. Each pattern was introduced to solve a problem we hit while building a user story, and each section starts from that problem.

Code links in sections 5.1 to 5.3 point to commit [`b3fdc7c`](https://github.com/MESW-LES-2627/les-project-group-10/tree/b3fdc7c1e77f94215255cc3888de906f1f427c0e) on `develop`, and links in sections 5.4 to 5.7 point to the [`iter-4`](https://github.com/MESW-LES-2627/les-project-group-10/tree/iter-4) release, so the line numbers stay valid. Links marked "before" point to the code as it was just before the pattern was introduced.

**Changes in iteration 3** (the [`iter-3`](https://github.com/MESW-LES-2627/les-project-group-10/tree/iter-3) release). All three patterns are still in place. Some numbers grew:

- The adapter (5.2) now serves 14 resource modules instead of 10. Pusher's own traffic does not go through it, because `pusher-js` manages its own connection ([`lib/pusher.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-3/frontend/src/lib/pusher.ts#L20-L27)).
- `requireAuth` now appears 41 times in the route files instead of 26 (5.3).

One new route breaks the single error format of 5.3. The chat router answers its `400`, `403` and `409` errors with `{ error: '...' }` instead of throwing an `HttpError` ([`chat/routes.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-3/backend/src/modules/chat/routes.ts#L43-L87)), so the frontend adapter cannot read a code or field messages from them. Both were added in the chat story (#71): the chat error answers in [`7bd202d`](https://github.com/MESW-LES-2627/les-project-group-10/blob/7bd202d/backend/src/modules/chat/routes.ts#L22-L56) and the Pusher client in [`7bd202d`](https://github.com/MESW-LES-2627/les-project-group-10/blob/7bd202d/frontend/src/lib/pusher.ts#L20-L27).

**Changes in iteration 4** (the [`iter-4`](https://github.com/MESW-LES-2627/les-project-group-10/tree/iter-4) release). The first three patterns are still in place:

- Strategy (5.1) is unchanged.
- The adapter (5.2) now serves 15 resource modules instead of 14. It also has a new job: when an error says the account is banned or the session expired, it reports this to the session events of 5.4 before it rejects ([`client.ts` lines 54 to 57](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/api/client.ts#L54-L57)).
- The chain of 5.3 has one role handler instead of several. `requireAdmin` is now [`requireRole('admin')`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/middleware/requireAdmin.ts#L5), and the same [`requireRole(role)`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/middleware/requireRole.ts#L28-L39) is the student and mentor link in the booking history, notifications and mentor payout routers (smell 6.1). `requireAuth` appears 59 times in the route files.
- The chat router still answers its own errors with `{ error: '...' }` ([`chat/routes.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/chat/routes.ts#L43)), so the gap noted for iteration 3 is still open.

Our code is TypeScript written mostly with functions and React components, not class hierarchies. The figures use one convention for this: a function type is drawn as an interface, and a function or component that plays a role is drawn as a class with that role as its stereotype.

### 5.1. One registration flow for two kinds of account: Strategy

#### Problem in context

The first version of the authentication system had one route, `POST /api/auth/register`, which did everything inline: validate the input, hash the password, insert the user, turn a duplicate email into a `409`, and set the session cookie ([before, `auth.routes.ts` lines 20 to 39](https://github.com/MESW-LES-2627/les-project-group-10/blob/a1c8b7e6788b449b9eda5ebee858896195c54b65/backend/src/modules/auth/auth.routes.ts#L20-L39)). It created a `user` row and nothing else.

Then the authentication story ([#2](https://github.com/MESW-LES-2627/les-project-group-10/issues/2)) needed two kinds of account. A student needs a `student` row and a mentor needs a `mentor` row, and in both cases the role row must be created in the same transaction as the user. Otherwise a failure halfway leaves a user with no role, who can log in but cannot use anything.

So the design question was how to support two registrations that are identical except for one step, without copying the duplicate email handling, the transaction and the login step into a second route.

#### The pattern: selection and implementation

**Pattern and rationale.** Strategy fits because what varies is one well defined step, "create the role row for this new user", and the steps around it never change. The shared flow becomes the context. The step that varies becomes a strategy that each route passes in, so the context never checks which kind of account it is creating.

**Source code.** Introduced in commit [`cd245db`](https://github.com/MESW-LES-2627/les-project-group-10/blob/cd245db/backend/src/modules/auth/auth.routes.ts#L31-L57), together with mentor registration.

**Mapping to the implementation.**

| Pattern role      | Concrete implementation                                                                                                                                                                                                                        | Explanation                                                                                                                                   |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Context           | [`registerWithRole(res, input, createRole)`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/auth/auth.routes.ts#L30-L57)                                              | Hashes the password, opens a transaction, inserts the user, calls the strategy, maps a duplicate email to `409`, and sets the session cookie. |
| Strategy          | The `createRole: (client: PoolClient, userId: string) => Promise<void>` parameter ([line 34](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/auth/auth.routes.ts#L34)) | The contract every strategy must meet. It receives the open transaction, so the role row is committed or rolled back together with the user.  |
| Concrete strategy | [`insertStudent`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/auth/auth.queries.ts#L28-L30)                                                                        | Inserts a `student` row.                                                                                                                      |
| Concrete strategy | [`insertMentor`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/auth/auth.queries.ts#L32-L35)                                                                         | Inserts a `mentor` row with an empty bio. The profile is filled in later, during mentor onboarding.                                           |
| Client            | [The two registration routes](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/auth/auth.routes.ts#L59-L67)                                                             | Each route validates its input and passes its strategy to the context.                                                                        |

**Illustration:**

```mermaid
classDiagram
  direction LR
  class authRouter {
    <<Client>>
    +post register(req, res)
    +post registerMentor(req, res)
  }
  class registerWithRole {
    <<Context>>
    +registerWithRole(res, input, createRole) Promise~void~
  }
  class CreateRole {
    <<interface>>
    +call(client: PoolClient, userId: string) Promise~void~
  }
  class insertStudent {
    <<Concrete strategy>>
    +insertStudent(client, userId) Promise~void~
  }
  class insertMentor {
    <<Concrete strategy>>
    +insertMentor(client, userId) Promise~void~
  }
  authRouter ..> registerWithRole : calls
  authRouter ..> insertStudent : passes for /register
  authRouter ..> insertMentor : passes for /register-mentor
  registerWithRole --> CreateRole : calls inside the transaction
  CreateRole <|.. insertStudent
  CreateRole <|.. insertMentor
```

_Figure 5.1. Strategy in registration. The routes choose the strategy; `registerWithRole` only knows the `CreateRole` contract._

In a class based language, `CreateRole` would be an interface with one method and each strategy a class implementing it. Here each strategy has one operation and no state, so a function is enough, and TypeScript checks that both functions match the `CreateRole` type.

#### Consequences and alternatives

**What it gave us.**

- _The registration rules are written once._ Duplicate email handling, the transaction and the automatic login are in one function. When mentor registration was added, the existing student route shrank to one line ([`registerWithRole(res, input, insertStudent)`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/auth/auth.routes.ts#L61)).
- _No half created accounts._ The strategy runs inside the same transaction as the user insert, so a failed role insert rolls back the user too. Both kinds of account get this guarantee without either strategy having to handle it.

**What it cost.**

- _A small amount of indirection._ To see what `/register-mentor` does, a reader has to follow `insertMentor` into `auth.queries.ts`.
- _It is marginal with two roles._ Admins are not created through registration (they are added directly in the database), so the number of strategies has stayed at two. The pattern pays off mainly by keeping the shared flow in one place, not by the number of variants.

**Alternatives we considered.**

|                                                    | Strategy (chosen)                            | One route per role, each with the full flow | One route with a `role` field and an `if` |
| -------------------------------------------------- | -------------------------------------------- | ------------------------------------------- | ----------------------------------------- |
| Changing the shared flow (e.g. email verification) | One place                                    | Two routes, easy to update only one         | One place                                 |
| Adding a kind of account                           | New function and route; flow unchanged       | Third copy of the flow                      | New branch inside the shared flow         |
| Where the role specific SQL lives                  | `auth.queries.ts`, next to the other queries | Inside each route                           | Inside the shared flow, behind the `if`   |
| Reading the code                                   | Two files                                    | One file per route                          | One function                              |

The `if` version is the credible competitor, and today it would work almost as well: both roles now use the same input schema ([`registerMentorSchema = registerSchema`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/auth/auth.schemas.ts#L14)). When the pattern was introduced, mentor sign up still took a different input, so the step that varied was passed in as [a small function](https://github.com/MESW-LES-2627/les-project-group-10/blob/cd245db9b96126dd7f65db8398b71e43b8891251/backend/src/modules/auth/auth.routes.ts#L66). We kept Strategy because it keeps the role specific SQL in `auth.queries.ts` and keeps the routes as one line each, and because the role step must run inside the transaction, which the `createRole` contract makes explicit. The difference is small, and we would not add this pattern today for two roles if it were not already there.

### 5.2. Talking to the backend from the frontend: Adapter

#### Problem in context

Before the authentication story, the frontend had one helper, `apiGet`, and an `ApiError` that carried only the HTTP status ([before, `client.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/a1c8b7e6788b449b9eda5ebee858896195c54b65/frontend/src/api/client.ts#L1-L28)). That was enough for reading data, but not for forms.

The sign up form needed to send `POST` requests and show the backend's errors next to the right input. The backend returns every error as `{ error: { code, message, fields } }`, produced by its `HttpError` class, and a duplicate email comes back as `409` with `fields.email` set. The browser's `fetch` does not fit this: it only rejects on network failures, so a `400` or `409` arrives as a normal response, and the error body has to be read and parsed by hand.

Every page that submits a form would have needed the same checks of `response.ok`, the same parsing of the error body and the same handling of `204 No Content`. Each copy could handle errors slightly differently.

#### The pattern: selection and implementation

**Pattern and rationale.** Adapter fits because we have an interface that works but does not match what callers need. `fetch` plus the backend's JSON error body is the adaptee. The pages want a function that resolves with typed data or rejects with a typed error that already holds the field messages. One adapter does the conversion, and nothing else in the frontend calls `fetch`.

**Source code.** Introduced in commit [`cd245db`](https://github.com/MESW-LES-2627/les-project-group-10/blob/cd245db/frontend/src/api/client.ts#L37-L56), the same authentication commit, when sign up and log in needed `POST` and field errors.

**Mapping to the implementation.**

| Pattern role | Concrete implementation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Explanation                                                                                                                                             |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Target       | [`apiGet`, `apiPost`, `apiPut`, `apiPatch`, `apiDelete`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/frontend/src/api/client.ts#L58-L76)                                                                                                                                                                                                                                                                                                                                                                                               | What callers use: each returns `Promise<T>` with the parsed body, or rejects with `ApiError`.                                                           |
| Adapter      | [`request<T>(method, url, body)`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/frontend/src/api/client.ts#L37-L56) and [`ApiError`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/frontend/src/api/client.ts#L7-L24)                                                                                                                                                                                                                                                              | Sets the JSON headers, calls `fetch`, turns a failed response into an `ApiError` with `status`, `code` and `fields`, and returns `undefined` for `204`. |
| Adaptee      | The browser's `fetch` / `Response`, and the backend's error body ([`ErrorBody`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/frontend/src/api/client.ts#L26-L28))                                                                                                                                                                                                                                                                                                                                                                       | The interface we actually have.                                                                                                                         |
| Client       | The 10 resource modules in `frontend/src/api`, e.g. [`getMentorById`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/frontend/src/api/mentors.ts#L140-L152); pages such as [`MentorSlotsPage`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/frontend/src/pages/dashboard/MentorSlotsPage.tsx#L151) and [`CheckoutPage`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/frontend/src/pages/mentors/CheckoutPage.tsx#L262-L263) | Call the target functions and read `error.status`, `error.code` or `error.fields`.                                                                      |

**Illustration:**

```mermaid
classDiagram
  direction LR
  class ApiClient {
    <<interface>>
    +apiGet~T~(url) Promise~T~
    +apiPost~T~(url, body) Promise~T~
    +apiPut~T~(url, body) Promise~T~
    +apiPatch~T~(url, body) Promise~T~
    +apiDelete~T~(url) Promise~T~
  }
  class client_ts {
    <<Adapter>>
    -request~T~(method, url, body) Promise~T~
  }
  class fetch {
    <<Adaptee>>
    +fetch(url, init) Promise~Response~
  }
  class ErrorBody {
    <<Adaptee>>
    +error.code
    +error.message
    +error.fields
  }
  class ApiError {
    +status: number
    +code: string
    +fields: Record~string, string~
  }
  class mentors_ts {
    <<Client>>
    +getMentorById(id) Promise~Mentor~
  }
  class MentorSlotsPage {
    <<Client>>
  }
  ApiClient <|.. client_ts
  client_ts --> fetch : calls
  client_ts ..> ErrorBody : parses
  client_ts ..> ApiError : throws
  mentors_ts --> ApiClient : uses
  MentorSlotsPage --> mentors_ts : uses
  MentorSlotsPage ..> ApiError : shows fields
```

_Figure 5.2. Adapter between the frontend and `fetch`. `client_ts` stands for the module `frontend/src/api/client.ts`._

This is the object form of Adapter: the adapter uses `fetch` instead of inheriting from it. The exported `api*` functions are the target interface, and the private `request` function holds the adaptation.

#### Consequences and alternatives

**What it gave us.**

- _One place talks to the network._ All 10 resource modules go through the adapter, and there is no other `fetch` call in the frontend.
- _Forms show errors the same way._ Eight pages and components read `error.fields` to show a message under the input that failed, and the checkout page uses `error.code` to tell "slot taken" apart from "service removed". None of them parse a response body.
- _Pages can be tested without the network._ Eight frontend test files mock a resource function and make it reject with `new ApiError(...)`, for example [`CheckoutPage.test.tsx`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/frontend/tests/booking/CheckoutPage.test.tsx#L142).

**What it cost.**

- _The error shape is known on both sides._ `ApiError` mirrors the backend's `HttpError`. If the backend changed its error format, the adapter would have to change in step. In the terms of section 4, this is functional coupling at distance D5, acceptable only because the format has not changed since it was introduced.
- _It only handles JSON._ There is no timeout, cancellation or retry, and a file upload would need a different path through the adapter.
- _URLs are not hidden._ Each resource module still builds its own paths.

**Alternatives we considered.**

|                                     | Adapter (chosen)         | `fetch` in each page              | A library such as axios                         |
| ----------------------------------- | ------------------------ | --------------------------------- | ----------------------------------------------- |
| Reading the backend error body      | Once, in `request`       | In every page that submits a form | Still needs our own code to read `error.fields` |
| A change that affects every request | One file                 | Every page                        | An interceptor, in one place                    |
| New dependency                      | None                     | None                              | Yes                                             |
| Testing pages                       | Mock a resource function | Mock `fetch` in every test        | Mock the library                                |

Axios is the credible competitor: it rejects on error status codes by itself. We did not use it because it would still need an adapter to turn our error body into `fields` for the forms, so it would add a dependency without removing the code we wrote.

### 5.3. Checking every API request before it reaches the route: Chain of Responsibility

#### Problem in context

Most API endpoints may only run for certain people. Before a request reaches the code that does the work, the backend has to answer several questions, in order: is there a valid session cookie, does the account still exist and is it not banned, and does the user have the right role. Any of these can end the request with an error. Even when they all pass, the route itself may still fail with a validation or business error.

This came up in the first version of the authentication system ([`a1c8b7e`](https://github.com/MESW-LES-2627/les-project-group-10/blob/a1c8b7e/backend/src/middleware/requireAuth.ts#L6-L17)), and it grew with each story: mentor profile, services and slots, checkout, booking history and, later, the admin user list ([#36](https://github.com/MESW-LES-2627/les-project-group-10/issues/36)).

The design problem had three parts:

- The same checks were needed by many routes (today `requireAuth` appears 26 times across the route files), and a route that forgot one would be an open endpoint.
- Some routes need more checks than others: the admin routes need a session and the admin role, while the public mentor directory needs none.
- Whatever check fails, the client must receive the same JSON error shape, because the frontend adapter (5.2) reads `code` and `fields` from it.

#### The pattern: selection and implementation

**Pattern and rationale.** Chain of Responsibility fits because a request passes through a sequence of independent handlers, and each one decides on its own whether to stop the request or pass it on. No handler knows which handlers come before or after it, and the route at the end does not know how many checks ran. Each router builds the chain it needs by listing its handlers, so adding a check means adding one handler to a list, without changing the others.

Express provides the mechanism (`next()` and the order of `use`), and we used it to design our own handlers and chains. We rely on one Express 5 feature: when an `async` handler throws, Express passes the error down the chain to the error handler. That lets each check simply `throw new HttpError(...)`.

**Source code.** `requireAuth` and the error handler were introduced in commit [`a1c8b7e`](https://github.com/MESW-LES-2627/les-project-group-10/blob/a1c8b7e/backend/src/middleware/requireAuth.ts#L6-L17). `requireAdmin` was added later, in commit [`4482f0c`](https://github.com/MESW-LES-2627/les-project-group-10/blob/4482f0c/backend/src/middleware/requireAdmin.ts#L7-L12), as a new link in the existing chain.

**Mapping to the implementation.**

| Pattern role                 | Concrete implementation                                                                                                                                                                                                                                                                                                                          | Explanation                                                                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Handler                      | Express's `RequestHandler`, the signature `(req, res, next)`                                                                                                                                                                                                                                                                                     | The interface every link implements. Calling `next()` passes the request to the successor.                                                      |
| Concrete handler             | [`requireAuth`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/middleware/requireAuth.ts#L6-L17)                                                                                                                                                                                | Reads the session cookie and loads the user. Throws `401` or `403` (banned), or stores the user in `res.locals.user` and calls `next()`.        |
| Concrete handler             | [`requireAdmin`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/middleware/requireAdmin.ts#L7-L12)                                                                                                                                                                              | Throws `403` if the user in `res.locals.user` is not an admin; otherwise calls `next()`.                                                        |
| Concrete handler             | The role checks in [`bookingHistory.routes.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/bookings/bookingHistory.routes.ts#L16-L41)                                                                                                                               | One for students and one for mentors. They also set `Cache-Control` before passing the request on.                                              |
| Final handler                | The route, e.g. [`GET /api/admin/students`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/admin/admin.routes.ts#L15-L19)                                                                                                                                               | Handles the request and sends the response. It can still throw, for example a validation error from `parseBody`.                                |
| Error handler                | [`errorHandler`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/middleware/errorHandler.ts#L18-L28) and [`HttpError`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/middleware/errorHandler.ts#L6-L15)        | The last link, registered after every router. Turns any `HttpError` into `{ error: { code, message, fields } }` and anything else into a `500`. |
| Client that builds the chain | [`adminRouter.use(requireAuth, requireAdmin)`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/admin/admin.routes.ts#L12) and [`app.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/app.ts#L41-L55) | The order of `use(...)` calls sets each handler's successor.                                                                                    |

**Illustration:**

```mermaid
classDiagram
  direction LR
  class RequestHandler {
    <<interface>>
    +handle(req, res, next) Promise~void~
  }
  class requireAuth {
    <<Concrete handler>>
    +handle(req, res, next)
  }
  class requireAdmin {
    <<Concrete handler>>
    +handle(req, res, next)
  }
  class listStudentsRoute {
    <<Final handler>>
    +handle(req, res)
  }
  class errorHandler {
    <<Error handler>>
    +handle(err, req, res, next)
  }
  class HttpError {
    +status: number
    +code: string
    +fields: Record~string, string~
  }
  class adminRouter {
    <<Client>>
    +use(requireAuth, requireAdmin)
    +get(path, handler)
  }
  RequestHandler <|.. requireAuth
  RequestHandler <|.. requireAdmin
  RequestHandler <|.. listStudentsRoute
  RequestHandler --> RequestHandler : next() calls the successor
  adminRouter ..> RequestHandler : orders the chain
  requireAuth ..> HttpError : throws 401 or 403
  requireAdmin ..> HttpError : throws 403
  errorHandler ..> HttpError : formats as JSON
```

_Figure 5.3a. The handlers in the admin chain. Each one only knows the `RequestHandler` interface of its successor._

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as requireAuth
  participant R as requireAdmin
  participant S as GET /students
  participant E as errorHandler
  B->>A: GET /api/admin/students
  A->>R: next() with res.locals.user set
  alt user is an admin
    R->>S: next()
    S-->>B: 200 { users, page, pageSize, total }
  else user is not an admin
    R-->>E: throw HttpError(403, not_an_admin)
    E-->>B: 403 { error: { code, message } }
  end
```

_Figure 5.3b. One request through the admin chain, in the case that passes and in the case that is rejected at the second link._

#### Consequences and alternatives

**What it gave us.**

- _New checks were added without touching old ones._ When the admin story added `requireAdmin` ([`4482f0c`](https://github.com/MESW-LES-2627/les-project-group-10/blob/4482f0c/backend/src/middleware/requireAdmin.ts#L7-L12)), `requireAuth`, the error handler and every existing route stayed unchanged. The new chain is one line: `adminRouter.use(requireAuth, requireAdmin)`.
- _Whole routers are protected by default._ Because the admin chain is set on the router, a route added to it later is protected without anyone remembering to do it. The comment in [`admin.routes.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/admin/admin.routes.ts#L10-L12) says this was the reason.
- _One error format for every failure._ A missing session, a ban, a wrong role and a validation error all leave through the same error handler, which is what lets the frontend adapter (5.2) show any of them the same way. [`errorHandler.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/tests/middleware/errorHandler.test.ts) checks this format.

**What it cost.**

- _The order is a hidden contract._ `requireAdmin` reads `res.locals.user`, which only exists if `requireAuth` ran first. Nothing checks this: `res.locals` is untyped, so putting the two in the wrong order would fail only at runtime.
- _Several database queries per request._ On an admin route, `requireAuth` loads the user and `requireAdmin` runs a second query for the role, before the route runs its own queries.
- _Not every check is in the chain._ Some role checks live inside query functions instead of handlers. That is smell 6.1, and it means those routes do not get the "protected by default" benefit.
- _Most routes still list `requireAuth` themselves._ Outside the admin and booking history routers, each route adds `requireAuth` to its own handler list, so protection is opt in per route there.

**Alternatives we considered.**

|                                    | Chain of handlers (chosen)           | Checks called at the top of each route    | One middleware with options, e.g. `auth({ role: 'admin' })` |
| ---------------------------------- | ------------------------------------ | ----------------------------------------- | ----------------------------------------------------------- |
| Adding a new kind of check         | New handler; existing ones unchanged | Edit every route that needs it            | Add an option and a branch inside the one middleware        |
| Protecting a whole group of routes | One `router.use(...)`                | Not possible; each route calls the checks | One `router.use(...)`                                       |
| Order of the checks                | Implicit, from the `use` order       | Explicit, visible in each route           | Fixed inside the middleware                                 |
| Seeing what protects a route       | Look at the router and the route     | Read the route                            | Read the options                                            |

Calling the checks inside each route is the credible competitor, because it makes the order explicit and typed (`const user = await currentUser(req)`). We rejected it because it cannot protect a whole router, and the admin story depends on that. A single configurable middleware would avoid the hidden order, but every new kind of check would add another branch to one growing function, which is the flag based design we wanted to avoid.

### 5.4. Ending the session everywhere when the server says so: Observer

#### Problem in context

The ban story ([#37](https://github.com/MESW-LES-2627/les-project-group-10/issues/37)) let an Admin ban a user who is logged in at that moment. On the server this was already handled: `requireAuth` rejects a banned account with `403 banned` on its next request. The browser did not handle it. The banned user stayed on the page they had open, and every button failed with an error message, until they reloaded the page ([before, `client.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/315658781f1c4edcc3c37394e77f5a9ebabe01c1/frontend/src/api/client.ts#L44-L52)). An expired session cookie had the same effect.

The fact "the server ended this session" is first seen in the API client (5.2), because every request goes through it. The part that has to react is `AuthProvider`, which holds the logged-in user in React state, and `RequireAuth`, which sends a logged-out user to the login page. The design question was how to get the fact from one to the other:

- `client.ts` is a plain module and cannot change React state.
- `AuthProvider` already imports the API client (`authApi.getMe()`, `ApiError`). If the client imported `AuthProvider` back, the two would depend on each other.
- 50 files in the frontend (pages, components and helpers) call the API modules. Checking for a ban in each of them would repeat the same lines everywhere, and one forgotten page would leave a banned user on screen.

#### The pattern: selection and implementation

**Pattern and rationale.** Observer fits because one part of the program notices an event and others, which it should not know about, need to react to it. A small module, `sessionEvents.ts`, is the subject: it keeps a list of listeners and calls them all when a session ends. The API client only notifies the subject. `AuthProvider` subscribes when it mounts. The client depends on `sessionEvents`, `AuthProvider` depends on `sessionEvents`, and neither depends on the other.

**Source code.** Introduced in commit [`81d62c1`](https://github.com/MESW-LES-2627/les-project-group-10/blob/81d62c1318b509eb1610a3848668aba2188e1af5/frontend/src/lib/sessionEvents.ts), with the redirect of banned users to the login page (#37, [PR #90](https://github.com/MESW-LES-2627/les-project-group-10/pull/90)).

**Mapping to the implementation.**

| Pattern role                     | Concrete implementation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Explanation                                                                                                                                                                                                                                                                      |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Subject                          | [`sessionEvents.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/lib/sessionEvents.ts): the [`listeners` set](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/lib/sessionEvents.ts#L9), [`onSessionEnded`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/lib/sessionEvents.ts#L23-L28) and [`reportSessionEnded`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/lib/sessionEvents.ts#L31-L33) | `onSessionEnded` is attach: it adds a listener and returns the function that detaches it. `reportSessionEnded` is notify: it calls every listener with the reason.                                                                                                               |
| Observer                         | The [`Listener`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/lib/sessionEvents.ts#L7) type, `(reason: SessionEndReason) => void`                                                                                                                                                                                                                                                                                                                                                               | The update operation every observer implements. The reason is `banned` or `expired`.                                                                                                                                                                                             |
| Concrete observer                | The listener in [`AuthProvider`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/auth/AuthProvider.tsx#L26-L38)                                                                                                                                                                                                                                                                                                                                                                                    | Ignores the event when nobody is logged in, disconnects Pusher, stores the reason and clears the user. [`RequireAuth`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/layouts/RequireAuth.tsx#L18-L19) then redirects to `/login?reason=banned`. |
| Notifier (client of the subject) | [`request` in `client.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/api/client.ts#L54-L57), with [`sessionEndReasonFor`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/lib/sessionEvents.ts#L16-L21)                                                                                                                                                                                                                                                       | Turns the error code into a reason (only `banned` and `unauthenticated` count), reports it, and still throws the error to the caller.                                                                                                                                            |

**Illustration:**

```mermaid
classDiagram
  direction LR
  class sessionEvents {
    <<Subject>>
    -listeners: Set~Listener~
    +onSessionEnded(listener) unsubscribe
    +reportSessionEnded(reason) void
    +sessionEndReasonFor(code) SessionEndReason
  }
  class Listener {
    <<interface>>
    +call(reason: SessionEndReason) void
  }
  class AuthProvider {
    <<Concrete observer>>
    -user: AuthUser
    -sessionEndReason
  }
  class client_ts {
    <<Notifier>>
    -request~T~(method, url, body) Promise~T~
  }
  class RequireAuth {
    +redirectToLogin(reason)
  }
  sessionEvents o-- "*" Listener : notifies
  Listener <|.. AuthProvider
  AuthProvider ..> sessionEvents : subscribes on mount
  client_ts ..> sessionEvents : reports a session end
  RequireAuth ..> AuthProvider : reads user and reason
```

_Figure 5.4. Observer for the end of a session. `client_ts` stands for `frontend/src/api/client.ts`. The API client and `AuthProvider` only know `sessionEvents`, not each other._

```mermaid
sequenceDiagram
  participant P as Page
  participant C as client.ts
  participant S as sessionEvents
  participant A as AuthProvider
  participant R as RequireAuth
  P->>C: apiPost(...)
  C-->>C: 403 { error: { code: 'banned' } }
  C->>S: reportSessionEnded('banned')
  S->>A: listener('banned')
  A->>A: disconnect Pusher, user = null
  C-->>P: throws ApiError(403, 'banned')
  R->>R: user is null
  R-->>P: Navigate to /login?reason=banned
```

_Figure 5.4b. A banned user clicks a button. Every open page reacts the same way, whatever request found the ban._

#### Consequences and alternatives

**What it gave us.**

- _No page had to change._ The 50 files that call the API still just `await` and catch errors. One check in the adapter covers all of them, including calls added later.
- _No dependency between the API client and React._ `client.ts` still imports nothing from `auth/`. This keeps the adapter of 5.2 testable without rendering anything.
- _It was tested on its own._ [`sessionEnd.test.tsx`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/tests/auth/sessionEnd.test.tsx) checks that a `banned` or `unauthenticated` answer logs the tab out and redirects with the right reason, and that other codes such as `not_an_admin` or `invalid_credentials` do not.

**What it cost.**

- _Only one observer today._ The pattern is worth more when several parts react. Today only `AuthProvider` subscribes. Pusher is disconnected inside its listener, instead of subscribing itself.
- _The flow is harder to follow._ A reader of `client.ts` does not see what happens after `reportSessionEnded`. The comment above the call names `AuthProvider` as the listener to make up for this.
- _A listener that is not removed would leak._ `onSessionEnded` returns the unsubscribe function, and `AuthProvider` returns it from `useEffect` so React removes it on unmount. A future listener has to do the same.

**Alternatives we considered.**

|                                          | Observer (chosen)                    | Check the error in every page   | The API client imports `AuthProvider`'s logout |
| ---------------------------------------- | ------------------------------------ | ------------------------------- | ---------------------------------------------- |
| Code to change for a new page            | None                                 | The same check in each new page | None                                           |
| Dependency between `api/` and `auth/`    | None; both depend on `sessionEvents` | None                            | Both ways: `auth/` already imports `api/`      |
| Adding another reaction (e.g. a message) | Add a listener                       | Change every page               | Change the client                              |
| Seeing what happens on a ban             | Follow the listener                  | Read the page                   | Read the client                                |

A React context with a `logout` function, used in every page's `catch`, was the other option we looked at. It is the "check in every page" column with less code per page, and it still depends on every page remembering to call it.

### 5.5. One database pool and one Pusher connection, shared by every module: Singleton

#### Problem in context

Almost every backend module needs the database. The backend runs as serverless functions on Vercel, and the database is PostgreSQL on Neon, which only accepts a limited number of connections. If each module, or each request, opened its own connection or its own `pg.Pool`, one busy page could open dozens of connections and be refused by the database. Opening a connection is also slow compared with the queries themselves. Transactions add a second need: the steps of a checkout (5.1, 6.4) must all run on the same connection, so code that starts a transaction has to get one connection from the same place everyone else does.

The chat story ([#71](https://github.com/MESW-LES-2627/les-project-group-10/issues/71)) brought the same question for Pusher, on both sides. In the backend, the chat routes and the notifications module both publish events, and both need a client set up with the same keys. In the browser, the chat page and the notification bell both listen to Pusher. Each new Pusher client opens its own WebSocket and authorizes its own channels, so one per component would mean several connections per tab. And on logout the connection must be closed, so the next user of the same tab does not keep receiving the previous user's private channels.

#### The pattern: selection and implementation

**Pattern and rationale.** Singleton fits because the program needs exactly one instance of each, and many modules need to reach it. In TypeScript a module is loaded once per process, so a module that creates an object and exports it gives every importer the same object. That is how we use it. The constructor's settings (pool size, timeouts, keys) are written once, and a missing setting stops the process when it starts instead of failing on the first request.

**Source code.** The pool was introduced in commit [`ab28c36`](https://github.com/MESW-LES-2627/les-project-group-10/blob/ab28c36/backend/src/db/pool.ts) (database setup), and its size and timeouts were set for Vercel and Neon in [`b09c48f`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b09c48f/backend/src/db/pool.ts). The backend and browser Pusher clients were both introduced in commit `7bd202d` (chat, #71): [backend](https://github.com/MESW-LES-2627/les-project-group-10/blob/7bd202d/backend/src/modules/chat/pusher.ts), [browser](https://github.com/MESW-LES-2627/les-project-group-10/blob/7bd202d/frontend/src/lib/pusher.ts#L12-L38).

**Mapping to the implementation.**

| Pattern role              | Concrete implementation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Explanation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Singleton                 | [`pool` in `db/pool.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/db/pool.ts#L11-L16)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | One `pg.Pool` with at most 5 connections. The module throws at load time if `DATABASE_URL` is missing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Singleton                 | [`pusher` in `chat/pusher.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/chat/pusher.ts#L14-L20)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | One server-side Pusher client. [`requireEnv`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/chat/pusher.ts#L6-L12) stops the process if a key is missing.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Singleton (textbook form) | The browser's Pusher client in [`frontend/src/lib/pusher.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/lib/pusher.ts#L12-L38): the private [`client`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/lib/pusher.ts#L12) variable, [`getPusher()`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/lib/pusher.ts#L20-L28) and [`disconnectPusher()`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/lib/pusher.ts#L35-L38)                                                                                                                                                           | `client` is not exported. `getPusher()` is the `getInstance()`: it creates the client on first use and returns the same one afterwards. `disconnectPusher()` drops it on logout ([`AuthProvider`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/auth/AuthProvider.tsx#L108)) and when a session ends (5.4). Used by [`useBookingChat`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/lib/useBookingChat.ts#L110) and [`BookingNotifications`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/components/dashboard/BookingNotifications.tsx#L67). |
| Access point              | `import { pool } from '../db/pool.js'` and `import { pusher } from '../chat/pusher.js'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | The module system plays the role of `getInstance()`: it creates the object on the first import and returns the same one afterwards.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Clients                   | 19 backend files outside `db/` import `pool`, e.g. [`hasRole`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/middleware/requireRole.ts#L22-L26) and [`listMentorPayouts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/mentors/mentors.payouts.queries.ts#L14). [`withTransaction`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/db/transaction.ts#L5-L18) takes one connection from the pool for a whole transaction. The chat routes and [`publishBookingNotification`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/notifications/publish.ts#L4-L13) use `pusher`. | They never create their own pool or client. A query that may run inside a transaction takes the connection as a parameter, and uses `pool` when none is given (`db: Queryable = pool`).                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

**Illustration:**

```mermaid
classDiagram
  direction LR
  class pool_ts {
    <<Singleton>>
    +pool: pg.Pool
  }
  class pusher_ts {
    <<Singleton>>
    +pusher: Pusher
  }
  class withTransaction {
    +withTransaction~T~(work) Promise~T~
  }
  class queryModules {
    <<Client>>
    +19 files outside db
  }
  class chatRoutes {
    <<Client>>
  }
  class publishBookingNotification {
    <<Client>>
  }
  queryModules ..> pool_ts : import pool
  queryModules ..> withTransaction : multi-step writes
  withTransaction ..> pool_ts : pool.connect()
  chatRoutes ..> pusher_ts : import pusher
  publishBookingNotification ..> pusher_ts : import pusher
  class pusher_client_ts {
    <<Singleton>>
    -client: Pusher
    +getPusher() Pusher
    +disconnectPusher() void
  }
  class useBookingChat {
    <<Client>>
  }
  class BookingNotifications {
    <<Client>>
  }
  useBookingChat ..> pusher_client_ts : getPusher()
  BookingNotifications ..> pusher_client_ts : getPusher()
```

_Figure 5.5. The two module singletons of the backend and the browser's Pusher client. `pool_ts` and `pusher_ts` stand for `backend/src/db/pool.ts` and `backend/src/modules/chat/pusher.ts`, and `pusher_client_ts` for `frontend/src/lib/pusher.ts`._

The two backend singletons are not the textbook form, which hides the instance and offers a `getInstance()`. Nothing stops another file from writing `new pg.Pool(...)`. The browser's Pusher client is the textbook form: the instance is private to its module, it is created lazily, and `getPusher()` is the only way to reach it. It also allows a reset, which a classic Singleton does not, because a new user in the same tab needs a new connection. The rule is kept by convention, and a search of `backend/src` finds only the one `new pg.Pool` and the one `new Pusher`.

#### Consequences and alternatives

**What it gave us.**

- _A bounded number of connections._ Each function instance has at most 5 database connections, whatever the number of modules or requests. This setting was added for Neon in `b09c48f` and is written in one place.
- _Transactions share the pool._ `withTransaction` and the query functions take connections from the same pool, so a transaction cannot use up connections that the rest of the code cannot see.
- _Missing configuration is found at start-up._ A missing `DATABASE_URL` or Pusher key stops the server with a clear message, instead of a `500` on some later request.

**What it cost.**

- _Global state in tests._ Tests cannot pass in a different pool. Unit tests replace the whole module with `vi.mock(.../db/pool.js)` (2 test files), and 3 integration test files replace `pusher` the same way. The integration tests use a real database and have to call `pool.end()` when they finish.
- _Import has a side effect._ Importing any query module needs `DATABASE_URL`, even in a test that never runs a query. This is why those unit tests mock the module.
- _Hidden dependency._ A function's signature does not show that it uses the database. Only `db: Queryable = pool` parameters, used where a transaction may be passed in, make it visible.

**Alternatives we considered.**

|                                | Module singleton (chosen) | A pool or client per module             | Dependency injection: create once in `app.ts` and pass down |
| ------------------------------ | ------------------------- | --------------------------------------- | ----------------------------------------------------------- |
| Number of database connections | One pool, at most 5       | One pool per module, up to 5 × 19       | One pool, at most 5                                         |
| Using a fake in tests          | `vi.mock` of the module   | `vi.mock` of each module                | Pass a fake; no module mocking                              |
| Code needed to reach the pool  | One import                | One import, plus the settings each time | A parameter on every router and query function              |
| Where the settings are written | One file                  | Every module                            | One file                                                    |

Dependency injection is the credible competitor, and it is better for tests. We did not choose it because every router, query function and helper would need an extra parameter, which is a large change for a backend of plain functions. The `db: Queryable = pool` parameter is a small step in that direction: it lets transactions pass their connection in where it matters.

### 5.6. Checking Stripe payments inside each request: Facade

#### Problem in context

The browser confirms a payment directly with Stripe (5.2, section 3), so the backend only learns the result by asking Stripe. Until 6 November 2026 a timer did this: the server ran `pollStripePayments` every 5 seconds ([before, `server.ts` line 14](https://github.com/MESW-LES-2627/les-project-group-10/blob/38719b915e81283afef6f3ccaee82e43769a19a6/backend/src/server.ts#L6-L15)), and the checkout route called the Stripe SDK itself to create or read the payment intent ([before, `bookings.routes.ts` lines 29 to 47](https://github.com/MESW-LES-2627/les-project-group-10/blob/38719b915e81283afef6f3ccaee82e43769a19a6/backend/src/modules/bookings/bookings.routes.ts#L29-L47) and [lines 63 to 88](https://github.com/MESW-LES-2627/les-project-group-10/blob/38719b915e81283afef6f3ccaee82e43769a19a6/backend/src/modules/bookings/bookings.routes.ts#L63-L88)).

Moving to serverless functions on Vercel removed the timer: nothing runs between requests. So every request that shows or changes a payment has to bring it up to date with Stripe first. That is five routes: start a checkout, resume one, retry one, the student's bookings, and one booking. Bringing one payment up to date is not one call. It means:

- finding the pending attempts that belong to this request, and no others;
- creating the payment intent only once, even if two requests race or a request dies after Stripe answered (an idempotency key and a claim on the row);
- reading the intent, or cancelling it when the hold on the slot has run out, while Stripe may be finishing it at the same moment;
- checking that the amount, the currency and the charge match what we saved, and refusing live payments;
- saving the outcome, which changes the booking and creates the notices, then publishing the notices to Pusher.

If each route did this itself, five routes would each know the Stripe SDK, five of our query functions and the notifications module, and one forgotten step (for example the amount check) would let an unverified payment confirm a booking.

#### The pattern: selection and implementation

**Pattern and rationale.** Facade fits because the routes need one simple operation, "bring this request's payments up to date with Stripe", on top of a subsystem with many parts that must be used in the right order. The facade is one function. The routes pass a `PaymentScope` (5.3, smell 6.3) that says which payments the request is about, and receive the client secrets they may need. They never see the Stripe SDK.

**Source code.** Introduced in commit [`b09c48f`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b09c48f/backend/src/modules/bookings/payments.ts), the move to serverless hosting. It grew with [`52240db`](https://github.com/MESW-LES-2627/les-project-group-10/blob/52240db/backend/src/modules/bookings/payments.ts) (the scope that keeps one student's checkout apart from another's) and [`72c0cdc`](https://github.com/MESW-LES-2627/les-project-group-10/blob/72c0cdc/backend/src/modules/bookings/payments.ts) (resuming and retrying a checkout, #51).

**Mapping to the implementation.**

| Pattern role | Concrete implementation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Explanation                                                                                                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Facade       | [`synchronizeStripePayments(scope, start)`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/payments.ts#L109-L128) in `payments.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | The one entry point. Runs every pending payment of the scope through the steps above, and decides which failures stop the request (a checkout) and which only log a warning (a dashboard). |
| Subsystem    | The Stripe SDK client [`stripe`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/stripe.ts#L7), used only inside [`readIntent`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/payments.ts#L24-L59) and [`reconcilePayment`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/payments.ts#L61-L107)                                                                                                                                                                                                                                                                                                                                                           | `paymentIntents.retrieve`, `create` and `cancel`. No other backend file calls them.                                                                                                        |
| Subsystem    | The payment queries: [`findPendingStripePayments`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L306-L315), [`claimPaymentIntentCreation`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L317), [`attachPaymentIntent`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L340), [`expireUnattachedPayment`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L397) and [`markStripePaymentResult`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L405) | Find, claim, attach and finish payment attempts, with the row locks that make concurrent requests safe.                                                                                    |
| Subsystem    | [`publishBookingNotification`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/notifications/publish.ts#L4-L13)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Sends the saved notices live once the outcome is stored.                                                                                                                                   |
| Clients      | The five booking routes: [checkout](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.routes.ts#L64), [resume, through `checkoutStatus`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.routes.ts#L35), [retry](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.routes.ts#L84), [my bookings](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.routes.ts#L92) and [one booking](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.routes.ts#L102)                                                                      | Each makes one call with its scope, then reads the bookings as usual.                                                                                                                      |

**Illustration:**

```mermaid
classDiagram
  direction LR
  class bookingsRouter {
    <<Client>>
    +post checkout
    +get resume
    +post retry
    +get myBookings
    +get booking
  }
  class payments_ts {
    <<Facade>>
    +synchronizeStripePayments(scope, start) Promise
    -readIntent(payment, start)
    -reconcilePayment(payment, start)
  }
  class PaymentScope {
    <<union>>
    student
    checkout
    retry
  }
  class StripeSDK {
    <<Subsystem>>
    +paymentIntents.retrieve()
    +paymentIntents.create()
    +paymentIntents.cancel()
  }
  class paymentQueries {
    <<Subsystem>>
    +findPendingStripePayments(scope)
    +claimPaymentIntentCreation()
    +attachPaymentIntent()
    +expireUnattachedPayment()
    +markStripePaymentResult()
  }
  class publishBookingNotification {
    <<Subsystem>>
  }
  bookingsRouter ..> payments_ts : one call per request
  bookingsRouter ..> PaymentScope : passes
  payments_ts --> StripeSDK
  payments_ts --> paymentQueries
  payments_ts --> publishBookingNotification
```

_Figure 5.6. The routes only know the facade and the scope. `payments_ts` stands for `backend/src/modules/bookings/payments.ts`; `paymentQueries` for the payment functions of `bookings.queries.ts`._

The pricing module has a second, smaller facade of the same kind: [`quote` and `quoteMany`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/pricing/pricing.queries.ts#L30-L39) hide the stored fee rate and the fee rule behind one call. Checkout ([`chargeFor`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L57-L60)) and the public mentor profile ([`findPublicMentor`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/mentors/mentors.queries.ts#L122)) use it, and the settings table is read nowhere else. This is the decision of scenario [4.1](#41-scenario-1-a-platform-fee-written-twice-iteration-1).

#### Consequences and alternatives

**What it gave us.**

- _The Stripe SDK is used in one file._ A search of `backend/src` finds no `stripe.paymentIntents` call outside `payments.ts`. Even the details of Stripe's answers, such as a declined card (`requires_payment_method` with a `last_payment_error`), are handled in one function, `reconcilePayment`.
- _The routes stay short and cannot skip a check._ Each route is one line for payments. The amount and currency check, the test-mode check and the cancel race are in the facade, so a new route that shows payments gets them by calling it.
- _It can be tested without Stripe._ [`payments.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/tests/bookings/payments.test.ts) replaces the Stripe client, the queries and the notifications with fakes and checks each outcome (10 tests). The integration tests only replace the Stripe client.

**What it cost.**

- _Every read of a payment calls Stripe._ Opening the dashboard with a pending payment makes Stripe calls during the request, so it is slower, and the page depends on Stripe answering. The facade limits the damage: on a dashboard a failed check only logs a warning and the confirmed bookings still show.
- _The facade grew with each story._ It now has the `start` flag and three scope kinds. It is 128 lines, which is still readable, but a new payment case (a refund) should be its own function next to it rather than a fourth branch inside it.
- _Webhooks would replace most of it._ If we had a long-running server or Stripe webhooks, the polling and most of this facade would not be needed. We chose polling on purpose (section 3, "Polling, not webhooks").

**Alternatives we considered.**

|                                             | Facade (chosen)                         | Each route calls Stripe and the queries | Stripe webhooks                                  |
| ------------------------------------------- | --------------------------------------- | --------------------------------------- | ------------------------------------------------ |
| Files that know the Stripe SDK              | One                                     | Five routes                             | One webhook route                                |
| Adding a check (e.g. the amount)            | One place                               | Five places, easy to miss one           | One place                                        |
| Works on serverless with no public endpoint | Yes                                     | Yes                                     | No: needs a public endpoint and signature checks |
| Cost per page load                          | Stripe calls while a payment is pending | The same                                | None: results arrive by themselves               |

Webhooks are the credible competitor and would be the better design with a long-running server. We did not use them because they need a public endpoint, signature verification and a retry-safe handler, and they still need the polling path for a missed event. The routes calling Stripe themselves is what we had before `b09c48f`, with two routes; with five it would repeat the hardest code five times.

### 5.7. Showing a private page only to a logged-in user: Proxy

#### Problem in context

21 of the 37 pages of the app are private: the dashboards, bookings, chat, the mentor's pages and the admin pages. A private page must not render for a visitor. It would call the API, get `401` errors and show broken screens. Two things made a simple check in each page insufficient:

- When the app loads, nobody knows yet whether the user is logged in. The session cookie is `HttpOnly`, so only `GET /api/me` can tell, and it takes a moment. A page that checked too early would send a logged-in user to the login page.
- When a visitor is sent to log in, they should come back to the page they asked for. Since iteration 4 they should also see why, if the server ended their session (5.4).

Repeating this logic in 21 pages would mean 21 copies of the wait, the redirect and the "come back here" link.

#### The pattern: selection and implementation

**Pattern and rationale.** Proxy fits, in its protection form. `RequireAuth` stands exactly where the page would be in the route table, offers the same interface (it is rendered like the page itself), and decides whether the real page is created at all. While the check is not finished it renders nothing, and when access is refused it renders a redirect instead. The page does not know it is protected.

**Source code.** Introduced in commit [`0795a69`](https://github.com/MESW-LES-2627/les-project-group-10/blob/0795a69/frontend/src/layouts/RequireAuth.tsx#L8-L17), when the student dashboard was added. At first it read a session flag saved in the browser. It was changed to ask the server, and to wait for the answer, with the authentication system ([`9c7100e`](https://github.com/MESW-LES-2627/les-project-group-10/blob/9c7100e/frontend/src/layouts/RequireAuth.tsx#L9-L21)), and it learned the reason a session ended in [`81d62c1`](https://github.com/MESW-LES-2627/les-project-group-10/blob/81d62c1318b509eb1610a3848668aba2188e1af5/frontend/src/layouts/RequireAuth.tsx#L10-L24) (#37).

**Mapping to the implementation.**

| Pattern role | Concrete implementation                                                                                                                                                     | Explanation                                                                                                                                                                                       |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Subject      | A React element in the route table: what react-router renders for a path                                                                                                    | The common interface. The router does not know whether it renders a page or the proxy.                                                                                                            |
| Real subject | A private page, e.g. [`StudentDashboardPage`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/routes/router.tsx#L49-L56) or `AdminUsersPage` | Calls the API and shows the user's data. It assumes a logged-in user.                                                                                                                             |
| Proxy        | [`RequireAuth`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/layouts/RequireAuth.tsx#L10-L24)                                             | Reads `user`, `loading` and `sessionEndReason` from `useAuth()`. Renders nothing while loading, a redirect to `/login?next=...&reason=...` when nobody is logged in, and the real page otherwise. |
| Client       | [The route table](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/routes/router.tsx)                                                         | Wraps each private page in `<RequireAuth>`, 21 times. Public pages (landing, login, sign-up, mentor profiles) are not wrapped.                                                                    |

**Illustration:**

```mermaid
classDiagram
  direction LR
  class RouteElement {
    <<interface>>
    +render() ReactNode
  }
  class RequireAuth {
    <<Proxy>>
    -children: ReactNode
    +render() ReactNode
  }
  class StudentDashboardPage {
    <<RealSubject>>
    +render() ReactNode
  }
  class AuthProvider {
    +user
    +loading
    +sessionEndReason
  }
  class router_tsx {
    <<Client>>
  }
  RouteElement <|.. RequireAuth
  RouteElement <|.. StudentDashboardPage
  RequireAuth o-- StudentDashboardPage : renders only if logged in
  RequireAuth ..> AuthProvider : useAuth()
  router_tsx ..> RouteElement : renders for a path
```

_Figure 5.7. `RequireAuth` as a protection proxy for a private page. `router_tsx` stands for `frontend/src/routes/router.tsx`._

```mermaid
sequenceDiagram
  participant R as router
  participant G as RequireAuth
  participant A as AuthProvider
  participant P as Page
  R->>G: render /dashboard
  G->>A: useAuth()
  alt still loading
    G-->>R: nothing yet
  else no user
    G-->>R: Navigate to /login?next=/dashboard
  else logged in
    G->>P: render
    P-->>R: the dashboard
  end
```

_Figure 5.7b. The three answers of the proxy. The page is created only in the last case._

`<Navigate>` comes from react-router, but the pattern is in our code: we decide what stands in front of each page, what it checks and what it shows instead.

#### Consequences and alternatives

**What it gave us.**

- _The access rule changed twice without touching the pages._ The switch from a browser flag to the server's answer, and the session end reason of 5.4, were changes to `RequireAuth` only. In [`81d62c1`](https://github.com/MESW-LES-2627/les-project-group-10/commit/81d62c1318b509eb1610a3848668aba2188e1af5) neither `router.tsx` nor any private page changed.
- _No flash of the login page._ Because the proxy waits for `/api/me`, a logged-in user who reloads a private page stays on it.
- _Private pages are simpler._ They can assume a user exists. [`sessionEnd.test.tsx`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/tests/auth/sessionEnd.test.tsx) checks the redirect, with and without a reason.

**What it cost.**

- _Only login is checked, not the role._ A student who opens an admin address gets the admin page, which then shows that it is for admins only (`AdminUsersPage` checks `isAdmin` itself). This is only about what is shown: the backend refuses the data (5.3). A `RequireRole` proxy would close this, at the cost of another wrapper.
- _Wrapping is opt-in._ A new private route that forgets `<RequireAuth>` is open in the browser. The backend still protects its data.
- _A blank moment on load._ While `/api/me` answers, a private page shows nothing.

**Alternatives we considered.**

|                                  | Proxy component (chosen)       | Check inside each page              | One parent route that guards all private routes |
| -------------------------------- | ------------------------------ | ----------------------------------- | ----------------------------------------------- |
| Code per private page            | One wrapper line in the router | The wait and redirect in every page | None                                            |
| Changing the access rule         | One component                  | 21 pages                            | One component                                   |
| A page that forgets protection   | Possible (forgets the wrapper) | Possible (forgets the check)        | Not possible inside the group                   |
| Seeing whether a page is private | In the route table, next to it | Inside the page                     | From where it sits in the route tree            |

The parent route is the credible competitor: react-router lets one layout route guard all the routes below it, so a new private page could not forget the guard. It is the same proxy placed higher. We kept one wrapper per route because the `/mentors` paths mix public pages (search, a mentor's profile, a post) with private ones (checkout and the booking confirmation), so moving the private ones under one guarded parent would mean changing their URLs. It is the better choice if the route table is reorganised.

## 6. Existing code smells and possible refactorings

We found five code smells. The smell and refactoring names come from Martin Fowler's _Refactoring: Improving the Design of Existing Code_. We use the first edition names, as in the course slides, and give the second edition name in brackets where it changed.

As in section 5, the evidence links point to commit [`b3fdc7c`](https://github.com/MESW-LES-2627/les-project-group-10/tree/b3fdc7c1e77f94215255cc3888de906f1f427c0e), the code as it was when we found the smells, so the line numbers stay valid. Each smell has a "Where it came from" line with the commits that introduced the code. "Implementation status" links the commit and pull request that did the refactoring, and the refactored code in the [`iter-4`](https://github.com/MESW-LES-2627/les-project-group-10/tree/iter-4) release. Each refactoring was done in small steps, with the existing tests run after every step.

**Changes in iteration 4** (the [`iter-4`](https://github.com/MESW-LES-2627/les-project-group-10/tree/iter-4) release). All five refactorings are done, one pull request each:

| Smell                                                                                                                  | Refactoring                                                               | Commit                                                                                                                                                                      | Pull request                                                            |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [6.1](#61-duplicated-code-four-ways-to-check-a-role) Duplicated Code: role checks                                      | Extract Method, Parameterize Method                                       | [`5024191`](https://github.com/MESW-LES-2627/les-project-group-10/blob/50241911eb7922a28f5da7c178639781b860eb35/backend/src/middleware/requireRole.ts#L22-L39)              | [PR #91](https://github.com/MESW-LES-2627/les-project-group-10/pull/91) |
| [6.2](#62-shotgun-surgery-the-booking-lifecycle-is-spread-out) Shotgun Surgery: booking lifecycle                      | Extract Method, Replace Type Code with Class, Move Method (steps 1 and 2) | [`2d965c4`](https://github.com/MESW-LES-2627/les-project-group-10/blob/2d965c4d546dd3d7347d6f3cda47b22d06937e41/backend/src/modules/bookings/lifecycle.ts#L6-L46)           | [PR #93](https://github.com/MESW-LES-2627/les-project-group-10/pull/93) |
| [6.3](#63-switch-statements-a-boolean-flag-and-a-scope-object-choose-the-query) Switch Statements: flag-driven queries | Replace Parameter with Explicit Methods, Extract Method                   | [`432efb7`](https://github.com/MESW-LES-2627/les-project-group-10/blob/432efb797e02f1923e6163e7a9d0e0f8a3faddb0/backend/src/modules/bookings/bookings.queries.ts#L196-L251) | [PR #89](https://github.com/MESW-LES-2627/les-project-group-10/pull/89) |
| [6.4](#64-long-method-creatependingbooking) Long Method: `createPendingBooking`                                        | Extract Method                                                            | [`9e0d1b3`](https://github.com/MESW-LES-2627/les-project-group-10/blob/9e0d1b3dda14a7d9c6faee1e916be0b07e689b4e/backend/src/modules/bookings/bookings.queries.ts#L155-L172) | [PR #86](https://github.com/MESW-LES-2627/les-project-group-10/pull/86) |
| [6.5](#65-duplicated-code-the-two-admin-list-queries) Duplicated Code: admin list queries                              | Extract Method, Parameterize Method                                       | [`a3a081b`](https://github.com/MESW-LES-2627/les-project-group-10/blob/a3a081b5f8950a1ba404c6449b033cf3201545cc/backend/src/modules/admin/admin.queries.ts#L39-L83)         | [PR #85](https://github.com/MESW-LES-2627/les-project-group-10/pull/85) |

One part is still open: the three copies of "the booking is paid" described below are not yet merged (see the status of 6.2).

**Changes in iteration 3** (the [`iter-3`](https://github.com/MESW-LES-2627/les-project-group-10/tree/iter-3) release). Two of the smells grew, as expected:

- **6.1:** there are two more inline mentor checks, in the notifications router ([lines 10 to 16](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-3/backend/src/modules/notifications/notifications.routes.ts#L10-L16)) and in the Pusher auth route ([`chat/routes.ts` line 126](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-3/backend/src/modules/chat/routes.ts#L126)). Both were added in `8289b21` (mentor notifications, #72): [the router check](https://github.com/MESW-LES-2627/les-project-group-10/blob/8289b21/backend/src/modules/notifications/notifications.routes.ts#L10-L16) and [the Pusher auth check](https://github.com/MESW-LES-2627/les-project-group-10/blob/8289b21/backend/src/modules/chat/routes.ts#L126).
- **6.2:** joining details, chat and reviews each wrote their own copy of the rule "the booking is paid", and the copies already disagree:
  - [`CAN_JOIN`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-3/backend/src/modules/bookings/bookingHistory.queries.ts#L39-L41) accepts only `confirmed`. It was added in [`69cb909`](https://github.com/MESW-LES-2627/les-project-group-10/blob/69cb909/backend/src/modules/bookings/bookingHistory.queries.ts#L37-L39) (joining details, #68).
  - [chat](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-3/backend/src/modules/chat/queries.ts#L49-L52) accepts `confirmed` or `completed`. It accepted only `confirmed` when it was written in [`7bd202d`](https://github.com/MESW-LES-2627/les-project-group-10/blob/7bd202d/backend/src/modules/chat/queries.ts#L30-L42), and was widened in [`3b32255`](https://github.com/MESW-LES-2627/les-project-group-10/blob/3b32255/backend/src/modules/chat/queries.ts#L49-L52) (both chat, #71).
  - [`REVIEWABLE_BOOKING`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-3/backend/src/modules/reviews/reviews.queries.ts#L15-L17) accepts only `completed`. It was added in [`f40354e`](https://github.com/MESW-LES-2627/les-project-group-10/blob/f40354e/backend/src/modules/reviews/reviews.queries.ts#L15-L17) (reviews, #65).

  Once session completion is built, a completed session will keep its chat but lose its joining details, which nobody decided. The `lifecycle.ts` module of 6.2 would give all three one shared rule.

### 6.1. Duplicated Code: four ways to check a role

**Location and evidence.** The question "does this user have role X?" is answered in four different ways:

- as middleware, in [`requireAdmin`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/middleware/requireAdmin.ts#L7-L12);
- as two inline `router.use(...)` blocks that call `findRoles`, one for students and one for mentors, in [`bookingHistory.routes.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/bookings/bookingHistory.routes.ts#L16-L41);
- as a SQL check inside a query function: the `SELECT 1 FROM student` in [`createPendingBooking`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/bookings/bookings.queries.ts#L92-L94) and [`assertMentor`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/mentors/mentors.slots.queries.ts#L27-L31);
- as "no mentor row, so you are not a mentor" in [`completeOnboarding`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/mentors/mentors.queries.ts#L19-L21) and [`findEditableProfile`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/mentors/mentors.queries.ts#L189-L190).

The visible signs are the same condition written in several places, each with its own error code and message (`not_a_student`, `not_a_mentor`, `not_an_admin`), and two `router.use` blocks in one file that differ only in the role they check.

**Where it came from.** Each copy was added by a different story:

- the "no mentor row" check in [`cd245db`](https://github.com/MESW-LES-2627/les-project-group-10/blob/cd245db/backend/src/modules/mentors/mentors.queries.ts#L14-L20) (authentication, #1)
- the student check inside checkout in [`c82af49`](https://github.com/MESW-LES-2627/les-project-group-10/blob/c82af49/backend/src/modules/bookings/bookings.queries.ts#L62) (mock payments, #4)
- `assertMentor` in [`c3ee442`](https://github.com/MESW-LES-2627/les-project-group-10/blob/c3ee442/backend/src/modules/mentors/mentors.slots.queries.ts#L27-L31) (slot management, #48)
- the student block in [`c487598`](https://github.com/MESW-LES-2627/les-project-group-10/blob/c487598/backend/src/modules/bookings/bookingHistory.routes.ts#L10-L15) (booking history, #52), and the mentor block in [`2004541`](https://github.com/MESW-LES-2627/les-project-group-10/blob/2004541/backend/src/modules/bookings/bookingHistory.routes.ts#L36-L41) (mentor session history, #56)
- `requireAdmin` in [`4482f0c`](https://github.com/MESW-LES-2627/les-project-group-10/blob/4482f0c/backend/src/middleware/requireAdmin.ts#L7-L12) (admin panel, #55)

**Design consequences.** The problem is the next rule change. If, for example, banned mentors should lose mentor access, or a mentor must finish onboarding before managing slots, every copy has to be found and changed, and nothing tells us when one is missed. The inline blocks are also not reusable, so a new router can easily forget the check. As a smaller point, `findRoles` runs three queries even when a route needs only one role.

**Possible refactoring.**

1. **Extract Method** (Extract Function) on the two inline blocks in `bookingHistory.routes.ts`, giving `requireStudent` and `requireMentor`.
2. **Parameterize Method** (Parameterize Function) to merge them with `requireAdmin` into one `requireRole(role)` middleware, backed by a `hasRole(userId, role)` query that checks only the role asked for.
3. Replace the SQL checks in `assertMentor` and the other query functions with calls to `hasRole`. The checks inside transactions stay where they are, because they need to lock the row, but they call the same helper.

_Expected improvement:_ the role rule exists once, and every router can be guarded in one line. _Risk:_ the error codes the frontend relies on (`not_a_student`, `not_a_mentor`, `not_an_admin`) must stay exactly the same. _Behaviour to preserve and tests:_ a user without the role gets `403` with the same code. [`admin.integration.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/tests/admin/admin.integration.test.ts#L88-L121) already checks this for admins, and [`students.profile.integration.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/tests/students/students.profile.integration.test.ts) for students. The booking history and mentor session routes have no such test yet, so we would add one before step 1.

**Implementation status.** Done. Issue [#77](https://github.com/MESW-LES-2627/les-project-group-10/issues/77), commit [`5024191`](https://github.com/MESW-LES-2627/les-project-group-10/blob/50241911eb7922a28f5da7c178639781b860eb35/backend/src/middleware/requireRole.ts#L22-L39), [PR #91](https://github.com/MESW-LES-2627/les-project-group-10/pull/91).

- [`hasRole(userId, role, db?)`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/middleware/requireRole.ts#L22-L26) is the single role check, and [`requireRole(role)`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/middleware/requireRole.ts#L28-L39) is the Express middleware. Both are in `backend/src/middleware/requireRole.ts`. The error codes `not_a_student`, `not_a_mentor` and `not_an_admin` are unchanged.
- [`requireAdmin`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/middleware/requireAdmin.ts#L5) is now a one-line re-export of `requireRole('admin')`.
- The two inline blocks became [`requireRole('student')`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookingHistory.routes.ts#L18) and [`requireRole('mentor')`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookingHistory.routes.ts#L36). The notification router uses the same middleware ([lines 20 and 21](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/notifications/notifications.routes.ts#L20-L21)).
- The SQL checks call `hasRole`: `assertMentor` in [slots](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/mentors/mentors.slots.queries.ts#L30), [services](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/mentors/mentors.services.queries.ts#L15) and [posts](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/mentors/mentors.posts.queries.ts#L26), and [`requireStudent`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L123-L126) inside checkout, which passes its transaction's connection.
- Integration tests for the 403 answers of `/api/bookings/history` and `/api/bookings/mentor-sessions` were added before the refactoring, in [`bookingHistory.integration.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/tests/bookings/bookingHistory.integration.test.ts).

Still as before: `completeOnboarding` and `findEditableProfile` read and lock the mentor row with `FOR UPDATE` ([line 19](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/mentors/mentors.queries.ts#L19), [line 226](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/mentors/mentors.queries.ts#L226)), so "no mentor row" still answers "not a mentor" there. Step 3 left checks that lock a row where they are.

### 6.2. Shotgun Surgery: the booking lifecycle is spread out

**Location and evidence.** The booking statuses (`pending_payment`, `confirmed`, `completed`, `cancelled`), the payment statuses (`pending`, `succeeded`, `failed`, `expired`) and the rules for moving between them appear all over the code:

- `BookingStatus` is declared four times: in [`bookings.queries.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/bookings/bookings.queries.ts#L11), [`bookingHistory.queries.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/bookings/bookingHistory.queries.ts#L3), [`frontend/src/api/bookings.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/frontend/src/api/bookings.ts#L5) and [`frontend/src/api/bookingHistory.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/frontend/src/api/bookingHistory.ts#L5). `PaymentStatus` is declared twice in the backend.
- "Can this booking be retried?" is written twice: in the [retry route](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/bookings/bookings.routes.ts#L81-L85) and again inside [`retryBooking`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/bookings/bookings.queries.ts#L161-L167).
- Which booking status follows a payment result is a conditional inside [`finishAttempt`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/bookings/bookings.queries.ts#L288-L291).
- "Is this slot taken?" is written in SQL in three places, and they do not agree. [`requireFreeSlot`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/bookings/bookings.queries.ts#L31-L40) and [`assertNotBooked`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/mentors/mentors.slots.queries.ts#L33-L45) treat any booking that is not cancelled as taking the slot. The [public profile query](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/mentors/mentors.queries.ts#L117-L130) also treats a `pending_payment` booking with an expired reservation as free.

**Where it came from.** The copies were added by different stories:

- the frontend checkout type in [`9ce1784`](https://github.com/MESW-LES-2627/les-project-group-10/blob/9ce1784/frontend/src/api/bookings.ts#L8) (mock checkout, #4)
- the slot rule of the public profile in [`b09c48f`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b09c48f/backend/src/modules/mentors/mentors.queries.ts#L128-L133) (#43)
- `assertNotBooked` in [`c3ee442`](https://github.com/MESW-LES-2627/les-project-group-10/blob/c3ee442/backend/src/modules/mentors/mentors.slots.queries.ts#L33-L45) (slot management, #48)
- in `72c0cdc` (checkout retries, #51): the backend [`BookingStatus` type](https://github.com/MESW-LES-2627/les-project-group-10/blob/72c0cdc/backend/src/modules/bookings/bookings.queries.ts#L11), [`requireFreeSlot`](https://github.com/MESW-LES-2627/les-project-group-10/blob/72c0cdc/backend/src/modules/bookings/bookings.queries.ts#L31-L40), the retry check [in the route](https://github.com/MESW-LES-2627/les-project-group-10/blob/72c0cdc/backend/src/modules/bookings/bookings.routes.ts#L81-L85) and [in `retryBooking`](https://github.com/MESW-LES-2627/les-project-group-10/blob/72c0cdc/backend/src/modules/bookings/bookings.queries.ts#L160-L166), and the [status conditional in `finishAttempt`](https://github.com/MESW-LES-2627/les-project-group-10/blob/72c0cdc/backend/src/modules/bookings/bookings.queries.ts#L289)
- the booking history types in `c487598` (#52), [in the backend](https://github.com/MESW-LES-2627/les-project-group-10/blob/c487598/backend/src/modules/bookings/bookingHistory.queries.ts#L3) and [in the frontend](https://github.com/MESW-LES-2627/les-project-group-10/blob/c487598/frontend/src/api/bookingHistory.ts#L5)

**Design consequences.** The next features (marking a session as completed, refunds, maybe sessions the student never shows up to) all add states or transitions. Each one would mean editing type copies in two codebases, conditions in routes and queries, and several SQL strings, with nothing checking that they still agree. The last bullet shows two copies that have already drifted apart. It only works today because the Stripe sync expires old attempts before a new checkout runs.

**Possible refactoring.**

1. **Extract Method** on the "slot is taken" condition, giving one SQL fragment used by all three queries, after deciding which of the two current rules is the correct one.
2. **Replace Type Code with Class** (Replace Primitive with Object) for the statuses: one module, e.g. `bookings/lifecycle.ts`, owns the status values. **Move Method** (Move Function) brings the transition rules into it as named functions: `canRetry(booking, latestPayment)` and `bookingStatusAfter(paymentOutcome)`. Routes and queries call these instead of repeating the conditions.
3. Later, only if completion and refunds keep adding transitions: **Replace Type Code with State/Strategy** (Replace Type Code with Subclasses, then Replace Conditional with Polymorphism), so each booking status becomes an object that knows its allowed transitions.

_Expected improvement:_ a new status or transition is a change to one module, and the slot rule cannot drift again. _Risk:_ step 1 changes behaviour on purpose if the two slot rules are unified, so it needs its own decision and test. Step 3 adds classes and is not worth it for four states. _Behaviour to preserve and tests:_ checkout, retry and expiry outcomes. [`bookings.integration.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/tests/bookings/bookings.integration.test.ts) covers retries, expired reservations and slot races, and [`payments.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/tests/bookings/payments.test.ts) covers each payment outcome.

**Implementation status.** Steps 1 and 2 are done. Issue [#78](https://github.com/MESW-LES-2627/les-project-group-10/issues/78), commit [`2d965c4`](https://github.com/MESW-LES-2627/les-project-group-10/blob/2d965c4d546dd3d7347d6f3cda47b22d06937e41/backend/src/modules/bookings/lifecycle.ts#L6-L46), [PR #93](https://github.com/MESW-LES-2627/les-project-group-10/pull/93).

- [`lifecycle.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/lifecycle.ts) owns the [status values](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/lifecycle.ts#L6-L13), [`bookingStatusAfter`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/lifecycle.ts#L15-L18), [`canRetry`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/lifecycle.ts#L20-L36) and [`holdsSlotSql`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/lifecycle.ts#L38-L46). The duplicate backend types are gone.
- The retry check is written once and called from [the route](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.routes.ts#L83) and from [`retryBooking`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L229). The status after a payment result comes from `bookingStatusAfter` in [`applyOutcome`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L387).
- The slot rule is one SQL fragment, used by [`requireFreeSlot`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L44), [`assertNotBooked`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/mentors/mentors.slots.queries.ts#L36), the [slot list](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/mentors/mentors.slots.queries.ts#L17) and the [public profile](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/mentors/mentors.queries.ts#L136).
- The frontend keeps its own list in [`frontend/src/lib/bookingStatus.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/src/lib/bookingStatus.ts), because the browser cannot import backend code. [`lifecycle.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/tests/bookings/lifecycle.test.ts) and [`bookingStatus.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/frontend/tests/booking/bookingStatus.test.ts) fail if the two lists differ.

Step 3 (State/Strategy) is not done, as planned. Also not done yet: the three copies of "the booking is paid" from the iteration 3 note still disagree ([`CAN_JOIN`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookingHistory.queries.ts#L40), [chat](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/chat/queries.ts#L49), [`REVIEWABLE_BOOKING`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/reviews/reviews.queries.ts#L15)). They should move into `lifecycle.ts` when session completion is built.

The slot rule was decided in favour of the checkout and slot editing rule: a booking holds its slot until it is cancelled, even if its reservation has expired and not yet been released. This is the rule the unique index `idx_booking_active_availability_slot` already enforces, so a check that says "free" can no longer be followed by a unique violation. The public profile used to show such a slot as free. It now hides it until the expired payment is released (the next checkout or booking check for it).

### 6.3. Switch Statements: a boolean flag and a scope object choose the query

**Location and evidence.** Two functions in `bookings.queries.ts` choose what to do based on a flag:

- [`finishAttempt(value, outcome, unattached = false)`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/bookings/bookings.queries.ts#L267-L293). The boolean selects the `WHERE` clause and also changes what `value` means: with `unattached = true` it is our payment id, otherwise a Stripe PaymentIntent id. The two exported wrappers ([`expireUnattachedPayment`, `markStripePaymentResult`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/bookings/bookings.queries.ts#L295-L304)) hide this from callers.
- [`findPendingStripePayments(scope)`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/bookings/bookings.queries.ts#L199-L230). [`PaymentScope`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/bookings/bookings.queries.ts#L192-L197) has three optional fields, and which ones are set picks one of three branches of a SQL `CASE` with seven positional parameters.

There is no `switch` keyword, but these are the signs of the smell: a function body that branches on a type code passed in by the caller, and a parameter whose meaning depends on another parameter. The seven positional parameters are also a **Long Parameter List**.

**Where it came from.** `PaymentScope` was added in [`52240db`](https://github.com/MESW-LES-2627/les-project-group-10/blob/52240db/backend/src/modules/bookings/bookings.queries.ts#L126-L130) to keep reconciliation of different checkouts apart (#43). The `unattached` flag of `finishAttempt` was added in [`72c0cdc`](https://github.com/MESW-LES-2627/les-project-group-10/blob/72c0cdc/backend/src/modules/bookings/bookings.queries.ts#L269) with checkout retries (#51).

**Design consequences.** A reader has to follow the flag to understand a parameter, and each new case makes the function longer. Nothing stops a caller from passing both `checkout` and `retrySlot`. This code is on the payment path, so a wrong branch could leave a slot held by the wrong student or mark a payment with the wrong outcome.

**Possible refactoring.**

1. **Replace Parameter with Explicit Methods** (Remove Flag Argument): split `findPendingStripePayments` into `findPendingPaymentsForStudent(studentId, bookingId?)`, `findExpiredPaymentsForCheckoutSlot(checkout)` and `findExpiredPaymentsForRetrySlot(studentId, bookingId)`, each with a plain `WHERE` clause and only the parameters it uses.
2. The same for `finishAttempt`: `findAttemptByIntent` and `findUnattachedExpiredAttempt`, followed by one `applyOutcome(client, attempt, outcome)` obtained with **Extract Method**. That is where `bookingStatusAfter` from 6.2 would be called.

_Expected improvement:_ each query is readable on its own, and invalid combinations can no longer be expressed. _Risk:_ these queries lock rows and run concurrently, so the split must keep the same locks (`FOR UPDATE OF b, p`) and the same transaction boundaries. _Behaviour to preserve and tests:_ the reconciliation results and race handling, covered by [`payments.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/tests/bookings/payments.test.ts), [`payment-result.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/tests/bookings/payment-result.test.ts) and the race tests in [`bookings.integration.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/tests/bookings/bookings.integration.test.ts#L254-L375).

**Implementation status.** Done. Issue [#79](https://github.com/MESW-LES-2627/les-project-group-10/issues/79), commit [`432efb7`](https://github.com/MESW-LES-2627/les-project-group-10/blob/432efb797e02f1923e6163e7a9d0e0f8a3faddb0/backend/src/modules/bookings/bookings.queries.ts#L196-L251) ([the outcome functions](https://github.com/MESW-LES-2627/les-project-group-10/blob/432efb797e02f1923e6163e7a9d0e0f8a3faddb0/backend/src/modules/bookings/bookings.queries.ts#L288-L331) in the same commit), [PR #89](https://github.com/MESW-LES-2627/les-project-group-10/pull/89).

- `findPendingStripePayments` was split into [`findPendingPaymentsForStudent`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L271-L278), [`findExpiredPaymentsForCheckoutSlot`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L280-L292) and [`findExpiredPaymentsForRetrySlot`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L294-L304). Each has a plain `WHERE` clause and only the parameters it uses.
- `finishAttempt` was split into [`findAttemptByIntent`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L352-L363), [`findUnattachedExpiredAttempt`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L365-L377) and [`applyOutcome`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L379-L395). The `unattached` flag is gone.
- [`PaymentScope`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L260-L263) is now a tagged union, so a caller can no longer pass both `checkout` and `retrySlot`. [`findPendingStripePayments`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L306-L315) is kept as a short `switch` on `scope.kind` that calls one of the three functions. This kept the change to its caller in `payments.ts` to one line.

### 6.4. Long Method: `createPendingBooking`

**Location and evidence.** [`createPendingBooking`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/bookings/bookings.queries.ts#L57-L131) is about 75 lines and does six things in a row:

1. It locks the idempotency key.
2. It replays an earlier request with the same key, or rejects the key if it is reused with different input.
3. It checks that the user is a student.
4. It loads the service and blocks booking your own session.
5. It locks the slot and checks that it is free.
6. It inserts the booking and its first payment, with the platform fee added.

The signs are its length, the number of separate concerns, and the fact that each step could be named in a few words, which is when Fowler suggests extracting it.

**Where it came from.** The method has been long since it was written in [`870c5c9`](https://github.com/MESW-LES-2627/les-project-group-10/blob/870c5c9/backend/src/modules/bookings/bookings.queries.ts#L9-L106) (Stripe checkout backend, #4), where it was about 100 lines. The idempotency lock came from the mock payment workflow in [`c82af49`](https://github.com/MESW-LES-2627/les-project-group-10/blob/c82af49/backend/src/modules/bookings/bookings.queries.ts#L14) (#4). Checkout retries reorganised it into its current shape in [`72c0cdc`](https://github.com/MESW-LES-2627/les-project-group-10/blob/72c0cdc/backend/src/modules/bookings/bookings.queries.ts#L57-L130) (#51).

**Design consequences.** Each step works and the method is tested. But to change one step you have to read all six, and two of them are known to change soon: the platform fee (scenario [4.1](#41-scenario-1-a-platform-fee-written-twice-iteration-1)) and the role check (6.1). The idempotency replay is the most delicate part of checkout, and today it can only be tested by calling the whole method.

**Possible refactoring.** A series of **Extract Method** steps, one per numbered step above, so the method reads as a list of what it does:

```ts
export async function createPendingBooking(client, userId, input) {
  await lockIdempotencyKey(client, input.idempotencyKey);
  const replayed = await findReplayedBooking(client, userId, input);
  if (replayed) return replayed;

  await requireStudent(client, userId); // shared with 6.1
  const service = await findBookableService(client, input.serviceId);
  rejectSelfBooking(service, userId);
  const slot = await lockFreeSlot(client, service, input.date, input.time);

  const bookingId = await insertBooking(client, userId, service, slot);
  await insertPayment(client, bookingId, chargeFor(service), 'eur', input.idempotencyKey);
  return bookingId;
}
```

`findBookableService`, `requireFreeSlot` and `insertPayment` are already separate functions, so this goes further in the same direction. `chargeFor(service)` is where the pricing module from scenario 4.1 would plug in.

_Expected improvement:_ each step can be read and changed alone, and the replay logic can get its own tests. _Risk:_ low, as long as every extracted function receives the same `client`, so all steps stay in one transaction and keep their locks in the same order. _Behaviour to preserve and tests:_ idempotent replays, rejection of a reused key, self booking and slot conflicts, all covered by [`bookings.integration.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/tests/bookings/bookings.integration.test.ts).

**Implementation status.** Done. Issue [#80](https://github.com/MESW-LES-2627/les-project-group-10/issues/80), commit [`9e0d1b3`](https://github.com/MESW-LES-2627/les-project-group-10/blob/9e0d1b3dda14a7d9c6faee1e916be0b07e689b4e/backend/src/modules/bookings/bookings.queries.ts#L155-L172), [PR #86](https://github.com/MESW-LES-2627/les-project-group-10/pull/86). It was planned together with the platform fee story ([#62](https://github.com/MESW-LES-2627/les-project-group-10/issues/62)), because both change this method.

- [`createPendingBooking`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L175-L198) now reads as the list of its steps: `lockIdempotencyKey`, `findReplayedBooking`, `requireStudent`, `findBookableService`, `rejectSelfBooking`, `lockFreeSlot`, `insertBooking`, then `insertPayment` with [`chargeFor`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L57-L60). Every step receives the same `client`, so they stay in one transaction.
- [`chargeFor`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L57-L60) is where the pricing module plugs in, as planned in scenario 4.1: it asks Pricing for the quote.
- [`requireStudent`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L123-L126) now calls `hasRole` from 6.1.
- [`findReplayedBooking`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/bookings/bookings.queries.ts#L91-L121) is exported and has its own tests (replay, rejection and a new key) in [`bookings.integration.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/tests/bookings/bookings.integration.test.ts).

### 6.5. Duplicated Code: the two admin list queries

**Location and evidence.** [`listStudents`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/admin/admin.queries.ts#L27-L49) and [`listMentors`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/admin/admin.queries.ts#L52-L74) are the same 22 lines twice. Both select the same five user columns, hide soft deleted users, order by `created_at DESC, id`, paginate with `LIMIT` and `OFFSET`, and run a second `COUNT(*)` query. They differ only in the role table (`student` or `mentor`) and in the name of the "also has the other role" column. Their row types [`StudentListRow` and `MentorListRow`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/src/modules/admin/admin.queries.ts#L4-L20) are also identical except for that one field.

**Where it came from.** Both functions were written together, as a copy, in [`4482f0c`](https://github.com/MESW-LES-2627/les-project-group-10/blob/4482f0c/backend/src/modules/admin/admin.queries.ts#L27-L74) (admin panel, #55).

**Design consequences.** The admin user list is still growing (searching, filtering by ban status, sorting are the obvious next requests). Each of those would have to be written twice, and the two lists could start to behave differently, for example if one forgets to hide soft deleted users. That rule matters: it keeps deleted accounts out of the admin panel.

**Possible refactoring.**

1. **Extract Method** on the shared SQL, giving `listUsersWithRole(roleTable, otherRoleTable, page, pageSize)`.
2. **Parameterize Method** so `listStudents` and `listMentors` become one line calls with their own role. The table names come from a fixed list in code, never from the request, so the query stays safe from SQL injection.
3. Merge the two row types into one `UserListRow` with an `alsoOtherRole` field, or keep the current field names by mapping them in the two wrappers so the API response does not change.

_Expected improvement:_ the listing rules exist once. _Risk:_ the response field names `alsoMentor` and `alsoStudent` are used by the frontend admin page, so step 3 must keep them or change the frontend in the same pull request. _Behaviour to preserve and tests:_ [`admin.integration.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/b3fdc7c1e77f94215255cc3888de906f1f427c0e/backend/tests/admin/admin.integration.test.ts#L123-L250) already checks the response shape, ordering, hiding of soft deleted users and pagination.

**Implementation status.** Done. Issue [#81](https://github.com/MESW-LES-2627/les-project-group-10/issues/81), commit [`a3a081b`](https://github.com/MESW-LES-2627/les-project-group-10/blob/a3a081b5f8950a1ba404c6449b033cf3201545cc/backend/src/modules/admin/admin.queries.ts#L39-L83), [PR #85](https://github.com/MESW-LES-2627/les-project-group-10/pull/85).

- [`listUsersWithRole(roleTable, otherRoleTable, page, pageSize)`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/admin/admin.queries.ts#L43-L72) holds the shared SQL. The role table names come from a fixed `'student' | 'mentor'` type in code, never from the request.
- [`listStudents`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/admin/admin.queries.ts#L74-L80) and [`listMentors`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/src/modules/admin/admin.queries.ts#L82-L89) are now short wrappers that rename the shared `alsoOtherRole` field. The response fields `alsoMentor` and `alsoStudent` are unchanged, so the frontend did not need to change.
- [`admin.integration.test.ts`](https://github.com/MESW-LES-2627/les-project-group-10/blob/iter-4/backend/tests/admin/admin.integration.test.ts) passed unchanged against the refactoring. The ban story later added the active ban reason to the shared query, and it only had to be written once.
