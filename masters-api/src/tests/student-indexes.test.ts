import { describe, expect, it } from 'vitest';

import type { MasterThesis } from '../utils.js';

import { withStudentIndex } from '../student-indexes.js';

const thesis: MasterThesis = {
  dateOfPresentation: '',
  description: '',
  fileId: '1',
  member: '',
  mentor: 'Test Mentor',
  president: '',
  status: '',
  student: 'Test Student',
  title: 'Title',
};

describe('student indexes', () => {
  it('puts the known index before a bare name', () => {
    expect(withStudentIndex(thesis)).toStrictEqual({
      ...thesis,
      student: '239002 - Test Student',
    });
  });

  it('keeps an index FINKI gives itself', () => {
    const listed = { ...thesis, student: '123456 - Test Student' };

    expect(withStudentIndex(listed)).toBe(listed);
  });

  it('leaves other theses and blank students alone', () => {
    const unknown = { ...thesis, fileId: 'unknown' };
    const noFile = { ...thesis, fileId: null };
    const blank = { ...thesis, student: '' };

    expect(withStudentIndex(unknown)).toBe(unknown);
    expect(withStudentIndex(noFile)).toBe(noFile);
    expect(withStudentIndex(blank)).toBe(blank);
  });
});
