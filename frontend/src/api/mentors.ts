import { apiGet, apiPost, apiPut, ApiError } from './client';
import { getInitials, tagsFromSkills, mentorBioExcerpt } from '@/lib/mentorProfile';
import { estimateReadTime, formatPostDate, postExcerpt } from '@/lib/mentorPosts';
import { formatReviewDate } from '@/lib/review';
import { MENTOR_PAGE_SIZE, searchParamsFromState } from '@/lib/mentorSearch';
import type { MentorSearchState } from '@/lib/mentorSearch';
import type { AvatarTone, TagTone } from '@/components/ui';

/**
 * What booking this service costs, as worked out by the backend: the service price, the
 * platform fee on top of it, and the total Stripe charges. All amounts are in cents.
 */
export interface ServiceQuote {
  servicePriceCents: number;
  feeCents: number;
  totalCents: number;
}

export interface MentorService {
  id: string;
  title: string;
  description: string;
  duration: string;
  price: number;
  quote: ServiceQuote;
  availability: MentorAvailability[];
}

export interface MentorExperience {
  title: string;
  period: string;
  kind: 'work' | 'study';
}

export interface MentorPost {
  id: string;
  category: string;
  title: string;
  excerpt: string;
  body?: string;
  readTime: string;
  published: string;
  publishedAt?: string;
  updatedAt?: string;
}

export interface MentorAvailability {
  date: string;
  times: string[];
}

export interface MentorReview {
  id: string;
  authorInitials: string;
  authorName: string;
  date: string;
  rating: number;
  comment: string;
}

export interface MentorTag {
  label: string;
  tone: TagTone;
}

export interface Mentor {
  id: string;
  initials: string;
  avatarTone: AvatarTone;
  name: string;
  verified: boolean;
  headline: string;
  role: string;
  /** Average rounded to one decimal place; null while the mentor has no reviews. */
  rating: number | null;
  /** Unrounded average, used by the minimum-rating filter; null without reviews. */
  averageRating: number | null;
  reviewCount: number;
  sessionCount: number;
  location: string;
  languages: string;
  replyTime: string;
  nextAvailable: string;
  subjects: string[];
  skills: string[];
  tags: MentorTag[];
  bio: string;
  about: string;
  experience: MentorExperience[];
  services: MentorService[];
  posts: MentorPost[];
  reviews: MentorReview[];
}

/** A search result card: what `GET /api/mentors` returns for each matching mentor. */
export interface MentorSearchResult {
  id: string;
  name: string;
  headline: string;
  subjects: string[];
  skills: string[];
  languages: string[];
  /** The cheapest active service, in cents; null when the mentor has no active service. */
  startingPriceCents: number | null;
}

/** One page of search results; `total` counts the matching mentors on every page. */
export interface MentorSearchPage {
  results: MentorSearchResult[];
  total: number;
  page: number;
}

/** What `GET /api/mentors/search/options` returns: the values the filters can offer. */
export interface MentorSearchOptions {
  subjects: { name: string; count: number }[];
  languages: { name: string; count: number }[];
  /** The range of starting prices in cents; null while no mentor has a price. */
  priceRangeCents: { min: number; max: number } | null;
}

/** One page of mentors matching the search criteria. The backend does the searching. */
export function getMentors(criteria: MentorSearchState): Promise<MentorSearchPage> {
  const params = searchParamsFromState(criteria);
  params.set('pageSize', String(MENTOR_PAGE_SIZE));
  return apiGet(`/api/mentors?${params}`);
}

/** The subjects, languages and price range the search filters can offer. */
export function getMentorSearchOptions(): Promise<MentorSearchOptions> {
  return apiGet('/api/mentors/search/options');
}

