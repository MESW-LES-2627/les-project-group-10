# Mentor search

Students find mentors from the directory (`/mentors` for visitors, `/dashboard/mentors` when signed
in). The backend does all the searching, filtering, sorting and paging in one SQL query. The browser
sends the criteria and shows one page of result cards. This implements decision 4.2 in
[design.md](../design.md#42-scenario-2-mentor-search-that-runs-entirely-in-the-browser-iteration-2).

Both endpoints are public (no login), like the mentor profile.

## `GET /api/mentors`

Query parameters. All are optional, and anything unknown is ignored.

| Parameter   | Meaning                                                                                   | Default     | Limits                    |
| ----------- | ----------------------------------------------------------------------------------------- | ----------- | ------------------------- |
| `q`         | Search words, separated by spaces                                                         | empty       | at most 100 characters    |
| `subjects`  | Subject names. Repeat the parameter for more: `subjects=Physics&subjects=Databases`       | none        | at most 20, none empty    |
| `languages` | Language names, exactly as stored (`Portuguese`, not `PT`). Repeat the parameter for more | none        | at most 20, none empty    |
| `priceMin`  | Lowest starting price wanted, in **cents**                                                | no limit    | whole number, 0 or more   |
| `priceMax`  | Highest starting price wanted, in **cents**                                               | no limit    | whole number, 0 or more   |
| `sort`      | `relevance` or `price`                                                                    | `relevance` | one of the two            |
| `page`      | Page number, starting at 1                                                                | `1`         | whole number, 1 or more   |
| `pageSize`  | Results per page                                                                          | `10`        | whole number from 1 to 50 |

Invalid input answers `400` with `{ "error": { "code": "validation_error", "message": "Invalid input", "fields": { "page": "..." } } }`,
for example a negative price, page 0, an unknown `sort`, or `priceMin` above `priceMax`.

Response:

```json
{
  "results": [
    {
      "id": "…",
      "name": "Ana Silva",
      "headline": "Object-Oriented Design tutor",
      "subjects": ["Software Engineering"],
      "skills": ["OOD", "Java"],
      "languages": ["Portuguese", "English"],
      "startingPriceCents": 1500
    }
  ],
  "total": 5,
  "page": 1
}
```

`total` counts every matching mentor, not only this page. A page after the last one answers `200`
with `results: []` and the real `total`. `startingPriceCents` is the cheapest **active** service, or
`null` when the mentor has none.

### Who is listed

Only mentors who finished onboarding and are not banned or deleted, the same rule as the public
profile.

### Matching rules

- **Text.** Every word in `q` must appear in the mentor's name, in a skill, in a subject, or in the
  title or description of an **active** service. Different words may match different fields. A word
  matches part of a field (`diferen` finds `Cálculo diferencial`). Accents and letter case are
  ignored on both sides, using the PostgreSQL `unaccent` extension (migration `019_mentor_search.sql`):
  `calculo` finds `Cálculo`. The headline and bio are not searched. `%` and `_` in the text are
  ordinary characters.
- **Subjects and languages.** A mentor matches if they have **any** of the chosen values. Different
  filters combine with AND, so `subjects` and `languages` and the price must all hold.
- **Price.** The range applies to the starting price, both ends included. Mentors without an active
  service have no starting price, so they are left out as soon as `priceMin` or `priceMax` is sent.
  When neither is sent, no mentor is hidden because of their price.

### Sorting

- `relevance`: mentors are scored per search word: 3 if it is in the name, 2 if it is in a skill or
  subject, 1 if it is only in a service. Higher scores come first, then name order. With no search
  words, every mentor scores 0 and the order is the name.
- `price`: cheapest starting price first, mentors without a price last, then name order.

The sort applies to all matching mentors, then the page is cut from it.

## `GET /api/mentors/search/options`

The values the filter panel can offer, read from the stored mentors, so they cannot drift from the
data:

```json
{
  "subjects": [{ "name": "Databases", "count": 1 }],
  "languages": [{ "name": "English", "count": 5 }],
  "priceRangeCents": { "min": 1500, "max": 2800 }
}
```

Only subjects and languages that at least one listed mentor has appear, in name order, with how many
mentors have each. `priceRangeCents` is the lowest and highest **starting price** (the value the
price filter compares), or `null` while no mentor has a price.

## In the browser

- `MentorDirectory` keeps the search, filters, sort and page in the URL (`?q=…&subjects=…&languages=…&priceMin=…&priceMax=…&sort=price&page=2`),
  using the same names as the API. A copied link shows the same search, and the back button goes to
  the previous search.
- Typing and the price slider wait for a 300 ms pause before searching. Clicks (subjects, languages,
  sort, page) search at once. Pressing Enter searches at once. Any change except the page goes back
  to page 1.
- While a new page loads, the previous results stay on screen, dimmed. A failed request shows an
  error with **Retry**. If only the filter options fail to load, the search still works.
- The price slider uses the range from the options endpoint, in whole euros. A handle left at an end
  of the slider means "no limit", so nothing is sent for it.

## Limits

- There is no rating filter or rating sort yet. They need the review work in the "read mentor
  reviews and filter by average rating" user story (#31). Ratings are still on the profile page.
- No filter or sort by next available slot.
- Matching is plain substring matching, with no typo tolerance and no stemming.
- `findPublicMentor` (`GET /api/mentors/:id`) is unchanged and is no longer used for the list.

## Tests

- `backend/tests/mentors/mentors.search.schemas.test.ts`: the query schema.
- `backend/tests/mentors/mentors.search.integration.test.ts`: against PostgreSQL, covering accents,
  multi-word queries, each searchable field, every filter, both sorts, pagination, hidden mentors,
  invalid parameters and the options endpoint.
- `frontend/tests/mentor/`: `MentorDirectory`, `MentorFilters`, `MentorSearchResultCard` and the URL
  mapping in `mentorSearch`.
