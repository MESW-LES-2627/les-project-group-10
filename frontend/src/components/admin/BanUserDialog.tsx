import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { banUser, MAX_BAN_REASON_LENGTH, unbanUser } from '@/api/admin';
import { Button, Textarea } from '@/components/ui';

export type BanAction = 'ban' | 'unban';

export interface BanUserDialogProps {
  action: BanAction;
  user: { id: string; username: string };
  /** Called after the API confirmed the change. The caller reloads the list. */
  onDone: () => void;
  onCancel: () => void;
}

/**
 * Asks the admin to confirm a ban (with a required reason) or an unban, then calls the API.
 * Nothing in the list changes until the API succeeds: on failure the dialog stays open and
 * shows the error.
 */
export function BanUserDialog({ action, user, onDone, onCancel }: BanUserDialogProps) {
  const titleId = useId();
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reasonError, setReasonError] = useState<string>();
  const [error, setError] = useState<string>();

  // Escape closes the dialog, unless a request is in flight.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !submitting) onCancel();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onCancel, submitting]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(undefined);
    setReasonError(undefined);
    if (action === 'ban' && !reason.trim()) {
      setReasonError('Reason is required');
      return;
    }
    setSubmitting(true);
    try {
      if (action === 'ban') await banUser(user.id, reason.trim());
      else await unbanUser(user.id);
      onDone();
    } catch (caught) {
      if (caught instanceof ApiError && caught.fields.reason) setReasonError(caught.fields.reason);
      else if (caught instanceof ApiError) setError(caught.message);
      else setError('Could not reach the server. Check your connection and try again.');
      setSubmitting(false);
    }
  }

  const isBan = action === 'ban';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={submit}
        className="flex w-full max-w-md flex-col gap-5 rounded-[20px] bg-surface p-6"
      >
        <div className="flex flex-col gap-1.5">
          <h2 id={titleId} className="font-display text-xl font-bold text-ink">
            {isBan ? `Ban ${user.username}?` : `Unban ${user.username}?`}
          </h2>
          <p className="font-sans text-sm text-ink-soft">
            {isBan
              ? 'They will be signed out on their next request and cannot sign in until unbanned.'
              : 'They will be able to sign in again and use the features of their roles.'}
          </p>
        </div>

        {isBan && (
          <Textarea
            label="Reason"
            hint={`${reason.length}/${MAX_BAN_REASON_LENGTH}`}
            maxLength={MAX_BAN_REASON_LENGTH}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            error={reasonError}
            disabled={submitting}
            autoFocus
          />
        )}

        {error && (
          <p role="alert" className="font-sans text-sm text-danger">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outlined"
            size="md"
            onClick={onCancel}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button type="submit" size="md" disabled={submitting}>
            {submitting ? 'Saving…' : isBan ? 'Ban user' : 'Unban user'}
          </Button>
        </div>
      </form>
    </div>
  );
}
