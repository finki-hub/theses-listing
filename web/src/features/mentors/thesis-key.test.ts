import { describe, expect, it } from 'vitest';

import type { Diploma } from '@/types';

import { findThesisByKey, getThesisKey } from './thesis-key';

const KEY_REGEX = /^[\da-z]+$/u;

const thesis = {
  mentor: 'Ана Петровска',
  student: 'Иван Стојанов',
  title: 'Path planning',
};

const toDiploma = (entry: typeof thesis): Diploma => ({
  ...entry,
  dateOfSubmission: '',
  description: '',
  fileId: null,
  member1: '',
  member2: '',
  status: '',
});

describe('thesis keys', () => {
  it('is stable and ignores surrounding whitespace', () => {
    expect(getThesisKey(thesis)).toBe(
      getThesisKey({
        mentor: ' Ана Петровска',
        student: ' Иван Стојанов ',
        title: 'Path planning ',
      }),
    );
    expect(getThesisKey(thesis)).toMatch(KEY_REGEX);
  });

  it('counts a run of spaces as one, and still finds older links', () => {
    const spaced = { ...thesis, student: 'Иван  Стојанов' };

    expect(getThesisKey(spaced)).toBe(getThesisKey(thesis));
    expect(
      findThesisByKey([toDiploma(spaced)], getThesisKey(thesis))?.student,
    ).toBe('Иван  Стојанов');
    // The key this thesis had while spacing still counted.
    expect(findThesisByKey([toDiploma(spaced)], '10qmwww')?.student).toBe(
      'Иван  Стојанов',
    );
  });

  it('finds a thesis by a link made without the index number', () => {
    const indexed = { ...thesis, student: '209001 - Иван Стојанов' };
    const key = getThesisKey(thesis);

    expect(getThesisKey(indexed)).not.toBe(key);
    expect(findThesisByKey([toDiploma(indexed)], key)?.student).toBe(
      indexed.student,
    );
    // A thesis with exactly this key comes first.
    expect(
      findThesisByKey([indexed, thesis].map(toDiploma), key)?.student,
    ).toBe(thesis.student);
  });

  it('leaves a matched index number out of the link', () => {
    const matched = (matchedIndex: string) => ({
      ...toDiploma(thesis),
      matchedIndex,
      student: `${matchedIndex} - ${thesis.student}`,
    });
    const key = getThesisKey(matched('199001'));

    expect(key).toBe(getThesisKey(thesis));
    // The number is corrected, or missing for a while.
    expect(findThesisByKey([matched('209001')], key)).toBeDefined();
    expect(findThesisByKey([toDiploma(thesis)], key)).toBeDefined();
  });

  it('tells theses apart by student, title and mentor', () => {
    const key = getThesisKey(thesis);

    expect(getThesisKey({ ...thesis, title: 'Path planning 2' })).not.toBe(key);
    expect(getThesisKey({ ...thesis, student: 'Ана' })).not.toBe(key);
    expect(getThesisKey({ ...thesis, mentor: 'Марко Николов' })).not.toBe(key);
  });

  it('finds a thesis by its key', () => {
    const other = { ...thesis, student: 'Ана', title: 'Other' };
    const list = [other, thesis].map(toDiploma);

    expect(findThesisByKey(list, getThesisKey(thesis))?.title).toBe(
      thesis.title,
    );
    expect(findThesisByKey(list, '')).toBeUndefined();
    expect(findThesisByKey(list, 'missing')).toBeUndefined();
  });
});
