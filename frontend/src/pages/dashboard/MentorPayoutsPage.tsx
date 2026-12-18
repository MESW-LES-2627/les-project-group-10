import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, Wallet } from 'lucide-react';
import { ApiError } from '@/api/client';
import { getMentorPayouts } from '@/api/mentorPayouts';
import type { MentorPayoutRecord, MentorPayoutsSummary } from '@/api/mentorPayouts';
import { useAuth } from '@/auth/useAuth';
import { Button } from '@/components/ui';
import { DashboardLayout } from '@/layouts/DashboardLayout';
import {
  formatPayoutAmount,
  formatPayoutCurrency,
  formatPayoutDate,
  payoutStatusLabels,
} from '@/lib/mentorPayouts';

export default function MentorPayoutsPage() {
  const { user } = useAuth();

  return (
    <DashboardLayout title="Payouts">
      <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-8 lg:px-8">
        <h1 className="font-display text-3xl font-bold text-ink">Payouts</h1>
        {user?.isMentor ? (
          <MentorPayoutsContent key={user.id} />
        ) : (
          <p role="alert" className="font-sans text-sm text-danger">
            Only mentors can view payouts.
          </p>
        )}
      </main>
    </DashboardLayout>
  );
}

function MentorPayoutsContent() {
  const [summary, setSummary] = useState<MentorPayoutsSummary | null>(null);
  const [loadError, setLoadError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getMentorPayouts()
      .then((data) => {
        if (cancelled) return;
        setSummary(data);
        setLoadError('');
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(
          error instanceof ApiError ? error.message : 'Could not load your payouts. Try again.',
        );
      })
      .finally(() => {
        if (!cancelled) setRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  function handleRefresh() {
    setRefreshing(true);
    setLoadError('');
    setAttempt((value) => value + 1);
  }

  if (!summary && loadError) {
    return (
      <div className="flex flex-col items-start gap-4 rounded-[20px] border border-line bg-surface p-6">
        <p role="alert" className="font-sans text-sm text-danger">
          {loadError}
        </p>
        <Button onClick={handleRefresh}>Retry loading</Button>
      </div>
    );
  }

  if (!summary) {
    return (
      <p role="status" className="font-sans text-sm text-ink-muted">
        Loading payouts…
      </p>
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="font-sans text-sm text-ink-soft">
          Completed sessions with successful payments. Amounts reflect your originally agreed
          session fee excluding the platform fee.
        </p>
        <Button
          variant="outlined"
          size="md"
          icon={<RefreshCw aria-hidden="true" className="size-4" />}
          disabled={refreshing}
          onClick={handleRefresh}
        >
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </Button>
      </div>

      {loadError && (
        <p role="alert" className="font-sans text-sm text-danger">
          {loadError}
        </p>
      )}

      <section aria-label="Payout summary" className="grid gap-4 sm:grid-cols-2">
        {summary.totalsByCurrency.map((total) => (
          <div key={total.currency} className="contents">
            <SummaryCard
              label="Pending total"
              amount={formatPayoutAmount(total.pendingTotalCents, total.currency)}
              detail={`${total.pendingCount} ${total.pendingCount === 1 ? 'session' : 'sessions'} awaiting payout`}
              accent="pending"
            />
            <SummaryCard
              label="Paid total"
              amount={formatPayoutAmount(total.paidTotalCents, total.currency)}
              detail={`${total.paidCount} ${total.paidCount === 1 ? 'session' : 'sessions'} paid out`}
              accent="paid"
            />
          </div>
        ))}
      </section>

      <section
        aria-labelledby="completed-payouts-heading"
        className="flex flex-col gap-4 rounded-[20px] border border-line bg-surface p-5 sm:p-7"
      >
        <h2 id="completed-payouts-heading" className="font-display text-2xl font-semibold text-ink">
          Completed sessions
        </h2>
        {summary.payouts.length === 0 ? (
          <div className="flex flex-col items-start gap-2 rounded-2xl bg-canvas px-5 py-6">
            <p className="inline-flex items-center gap-2 font-sans text-sm font-medium text-ink">
              <Wallet aria-hidden="true" className="size-4 text-ink-muted" />
              No eligible completed sessions yet.
            </p>
            <p className="font-sans text-sm text-ink-soft">
              Completed sessions with successful payments will appear here with their payout status.
            </p>
          </div>
        ) : (
          <ol role="list" className="divide-y divide-line">
            {summary.payouts.map((payout) => (
              <PayoutRow key={payout.bookingId} payout={payout} />
            ))}
          </ol>
        )}
      </section>
    </>
  );
}

function SummaryCard({
  label,
  amount,
  detail,
  accent,
}: {
  label: string;
  amount: string;
  detail: string;
  accent: 'pending' | 'paid';
}) {
  return (
    <div className="flex flex-col gap-1 rounded-[20px] border border-line bg-surface p-5">
      <p className="font-sans text-xs font-medium uppercase tracking-wide text-ink-muted">
        {label}
      </p>
      <p
        className={
          accent === 'pending'
            ? 'font-display text-3xl font-bold text-ink'
            : 'font-display text-3xl font-bold text-primary'
        }
      >
        {amount}
      </p>
      <p className="font-sans text-xs text-ink-soft">{detail}</p>
    </div>
  );
}

function PayoutRow({ payout }: { payout: MentorPayoutRecord }) {
  const isPaid = payout.payoutStatus === 'paid';
  const currencyCode = formatPayoutCurrency(payout.currency);

  return (
    <li className="flex flex-col gap-4 py-5 first:pt-2 last:pb-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Link
            to={`/dashboard/mentor-sessions/${payout.bookingId}`}
            className="font-display text-lg font-semibold text-ink hover:underline"
          >
            {payout.serviceTitle}
          </Link>
          <p className="font-sans text-sm text-ink-soft">{payout.studentName}</p>
        </div>

        <span
          className={
            isPaid
              ? 'inline-flex items-center rounded-full bg-primary-soft px-3 py-1 font-sans text-xs font-semibold text-primary'
              : 'inline-flex items-center rounded-full bg-canvas px-3 py-1 font-sans text-xs font-semibold text-ink'
          }
        >
          {payoutStatusLabels[payout.payoutStatus]}
        </span>
      </div>

      <dl className="grid gap-3 rounded-xl bg-canvas px-4 py-3 font-sans text-xs text-ink-soft sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-ink-muted">Booking reference</dt>
          <dd className="mt-0.5 break-all font-mono text-ink">{payout.bookingId}</dd>
        </div>
        <div>
          <dt className="text-ink-muted">Session date</dt>
          <dd className="mt-0.5 font-medium text-ink">
            <time dateTime={payout.scheduledAt}>{formatPayoutDate(payout.scheduledAt)}</time>
          </dd>
        </div>
        <div>
          <dt className="text-ink-muted">Amount owed</dt>
          <dd className="mt-0.5 font-semibold text-ink">
            {formatPayoutAmount(payout.amountOwedCents, payout.currency)}
          </dd>
        </div>
        <div>
          <dt className="text-ink-muted">Currency</dt>
          <dd className="mt-0.5 font-medium text-ink">{currencyCode}</dd>
        </div>
        {isPaid && payout.paidOutAt && (
          <div className="sm:col-span-2">
            <dt className="text-ink-muted">Paid on</dt>
            <dd className="mt-0.5 font-medium text-ink">
              <time dateTime={payout.paidOutAt}>{formatPayoutDate(payout.paidOutAt)}</time>
            </dd>
          </div>
        )}
        {isPaid && payout.payoutReference && (
          <div className="sm:col-span-2">
            <dt className="text-ink-muted">Payout reference</dt>
            <dd className="mt-0.5 break-all font-mono text-ink">{payout.payoutReference}</dd>
          </div>
        )}
      </dl>
    </li>
  );
}
