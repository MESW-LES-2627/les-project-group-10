import { Languages } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Avatar, Tag, buttonVariants } from '@/components/ui';
import type { MentorSearchResult } from '@/api/mentors';
import { gatePath } from '@/lib/auth';
import { getInitials, tagsFromSkills } from '@/lib/mentorProfile';
import { formatPriceCents } from '@/lib/mentorSearch';

/**
 * Mentor card used in search results. It shows only what the search returns (name, headline,
 * subjects, skills, languages and starting price); the rest is on the profile page.
 */
export function MentorSearchResultCard({ mentor }: { mentor: MentorSearchResult }) {
  const price = mentor.startingPriceCents;

  return (
    <article className="flex w-full flex-col gap-5 rounded-2xl border border-line bg-surface p-4 sm:p-6 lg:flex-row lg:items-start lg:gap-6">
      <div className="flex min-w-0 flex-1 gap-4 sm:gap-6">
        <Avatar initials={getInitials(mentor.name)} tone="primary" size="lg" />

        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <p className="font-display text-lg font-semibold tracking-tight text-ink sm:text-xl">
            {mentor.name}
          </p>
          <p className="font-sans text-sm text-ink-soft sm:text-base">{mentor.headline}</p>
          {mentor.subjects.length > 0 && (
            <p className="font-sans text-sm text-ink-muted">{mentor.subjects.join(' · ')}</p>
          )}
          {mentor.languages.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Languages className="size-4 shrink-0 text-ink-muted" />
              <p className="min-w-0 font-sans text-sm text-ink-muted">
                {mentor.languages.join(', ')}
              </p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {tagsFromSkills(mentor.skills, 8).map((tag) => (
              <Tag key={tag.label} label={tag.label} tone={tag.tone} />
            ))}
          </div>
        </div>
      </div>

      <div className="flex w-full shrink-0 flex-col gap-3 border-t border-line pt-5 lg:w-50 lg:border-t-0 lg:pt-0">
        <div>
          <p className="font-sans text-xs font-medium text-ink-muted">
            {price === null ? 'Services' : 'From'}
          </p>
          <p className="font-display text-[28px] font-bold tracking-tight text-ink sm:text-[32px]">
            {price === null ? 'None active' : formatPriceCents(price)}
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-1">
          <Link
            to={gatePath(`/mentors/${mentor.id}#book`)}
            className={buttonVariants({ variant: 'primary', size: 'md', fullWidth: true })}
          >
            Book session
          </Link>
          {/* Profiles and their reviews are public; only booking needs an account. */}
          <Link
            to={`/mentors/${mentor.id}`}
            className={buttonVariants({ variant: 'outlined', size: 'md', fullWidth: true })}
          >
            View profile
          </Link>
        </div>
      </div>
    </article>
  );
}
