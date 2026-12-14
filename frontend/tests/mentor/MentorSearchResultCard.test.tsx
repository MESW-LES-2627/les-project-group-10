import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { MentorSearchResultCard } from '@/components/mentors/MentorSearchResultCard';
import type { MentorSearchResult } from '@/api/mentors';
import { renderWithProviders } from '../support/render';

function buildResult(overrides: Partial<MentorSearchResult> = {}): MentorSearchResult {
  return {
    id: 'mentor-1',
    name: 'Jane Doe',
    headline: 'Senior Software Engineer',
    subjects: ['Software Engineering', 'Databases'],
    skills: ['TypeScript', 'React'],
    languages: ['English', 'Portuguese'],
    startingPriceCents: 1500,
    ...overrides,
  };
}

describe('MentorSearchResultCard', () => {
  it('renders the name, headline, subjects, skills, languages and starting price', () => {
    renderWithProviders(<MentorSearchResultCard mentor={buildResult()} />);

    expect(screen.getByText('Jane Doe')).toBeInTheDocument();
    expect(screen.getByText('Senior Software Engineer')).toBeInTheDocument();
    expect(screen.getByText('Software Engineering · Databases')).toBeInTheDocument();
    expect(screen.getByText('English, Portuguese')).toBeInTheDocument();
    expect(screen.getByText('TypeScript')).toBeInTheDocument();
    expect(screen.getByText('From')).toBeInTheDocument();
    expect(screen.getByText('€15')).toBeInTheDocument();
  });

  it('shows prices that are not whole euros with cents', () => {
    renderWithProviders(
      <MentorSearchResultCard mentor={buildResult({ startingPriceCents: 102 })} />,
    );

    expect(screen.getByText('€1.02')).toBeInTheDocument();
  });

  it('says there are no active services instead of a price when there is none', () => {
    renderWithProviders(
      <MentorSearchResultCard mentor={buildResult({ startingPriceCents: null })} />,
    );

    expect(screen.getByText('None active')).toBeInTheDocument();
    expect(screen.queryByText('From')).not.toBeInTheDocument();
  });

  it('lets a signed-out visitor open the profile, but asks them to sign in to book', () => {
    renderWithProviders(<MentorSearchResultCard mentor={buildResult()} />);

    expect(screen.getByRole('link', { name: 'View profile' })).toHaveAttribute(
      'href',
      '/mentors/mentor-1',
    );
    expect(screen.getByRole('link', { name: 'Book session' }).getAttribute('href')).toMatch(
      /^\/login\?next=/,
    );
  });
});
