import { describe, expect, it } from 'vitest';
import type { Mentor } from '@/api/mentors';
import {
  DEFAULT_MENTOR_FILTERS,
  lowestServicePrice,
  matchesMentorFilters,
  matchesMentorSearch,
} from '@/lib/mentorSearch';
import { fixtureQuote } from '../support/quote';

function buildMentor(overrides: Partial<Mentor> = {}): Mentor {
  return {
    id: 'mentor-1',
    initials: 'JD',
    avatarTone: 'primary',
    name: 'Jane Doe',
    verified: true,
    headline: 'Engineer',
    role: 'Mentor',
    rating: 5,
    averageRating: 5,
    reviewCount: 1,
    sessionCount: 1,
    location: 'Porto',
    languages: 'English',
    replyTime: '1 hour',
    nextAvailable: 'Today',
    subjects: ['Software Engineering'],
    skills: ['TypeScript', 'React'],
    tags: [],
    bio: 'Bio',
    about: 'About',
    experience: [],
    services: [
      {
        id: 's1',
        title: 'Mock Interview',
        description: 'Practice interview sessions',
        duration: '60',
        price: 30,
        quote: fixtureQuote(3000),
        availability: [],
      },
    ],
    posts: [],
    reviews: [],
    ...overrides,
  };
}

describe('matchesMentorSearch', () => {
  it('matches everything on an empty query', () => {
    expect(matchesMentorSearch(buildMentor(), '')).toBe(true);
    expect(matchesMentorSearch(buildMentor(), '   ')).toBe(true);
  });

  it('matches case-insensitively', () => {
    expect(matchesMentorSearch(buildMentor(), 'JANE')).toBe(true);
    expect(matchesMentorSearch(buildMentor(), 'typescript')).toBe(true);
  });

  it('returns false when a query word matches nothing', () => {
    expect(matchesMentorSearch(buildMentor(), 'python')).toBe(false);
  });

  it('requires every query word to match', () => {
    expect(matchesMentorSearch(buildMentor(), 'jane python')).toBe(false);
    expect(matchesMentorSearch(buildMentor(), 'jane react')).toBe(true);
  });
});

describe('matchesMentorFilters', () => {
  it('includes mentors priced below €10 or above €50 under default filters', () => {
    const lowPriceMentor = buildMentor({
      name: 'Debabrata Roy',
      services: [
        {
          id: 's-low',
          title: 'Mentor call',
          description: 'Intro chat',
          duration: '60 min',
          price: 1.02,
          quote: fixtureQuote(102),
          availability: [],
        },
      ],
    });
    const highPriceMentor = buildMentor({
      services: [
        {
          id: 's-high',
          title: 'Architecture review',
          description: 'Deep dive',
          duration: '60 min',
          price: 80,
          quote: fixtureQuote(8000),
          availability: [],
        },
      ],
    });

    expect(matchesMentorFilters(lowPriceMentor, '', DEFAULT_MENTOR_FILTERS)).toBe(true);
    expect(matchesMentorFilters(lowPriceMentor, 'debabrata', DEFAULT_MENTOR_FILTERS)).toBe(true);
    expect(matchesMentorFilters(highPriceMentor, '', DEFAULT_MENTOR_FILTERS)).toBe(true);
  });

  it('excludes mentors outside narrowed price bounds', () => {
    const lowPriceMentor = buildMentor({
      services: [
        {
          id: 's-low',
          title: 'Mentor call',
          description: 'Intro chat',
          duration: '60 min',
          price: 1.02,
          quote: fixtureQuote(102),
          availability: [],
        },
      ],
    });
    const highPriceMentor = buildMentor({
      services: [
        {
          id: 's-high',
          title: 'Architecture review',
          description: 'Deep dive',
          duration: '60 min',
          price: 80,
          quote: fixtureQuote(8000),
          availability: [],
        },
      ],
    });

    expect(
      matchesMentorFilters(lowPriceMentor, '', { ...DEFAULT_MENTOR_FILTERS, priceMin: 5 }),
    ).toBe(false);
    expect(
      matchesMentorFilters(highPriceMentor, '', { ...DEFAULT_MENTOR_FILTERS, priceMax: 45 }),
    ).toBe(false);
  });

  it('handles mentors with no active services cleanly', () => {
    const noServicesMentor = buildMentor({ services: [] });
    expect(lowestServicePrice(noServicesMentor)).toBeNull();
    expect(matchesMentorFilters(noServicesMentor, '', DEFAULT_MENTOR_FILTERS)).toBe(true);
    expect(
      matchesMentorFilters(noServicesMentor, '', { ...DEFAULT_MENTOR_FILTERS, priceMin: 5 }),
    ).toBe(false);
  });

  it('matches full language names as stored in the database', () => {
    const mentor = buildMentor({ languages: 'Portuguese, English' });
    expect(
      matchesMentorFilters(mentor, '', { ...DEFAULT_MENTOR_FILTERS, languages: ['Portuguese'] }),
    ).toBe(true);
    expect(
      matchesMentorFilters(mentor, '', { ...DEFAULT_MENTOR_FILTERS, languages: ['Spanish'] }),
    ).toBe(false);
  });
});
