// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { getMentorById } from '@/api/mentors';
import type { Mentor } from '@/api/mentors';
import { useAuth } from '@/auth/useAuth';
import type { AuthContextValue } from '@/auth/authContext';
import { router } from '@/routes/router';

vi.mock('@stripe/stripe-js', () => ({ loadStripe: async () => null }));
vi.mock('@/auth/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/api/mentors', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/mentors')>()),
  getMentorById: vi.fn(),
}));

const mentor: Mentor = {
  id: 'mentor-a',
  name: 'Jane Doe',
  initials: 'JD',
  avatarTone: 'primary',
  verified: false,
  headline: 'Tutor',
  role: 'Tutor',
  rating: 4.5,
  averageRating: 4.5,
  reviewCount: 2,
  sessionCount: 0,
  location: 'Porto',
  languages: 'English',
  replyTime: '',
  nextAvailable: '',
  subjects: [],
  skills: [],
  tags: [],
  bio: '',
  about: '',
  experience: [],
  services: [],
  posts: [],
  reviews: [
    {
      id: 'r2',
      authorInitials: 'RC',
      authorName: 'Rui Costa',
      date: 'Thu, 2 Jul 2026',
      rating: 4,
      comment: 'Helpful',
    },
    {
      id: 'r1',
      authorInitials: 'AS',
      authorName: 'Ana Silva',
      date: 'Wed, 1 Jul 2026',
      rating: 5,
      comment: 'Excellent',
    },
  ],
};

function open() {
  render(
    <RouterProvider
      router={createMemoryRouter(router.routes, { initialEntries: ['/mentors/mentor-a'] })}
    />,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(useAuth).mockReturnValue({ user: null, loading: false } as unknown as AuthContextValue);
});
afterEach(cleanup);

describe('mentor profile reviews', () => {
  it('shows a signed-out visitor the average rating and every review with its date', async () => {
    vi.mocked(getMentorById).mockResolvedValue(mentor);
    open();

    const reviews = await screen.findByText('Based on 2 reviews from completed sessions');
    const section = within(reviews.closest('section') as HTMLElement);
    expect(section.getByText('4.5')).toBeInTheDocument();
    expect(section.getByRole('img', { name: 'Rated 4.5 out of 5' })).toBeInTheDocument();
    expect(section.getByText('Thu, 2 Jul 2026')).toBeInTheDocument();
    // Each review's stars are announced to screen readers too.
    expect(section.getByRole('img', { name: '4 out of 5 stars' })).toBeInTheDocument();
    expect(section.getByRole('img', { name: '5 out of 5 stars' })).toBeInTheDocument();
    expect(section.getByText('Rui Costa')).toBeInTheDocument();
    expect(section.getByText('Helpful')).toBeInTheDocument();
    expect(section.getByText('Ana Silva')).toBeInTheDocument();
    expect(section.getByText('Excellent')).toBeInTheDocument();
  });

  it('shows an unrated state without a made-up rating or count', async () => {
    vi.mocked(getMentorById).mockResolvedValue({
      ...mentor,
      rating: null,
      averageRating: null,
      reviewCount: 0,
      reviews: [],
    });
    open();

    // Once in the header and once in the reviews section.
    expect(await screen.findAllByText('No reviews yet')).toHaveLength(2);
    expect(screen.queryByText('0.0')).not.toBeInTheDocument();
    expect(screen.queryByText(/0 reviews/)).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /out of 5$/ })).not.toBeInTheDocument();
  });

  it('shows the rounded average and review count in the profile header', async () => {
    vi.mocked(getMentorById).mockResolvedValue({
      ...mentor,
      rating: 4,
      averageRating: 4,
      reviewCount: 1,
    });
    open();

    expect(await screen.findByText('· 1 review')).toBeInTheDocument();
    expect(screen.getAllByText('4.0').length).toBeGreaterThan(0);
  });
});
