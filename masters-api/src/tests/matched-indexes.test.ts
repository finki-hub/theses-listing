import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MasterThesis } from '../utils.js';

import {
  fetchMatchedIndexes,
  parseMatchedIndexes,
  withMatchedIndex,
} from '../matched-indexes.js';

const thesis: MasterThesis = {
  dateOfPresentation: '',
  description: '',
  fileId: null,
  member: '',
  mentor: 'Test Mentor',
  president: '',
  status: '',
  student: 'Ана  Петрова',
  title: 'Наслов: прв',
};

/* eslint-disable camelcase -- Directus field names. */
const body = {
  data: [
    {
      matched_index: '199001',
      student_name: 'Ана Петрова',
      title: 'Наслов: прв',
    },
    { matched_index: null, student_name: 'Иван Стојанов', title: 'Втор' },
  ],
};
/* eslint-enable camelcase -- Re-enable after the Directus rows. */

const { signal } = new AbortController();

describe('matched indexes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('adds the number of the same student and title', () => {
    const indexes = parseMatchedIndexes(body);

    expect(indexes.size).toBe(1);
    expect(withMatchedIndex(thesis, indexes)).toStrictEqual({
      ...thesis,
      matchedIndex: '199001',
    });

    const other = { ...thesis, title: 'Друг' };

    expect(withMatchedIndex(other, indexes)).toBe(other);
  });

  it('leaves a student FINKI gives an index for alone', () => {
    const listed = { ...thesis, student: '209002 - Ана Петрова' };

    expect(withMatchedIndex(listed, parseMatchedIndexes(body))).toBe(listed);
  });

  it('serves the theses without the numbers when they are unavailable', async () => {
    vi.spyOn(console, 'warn').mockReturnValue();
    const fetcher = vi.spyOn(globalThis, 'fetch');

    fetcher.mockResolvedValueOnce(Response.json(body));

    await expect(fetchMatchedIndexes(signal)).resolves.toHaveProperty(
      'size',
      1,
    );

    fetcher.mockResolvedValueOnce(new Response('', { status: 403 }));

    await expect(fetchMatchedIndexes(signal)).resolves.toHaveProperty(
      'size',
      0,
    );

    fetcher.mockResolvedValueOnce(Response.json({ errors: [] }));

    await expect(fetchMatchedIndexes(signal)).resolves.toHaveProperty(
      'size',
      0,
    );
  });
});
