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
