import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { getMentorSession, saveJoiningDetails } from '@/api/bookingHistory';
import type { JoiningDetails, MentorSession } from '@/api/bookingHistory';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/useAuth';
import { Button, Input, Textarea, buttonVariants } from '@/components/ui';
import { DashboardLayout } from '@/layouts/DashboardLayout';
import {
  bookingStatusLabels,
  formatHistoryDate,
  formatSessionPaymentStatus,
} from '@/lib/bookingHistory';

type SessionResult =
  { session: MentorSession & { joining_details: JoiningDetails | null } } | { error: string };

export default function MentorSessionDetailsPage() {
  const { bookingId } = useParams();
  const { user } = useAuth();

  return (
    <DashboardLayout title="Session details">
      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 lg:px-8">
        <Link
          to="/dashboard/mentor-sessions"
          className="flex w-fit items-center gap-2 text-sm text-secondary"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Back to mentor sessions
        </Link>
        <h1 className="font-display text-3xl font-bold text-ink">Session details</h1>
        {bookingId && user?.isMentor ? (
          <SessionDetails key={`${user.id}:${bookingId}`} bookingId={bookingId} />
        ) : (
          <p role="alert" className="font-sans text-sm text-danger">
            Session not found.
          </p>
        )}
      </main>
    </DashboardLayout>
  );
}

const sectionClass = 'flex flex-col gap-4 rounded-[20px] border border-line bg-surface p-5 sm:p-7';

function SessionDetails({ bookingId }: { bookingId: string }) {
  const [result, setResult] = useState<SessionResult>();

  useEffect(() => {
    let cancelled = false;
    getMentorSession(bookingId)
      .then((session) => {
        if (!cancelled) setResult(session);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setResult({
          error:
            error instanceof ApiError && error.status === 404
              ? 'Session not found.'
              : 'Could not load this session. Refresh the page to try again.',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [bookingId]);

  if (!result) return <p className="text-sm text-ink-muted">Loading session…</p>;
  if ('error' in result) {
    return (
      <p role="alert" className="font-sans text-sm text-danger">
        {result.error}
      </p>
    );
  }

  const { session } = result;
  const canOpenChat = session.status === 'confirmed' && session.payment_status === 'succeeded';
  return (
    <>
      <section className={sectionClass}>
        <h2 className="font-display text-2xl font-semibold break-words text-ink">
          {session.service_title}
        </h2>
        <dl className="grid gap-4 font-sans text-sm break-words text-ink sm:grid-cols-2 [&_dt]:text-ink-muted">
          <div>
            <dt>Student</dt>
            <dd>{session.student_name}</dd>
          </div>
          <div>
            <dt>Scheduled for</dt>
            <dd>
              <time dateTime={session.scheduled_at}>{formatHistoryDate(session.scheduled_at)}</time>
            </dd>
          </div>
          <div>
            <dt>Duration</dt>
            <dd>{session.duration_minutes} minutes</dd>
          </div>
          <div>
            <dt>Booking status</dt>
            <dd>{bookingStatusLabels[session.status]}</dd>
          </div>
          <div>
            <dt>Payment status</dt>
            <dd>{formatSessionPaymentStatus(session.payment_status)}</dd>
          </div>
          {session.fee_cents != null && (
            <div>
              <dt>Platform fee</dt>
              <dd>€{(session.fee_cents / 100).toFixed(2)}</dd>
            </div>
          )}
        </dl>
        {canOpenChat && (
          <Link
            to={`/dashboard/bookings/${session.id}/chat`}
            className={buttonVariants({ variant: 'primary', size: 'md', className: 'w-fit' })}
          >
            Open chat
          </Link>
        )}
      </section>
      {session.joining_details && (
        <JoiningDetailsForm bookingId={bookingId} initialDetails={session.joining_details} />
      )}
    </>
  );
}

function JoiningDetailsForm({
  bookingId,
  initialDetails,
}: {
  bookingId: string;
  initialDetails: JoiningDetails;
}) {
  const [draft, setDraft] = useState(initialDetails);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string>();
  const [fields, setFields] = useState<Record<string, string>>({});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaved(false);
    setError(undefined);
    setFields({});
    try {
      const result = await saveJoiningDetails(bookingId, draft);
      setDraft(result.joining_details);
      setSaved(true);
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'validation_error') {
        setFields(failure.fields);
      } else {
        setError(
          failure instanceof ApiError && failure.status === 409
            ? failure.message
            : 'Could not save joining details. Try again.',
        );
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="joining-details" className={sectionClass}>
      <h2 id="joining-details" className="font-display text-2xl font-semibold text-ink">
        Joining details
      </h2>
      <p className="font-sans text-sm text-ink-soft">
        Add instructions, a meeting link, or both for your student.
      </p>
      <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        <Textarea
          label="Joining instructions"
          value={draft.instructions ?? ''}
          maxLength={4000}
          disabled={saving}
          error={fields.instructions}
          onChange={(event) => {
            setDraft({ ...draft, instructions: event.target.value });
            setFields({ ...fields, instructions: '' });
            setSaved(false);
          }}
        />
        <Input
          label="Meeting link"
          type="url"
          value={draft.meeting_url ?? ''}
          maxLength={2048}
          disabled={saving}
          error={fields.meeting_url}
          onChange={(event) => {
            setDraft({ ...draft, meeting_url: event.target.value });
            setFields({ ...fields, meeting_url: '' });
            setSaved(false);
          }}
        />
        {error && (
          <p role="alert" className="font-sans text-sm text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </Button>
          <span role="status" className="font-sans text-sm text-ink-soft">
            {saved && 'Joining details saved.'}
          </span>
        </div>
      </form>
    </section>
  );
}
