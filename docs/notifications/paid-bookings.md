# Paid booking notifications

Mentors can open the bell in the dashboard to see new paid bookings. Each entry shows the student, service, and session time in Lisbon. Select an entry to mark it as read and open the mentor session details.

The backend saves one notification when it confirms a booking after verifying a successful Stripe test payment. Mentors receive notifications only for confirmed bookings. The feature starts with new confirmations.

The bell uses the same Pusher connection as chat. A private event tells the mentor's dashboard to fetch the latest notifications. PostgreSQL keeps the history and read status. Opening the bell or reconnecting fetches any missed updates.

Live delivery starts after the backend saves the confirmation. If the student leaves checkout before the backend verifies the payment, a later booking request needs to verify it first.

![Mentor notification panel showing an unread paid booking](mentor-notifications.png)

## Student payment notifications

Students can open the same dashboard bell to see confirmed bookings, failed payments, and expired reservations. Each notification identifies the service and session time. Selecting one marks it as read and opens the booking details, including the payment attempts. The notification history and read states are saved in the database.

Each completed payment attempt has its own notification, so a failed attempt and a later successful retry both remain visible. Notifications start with outcomes recorded after this feature is deployed. An expired reservation is recorded when the app next checks the booking. Live updates use the existing private Pusher channel; opening the bell reloads the history if an update was missed.
