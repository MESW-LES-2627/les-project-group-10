import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigationType, useSearchParams } from 'react-router-dom';
import { ArrowRight, Search } from 'lucide-react';
import { Button } from '@/components/ui';
import { MentorFilters } from '@/components/mentors/MentorFilters';
import { MentorPagination } from '@/components/mentors/MentorPagination';
import { MentorSearchResultCard } from '@/components/mentors/MentorSearchResultCard';
import { getMentorSearchOptions, getMentors } from '@/api/mentors';
import type { MentorSearchOptions, MentorSearchPage } from '@/api/mentors';
import {
  DEFAULT_MENTOR_FILTERS,
  MENTOR_PAGE_SIZE,
  formatPriceCents,
  isSearching,
  searchParamsFromState,
  searchStateFromParams,
} from '@/lib/mentorSearch';
import { useDelayedAction } from '@/lib/useDelayedAction';
import type { MentorFiltersState, MentorSearchState, MentorSort } from '@/lib/mentorSearch';

// How long typing (or dragging the price slider) must pause before a search is sent.
const SEARCH_DELAY_MS = 300;

// Used when the filter options cannot be loaded: the search still works without them.
const NO_OPTIONS: MentorSearchOptions = { subjects: [], languages: [], priceRangeCents: null };

type Outcome = { key: string; page: MentorSearchPage } | { key: string; failed: true };

/**
 * Search, filters, and mentor cards shared by the public mentors page and the signed-in
 * dashboard. The backend does the searching, sorting and paging; this component sends the
 * criteria, shows one page of results, and keeps the criteria in the URL so a search can be
 * shared and the back button works.
 */
