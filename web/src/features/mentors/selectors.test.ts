import { describe, expect, it } from 'vitest';

import type { Diploma } from '@/types';

import { createStatusToneResolver, DIPLOMAS_SECTION } from './section';
import {
  buildFilteredSummaries,
  countByTone,
  parseToneFilter,
  RECENT_FILTER,
  toneFilterValue,
} from './selectors';
import {
  aggregateByMentor,
  countCommitteeSeats,
  getSubmissionDay,
} from './utils';

const thesis: Diploma = {
  dateOfSubmission: '03.07.2026',
  description: 'Апстракт за машинско учење',
  fileId: null,
  member1: 'Ана Анева',
  member2: 'Борис Борисов',
  mentor: 'Ментор Менторски',
  status: 'Пријава',
  student: '123456 - Студент Студентски',
  title: 'Наслов',
};

const search = (
  query: string,
  searchAbstracts = false,
  theses: Diploma[] = [thesis],
) =>
  buildFilteredSummaries({
    abstractOf: searchAbstracts ? (diploma) => diploma.description ?? '' : null,
    query,
    selectedStatus: '',
    selectedYear: '',
    sortDirection: 'desc',
    sortField: 'totalDiplomas',
    summaries: aggregateByMentor(theses),
  });

describe('buildFilteredSummaries search', () => {
  it('matches committee members in either script', () => {
    expect(search('Борисов')).toHaveLength(1);
    expect(search('ana aneva')).toHaveLength(1);
    expect(search('Борисов')[0]?.matchedByMentor).toBe(false);
  });

  it('searches abstracts only when asked to', () => {
    expect(search('апстракт')).toHaveLength(0);
    expect(search('mashinsko', true)).toHaveLength(1);
  });

  it('lists theses that match only in the abstract last', () => {
    const titled = { ...thesis, title: 'Машинско учење' };

    expect(
      search('машинско', true, [thesis, titled])[0]?.filteredDiplomas,
    ).toEqual([titled, thesis]);
  });

  it('matches English titles', () => {
    expect(
      search('neural', false, [{ ...thesis, englishTitle: 'Neural networks' }]),
    ).toHaveLength(1);
  });
});

describe('state filter', () => {
  const getStatusTone = createStatusToneResolver(DIPLOMAS_SECTION);
  const theses: Diploma[] = [
    thesis,
    { ...thesis, status: 'Одбрана', title: 'Одбранет' },
    { ...thesis, status: 'Откажано од менторот', title: 'Откажан' },
  ];
  const filter = (selectedStatus: string) =>
    buildFilteredSummaries({
      getStatusTone,
      query: '',
      section: 'diplomas',
      selectedStatus,
      selectedYear: '',
      sortDirection: 'desc',
      sortField: 'totalDiplomas',
      summaries: aggregateByMentor(theses),
    });

  const titles = (value: string) =>
    filter(value)
      .flatMap((summary) => summary.filteredDiplomas)
      .map((diploma) => diploma.title);

  it('filters by state and counts each state', () => {
    expect(titles(toneFilterValue('complete'))).toEqual(['Одбранет']);
    expect(countByTone(filter(''), getStatusTone)).toEqual({
      cancelled: 1,
      complete: 1,
      progress: 1,
      unknown: 0,
    });
  });

  it('only accepts known states', () => {
    expect(parseToneFilter('tone:progress')).toBe('progress');
    expect(parseToneFilter('tone:cancelled')).toBeNull();
    expect(parseToneFilter('tone:unknown')).toBeNull();
    expect(parseToneFilter('Пријава')).toBeNull();
  });
});

describe('current workload', () => {
  const getStatusTone = createStatusToneResolver(DIPLOMAS_SECTION);
  // Busy: 1 of 3 in progress. Free: 0 of 1. Load: 2 of 2.
  const theses: Diploma[] = [
    { ...thesis, mentor: 'Busy', status: 'Одбрана' },
    { ...thesis, mentor: 'Busy', status: 'Одбрана' },
    { ...thesis, mentor: 'Busy', status: 'Пријава' },
    { ...thesis, mentor: 'Free', status: 'Одбрана' },
    { ...thesis, mentor: 'Load', status: 'Пријава' },
    { ...thesis, mentor: 'Load', status: 'Пријава' },
  ];
  const summaries = buildFilteredSummaries({
    getStatusTone,
    query: '',
    section: 'diplomas',
    selectedStatus: '',
    selectedYear: '',
    sortDirection: 'desc',
    sortField: 'inProgress',
    summaries: aggregateByMentor(theses),
  });

  it('counts theses in progress per mentor', () => {
    expect(
      Object.fromEntries(
        summaries.map((summary) => [summary.mentor, summary.inProgressCount]),
      ),
    ).toEqual({ Busy: 1, Free: 0, Load: 2 });
  });

  it('sorts by theses in progress', () => {
    expect(summaries.map((summary) => summary.mentor)).toEqual([
      'Load',
      'Busy',
      'Free',
    ]);
  });
});

describe('countCommitteeSeats', () => {
  it('counts both committee seats and skips empty ones', () => {
    const counts = countCommitteeSeats([
      thesis,
      { ...thesis, member1: 'Борис Борисов', member2: '' },
    ]);

    expect(counts.get('Борис Борисов')).toBe(2);
    expect(counts.get('Ана Анева')).toBe(1);
    expect(counts.has('')).toBe(false);
  });
});

describe('getSubmissionDay', () => {
  it('turns dates into comparable day numbers', () => {
    expect(getSubmissionDay('01.01.1970')).toBe(0);
    expect(getSubmissionDay('01.03.2024')).toBe(
      (getSubmissionDay('28.02.2024') ?? 0) + 2,
    );
    expect(getSubmissionDay('03.07.2026 11:00')).toBe(
      getSubmissionDay('03.07.2026'),
    );
    expect(getSubmissionDay('')).toBeNull();
    expect(getSubmissionDay('2026')).toBeNull();
  });
});

describe('recent and year filters', () => {
  const today = getSubmissionDay('20.11.2026') ?? 0;
  const theses: Diploma[] = [
    { ...thesis, dateOfSubmission: '19.11.2026', mentor: 'Recent' },
    { ...thesis, dateOfSubmission: '22.10.2026', mentor: 'Recent' },
    { ...thesis, dateOfSubmission: '20.10.2026', mentor: 'Recent' },
    { ...thesis, dateOfSubmission: '01.01.2025', mentor: 'Old' },
    { ...thesis, dateOfSubmission: '02.01.2025', mentor: 'Old' },
    { ...thesis, dateOfSubmission: '03.01.2025', mentor: 'Old' },
    { ...thesis, dateOfSubmission: '04.01.2026', mentor: 'Old' },
  ];
  const filter = (selectedYear: string) =>
    buildFilteredSummaries({
      query: '',
      selectedStatus: '',
      selectedYear,
      sortDirection: 'desc',
      sortField: 'totalDiplomas',
      summaries: aggregateByMentor(theses),
      today,
    });

  it('keeps only the last 30 days', () => {
    const result = filter(RECENT_FILTER);

    expect(result.map((summary) => summary.mentor)).toEqual(['Recent']);
    expect(result[0]?.filteredDiplomas).toHaveLength(2);
  });

  it('ranks count sorts by the matching theses when filtered', () => {
    // Old has more theses overall (4 to 3), Recent more in 2026 (3 to 1).
    expect(filter('2026').map((summary) => summary.mentor)).toEqual([
      'Recent',
      'Old',
    ]);
    expect(filter('').map((summary) => summary.mentor)).toEqual([
      'Old',
      'Recent',
    ]);
  });
});
