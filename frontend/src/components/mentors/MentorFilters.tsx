import { Check } from 'lucide-react';
import clsx from 'clsx';
import { Chip, RangeSlider } from '@/components/ui';
import { formatPriceCents, priceSliderBounds } from '@/lib/mentorSearch';
import type { MentorFiltersState } from '@/lib/mentorSearch';
import type { MentorSearchOptions } from '@/api/mentors';

export type { MentorFiltersState };

export interface MentorFiltersProps {
  /** What the backend can offer; null while it is still loading. */
  options: MentorSearchOptions | null;
  state: MentorFiltersState;
  onChange: (state: MentorFiltersState) => void;
  onReset: () => void;
}

/**
 * Sidebar filter panel for the mentor search results: subject, price range and language.
 * Every option comes from the backend, so it only offers what the stored mentors have.
 * There is no rating filter yet: it comes back with the reviews user story.
 */
export function MentorFilters({ options, state, onChange, onReset }: MentorFiltersProps) {
  const subjects = options?.subjects ?? [];
  const languages = options?.languages ?? [];
  const priceBounds = options?.priceRangeCents ? priceSliderBounds(options.priceRangeCents) : null;

  function toggleSubject(subject: string) {
    onChange({
      ...state,
      subjects: state.subjects.includes(subject)
        ? state.subjects.filter((item) => item !== subject)
        : [...state.subjects, subject],
    });
  }

  function toggleLanguage(language: string) {
    onChange({
      ...state,
      languages: state.languages.includes(language)
        ? state.languages.filter((item) => item !== language)
        : [...state.languages, language],
    });
  }

  return (
    <div className="flex w-full shrink-0 flex-col gap-5 rounded-2xl border border-line bg-surface p-4 sm:p-6 xl:w-70">
      <div className="flex w-full items-center justify-between">
        <p className="font-display text-lg font-semibold tracking-tight text-ink">Filters</p>
        <button
          type="button"
          onClick={onReset}
          className="font-sans text-sm font-medium text-secondary"
        >
          Reset
        </button>
      </div>

      <div className="h-px w-full bg-line" />

      {options === null && (
        <p role="status" className="font-sans text-sm text-ink-muted">
          Loading filters…
        </p>
      )}

      {subjects.length > 0 && (
        <>
          <div className="flex w-full flex-col gap-3">
            <p className="font-sans text-base font-semibold text-ink">Subject area</p>
            {subjects.map(({ name, count }) => {
              const checked = state.subjects.includes(name);
              return (
                <label key={name} className="flex cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSubject(name)}
                    className="peer sr-only"
                  />
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-md border border-line bg-surface peer-checked:border-primary peer-checked:bg-primary">
                    <Check
                      className="size-3.5 text-ink-inverse opacity-0 peer-checked:opacity-100"
                      strokeWidth={3}
                    />
                  </span>
                  <span
                    className={clsx('font-sans text-sm', checked ? 'text-ink' : 'text-ink-soft')}
                  >
                    {name}
                  </span>
                  <span className="font-sans text-xs text-ink-muted">{count}</span>
                </label>
              );
            })}
          </div>
          <div className="h-px w-full bg-line" />
        </>
      )}

      {priceBounds && (
        <>
          <RangeSlider
            label="Price per session"
            min={priceBounds.min}
            max={priceBounds.max}
            step={priceBounds.step}
            valueMin={sliderValue(state.priceMin, priceBounds.min, priceBounds)}
            valueMax={sliderValue(state.priceMax, priceBounds.max, priceBounds)}
            onChange={({ min, max }) =>
              onChange({
                ...state,
                // A handle at the end of the slider means "no limit", not "exactly the end".
                priceMin: min <= priceBounds.min ? undefined : min * 100,
                priceMax: max >= priceBounds.max ? undefined : max * 100,
              })
            }
            formatValue={(value) => formatPriceCents(value * 100)}
            openEndedMax
          />
          <div className="h-px w-full bg-line" />
        </>
      )}

      {languages.length > 0 && (
        <div className="flex w-full flex-col gap-3">
          <p className="font-sans text-base font-semibold text-ink">Language</p>
          <div className="flex flex-wrap gap-2">
            {languages.map(({ name }) => (
              <Chip
                key={name}
                label={name}
                selected={state.languages.includes(name)}
                onClick={() => toggleLanguage(name)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// The slider shows a chosen price in euros, kept inside the slider's ends.
function sliderValue(
  cents: number | undefined,
  fallback: number,
  bounds: { min: number; max: number },
): number {
  if (cents === undefined) return fallback;
  return Math.min(Math.max(Math.round(cents / 100), bounds.min), bounds.max);
}
