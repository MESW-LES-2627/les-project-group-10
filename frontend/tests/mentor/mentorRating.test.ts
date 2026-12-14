import { describe, expect, it } from 'vitest';
import { toMentor } from '@/api/mentors';
import type { MentorProfileResponse } from '@/api/mentors';
import { formatRating, reviewCountLabel } from '@/lib/mentorRating';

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
