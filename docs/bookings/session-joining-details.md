# Session joining details

## Dashboard

Mentors open a confirmed, paid session from **Mentor sessions** and save joining instructions, a meeting link, or both. The booked student opens **Details** under **Upcoming sessions** on their dashboard to read the instructions and follow the link. If the mentor has yet to add details, the paid student sees an empty state. Reloading shows the most recently saved values.

## API

The mentor session and student booking detail responses include `joining_details`. An eligible booking returns an object with nullable `instructions` and `meeting_url`. Ineligible bookings return `null`. Only the booked participants can read the details.

The booked mentor can replace both fields with `PUT /api/bookings/mentor-sessions/:bookingId/joining-details`. At least one field is required. Links use HTTP or HTTPS. Instructions allow up to 4,000 characters and links up to 2,048 characters. A rejected save keeps the previous values.

## Data and status

Details belong to one booking. Reading and saving them require a confirmed booking and a saved successful payment. Pending, unpaid, cancelled, and completed bookings do not expose the details. Payments use Stripe in test mode.
