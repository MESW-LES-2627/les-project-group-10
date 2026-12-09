import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { MentorSearchResultCard } from '@/components/mentors/MentorSearchResultCard';
import type { Mentor } from '@/api/mentors';
import { renderWithProviders } from '../support/render';
import { fixtureQuote } from '../support/quote';

function buildMentor(overrides: Partial<Mentor> = {}): Mentor {
  return {
    id: 'mentor-1',
    initials: 'JD',
    avatarTone: 'primary',
    name: 'Jane Doe',
    verified: true,
    headline: 'Senior Software Engineer',
    role: 'Mentor',
    rating: 4.9,
    averageRating: 4.9,
    reviewCount: 12,
    sessionCount: 30,
    location: 'Porto',
    languages: 'English',
    replyTime: '1 hour',
    nextAvailable: 'Tomorrow',
    subjects: ['Software Engineering'],
    skills: ['TypeScript'],
    tags: [],
    bio: 'Helping engineers land their first job.',
    about: 'About',
    experience: [],
    services: [
      {
        id: 's1',
        title: 'Mock Interview',
        description: 'Practice',
        duration: '60 min',
        price: 30,
        quote: fixtureQuote(3000),
        availability: [],
      },
      {
        id: 's2',
        title: 'CV Review',
        description: 'Feedback',
        duration: '30 min',
        price: 15,
        quote: fixtureQuote(1500),
        availability: [],
      },
    ],
    posts: [],
    reviews: [],
    ...overrides,
  };
}

describe('MentorSearchResultCard', () => {
  it('renders the mentor name, headline, and lowest price', () => {
    renderWithProviders(<MentorSearchResultCard mentor={buildMentor()} />);

    expect(screen.getByText('Jane Doe')).toBeInTheDocument();
    expect(screen.getByText('Senior Software Engineer')).toBeInTheDocument();
    expect(screen.getByText('€15')).toBeInTheDocument();
  });

  it('shows the rounded average with one decimal and the review count', () => {
    renderWithProviders(
      <MentorSearchResultCard
        mentor={buildMentor({ rating: 4, averageRating: 4, reviewCount: 1 })}
      />,
    );

    expect(screen.getByText('4.0')).toBeInTheDocument();
    expect(screen.getByText('(1 review)')).toBeInTheDocument();
  });

  it('shows an unrated state instead of a rating of 0', () => {
    renderWithProviders(
      <MentorSearchResultCard
        mentor={buildMentor({ rating: null, averageRating: null, reviewCount: 0 })}
      />,
    );

    expect(screen.getByText('No reviews yet')).toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
    expect(screen.queryByText(/0 reviews/)).not.toBeInTheDocument();
  });

  it('lets a signed-out visitor open the profile, but asks them to sign in to book', () => {
    renderWithProviders(<MentorSearchResultCard mentor={buildMentor()} />);

    expect(screen.getByRole('link', { name: 'View profile' })).toHaveAttribute(
      'href',
      '/mentors/mentor-1',
    );
    expect(screen.getByRole('link', { name: 'Book session' }).getAttribute('href')).toMatch(
      /^\/login\?next=/,
    );
  });
});
