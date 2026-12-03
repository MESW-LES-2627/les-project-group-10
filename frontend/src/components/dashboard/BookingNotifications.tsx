import { Bell } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  getBookingNotifications,
  markBookingNotificationRead,
  type BookingNotification,
} from '@/api/notifications';
import { formatHistoryDate } from '@/lib/bookingHistory';
import { getPusher, isPusherConfigured } from '@/lib/pusher';

export function BookingNotifications({ mentorId }: { mentorId: string }) {
  const panelId = useId();
  const headingId = useId();
  const bell = useRef<HTMLButtonElement>(null);
  const latestRequest = useRef({ latest: 0 });
  const mounted = useRef(false);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<BookingNotification[]>();
  const [loadError, setLoadError] = useState(false);
  const [readError, setReadError] = useState(false);
  const [opening, setOpening] = useState<string>();
  const unread = notifications?.filter((item) => item.read_at === null).length ?? 0;

  const refresh = useCallback(async () => {
    const request = ++latestRequest.current.latest;
    try {
      const result = await getBookingNotifications();
      if (request !== latestRequest.current.latest) return;
      setNotifications(result.notifications);
      setLoadError(false);
    } catch {
      if (request === latestRequest.current.latest) setLoadError(true);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    const requests = latestRequest.current;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) return refresh();
    });
    const pusher = isPusherConfigured() ? getPusher() : null;
    const channelName = `private-notifications-${mentorId}`;
    const channel = pusher?.subscribe(channelName);
    channel?.bind('notification:new', refresh);
    channel?.bind('pusher:subscription_succeeded', refresh);
    return () => {
      mounted.current = false;
      cancelled = true;
      requests.latest++;
      channel?.unbind('notification:new', refresh);
      channel?.unbind('pusher:subscription_succeeded', refresh);
      pusher?.unsubscribe(channelName);
    };
  }, [mentorId, refresh]);

  async function openSession(item: BookingNotification) {
    setOpening(item.booking_id);
    setReadError(false);
    try {
      if (item.read_at === null) await markBookingNotificationRead(item.booking_id);
      if (!mounted.current) return;
      setOpen(false);
      void refresh();
      void navigate(`/dashboard/mentor-sessions/${item.booking_id}`);
    } catch {
      if (mounted.current) setReadError(true);
    } finally {
      if (mounted.current) setOpening(undefined);
    }
  }

  return (
    <div
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          setOpen(false);
          bell.current?.focus();
        }
      }}
    >
      <button
        ref={bell}
        type="button"
        aria-label="Notifications"
        aria-expanded={open}
        aria-controls={panelId}
        className="relative flex size-10 items-center justify-center rounded-lg text-ink focus-visible:outline-2 focus-visible:outline-primary"
        onClick={() => {
          if (!open) void refresh();
          setOpen(!open);
        }}
      >
        <Bell className="size-5" aria-hidden="true" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-0 top-0 rounded-full bg-primary px-1.5 text-xs font-semibold text-white"
          >
            {unread}
          </span>
        )}
      </button>
      <span role="status" className="sr-only">
        {notifications &&
          `${unread} unread booking ${unread === 1 ? 'notification' : 'notifications'}`}
      </span>
      <section
        id={panelId}
        aria-labelledby={headingId}
        hidden={!open}
        className="absolute right-4 top-full max-h-[60vh] w-96 max-w-[calc(100vw-2rem)] overflow-auto rounded-xl border border-line bg-surface shadow-lg lg:right-8"
      >
        <h2 id={headingId} className="border-b border-line px-4 py-3 font-semibold text-ink">
          Notifications
        </h2>
        {loadError && (
          <p role="status" className="px-4 py-3 text-sm text-ink">
            Could not load notifications.{' '}
            <button type="button" className="underline" onClick={() => void refresh()}>
              Retry
            </button>
          </p>
        )}
        {readError && (
          <p role="status" className="px-4 py-3 text-sm text-ink">
            Could not mark the notification as read. Try again.
          </p>
        )}
        {!loadError && !notifications && (
          <p className="px-4 py-3 text-sm text-ink-muted">Loading notifications…</p>
        )}
        {notifications?.length === 0 && !loadError && (
          <p className="px-4 py-3 text-sm text-ink-muted">No booking notifications yet.</p>
        )}
        {!!notifications?.length && (
          <ul className="divide-y divide-line">
            {notifications.map((item) => (
              <li key={item.booking_id}>
                <button
                  type="button"
                  aria-disabled={opening !== undefined}
                  className="block w-full px-4 py-3 text-left hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                  onClick={() => {
                    if (!opening) void openSession(item);
                  }}
                >
                  <span className="block text-sm font-semibold text-ink">
                    {item.student_name} booked {item.service_title}
                  </span>
                  <span className="block text-sm text-ink-muted">
                    {formatHistoryDate(item.scheduled_at)}
                    {item.read_at === null && ' · Unread'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