/** What `GET /api/mentors/:id` returns. */
export interface MentorProfileResponse {
  id: string;
  username: string;
  headline: string;
  bio: string;
  location: string;
  languages: string[];
  linkedinUrl: string;
  skills: string[];
  subjects: string[];
  services: {
    id: string;
    title: string;
    description: string;
    priceCents: number;
    quote: ServiceQuote;
    durationMinutes: number;
    availability: MentorAvailability[];
  }[];
  posts?: {
    id: string;
    title: string;
    body: string;
    publishedAt: string;
    updatedAt: string;
  }[];
  /** Average of the review ratings, rounded to one decimal; null without reviews. */
  rating?: number | null;
  /** The same average, unrounded; null without reviews. */
  averageRating?: number | null;
  reviewCount?: number;
  reviews?: {
    id: string;
    rating: number;
    comment: string;
    authorName: string;
    createdAt: string;
  }[];
}

/**
 * Maps the public catalog and profile responses to the shared display model.
 */
export function toMentor(profile: MentorProfileResponse): Mentor {
  // Older backends (during a deploy) send no review fields, or a rating of 0 without reviews.
  const reviewCount = profile.reviewCount ?? 0;
  const rating = reviewCount > 0 ? (profile.rating ?? null) : null;
  return {
    id: profile.id,
    initials: getInitials(profile.username),
    avatarTone: 'primary',
    name: profile.username,
    verified: false,
    headline: profile.headline,
    role: profile.headline,
    rating,
    averageRating: rating === null ? null : (profile.averageRating ?? rating),
    reviewCount,
    sessionCount: 0,
    location: profile.location,
    languages: profile.languages.join(', '),
    replyTime: '',
    nextAvailable: '',
    subjects: profile.subjects,
    skills: profile.skills,
    tags: tagsFromSkills(profile.skills, 8),
    bio: mentorBioExcerpt(profile.bio),
    about: profile.bio,
    experience: [],
    services: profile.services.map((service) => ({
      id: service.id,
      title: service.title,
      description: service.description,
      duration: `${service.durationMinutes} min`,
      price: service.priceCents / 100,
      quote: service.quote,
      availability: service.availability,
    })),
    posts: (profile.posts ?? []).map((post) => ({
      id: post.id,
      category: 'Free post',
      title: post.title,
      excerpt: postExcerpt(post.body),
      body: post.body,
      readTime: estimateReadTime(post.body),
      published: formatPostDate(post.publishedAt),
      publishedAt: post.publishedAt,
      updatedAt: post.updatedAt,
    })),
    reviews: (profile.reviews ?? []).map((review) => ({
      id: review.id,
      authorInitials: getInitials(review.authorName),
      authorName: review.authorName,
      date: formatReviewDate(review.createdAt),
      rating: review.rating,
      comment: review.comment,
    })),
  };
}

/** Returns one database-backed mentor by id, or null when it is not public. */
export async function getMentorById(id: string): Promise<Mentor | null> {
  try {
    const { mentor } = await apiGet<{ mentor: MentorProfileResponse }>(
      `/api/mentors/${encodeURIComponent(id)}`,
    );
    return toMentor(mentor);
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) {
      console.error('Could not load the mentor:', error);
    }
    return null;
  }
}

export interface OnboardingServicePayload {
  title: string;
  description: string;
  priceCents: number;
  durationMinutes: number;
}

/**
 * Body of `POST /api/mentors/me/onboarding`: everything the onboarding
 * collects except availability.
 */
export interface MentorOnboardingPayload {
  username: string;
  location: string;
  languages: string[];
  linkedinUrl: string;
  headline: string;
  subjects: string[];
  skills: string[];
  services: OnboardingServicePayload[];
  bio: string;
}

export function completeMentorOnboarding(payload: MentorOnboardingPayload): Promise<void> {
  return apiPost('/api/mentors/me/onboarding', payload);
}

export interface EditableMentorProfile {
  headline: string;
  bio: string;
  subjects: string[];
  skills: string[];
}

export function getMentorProfileEditor(): Promise<{
  profile: EditableMentorProfile;
  subjectOptions: string[];
}> {
  return apiGet('/api/mentors/me/profile');
}

export function saveMentorProfile(profile: EditableMentorProfile): Promise<{
  profile: EditableMentorProfile;
}> {
  const { headline, bio, subjects, skills } = profile;
  return apiPut('/api/mentors/me/profile', {
    headline,
    bio,
    subjects,
    skills,
  });
}
