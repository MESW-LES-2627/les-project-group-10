import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation, useNavigate } from 'react-router-dom';
import { MentorDirectory } from '@/components/mentors/MentorDirectory';
import { getMentorSearchOptions, getMentors } from '@/api/mentors';
import type { MentorSearchOptions, MentorSearchPage, MentorSearchResult } from '@/api/mentors';
import { renderWithProviders } from '../support/render';

vi.mock('@/api/mentors', () => ({
  getMentors: vi.fn(),
  getMentorSearchOptions: vi.fn(),
}));

function result(overrides: Partial<MentorSearchResult> = {}): MentorSearchResult {
  return {
    id: 'mentor-1',
    name: 'Ana Silva',
    headline: 'Staff Software Engineer',
    subjects: ['Software Engineering'],
    skills: ['React'],
    languages: ['Portuguese', 'English'],
    startingPriceCents: 2500,
    ...overrides,
  };
}

function page(results: MentorSearchResult[], total = results.length, pageNumber = 1) {
  return { results, total, page: pageNumber } satisfies MentorSearchPage;
}

const options: MentorSearchOptions = {
  subjects: [
    { name: 'Mathematics', count: 2 },
    { name: 'Software Engineering', count: 3 },
  ],
  languages: [
    { name: 'English', count: 4 },
    { name: 'Portuguese', count: 3 },
  ],
  priceRangeCents: { min: 100, max: 8000 },
};

const SEARCH_PLACEHOLDER = 'Search by name, skill, subject or service';

// Shows the URL search string and lets a test press the browser's back button.
function UrlProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="url">{location.search}</output>
      <button type="button" onClick={() => navigate(-1)}>
        Browser back
      </button>
    </>
  );
}

function renderDirectory(route = '/mentors') {
  return renderWithProviders(
    <>
      <MentorDirectory />
      <UrlProbe />
    </>,
    { route },
  );
}

const url = () => new URLSearchParams(screen.getByTestId('url').textContent ?? '');
const lastCriteria = () => vi.mocked(getMentors).mock.calls.at(-1)![0];
const cardNames = () =>
  screen.queryAllByRole('article').map((card) => card.querySelector('p')?.textContent);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getMentorSearchOptions).mockResolvedValue(options);
  vi.mocked(getMentors).mockResolvedValue(page([result()]));
});

