import type { Diploma } from '@/types';

import type { StatusTone } from './section';

import { getSubmissionYear } from './utils';

export type ToneCounts = Record<StatusTone, number>;

export type YearCount = {
  readonly byTone: ToneCounts;
  readonly total: number;
  readonly year: string;
};

export type YearStats = {
  // Theses whose date can't be parsed (some master's theses have none).
  readonly undated: number;
  // Every year from the first to the last, gaps included as zeros, so bars
  // sit on an honest time axis.
  readonly years: YearCount[];
};

const emptyToneCounts = (): ToneCounts => ({
  cancelled: 0,
  complete: 0,
  progress: 0,
  unknown: 0,
});

// Every thesis by its state, dated or not.
export const countByTone = (
  diplomas: readonly Diploma[],
  getStatusTone: (status: string) => StatusTone,
): ToneCounts => {
  const counts = emptyToneCounts();
  for (const { status } of diplomas) counts[getStatusTone(status)] += 1;
  return counts;
};

export const countByYear = (
  diplomas: readonly Diploma[],
  getStatusTone: (status: string) => StatusTone,
  range?: readonly string[],
): YearStats => {
  const byYear = new Map<number, ToneCounts>();
  let undated = 0;

  for (const diploma of diplomas) {
    const year = getSubmissionYear(diploma.dateOfSubmission);
    if (year === null) {
      undated += 1;
      continue;
    }

    const key = Number(year);
    const counts = byYear.get(key) ?? emptyToneCounts();
    counts[getStatusTone(diploma.status)] += 1;
    byYear.set(key, counts);
  }

  const keys = range?.map(Number) ?? [...byYear.keys()];
  if (keys.length === 0) return { undated, years: [] };

  const first = Math.min(...keys);
  const last = Math.max(...keys);
  const years: YearCount[] = [];
  for (let year = first; year <= last; year += 1) {
    const byTone = byYear.get(year) ?? emptyToneCounts();
    years.push({
      byTone,
      total:
        byTone.cancelled + byTone.complete + byTone.progress + byTone.unknown,
      year: String(year),
    });
  }

  return { undated, years };
};

// Below this, one or two theses swing the percentage.
const MIN_COMPARED = 10;

// The change from the year before, as a fraction, where it says something: the
// first year is skipped because the records start partway through it.
export const changeFromPreviousYear = (
  years: readonly YearCount[],
  index: number,
): null | number => {
  const total = years[index]?.total ?? 0;
  const previous = years[index - 1]?.total ?? 0;
  return index < 2 || Math.min(total, previous) < MIN_COMPARED
    ? null
    : total / previous - 1;
};

// The busiest year; the earliest wins a tie.
export const findPeakYear = (years: readonly YearCount[]) => {
  let peak: undefined | YearCount;
  for (const entry of years) {
    if (entry.total > (peak?.total ?? 0)) peak = entry;
  }

  return peak;
};

// Years that actually have theses, as "2014–2026" or a single "2024".
export const activeYearRange = (years: readonly YearCount[]) => {
  const active = years.filter((entry) => entry.total > 0);
  const first = active.at(0)?.year;
  const last = active.at(-1)?.year;
  if (first === undefined || last === undefined) return null;
  return first === last ? first : `${first}–${last}`;
};

// A round axis maximum at or above the largest value, tight enough that the
// tallest bar fills most of the plot.
export const niceAxisMax = (value: number) => {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    const candidate = step * magnitude;
    if (candidate >= value) return candidate;
  }

  return 10 * magnitude;
};
