import { useState } from 'react';
import type { FormEvent } from 'react';
import { Star } from 'lucide-react';
import clsx from 'clsx';
import { ApiError } from '@/api/client';
import { submitReview } from '@/api/reviews';
import type { SessionReview } from '@/api/reviews';
import { Button, Textarea } from '@/components/ui';
import { REVIEW_MAX_LENGTH, validateReview } from '@/lib/review';
import type { ReviewFieldErrors } from '@/lib/review';

export interface SessionReviewFormProps {
  bookingId: string;
  mentorName: string;
  onSubmitted: (review: SessionReview) => void;
}

/**
 * Star rating (1–5) and written review for one completed, paid session.
 * The stars are a radio group, so they work with the keyboard and screen readers.
 */
export function SessionReviewForm({ bookingId, mentorName, onSubmitted }: SessionReviewFormProps) {
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [errors, setErrors] = useState<ReviewFieldErrors>({});
  const [formError, setFormError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    const found = validateReview(rating, comment);
    setErrors(found);
    setFormError(undefined);
    if (found.rating || found.comment || rating === null) return;

    setSubmitting(true);
    try {
      const { review } = await submitReview(bookingId, rating, comment.trim());
      onSubmitted(review);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'validation_error') {
        setErrors({ rating: error.fields.rating, comment: error.fields.comment });
      } else if (error instanceof ApiError && error.code === 'review_exists') {
        setFormError(
          'You have already reviewed this session. Refresh the page to see your review.',
        );
      } else if (error instanceof ApiError && error.status < 500) {
        setFormError(error.message);
      } else {
        setFormError('Could not send your review. Try again.');
      }
      setSubmitting(false);
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-5">
      <fieldset
        className="flex flex-col gap-2"
        aria-invalid={errors.rating ? true : undefined}
        aria-describedby={errors.rating ? 'review-rating-error' : undefined}
      >
        <legend className="mb-2 font-sans text-sm font-medium text-ink">
          How was your session with {mentorName}?
        </legend>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((value) => (
            <label key={value} className="cursor-pointer rounded-md p-1 has-focus-visible:ring-2">
              <input
                type="radio"
                name="rating"
                value={value}
                checked={rating === value}
                onChange={() => setRating(value)}
                className="sr-only"
              />
              <span className="sr-only">
                {value} {value === 1 ? 'star' : 'stars'}
              </span>
              <Star
                aria-hidden="true"
                className={clsx(
                  'size-7',
                  rating !== null && rating >= value ? 'fill-accent text-accent' : 'text-ink-muted',
                )}
              />
            </label>
          ))}
        </div>
        {errors.rating && (
          <p id="review-rating-error" role="alert" className="font-sans text-sm text-danger">
            {errors.rating}
          </p>
        )}
      </fieldset>

      <Textarea
        label="Your review"
        hint={`${comment.trim().length}/${REVIEW_MAX_LENGTH}`}
        value={comment}
        maxLength={REVIEW_MAX_LENGTH}
        onChange={(event) => setComment(event.target.value)}
        placeholder="What went well? What could be better?"
        error={errors.comment}
      />

      {formError && (
        <p role="alert" className="font-sans text-sm text-danger">
          {formError}
        </p>
      )}

      <Button type="submit" disabled={submitting} className="self-start">
        {submitting ? 'Sending…' : 'Submit review'}
      </Button>
    </form>
  );
}