describe('MentorDirectory', () => {
  describe('opening the directory', () => {
    it('asks the backend for the first page and shows the results and the total', async () => {
      vi.mocked(getMentors).mockResolvedValue(
        page([result(), result({ id: 'mentor-2', name: 'Bruno Costa' })], 12),
      );
      renderDirectory();

      expect(await screen.findByText('All mentors (12)')).toBeInTheDocument();
      expect(cardNames()).toEqual(['Ana Silva', 'Bruno Costa']);
      expect(getMentors).toHaveBeenCalledTimes(1);
      expect(lastCriteria()).toEqual({
        q: '',
        subjects: [],
        languages: [],
        priceMin: undefined,
        priceMax: undefined,
        sort: 'relevance',
        page: 1,
      });
    });

    it('loads the filter options from the backend', async () => {
      renderDirectory();

      expect(await screen.findByText('Mathematics')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Portuguese' })).toBeInTheDocument();
      expect(screen.getByLabelText('Price per session maximum')).toHaveAttribute('max', '80');
      expect(getMentorSearchOptions).toHaveBeenCalledTimes(1);
    });

    it('has no rating filter', async () => {
      renderDirectory();
      await screen.findByText('Ana Silva');

      expect(screen.queryByText('Minimum rating')).not.toBeInTheDocument();
    });

    it('shows mentors whatever their price, or no price at all', async () => {
      vi.mocked(getMentors).mockResolvedValue(
        page([
          result({ name: 'Cheap Mentor', startingPriceCents: 102 }),
          result({ id: 'm2', name: 'Pricey Mentor', startingPriceCents: 90000 }),
          result({ id: 'm3', name: 'Paused Mentor', startingPriceCents: null }),
        ]),
      );
      renderDirectory();

      expect(await screen.findByText('Cheap Mentor')).toBeInTheDocument();
      expect(screen.getByText('€1.02')).toBeInTheDocument();
      expect(screen.getByText('€900')).toBeInTheDocument();
      expect(screen.getByText('None active')).toBeInTheDocument();
    });

    it('keeps the filters usable when the options cannot be loaded', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(getMentorSearchOptions).mockRejectedValue(new Error('network down'));
      renderDirectory();

      expect(await screen.findByText('Ana Silva')).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByText('Loading filters…')).not.toBeInTheDocument());
      expect(screen.getByPlaceholderText(SEARCH_PLACEHOLDER)).toBeEnabled();
    });
  });

  describe('searching', () => {
    it('sends one request after typing pauses, with the whole text', async () => {
      const user = userEvent.setup();
      renderDirectory();
      await screen.findByText('Ana Silva');

      await user.type(screen.getByPlaceholderText(SEARCH_PLACEHOLDER), 'cálculo');

      await waitFor(() => expect(lastCriteria().q).toBe('cálculo'));
      // The first page load plus one search, not one request per letter.
      expect(getMentors).toHaveBeenCalledTimes(2);
      expect(url().get('q')).toBe('cálculo');
    });

    it('searches at once when the student presses Enter', async () => {
      const user = userEvent.setup();
      renderDirectory();
      await screen.findByText('Ana Silva');

      await user.type(screen.getByPlaceholderText(SEARCH_PLACEHOLDER), 'sql{Enter}');

      expect(lastCriteria().q).toBe('sql');
      expect(url().get('q')).toBe('sql');
    });

    it('shows the number of matches once something is searched', async () => {
      const user = userEvent.setup();
      renderDirectory();
      await screen.findByText('All mentors (1)');

      vi.mocked(getMentors).mockResolvedValue(page([result()], 7));
      await user.type(screen.getByPlaceholderText(SEARCH_PLACEHOLDER), 'ana{Enter}');

      expect(await screen.findByText('7 mentors match your search')).toBeInTheDocument();
    });

    it('treats whitespace alone as no search', async () => {
      const user = userEvent.setup();
      renderDirectory();
      await screen.findByText('All mentors (1)');

      await user.type(screen.getByPlaceholderText(SEARCH_PLACEHOLDER), '   {Enter}');

      expect(await screen.findByText('All mentors (1)')).toBeInTheDocument();
      expect(url().has('q')).toBe(false);
    });

    it('shows an empty state when nothing matches', async () => {
      const user = userEvent.setup();
      renderDirectory();
      await screen.findByText('Ana Silva');

      vi.mocked(getMentors).mockResolvedValue(page([]));
      await user.type(screen.getByPlaceholderText(SEARCH_PLACEHOLDER), 'zzz{Enter}');

      expect(await screen.findByText('No mentors match yet')).toBeInTheDocument();
      expect(screen.getByText('0 mentors match your search')).toBeInTheDocument();
    });
  });

  describe('filters', () => {
    it('sends the chosen subjects and clears them with their chip', async () => {
      const user = userEvent.setup();
      renderDirectory();
      await user.click(await screen.findByText('Mathematics'));

      await waitFor(() => expect(lastCriteria().subjects).toEqual(['Mathematics']));
      expect(url().getAll('subjects')).toEqual(['Mathematics']);

      await user.click(screen.getByRole('button', { name: 'Remove filter: Mathematics' }));
      await waitFor(() => expect(lastCriteria().subjects).toEqual([]));
      expect(url().has('subjects')).toBe(false);
    });

    it('sends the chosen languages by name', async () => {
      const user = userEvent.setup();
      renderDirectory();
      await user.click(await screen.findByRole('button', { name: 'English' }));
      await user.click(screen.getByRole('button', { name: 'Portuguese' }));

      await waitFor(() => expect(lastCriteria().languages).toEqual(['English', 'Portuguese']));
      expect(url().getAll('languages')).toEqual(['English', 'Portuguese']);
    });

    it('sends the price range in cents once the slider pauses, and only if it moved', async () => {
      renderDirectory();
      const max = await screen.findByLabelText('Price per session maximum');

      fireEvent.change(max, { target: { value: '30' } });
      fireEvent.change(max, { target: { value: '20' } });

      await waitFor(() => expect(lastCriteria().priceMax).toBe(2000));
      expect(lastCriteria().priceMin).toBeUndefined();
      expect(getMentors).toHaveBeenCalledTimes(2); // not one request per step
      expect(url().get('priceMax')).toBe('2000');
      expect(url().has('priceMin')).toBe(false);
      expect(screen.getByRole('button', { name: 'Remove filter: Up to €20' })).toBeInTheDocument();
    });

    it('clears everything with Clear all', async () => {
      const user = userEvent.setup();
      renderDirectory('/mentors?subjects=Mathematics&languages=English&priceMin=500');
      await screen.findByText('Ana Silva');

      await user.click(screen.getByRole('button', { name: 'Clear all' }));

      await waitFor(() =>
        expect(lastCriteria()).toMatchObject({ subjects: [], languages: [], priceMin: undefined }),
      );
      expect(screen.queryByRole('button', { name: 'Clear all' })).not.toBeInTheDocument();
    });

    it('resets the filters but keeps the search text with Reset', async () => {
      const user = userEvent.setup();
      renderDirectory('/mentors?q=sql&subjects=Mathematics');
      await screen.findByText('Ana Silva');

      await user.click(screen.getByRole('button', { name: 'Reset' }));

      await waitFor(() => expect(lastCriteria().subjects).toEqual([]));
      expect(lastCriteria().q).toBe('sql');
    });
  });

  describe('sorting and pages', () => {
    it('sorts by price and keeps the search and filters', async () => {
      const user = userEvent.setup();
      renderDirectory('/mentors?q=sql&subjects=Mathematics');
      await screen.findByText('Ana Silva');

      await user.selectOptions(screen.getByLabelText('Sort by'), 'price');

      await waitFor(() => expect(lastCriteria().sort).toBe('price'));
      expect(lastCriteria()).toMatchObject({ q: 'sql', subjects: ['Mathematics'] });
      expect(url().get('sort')).toBe('price');
    });

    it('goes to the next and previous page with the search and filters kept', async () => {
      const user = userEvent.setup();
      vi.mocked(getMentors).mockResolvedValue(page([result()], 25));
      renderDirectory('/mentors?q=sql&languages=English');
      expect(await screen.findByText('Page 1 of 3')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();

      await user.click(screen.getByRole('button', { name: 'Next' }));

      await waitFor(() => expect(lastCriteria().page).toBe(2));
      expect(lastCriteria()).toMatchObject({ q: 'sql', languages: ['English'] });
      expect(url().get('page')).toBe('2');
      expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Previous' }));
      await waitFor(() => expect(lastCriteria().page).toBe(1));
      expect(url().has('page')).toBe(false);
    });

    it('has no next page on the last page', async () => {
      vi.mocked(getMentors).mockResolvedValue(page([result()], 25, 3));
      renderDirectory('/mentors?page=3');

      expect(await screen.findByText('Page 3 of 3')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    });

    it('shows no page controls when everything fits on one page', async () => {
      renderDirectory();
      await screen.findByText('Ana Silva');

      expect(screen.queryByRole('navigation', { name: 'Mentor results pages' })).toBeNull();
    });

    it('goes back to the first page when the search or a filter changes', async () => {
      const user = userEvent.setup();
      vi.mocked(getMentors).mockResolvedValue(page([result()], 25));
      renderDirectory('/mentors?page=3');
      await screen.findByText('Page 3 of 3');

      await user.click(screen.getByText('Mathematics'));

      await waitFor(() => expect(lastCriteria().subjects).toEqual(['Mathematics']));
      expect(lastCriteria().page).toBe(1);
      expect(url().has('page')).toBe(false);
    });

    it('explains a page past the end and lets the student go back', async () => {
      vi.mocked(getMentors).mockResolvedValue(page([], 4, 9));
      renderDirectory('/mentors?page=9');

      expect(await screen.findByText('There are no mentors on this page.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled();
    });
  });

  describe('the URL', () => {
    it('shows the search, filters, sort and page from the URL, and searches with them', async () => {
      renderDirectory(
        '/mentors?q=calculo&subjects=Mathematics&languages=English&priceMin=500&priceMax=2000&sort=price&page=2',
      );

      expect(await screen.findByText('Ana Silva')).toBeInTheDocument();
      expect(getMentors).toHaveBeenCalledTimes(1);
      expect(lastCriteria()).toEqual({
        q: 'calculo',
        subjects: ['Mathematics'],
        languages: ['English'],
        priceMin: 500,
        priceMax: 2000,
        sort: 'price',
        page: 2,
      });
      expect(screen.getByPlaceholderText(SEARCH_PLACEHOLDER)).toHaveValue('calculo');
      expect(screen.getByLabelText('Sort by')).toHaveValue('price');
      expect(
        screen.getByRole('button', { name: 'Remove filter: Mathematics' }),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Remove filter: €5 – €20' })).toBeInTheDocument();
      expect(await screen.findByRole('button', { name: 'English' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });

    it('ignores invalid values in the URL', async () => {
      renderDirectory('/mentors?page=0&sort=rating&priceMin=-5&priceMax=abc');
      await screen.findByText('Ana Silva');

      expect(lastCriteria()).toMatchObject({
        page: 1,
        sort: 'relevance',
        priceMin: undefined,
        priceMax: undefined,
      });
    });

    it('follows the browser back button to the previous search', async () => {
      const user = userEvent.setup();
      renderDirectory();
      await screen.findByText('Ana Silva');

      await user.type(screen.getByPlaceholderText(SEARCH_PLACEHOLDER), 'sql{Enter}');
      await user.click(await screen.findByText('Mathematics'));
      await waitFor(() => expect(url().getAll('subjects')).toEqual(['Mathematics']));

      await user.click(screen.getByRole('button', { name: 'Browser back' }));
      await waitFor(() => expect(lastCriteria().subjects).toEqual([]));
      expect(lastCriteria().q).toBe('sql');
      expect(screen.getByPlaceholderText(SEARCH_PLACEHOLDER)).toHaveValue('sql');

      await user.click(screen.getByRole('button', { name: 'Browser back' }));
      await waitFor(() => expect(lastCriteria().q).toBe(''));
      expect(screen.getByPlaceholderText(SEARCH_PLACEHOLDER)).toHaveValue('');
    });
  });

  describe('loading and errors', () => {
    it('shows a loading state instead of an empty result while mentors load', () => {
      vi.mocked(getMentors).mockReturnValue(new Promise(() => {}));
      renderDirectory();

      expect(screen.getByText('Loading mentors…')).toBeInTheDocument();
      expect(screen.queryByText('No mentors match yet')).not.toBeInTheDocument();
      expect(screen.queryByText(/match(es)? your search/)).not.toBeInTheDocument();
    });

    it('keeps the previous results, dimmed, while the next page loads', async () => {
      const user = userEvent.setup();
      vi.mocked(getMentors).mockResolvedValue(page([result()], 25));
      renderDirectory();
      await screen.findByText('Ana Silva');

      vi.mocked(getMentors).mockReturnValue(new Promise(() => {}));
      await user.click(screen.getByRole('button', { name: 'Next' }));

      const card = screen.getByText('Ana Silva').closest('[aria-busy]');
      expect(card).toHaveAttribute('aria-busy', 'true');
      expect(within(card as HTMLElement).getByText('Ana Silva')).toBeInTheDocument();
    });

    it('shows an error with Retry when loading fails, and loads again on Retry', async () => {
      const user = userEvent.setup();
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(getMentors)
        .mockRejectedValueOnce(new Error('network down'))
        .mockResolvedValueOnce(page([result()]));
      renderDirectory();

      expect(await screen.findByRole('alert')).toHaveTextContent('Could not load mentors');
      expect(screen.queryByText('No mentors match yet')).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Retry' }));
      expect(await screen.findByText('Ana Silva')).toBeInTheDocument();
      expect(screen.getByText('All mentors (1)')).toBeInTheDocument();
      expect(getMentors).toHaveBeenCalledTimes(2);
    });

    it('shows an error when a later search fails, not the old results', async () => {
      const user = userEvent.setup();
      vi.spyOn(console, 'error').mockImplementation(() => {});
      renderDirectory();
      await screen.findByText('Ana Silva');

      vi.mocked(getMentors).mockRejectedValue(new Error('network down'));
      await user.type(screen.getByPlaceholderText(SEARCH_PLACEHOLDER), 'sql{Enter}');

      expect(await screen.findByRole('alert')).toHaveTextContent('Could not load mentors');
      expect(screen.queryByText('Ana Silva')).not.toBeInTheDocument();
    });

    it('ignores an old response that arrives after a newer search', async () => {
      const user = userEvent.setup();
      let resolveOld: (value: MentorSearchPage) => void = () => {};
      vi.mocked(getMentors).mockReturnValueOnce(
        new Promise((resolve) => {
          resolveOld = resolve;
        }),
      );
      renderDirectory();

      vi.mocked(getMentors).mockResolvedValue(page([result({ name: 'New Result' })]));
      await user.type(screen.getByPlaceholderText(SEARCH_PLACEHOLDER), 'new{Enter}');
      expect(await screen.findByText('New Result')).toBeInTheDocument();

      resolveOld(page([result({ name: 'Old Result' })]));
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(screen.queryByText('Old Result')).not.toBeInTheDocument();
      expect(screen.getByText('New Result')).toBeInTheDocument();
    });
  });
});
