# Paid booking notifications

Mentors can open the bell in the dashboard to see new paid bookings. Each entry shows the student, service, and session time in Lisbon. Select an entry to mark it as read and open the mentor session details.

The backend saves one notification when it confirms a booking after verifying a successful Stripe test payment. Pending, failed, and expired payments do not create notifications. The feature starts with new confirmations.

The bell uses the same Pusher connection as chat. A private event tells the mentor's dashboard to fetch the latest notifications. PostgreSQL keeps the history and read status. Opening the bell or reconnecting fetches any missed updates.

Live delivery starts after the backend saves the confirmation. If the student leaves checkout before the backend verifies the payment, a later booking request needs to verify it first.

![Mentor notification panel showing an unread paid booking](mentor-notifications.png)
