import { type SectionId, tracksProgress } from './section';
import { parseToneFilter, TONE_FILTER_PREFIX } from './selectors';
import {
  type InitialMentorsPageState,
  isCountSort,
  type SortDirection,
  type SortField,
} from './types';

const SORT_FIELDS: ReadonlySet<string> = new Set([
  'inProgress',
  'mentor',
  'totalDiplomas',
]);
const isSortField = (value: null | string): value is SortField =>
  value !== null && SORT_FIELDS.has(value);

const DEFAULT_SORT_FIELD: SortField = 'totalDiplomas';

// A section that tracks no progress hides the status filter and the
// in-progress sort, so links carrying either fall back to the defaults.
export const getInitialMentorsPageState = (
  initialSearch = location.search,
  section: SectionId = 'diplomas',
): InitialMentorsPageState => {
  const params = new URLSearchParams(initialSearch);
  const progressTracked = tracksProgress(section);

  const sortField = params.get('sort');
  const sortDirection = params.get('dir');

  const nextSortField: SortField =
    isSortField(sortField) && (progressTracked || sortField !== 'inProgress')
      ? sortField
      : DEFAULT_SORT_FIELD;

  const defaultDirectionForField: SortDirection = isCountSort(nextSortField)
    ? 'desc'
    : 'asc';

  const nextSortDirection: SortDirection =
    sortDirection === 'asc' || sortDirection === 'desc'
      ? sortDirection
      : defaultDirectionForField;

  const expandedMentors = [
    ...new Set(
      params
        .getAll('mentor')
        .map((mentor) => mentor.trim())
        .filter((mentor) => mentor.length > 0),
    ),
  ];
  const search = params.get('q')?.trim();
  const statusParam = progressTracked
    ? (params.get('status')?.trim() ?? '')
    : '';
  // Old links may name a state that is no longer offered; show everything.
  const statusFilter =
    statusParam.startsWith(TONE_FILTER_PREFIX) &&
    parseToneFilter(statusParam) === null
      ? ''
      : statusParam;
  const yearFilter = params.get('year')?.trim();
  const thesis = params.get('thesis')?.trim();

  return {
    expandedMentors,
    search: search ?? '',
    searchAbstracts: params.get('abstracts') === '1',
    sortDirection: nextSortDirection,
    sortField: nextSortField,
    statusFilter,
    thesis: thesis ?? '',
    yearFilter: yearFilter ?? '',
  };
};

export const syncMentorsSearchParams = (options: {
  expandedMentors: readonly string[];
  search: string;
  searchAbstracts?: boolean;
  sortDirection: SortDirection;
  sortField: SortField;
  statusFilter: string;
  thesis?: string;
  yearFilter: string;
}) => {
  const params = new URLSearchParams();
  const trimmedSearch = options.search.trim();
  const defaultSortDirection = isCountSort(options.sortField) ? 'desc' : 'asc';

  if (trimmedSearch.length > 0) {
    params.set('q', trimmedSearch);
    if (options.searchAbstracts) params.set('abstracts', '1');
  }

  if (options.statusFilter.length > 0) {
    params.set('status', options.statusFilter);
  }

  if (options.yearFilter.length > 0) {
    params.set('year', options.yearFilter);
  }

  if (options.sortField !== 'totalDiplomas') {
    params.set('sort', options.sortField);
  }

  if (options.sortDirection !== defaultSortDirection) {
    params.set('dir', options.sortDirection);
  }

  for (const mentor of options.expandedMentors) {
    params.append('mentor', mentor);
  }

  if (options.thesis) {
    params.set('thesis', options.thesis);
  }

  const nextSearch = params.toString();
  const queryString = nextSearch ? `?${nextSearch}` : '';
  const nextUrl = `${location.pathname}${queryString}`;

  // Preserve the entry's state: the router keeps `_depth` there for back/forward
  // tracking, and replacing it with `{}` corrupts that bookkeeping.
  history.replaceState(history.state, '', nextUrl);
};
