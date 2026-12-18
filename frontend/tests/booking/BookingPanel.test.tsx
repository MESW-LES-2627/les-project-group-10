import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { screen } from '@testing-library/react';
import { BookingPanel } from '@/components/mentors/BookingPanel';
import type { MentorService } from '@/api/mentors';
import { renderWithProviders } from '../support/render';
import { fixtureQuote } from '../support/quote';

const services: MentorService[] = [
  {
    id: 's1',
    title: 'Mock Interview',
    description: 'Practice',
    duration: '60 min',
    price: 30,
    quote: fixtureQuote(3000),
    availability: [{ date: '2024-01-08', times: ['09:00', '10:00'] }],
  },
  {
    id: 's2',
    title: 'CV Review',
    description: 'Feedback',
    duration: '30 min',
    price: 15,
    quote: fixtureQuote(1500),
    availability: [{ date: '2024-01-08', times: ['09:00', '10:00'] }],
  },
];

describe('BookingPanel', () => {
  it('renders the selected service and the total with the platform fee', () => {
    renderWithProviders(
      <BookingPanel
        service={services[0]!}
        date=""
        time=""
        onDateChange={vi.fn()}
        onTimeChange={vi.fn()}
        onContinue={vi.fn()}
      />,
    );

    expect(screen.getByText('Mock Interview')).toBeInTheDocument();
    expect(screen.getByText('Session fee')).toBeInTheDocument();
    expect(screen.getByText('€30.00')).toBeInTheDocument();
    expect(screen.getByText('Platform fee')).toBeInTheDocument();
    expect(screen.getByText('€1.50')).toBeInTheDocument();
    expect(screen.getByText('Total')).toBeInTheDocument();
    expect(screen.getByText('€31.50')).toBeInTheDocument();
  });

  it('shows the fee and total the backend quoted, not a fixed fee', () => {
    const service: MentorService = {
      ...services[0]!,
      price: 30,
      quote: fixtureQuote(3000, 360),
    };
    renderWithProviders(
      <BookingPanel
        service={service}
        date=""
        time=""
        onDateChange={vi.fn()}
        onTimeChange={vi.fn()}
        onContinue={vi.fn()}
      />,
    );

    expect(screen.getByText('€30.00')).toBeInTheDocument();
    expect(screen.getByText('€3.60')).toBeInTheDocument();
    expect(screen.getByText('€33.60')).toBeInTheDocument();
    expect(screen.queryByText('€1.50')).not.toBeInTheDocument();
  });

  it('updates the displayed total when a different service is selected', () => {
    const { rerender } = renderWithProviders(
      <BookingPanel
        service={services[0]!}
        date=""
        time=""
        onDateChange={vi.fn()}
        onTimeChange={vi.fn()}
        onContinue={vi.fn()}
      />,
    );

    expect(screen.getByText('€31.50')).toBeInTheDocument();

    rerender(
      <BookingPanel
        service={services[1]!}
        date=""
        time=""
        onDateChange={vi.fn()}
        onTimeChange={vi.fn()}
        onContinue={vi.fn()}
      />,
    );

    expect(screen.queryByText('€31.50')).not.toBeInTheDocument();
    expect(screen.getByText('€16.50')).toBeInTheDocument();
  });

  it('lets the user pick an open day and a time slot', async () => {
    const onDateChange = vi.fn();
    const onTimeChange = vi.fn();
    renderWithProviders(
      <BookingPanel
        service={services[0]!}
        date="2024-01-08"
        time=""
        onDateChange={onDateChange}
        onTimeChange={onTimeChange}
        onContinue={vi.fn()}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: '09:00' }));
    expect(onTimeChange).toHaveBeenCalledWith('09:00');

    const dayButton = screen.getByText('8').closest('button');
    expect(dayButton).not.toBeNull();
    await userEvent.click(dayButton!);
    expect(onDateChange).toHaveBeenCalledWith('2024-01-08');
  });

  it('disables the continue button until both a date and a time are chosen', () => {
    renderWithProviders(
      <BookingPanel
        service={services[0]!}
        date=""
        time=""
        onDateChange={vi.fn()}
        onTimeChange={vi.fn()}
        onContinue={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /continue to payment/i })).toBeDisabled();
  });

  it('enables the continue button once a date and time are chosen', () => {
    renderWithProviders(
      <BookingPanel
        service={services[0]!}
        date="2024-01-08"
        time="09:00"
        onDateChange={vi.fn()}
        onTimeChange={vi.fn()}
        onContinue={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /continue to payment/i })).toBeEnabled();
  });
});
