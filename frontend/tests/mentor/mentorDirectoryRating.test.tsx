import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { cleanup, screen, within } from '@testing-library/react';
import { MentorDirectory } from '@/components/mentors/MentorDirectory';
import { getMentors } from '@/api/mentors';
import type { Mentor } from '@/api/mentors';
import { renderWithProviders } from '../support/render';
import { fixtureQuote } from '../support/quote';

vi.mock('@/api/mentors', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/mentors')>()),
  getMentors: vi.fn(),
}));

function mentor(
  name: string,
  averageRating: number | null,
  { subject = 'Mathematics', reviewCount = averageRating === null ? 0 : 3 } = {},
): Mentor {
  return {
    id: name.toLowerCase().replace(/\s+/g, '-'),
    initials: name.slice(0, 2).toUpperCase(),
    avatarTone: 'primary',
    name,
    verified: false,
    headline: `${subject} tutor`,
    role: 'Tutor',
    rating: averageRating === null ? null : Math.round(averageRating * 10) / 10,
    averageRating,
    reviewCount,
    sessionCount: 0,
    location: 'Porto',
    languages: 'EN',
    replyTime: '',
    nextAvailable: '',
    subjects: [subject],
    skills: [],
    tags: [],
    bio: '',
    about: '',
    experience: [],
    services: [
      {
        id: `${name}-s`,
        title: 'Session',
        description: '',
        duration: '60 min',
        price: 20,
        quote: fixtureQuote(2000),
        availability: [],
      },
    ],
    posts: [],
    reviews: [],
  };
}

const MENTORS = [
  mentor('Ana Top', 4.8, { subject: 'Physics' }),
  mentor('Bruno Borderline', 4.45), // shown as 4.5, below 4.5
  mentor('Carla Good', 4.2),
  mentor('Diogo New', null),
  mentor('Eva Fair', 3.4, { subject: 'Physics' }),
];

// Names of the mentor cards on screen, in order (the name is each card's first paragraph).
function names() {
  return screen.queryAllByRole('article').map((card) => card.querySelector('p')?.textContent);
}

beforeEach(() => {
  vi.mocked(getMentors).mockResolvedValue(MENTORS);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

async function openDirectory() {
  renderWithProviders(<MentorDirectory />);
  await screen.findByText('Ana Top');
}

describe('mentor directory rating filter', () => {
  it('shows every mentor, including unrated ones, while no rating filter is active', async () => {
    await openDirectory();
    expect(names()).toEqual(['Ana Top', 'Bruno Borderline', 'Carla Good', 'Diogo New', 'Eva Fair']);
    expect(screen.getByText('All mentors (5)')).toBeInTheDocument();
  });

  it('filters on the unrounded average and excludes unrated mentors', async () => {
    const user = userEvent.setup();
    await openDirectory();

    await user.click(screen.getByRole('button', { name: '4.5+' }));
    expect(names()).toEqual(['Ana Top']);

    await user.click(screen.getByRole('button', { name: '4+' }));
    expect(names()).toEqual(['Ana Top', 'Bruno Borderline', 'Carla Good']);

    await user.click(screen.getByRole('button', { name: '3+' }));
    expect(names()).toEqual(['Ana Top', 'Bruno Borderline', 'Carla Good', 'Eva Fair']);
  });

  it('combines the rating filter with search and subject filters', async () => {
    const user = userEvent.setup();
    await openDirectory();

    await user.click(screen.getByRole('button', { name: '3+' }));
    await user.click(screen.getByText('Physics'));
    expect(names()).toEqual(['Ana Top', 'Eva Fair']);

    await user.type(screen.getByPlaceholderText(/Search by name/), 'eva');
    expect(names()).toEqual(['Eva Fair']);

    await user.click(screen.getByRole('button', { name: '4+' }));
    expect(names()).toEqual([]);
    expect(screen.getByText('No mentors match yet')).toBeInTheDocument();
  });

  it('restores otherwise matching mentors when the rating filter is cleared', async () => {
    const user = userEvent.setup();
    await openDirectory();

    await user.click(screen.getByText('Mathematics'));
    await user.click(screen.getByRole('button', { name: '4.5+' }));
    expect(names()).toEqual([]);

    await user.click(screen.getByRole('button', { name: /4\.5\+ rating/ }));
    expect(names()).toEqual(['Bruno Borderline', 'Carla Good', 'Diogo New']);
  });

  it('shows the rounded average and count, or an unrated state, on each card', async () => {
    await openDirectory();
    const card = (name: string) => within(screen.getByText(name).closest('article') as HTMLElement);

    expect(card('Bruno Borderline').getByText('4.5')).toBeInTheDocument();
    expect(card('Bruno Borderline').getByText('(3 reviews)')).toBeInTheDocument();
    expect(card('Diogo New').getByText('No reviews yet')).toBeInTheDocument();
    expect(card('Diogo New').queryByText(/\(0 reviews\)/)).not.toBeInTheDocument();
  });
});
