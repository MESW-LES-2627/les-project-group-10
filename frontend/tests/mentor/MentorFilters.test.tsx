import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { fireEvent, screen } from '@testing-library/react';
import { MentorFilters } from '@/components/mentors/MentorFilters';
import type { MentorFiltersState } from '@/components/mentors/MentorFilters';
import type { MentorSearchOptions } from '@/api/mentors';
import { renderWithProviders } from '../support/render';

const baseState: MentorFiltersState = { subjects: [], languages: [] };

const options: MentorSearchOptions = {
  subjects: [
    { name: 'Mathematics', count: 3 },
    { name: 'Software Engineering', count: 5 },
  ],
  languages: [
    { name: 'English', count: 6 },
    { name: 'Portuguese', count: 4 },
  ],
  // €5.00 to €60.00: outside the old hardcoded €10–€50.
  priceRangeCents: { min: 500, max: 6000 },
};

function renderFilters(overrides: Partial<Parameters<typeof MentorFilters>[0]> = {}) {
  const props = {
    options,
    state: baseState,
    onChange: vi.fn(),
    onReset: vi.fn(),
    ...overrides,
  };
  renderWithProviders(<MentorFilters {...props} />);
  return props;
}

describe('MentorFilters', () => {
  it('offers the subjects and languages it was given, with their counts', () => {
    renderFilters();

    expect(screen.getByText('Mathematics')).toBeInTheDocument();
    expect(screen.getByText('Software Engineering')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'English' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Portuguese' })).toBeInTheDocument();
  });

  it('only offers languages from the data, not a built-in list', () => {
    renderFilters({
      options: { ...options, languages: [{ name: 'Klingon', count: 1 }] },
    });

    expect(screen.getByRole('button', { name: 'Klingon' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Spanish' })).not.toBeInTheDocument();
  });

  it('has no rating filter', () => {
    renderFilters();

    expect(screen.queryByText('Minimum rating')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '4.5+' })).not.toBeInTheDocument();
  });

  it('shows a loading note until the options arrive', () => {
    renderFilters({ options: null });

    expect(screen.getByRole('status')).toHaveTextContent('Loading filters…');
    expect(screen.queryByText('Subject area')).not.toBeInTheDocument();
  });

  it('reports a change when the user selects a subject', async () => {
    const { onChange } = renderFilters();

    await userEvent.click(screen.getByText('Mathematics'));

    expect(onChange).toHaveBeenCalledWith({ ...baseState, subjects: ['Mathematics'] });
  });

  it('reports a change when the user deselects a language', async () => {
    const { onChange } = renderFilters({
      state: { ...baseState, languages: ['English', 'Portuguese'] },
    });

    await userEvent.click(screen.getByRole('button', { name: 'English' }));

    expect(onChange).toHaveBeenCalledWith({ ...baseState, languages: ['Portuguese'] });
  });

  describe('price slider', () => {
    it('spans the real price range, rounded out to the step', () => {
      renderFilters();

      const min = screen.getByLabelText('Price per session minimum');
      const max = screen.getByLabelText('Price per session maximum');
      // €5.00 to €60.00 in the data: the slider covers exactly that, in €5 steps.
      expect(min).toHaveAttribute('min', '5');
      expect(max).toHaveAttribute('max', '60');
      // Nothing chosen yet: both handles at the ends, so no mentor is hidden.
      expect(min).toHaveValue('5');
      expect(max).toHaveValue('60');
    });

    it('is hidden while no mentor has a price', () => {
      renderFilters({ options: { ...options, priceRangeCents: null } });

      expect(screen.queryByText('Price per session')).not.toBeInTheDocument();
    });

    it('reports prices in cents when a handle moves away from an end', () => {
      const { onChange } = renderFilters();

      fireEvent.change(screen.getByLabelText('Price per session maximum'), {
        target: { value: '20' },
      });

      expect(onChange).toHaveBeenCalledWith({ ...baseState, priceMax: 2000 });
    });

    it('reports no limit when a handle goes back to its end', () => {
      const { onChange } = renderFilters({ state: { ...baseState, priceMax: 2000 } });

      fireEvent.change(screen.getByLabelText('Price per session maximum'), {
        target: { value: '60' },
      });

      expect(onChange).toHaveBeenCalledWith({ ...baseState, priceMax: undefined });
    });

    it('shows a chosen price range on the handles', () => {
      renderFilters({ state: { ...baseState, priceMin: 1000, priceMax: 3000 } });

      expect(screen.getByLabelText('Price per session minimum')).toHaveValue('10');
      expect(screen.getByLabelText('Price per session maximum')).toHaveValue('30');
    });
  });

  it('calls onReset when the reset button is clicked', async () => {
    const { onReset } = renderFilters();

    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));

    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
