import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MentorDirectory } from '@/components/mentors/MentorDirectory';
import { getMentors } from '@/api/mentors';
import type { Mentor } from '@/api/mentors';
import { renderWithProviders } from '../support/render';
import { fixtureQuote } from '../support/quote';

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
        quote: fixtureQuote(2500),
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
            quote: fixtureQuote(102),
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

  describe('results heading', () => {
    const twoMentors = () => [
      buildMentor(),
      buildMentor({ id: 'mentor-2', name: 'Bruno Costa', subjects: ['Mathematics'] }),
    ];

    it('lists every mentor as "All mentors" while no search or filter is applied', async () => {
      vi.mocked(getMentors).mockResolvedValue(twoMentors());
      renderWithProviders(<MentorDirectory />);

      expect(await screen.findByText('All mentors (2)')).toBeInTheDocument();
      expect(screen.getByText('Ana Silva')).toBeInTheDocument();
      expect(screen.getByText('Bruno Costa')).toBeInTheDocument();
      expect(screen.queryByText(/match(es)? your search/)).not.toBeInTheDocument();
    });

    it('shows the match count once a filter is applied, and goes back when it is cleared', async () => {
      const user = userEvent.setup();
      vi.mocked(getMentors).mockResolvedValue(twoMentors());
      renderWithProviders(<MentorDirectory />);
      await screen.findByText('All mentors (2)');

      await user.click(screen.getByText('Mathematics'));
      expect(screen.getByText('1 mentor matches your search')).toBeInTheDocument();
      expect(screen.queryByText('Ana Silva')).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Clear all' }));
      expect(screen.getByText('All mentors (2)')).toBeInTheDocument();
    });

    it('treats search text as a search, but not whitespace alone', async () => {
      const user = userEvent.setup();
      vi.mocked(getMentors).mockResolvedValue(twoMentors());
      renderWithProviders(<MentorDirectory />);
      await screen.findByText('All mentors (2)');

      const searchInput = screen.getByPlaceholderText('Search by name, skill, subject or service');
      await user.type(searchInput, '   ');
      expect(screen.getByText('All mentors (2)')).toBeInTheDocument();

      await user.type(searchInput, 'zzz');
      expect(screen.getByText('0 mentors match your search')).toBeInTheDocument();
      expect(screen.getByText('No mentors match yet')).toBeInTheDocument();
    });
  });

  it('shows a loading state instead of an empty result while mentors load', async () => {
    vi.mocked(getMentors).mockReturnValue(new Promise(() => {}));
    renderWithProviders(<MentorDirectory />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading mentors…');
    expect(screen.queryByText('No mentors match yet')).not.toBeInTheDocument();
    expect(screen.queryByText(/match(es)? your search/)).not.toBeInTheDocument();
  });

  it('shows an error with Retry when loading fails, and loads again on Retry', async () => {
    const user = userEvent.setup();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(getMentors)
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce([buildMentor()]);
    renderWithProviders(<MentorDirectory />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load mentors');
    expect(screen.queryByText('No mentors match yet')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Ana Silva')).toBeInTheDocument();
    expect(screen.getByText('All mentors (1)')).toBeInTheDocument();
    expect(getMentors).toHaveBeenCalledTimes(2);
  });
});
