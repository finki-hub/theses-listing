import { describe, expect, it } from 'vitest';

import { findThesisByKey, getThesisKey } from './thesis-key';

const KEY_REGEX = /^[\da-z]+$/u;

const thesis = { student: 'Иван Стојанов', title: 'Path planning' };

describe('thesis keys', () => {
  it('is stable and ignores surrounding whitespace', () => {
    expect(getThesisKey(thesis)).toBe(
      getThesisKey({ student: ' Иван Стојанов ', title: 'Path planning ' }),
    );
    expect(getThesisKey(thesis)).toMatch(KEY_REGEX);
  });

  it('tells theses apart by student and title', () => {
    expect(getThesisKey(thesis)).not.toBe(
      getThesisKey({ ...thesis, title: 'Path planning 2' }),
    );
    expect(getThesisKey(thesis)).not.toBe(
      getThesisKey({ ...thesis, student: 'Ана' }),
    );
  });

  it('finds a thesis by its key', () => {
    const other = { student: 'Ана', title: 'Other' };
    const list = [other, thesis].map((entry) => ({
      ...entry,
      dateOfSubmission: '',
      description: '',
      fileId: null,
      member1: '',
      member2: '',
      mentor: 'M',
      status: '',
    }));

    expect(findThesisByKey(list, getThesisKey(thesis))?.title).toBe(
      thesis.title,
    );
    expect(findThesisByKey(list, '')).toBeUndefined();
    expect(findThesisByKey(list, 'missing')).toBeUndefined();
  });
});
