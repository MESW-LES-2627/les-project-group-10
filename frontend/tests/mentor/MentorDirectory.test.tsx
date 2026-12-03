import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MentorDirectory } from '@/components/mentors/MentorDirectory';
import { getMentors } from '@/api/mentors';
import type { Mentor } from '@/api/mentors';
import { renderWithProviders } from '../support/render';

vi.mock('@/api/mentors', () => ({
  getMentors: vi.fn(),
}));

function buildMentor(overrides: Partial<Mentor> = {}): Mentor {
  return {
    id: 'mentor-1',
    initials: 'AS',
    avatarTone: 'primary',
    name: 'Ana Silva',
    verified: false,
    headline: 'Staff Software Engineer',
    role: 'Staff Software Engineer',
    rating: null,
    averageRating: null,
    reviewCount: 0,
    sessionCount: 0,
    location: 'Porto, Portugal',
    languages: 'Portuguese, English',
    replyTime: '',
    nextAvailable: '',
    subjects: ['Software Engineering'],
    skills: ['React'],
    tags: [],
    bio: 'Helps students prepare for software interviews.',
    about: 'Helps students prepare for software interviews.',
    experience: [],
    services: [
      {
        id: 's1',
        title: 'Mock interview',
        description: 'Practice coding interview',
        duration: '60 min',
        price: 25,
        availability: [],
      },
    ],
    posts: [],
    reviews: [],
    ...overrides,
  };
}

describe('MentorDirectory', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('shows newly registered mentors even when their service fee is below €10 or above €50', async () => {
    vi.mocked(getMentors).mockResolvedValue([
      buildMentor(),
      buildMentor({
        id: 'mentor-new',
        initials: 'DR',
        name: 'DEBABRATA ROY',
        headline: 'Full-stack Mentor',
        services: [
          {
            id: 's-new',
            title: 'Mentor call',
            description: '1:1 mentoring call',
            duration: '60 min',
            price: 1.02,
            availability: [],
          },
        ],
      }),
    ]);

    renderWithProviders(<MentorDirectory />);

    expect(await screen.findByText('DEBABRATA ROY')).toBeInTheDocument();
    expect(screen.getByText('€1.02')).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText('Search by name, skill, subject or service');
    await userEvent.type(searchInput, 'DEBABRATA');

    expect(screen.getByText('DEBABRATA ROY')).toBeInTheDocument();
    expect(screen.queryByText('Ana Silva')).not.toBeInTheDocument();
  });
});
