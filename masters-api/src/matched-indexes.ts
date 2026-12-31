import type { MasterThesis } from './utils.js';

import { nameKey, titleKey } from './sheet.js';
import { HAS_INDEX } from './student-indexes.js';

// FINKI Hub's data finds the index numbers of the theses FINKI lists only by
// name, by matching the name to a student. They are likely, not confirmed, so
// the API serves them apart from the student.
export const MATCHED_INDEXES_URL =
  'https://data.finki-hub.com/items/master_theses?fields=matched_index,student_name,title&filter[matched_index][_nnull]=true&limit=-1';

const TIMEOUT_MS = 5_000;
const INDEX = /^\d{6}$/u;

const thesisKey = (student: string, title: string): string =>
  `${nameKey(student)}\n${titleKey(title)}`;

const textOf = (row: unknown, field: string): string => {
  const value: unknown =
    typeof row === 'object' && row !== null
      ? Reflect.get(row, field)
      : undefined;

  return typeof value === 'string' ? value : '';
};

export const parseMatchedIndexes = (
  body: unknown,
): ReadonlyMap<string, string> => {
  const rows: unknown =
    typeof body === 'object' && body !== null
      ? Reflect.get(body, 'data')
      : undefined;
  if (!Array.isArray(rows))
    throw new TypeError('Unexpected matched index list');

  return new Map(
    rows
      .map((row: unknown): [string, string] => [
        thesisKey(textOf(row, 'student_name'), textOf(row, 'title')),
        textOf(row, 'matched_index'),
      ])
      .filter(([, index]) => INDEX.test(index)),
  );
};

// The theses matter more than these numbers, so without them the list is
// served as FINKI gives it.
export const fetchMatchedIndexes = async (
  signal: AbortSignal,
): Promise<ReadonlyMap<string, string>> => {
  try {
    const response = await fetch(MATCHED_INDEXES_URL, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    });
    if (!response.ok) {
      throw new Error(`Matched indexes returned ${String(response.status)}`);
    }

    return parseMatchedIndexes(await response.json());
  } catch (error) {
    console.warn('matched_indexes_unavailable', error);

    return new Map();
  }
};

export const withMatchedIndex = (
  thesis: MasterThesis,
  indexes: ReadonlyMap<string, string>,
): MasterThesis => {
  const matchedIndex = HAS_INDEX.test(thesis.student)
    ? undefined
    : indexes.get(thesisKey(thesis.student, thesis.title));

  return matchedIndex === undefined ? thesis : { ...thesis, matchedIndex };
};
