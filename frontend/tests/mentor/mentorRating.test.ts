import { describe, expect, it } from 'vitest';
import { toMentor } from '@/api/mentors';
import type { MentorProfileResponse } from '@/api/mentors';
import { formatRating, meetsMinimumRating, reviewCountLabel } from '@/lib/mentorRating';

const profile: MentorProfileResponse = {
  id: 'mentor-1',
  username: 'Ana Silva',
  headline: 'Tutor',
  bio: 'Bio',
  location: 'Porto',
  languages: ['PT'],
  linkedinUrl: '',
  skills: [],
  subjects: [],
  services: [],
};

describe('meetsMinimumRating', () => {
  it('includes every mentor, rated or not, while no rating filter is active', () => {
    expect(meetsMinimumRating({ averageRating: null }, 0)).toBe(true);
    expect(meetsMinimumRating({ averageRating: 1 }, 0)).toBe(true);
  });

  it('excludes unrated mentors while a rating filter is active', () => {
    expect(meetsMinimumRating({ averageRating: null }, 3)).toBe(false);
  });

  it('compares the unrounded average with the threshold', () => {
    // 4.45 is shown as 4.5 but is below 4.5
    expect(meetsMinimumRating({ averageRating: 4.45 }, 4.5)).toBe(false);
    expect(meetsMinimumRating({ averageRating: 4.5 }, 4.5)).toBe(true);
    expect(meetsMinimumRating({ averageRating: 14 / 3 }, 4.5)).toBe(true);
    expect(meetsMinimumRating({ averageRating: 3.999 }, 4)).toBe(false);
  });
});

describe('rating labels', () => {
  it('always shows one decimal place', () => {
    expect(formatRating(4)).toBe('4.0');
    expect(formatRating(4.7)).toBe('4.7');
    expect(formatRating(5)).toBe('5.0');
  });

  it('pluralizes the review count', () => {
    expect(reviewCountLabel(1)).toBe('1 review');
    expect(reviewCountLabel(12)).toBe('12 reviews');
  });
});

describe('toMentor ratings', () => {
  it('keeps the rounded and unrounded averages from the API', () => {
    expect(
      toMentor({ ...profile, rating: 4.7, averageRating: 14 / 3, reviewCount: 3 }),
    ).toMatchObject({ rating: 4.7, averageRating: 14 / 3, reviewCount: 3 });
  });

  it('has no rating when the mentor has no reviews', () => {
    expect(
      toMentor({ ...profile, rating: null, averageRating: null, reviewCount: 0 }),
    ).toMatchObject({ rating: null, averageRating: null, reviewCount: 0 });
  });

  it('treats an older response without review fields, or with a rating of 0, as unrated', () => {
    expect(toMentor(profile)).toMatchObject({ rating: null, averageRating: null, reviewCount: 0 });
    expect(toMentor({ ...profile, rating: 0, reviewCount: 0 })).toMatchObject({ rating: null });
  });
});
