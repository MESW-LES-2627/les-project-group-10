import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { Button, Input } from '@/components/ui';
import { DashboardLayout } from '@/layouts/DashboardLayout';
import { getPlatformFee, updatePlatformFee } from '@/api/admin';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/useAuth';
import { formatFeePercent, parseFeePercent } from '@/lib/platformFee';

/**
 * Admin-only platform settings. For now that is the platform fee, a percentage of the session
 * price. The page shows the stored value and only changes it after the backend accepts the new
 * one. Hiding this page from other users is only a convenience: the API enforces the access rule.
 */
export default function AdminSettingsPage() {
  const { user } = useAuth();
  const isAdmin = user?.isAdmin ?? false;
  const [stored, setStored] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloads, setReloads] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  useEffect(() => {
    // Non-admins are redirected below, so there is nothing to load.
    if (!isAdmin) return;
    let cancelled = false;
    getPlatformFee()
      .then(({ feePercent }) => {
        if (cancelled) return;
        setStored(feePercent);
        setText(String(feePercent));
      })
      .catch((cause: unknown) => {
        console.error('Could not load the platform fee:', cause);
        if (!cancelled) setLoadFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // `reloads` only exists to run this effect again when the admin presses Retry.
  }, [isAdmin, reloads]);

  if (!isAdmin) return <Navigate to="/dashboard" replace />;

  function retry() {
    setLoading(true);
    setLoadFailed(false);
    setReloads((count) => count + 1);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaved('');
    const parsed = parseFeePercent(text);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setError('');
    setSaving(true);
    try {
      const result = await updatePlatformFee(parsed.feePercent);
      setStored(result.feePercent);
      setText(String(result.feePercent));
      setSaved(`Platform fee saved: ${formatFeePercent(result.feePercent)} of the session price.`);
    } catch (cause) {
      console.error('Could not save the platform fee:', cause);
      setError(
        cause instanceof ApiError && cause.fields.feePercent
          ? cause.fields.feePercent
          : 'Could not save the platform fee. The fee has not changed. Try again.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <DashboardLayout title="Settings">
      <div className="flex max-w-3xl flex-col gap-6 px-4 py-6 lg:px-8 lg:py-8">
        <div className="flex flex-col gap-1.5">
          <h1 className="font-display text-3xl font-bold tracking-tight text-ink">Settings</h1>
          <p className="font-sans text-base text-ink-soft">
            Platform settings that apply to every booking made after you save them.
          </p>
        </div>

        <section
          aria-labelledby="platform-fee-heading"
          className="flex flex-col gap-5 rounded-[20px] border border-line bg-surface p-5 lg:p-7"
        >
          <div className="flex flex-col gap-1">
            <h2
              id="platform-fee-heading"
              className="font-display text-2xl font-semibold tracking-tight text-ink"
            >
              Platform fee
            </h2>
            <p className="font-sans text-sm text-ink-soft">
              A percentage of the session price, added on top of it. The mentor still receives the
              full session price. Bookings that were already paid keep the fee they were charged.
            </p>
          </div>

          {loading ? (
            <p role="status" className="font-sans text-sm text-ink-muted">
              Loading the platform fee…
            </p>
          ) : loadFailed || stored === null ? (
            <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl bg-canvas p-5">
              <p className="font-sans text-sm font-semibold text-ink">
                Could not load the platform fee
              </p>
              <Button type="button" variant="outlined" size="md" onClick={retry}>
                Retry
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
              <p className="font-sans text-sm text-ink-soft">
                Current platform fee:{' '}
                <strong data-testid="current-fee" className="font-semibold text-ink">
                  {formatFeePercent(stored)}
                </strong>
              </p>
              <div className="max-w-xs">
                <Input
                  label="Platform fee (%)"
                  type="text"
                  inputMode="decimal"
                  value={text}
                  error={error}
                  onChange={(event) => {
                    setText(event.target.value);
                    setError('');
                    setSaved('');
                  }}
                />
              </div>
              {saved && (
                <p role="status" className="font-sans text-sm font-medium text-ink">
                  {saved}
                </p>
              )}
              <Button type="submit" variant="blue" size="md" disabled={saving} className="w-fit">
                {saving ? 'Saving…' : 'Save platform fee'}
              </Button>
            </form>
          )}
        </section>
      </div>
    </DashboardLayout>
  );
}