export function MentorDirectory() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigationType = useNavigationType();

  // `criteria` is what the student sees in the controls. `committed` is what was searched
  // and put in the URL: it follows `criteria` straight away for clicks, and after a short
  // pause for typing and the price slider.
  const [criteria, setCriteria] = useState(() => searchStateFromParams(searchParams));
  const [committed, setCommitted] = useState(criteria);
  const [options, setOptions] = useState<MentorSearchOptions | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [attempt, setAttempt] = useState(0);
  const pendingCommit = useDelayedAction(SEARCH_DELAY_MS);

  // Back and forward change the URL without going through the handlers below: follow it.
  const urlKey = searchParams.toString();
  const [seenUrlKey, setSeenUrlKey] = useState(urlKey);
  if (urlKey !== seenUrlKey) {
    setSeenUrlKey(urlKey);
    if (navigationType === 'POP') {
      const fromUrl = searchStateFromParams(searchParams);
      setCriteria(fromUrl);
      setCommitted(fromUrl);
    }
  }
  const { cancel: cancelPendingCommit } = pendingCommit;
  useEffect(() => {
    if (navigationType === 'POP') cancelPendingCommit();
  }, [urlKey, navigationType, cancelPendingCommit]);

  useEffect(() => {
    let cancelled = false;
    getMentorSearchOptions().then(
      (data) => {
        if (!cancelled) setOptions(data);
      },
      (error: unknown) => {
        if (cancelled) return;
        console.error('Could not load the search filters:', error);
        setOptions(NO_OPTIONS);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const requestKey = `${searchParamsFromState(committed)}#${attempt}`;
  useEffect(() => {
    let cancelled = false;
    getMentors(committed).then(
      (page) => {
        if (!cancelled) setOutcome({ key: requestKey, page });
      },
      (error: unknown) => {
        if (cancelled) return;
        console.error('Could not load mentors:', error);
        setOutcome({ key: requestKey, failed: true });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [committed, requestKey]);

  // Change the criteria. A change to anything but the page goes back to the first page.
  function update(patch: Partial<MentorSearchState>, { delayed = false } = {}) {
    const next = { ...criteria, page: 1, ...patch };
    setCriteria(next);
    pendingCommit.cancel();
    const commit = () => {
      setCommitted(next);
      const params = searchParamsFromState(next);
      if (params.toString() !== searchParams.toString()) setSearchParams(params);
    };
    if (delayed) pendingCommit.schedule(commit);
    else commit();
  }

  function retryLoad() {
    setAttempt((current) => current + 1);
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Pressing Enter or the button searches now, without waiting for the pause.
    update({ q: criteria.q }, { delayed: false });
  }

  const current = outcome?.key === requestKey;
  const failed = current && outcome !== null && 'failed' in outcome;
  // The last page that loaded stays on screen, dimmed, while the next one loads.
  const shown = outcome !== null && 'page' in outcome ? outcome.page : null;
  const loading = !current;
  const totalPages = shown ? Math.ceil(shown.total / MENTOR_PAGE_SIZE) : 0;
  const searching = isSearching(criteria);
  const filters: MentorFiltersState = {
    subjects: criteria.subjects,
    languages: criteria.languages,
    priceMin: criteria.priceMin,
    priceMax: criteria.priceMax,
  };

  const activeFilterChips = [
    ...criteria.subjects.map((subject) => ({
      key: `subject-${subject}`,
      label: subject,
      clear: () => update({ subjects: criteria.subjects.filter((item) => item !== subject) }),
    })),
    ...(criteria.priceMin !== undefined || criteria.priceMax !== undefined
      ? [
          {
            key: 'price',
            label: priceChipLabel(criteria),
            clear: () => update({ priceMin: undefined, priceMax: undefined }),
          },
        ]
      : []),
    ...criteria.languages.map((language) => ({
      key: `lang-${language}`,
      label: language,
      clear: () => update({ languages: criteria.languages.filter((item) => item !== language) }),
    })),
  ];

  return (
    <div className="flex w-full flex-col gap-8">
      <form
        onSubmit={handleSearchSubmit}
        className="flex w-full flex-col items-stretch gap-4 rounded-[20px] border border-line bg-surface p-4 shadow-[0px_12px_32px_0px_rgba(13,43,36,0.06)] sm:p-6 md:flex-row md:items-center"
      >
        <div className="flex flex-1 items-center gap-3 rounded-[10px] border border-line bg-canvas px-4 py-3.5">
          <Search className="size-5 shrink-0 text-ink-muted" />
          <input
            type="text"
            value={criteria.q}
            onChange={(event) => update({ q: event.target.value }, { delayed: true })}
            placeholder="Search by name, skill, subject or service"
            className="min-w-0 flex-1 bg-transparent font-sans text-base text-ink placeholder:text-ink-muted focus:outline-none"
          />
        </div>
        <Button
          type="submit"
          variant="blue"
          fullWidth
          className="md:w-auto"
          icon={<ArrowRight className="size-5" />}
        >
          Search mentors
        </Button>
      </form>

      <div className="flex w-full flex-col gap-8 xl:flex-row">
        <MentorFilters
          options={options}
          state={filters}
          onChange={(filters) =>
            update(filters, {
              // Dragging the price slider changes it many times a second.
              delayed:
                filters.priceMin !== criteria.priceMin || filters.priceMax !== criteria.priceMax,
            })
          }
          onReset={() =>
            update({ ...DEFAULT_MENTOR_FILTERS, priceMin: undefined, priceMax: undefined })
          }
        />

        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-display text-2xl font-semibold tracking-tight text-ink">
              {shown === null
                ? 'All mentors'
                : searching
                  ? `${shown.total} ${shown.total === 1 ? 'mentor matches' : 'mentors match'} your search`
                  : `All mentors (${shown.total})`}
            </p>
            <label className="flex items-center gap-2 font-sans text-sm text-ink-soft">
              Sort by
              <select
                value={criteria.sort}
                onChange={(event) => update({ sort: event.target.value as MentorSort })}
                className="h-10 rounded-[10px] border border-line bg-surface px-3 font-sans text-sm text-ink"
              >
                <option value="relevance">Relevance</option>
                <option value="price">Price: low to high</option>
              </select>
            </label>
          </div>

          {activeFilterChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {activeFilterChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  aria-label={`Remove filter: ${chip.label}`}
                  onClick={chip.clear}
                  className="flex items-center gap-1.5 rounded-full bg-primary px-4 py-2.25 font-sans text-sm font-medium text-ink-inverse"
                >
                  {chip.label}
                  <span aria-hidden>×</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() =>
                  update({ ...DEFAULT_MENTOR_FILTERS, priceMin: undefined, priceMax: undefined })
                }
                className="font-sans text-sm font-medium text-secondary"
              >
                Clear all
              </button>
            </div>
          )}

          <div className="flex w-full flex-col gap-5">
            {loading && shown === null && (
              <p
                role="status"
                className="rounded-2xl border border-line bg-surface p-10 text-center font-sans text-sm text-ink-muted"
              >
                Loading mentors…
              </p>
            )}
            {failed && (
              <div
                role="alert"
                className="flex w-full flex-col items-center gap-3 rounded-2xl border border-line bg-surface p-10 text-center"
              >
                <p className="font-display text-lg font-semibold tracking-tight text-ink">
                  Could not load mentors
                </p>
                <Button type="button" variant="outlined" size="md" onClick={retryLoad}>
                  Retry
                </Button>
              </div>
            )}
            {!failed && shown !== null && (
              <div
                aria-busy={loading}
                className={`flex w-full flex-col gap-5 transition-opacity ${loading ? 'opacity-60' : ''}`}
              >
                {shown.results.map((mentor) => (
                  <MentorSearchResultCard key={mentor.id} mentor={mentor} />
                ))}
                {shown.total === 0 && (
                  <div className="flex w-full flex-col items-center gap-2 rounded-2xl border border-line bg-surface p-10 text-center">
                    <p className="font-display text-lg font-semibold tracking-tight text-ink">
                      No mentors match yet
                    </p>
                    <p className="font-sans text-sm text-ink-soft">
                      Try widening your filters or clearing a few.
                    </p>
                  </div>
                )}
                {shown.total > 0 && shown.results.length === 0 && (
                  <p className="rounded-2xl border border-line bg-surface p-10 text-center font-sans text-sm text-ink-soft">
                    There are no mentors on this page.
                  </p>
                )}
              </div>
            )}
            {!failed && shown !== null && (
              <MentorPagination
                page={criteria.page}
                totalPages={totalPages}
                onPageChange={(page) => update({ page })}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function priceChipLabel({ priceMin, priceMax }: MentorSearchState): string {
  if (priceMin !== undefined && priceMax !== undefined) {
    return `${formatPriceCents(priceMin)} – ${formatPriceCents(priceMax)}`;
  }
  return priceMin !== undefined
    ? `From ${formatPriceCents(priceMin)}`
    : `Up to ${formatPriceCents(priceMax ?? 0)}`;
}
