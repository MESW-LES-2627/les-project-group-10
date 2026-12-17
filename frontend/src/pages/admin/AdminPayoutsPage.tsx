import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { apiGet, apiPost } from '@/api/client';
import { useAuth } from '@/auth/useAuth';
import { Button } from '@/components/ui';
import { DashboardLayout } from '@/layouts/DashboardLayout';

type Session = {
  bookingId: string;
  mentorId: string;
  mentorName: string;
  serviceTitle: string;
  scheduledAt: string;
  amountCents: number;
  currency: string;
};
type RecordItem = {
  id: string;
  mentorName: string;
  currency: string;
  amountCents: string;
  paymentDate: string;
  reference: string;
  sessions: Session[];
};
type Data = { pending: Session[]; history: RecordItem[] };
const money = (amount: number, currency: string) =>
  new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(amount / 100);
const date = (value: string) =>
  new Date(value).toLocaleDateString('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });

export default function AdminPayoutsPage() {
  const { user } = useAuth();
  const [data, setData] = useState<Data | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [paymentDate, setPaymentDate] = useState('');
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const load = useCallback(async () => {
    const result = await apiGet<Data>('/api/admin/payouts');
    setData(result);
    const pendingIds = new Set(result.pending.map((session) => session.bookingId));
    setSelected((previous) => previous.filter((id) => pendingIds.has(id)));
  }, []);
  useEffect(() => {
    if (!user?.isAdmin) return;
    let cancelled = false;
    apiGet<Data>('/api/admin/payouts')
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load payouts. Please try again.');
      });
    return () => {
      cancelled = true;
    };
  }, [user?.isAdmin]);
  if (!user?.isAdmin) return <Navigate to="/dashboard" replace />;
  const groups =
    data?.pending.reduce<Record<string, Session[]>>((all, session) => {
      const key = `${session.mentorId}:${session.currency}`;
      (all[key] ??= []).push(session);
      return all;
    }, {}) ?? {};
  const chosen = data?.pending.filter((session) => selected.includes(session.bookingId)) ?? [];
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setSuccess(false);
    try {
      await apiPost('/api/admin/payouts', { bookingIds: selected, paymentDate, reference });
      setSelected([]);
      setReference('');
      setPaymentDate('');
      setSuccess(true);
      await load();
    } catch {
      setError(
        'Could not record the payout. Check the date and reference, then refresh the list and try again.',
      );
      await load().catch(() => {});
    } finally {
      setSaving(false);
    }
  }
  return (
    <DashboardLayout title="Mentor payouts">
      <div className="flex max-w-6xl flex-col gap-6 px-4 py-6 lg:px-8 lg:py-8">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-ink">
            Mentor payouts
          </h1>
          <p className="mt-2 text-ink-soft">
            Track amounts owed and record payments made outside the platform. Recording a payout
            does not transfer money.
          </p>
        </div>
        {error && (
          <div role="alert" className="rounded-2xl bg-canvas p-4 text-ink">
            <p>{error}</p>
            <button
              className="underline"
              type="button"
              onClick={() => {
                setError('');
                load().catch(() => setError('Could not load payouts. Please try again.'));
              }}
            >
              Refresh list
            </button>
          </div>
        )}
        {success && (
          <p role="status" className="rounded-2xl bg-primary-soft p-4">
            Payout recorded.
          </p>
        )}
        {!data ? (
          <p role="status">Loading payouts…</p>
        ) : (
          <>
            <section className="rounded-[20px] border border-line bg-surface p-5 lg:p-7">
              <h2 className="text-xl font-semibold">Pending sessions</h2>
              {Object.keys(groups).length === 0 && (
                <p className="mt-4 text-ink-soft">No pending sessions.</p>
              )}
              {Object.entries(groups).map(([key, sessions]) => (
                <div key={key} className="mt-5 border-t border-line pt-4">
                  <h3 className="font-semibold">
                    {sessions[0].mentorName} ·{' '}
                    {money(
                      sessions.reduce((sum, s) => sum + s.amountCents, 0),
                      sessions[0].currency,
                    )}{' '}
                    pending
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="mt-2 w-full min-w-[640px] text-left text-sm">
                      <thead>
                        <tr className="text-ink-muted">
                          <th className="p-2">Select</th>
                          <th className="p-2">Booking</th>
                          <th className="p-2">Session date</th>
                          <th className="p-2">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sessions.map((s) => (
                          <tr key={s.bookingId} className="border-t border-line">
                            <td className="p-2">
                              <input
                                type="checkbox"
                                aria-label={`Select booking ${s.bookingId}`}
                                checked={selected.includes(s.bookingId)}
                                disabled={
                                  chosen.length > 0 &&
                                  !selected.includes(s.bookingId) &&
                                  (chosen[0].mentorId !== s.mentorId ||
                                    chosen[0].currency !== s.currency)
                                }
                                onChange={(e) =>
                                  setSelected(
                                    e.target.checked
                                      ? [...selected, s.bookingId]
                                      : selected.filter((id) => id !== s.bookingId),
                                  )
                                }
                              />
                            </td>
                            <td className="p-2">
                              {s.serviceTitle}
                              <br />
                              <span className="font-mono text-xs text-ink-muted">
                                {s.bookingId}
                              </span>
                            </td>
                            <td className="p-2">{date(s.scheduledAt)}</td>
                            <td className="p-2">
                              {money(s.amountCents, s.currency)} ({s.currency.toUpperCase()})
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
              {data.pending.length > 0 && (
                <form
                  onSubmit={submit}
                  className="mt-6 flex flex-wrap items-end gap-4 border-t border-line pt-5"
                >
                  <p className="w-full text-sm text-ink-soft">
                    Select sessions for one mentor and currency.{' '}
                    {chosen.length > 0 &&
                      `${chosen.length} selected · ${money(
                        chosen.reduce((sum, s) => sum + s.amountCents, 0),
                        chosen[0].currency,
                      )}`}
                  </p>
                  <label className="flex flex-col gap-1 text-sm font-medium">
                    Payment date
                    <input
                      required
                      type="date"
                      max={new Date().toISOString().slice(0, 10)}
                      value={paymentDate}
                      onChange={(e) => setPaymentDate(e.target.value)}
                      className="rounded-lg border border-line bg-surface p-2"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-medium">
                    Payment reference
                    <input
                      required
                      maxLength={500}
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      className="rounded-lg border border-line bg-surface p-2"
                    />
                  </label>
                  <Button type="submit" disabled={saving || !selected.length || !reference.trim()}>
                    {saving ? 'Saving…' : 'Record payout'}
                  </Button>
                </form>
              )}
            </section>
            <section className="rounded-[20px] border border-line bg-surface p-5 lg:p-7">
              <h2 className="text-xl font-semibold">Recorded payouts</h2>
              {data.history.length === 0 ? (
                <p className="mt-4 text-ink-soft">No payouts recorded yet.</p>
              ) : (
                data.history.map((p) => (
                  <div key={p.id} className="mt-4 border-t border-line pt-4">
                    <p className="font-semibold">
                      {p.mentorName} · {money(Number(p.amountCents), p.currency)}
                    </p>
                    <p className="text-sm text-ink-soft">
                      Paid {date(p.paymentDate)} · Reference: {p.reference}
                    </p>
                    <ul className="mt-2 text-sm text-ink-soft">
                      {p.sessions.map((s) => (
                        <li key={s.bookingId}>
                          {s.serviceTitle} · {date(s.scheduledAt)} ·{' '}
                          {money(s.amountCents, p.currency)} ·{' '}
                          <span className="font-mono text-xs break-all">{s.bookingId}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </section>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
