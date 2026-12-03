import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { submitReview } from '@/api/reviews';
import { SessionReviewForm } from '@/components/dashboard/SessionReviewForm';
import { renderWithProviders } from '../support/render';

vi.mock('@/api/reviews', () => ({ submitReview: vi.fn() }));

const saved = { id: 'review-1', rating: 4, comment: 'Clear', created_at: '2026-07-01T10:00:00Z' };

function renderForm() {
  const onSubmitted = vi.fn();
  renderWithProviders(
    <SessionReviewForm
      bookingId="booking-1"
      mentorName="Mentor da Silva"
      onSubmitted={onSubmitted}
    />,
  );
  return onSubmitted;
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('SessionReviewForm', () => {
  it('sends the chosen rating and trimmed review, then reports the saved review', async () => {
    vi.mocked(submitReview).mockResolvedValue({ review: saved });
    const onSubmitted = renderForm();
    const user = userEvent.setup();

    await user.click(screen.getByRole('radio', { name: '4 stars' }));
    await user.type(screen.getByLabelText('Your review'), '  Clear explanations  ');
    await user.click(screen.getByRole('button', { name: 'Submit review' }));

    expect(submitReview).toHaveBeenCalledWith('booking-1', 4, 'Clear explanations');
    expect(onSubmitted).toHaveBeenCalledWith(saved);
  });

  it('shows clear messages and sends nothing when the rating or text is missing', async () => {
    const onSubmitted = renderForm();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Submit review' }));
    expect(screen.getByText('Choose a rating from 1 to 5')).toBeInTheDocument();
    expect(screen.getByText('Write a short review')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Your review'), '    ');
    await user.click(screen.getByRole('radio', { name: '5 stars' }));
    await user.click(screen.getByRole('button', { name: 'Submit review' }));
    expect(screen.queryByText('Choose a rating from 1 to 5')).not.toBeInTheDocument();
    expect(screen.getByText('Write a short review')).toBeInTheDocument();

    expect(submitReview).not.toHaveBeenCalled();
    expect(onSubmitted).not.toHaveBeenCalled();
  });

  it('explains when the session was already reviewed, for example from another tab', async () => {
    vi.mocked(submitReview).mockRejectedValue(
      new ApiError(409, 'You have already reviewed this session', 'review_exists'),
    );
    const onSubmitted = renderForm();
    const user = userEvent.setup();

    await user.click(screen.getByRole('radio', { name: '3 stars' }));
    await user.type(screen.getByLabelText('Your review'), 'Fine');
    await user.click(screen.getByRole('button', { name: 'Submit review' }));

    expect(
      await screen.findByText(/You have already reviewed this session\. Refresh the page/),
    ).toBeInTheDocument();
    expect(onSubmitted).not.toHaveBeenCalled();
  });

  it('shows field messages returned by the server', async () => {
    vi.mocked(submitReview).mockRejectedValue(
      new ApiError(400, 'Invalid input', 'validation_error', { comment: 'Write a short review' }),
    );
    renderForm();
    const user = userEvent.setup();

    await user.click(screen.getByRole('radio', { name: '2 stars' }));
    await user.type(screen.getByLabelText('Your review'), 'Ok');
    await user.click(screen.getByRole('button', { name: 'Submit review' }));

    expect(await screen.findByText('Write a short review')).toBeInTheDocument();
  });

  it('shows the server message when the booking cannot be reviewed', async () => {
    vi.mocked(submitReview).mockRejectedValue(
      new ApiError(409, 'Only paid sessions can be reviewed', 'booking_not_paid'),
    );
    renderForm();
    const user = userEvent.setup();

    await user.click(screen.getByRole('radio', { name: '1 star' }));
    await user.type(screen.getByLabelText('Your review'), 'Hmm');
    await user.click(screen.getByRole('button', { name: 'Submit review' }));

    expect(await screen.findByText('Only paid sessions can be reviewed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit review' })).toBeEnabled();
  });
});
