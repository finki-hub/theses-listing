import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Diploma } from '@/types';

import {
  DOCTORAL_STATUS,
  fetchDiplomaAbstracts,
  fetchDiplomas,
  fetchDoctoralDissertations,
  fetchMasterTheses,
} from './api';

const DIPLOMA: Diploma = {
  dateOfSubmission: '13.09.2026',
  description: 'Description',
  fileId: null,
  member1: 'Member one',
  member2: 'Member two',
  mentor: 'Mentor',
  status: 'Одбран',
  student: 'Student',
  title: 'Retained diploma',
};

describe('catalog API metadata', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('preserves retained response freshness metadata', async () => {
    // Given
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          Response.json([DIPLOMA], {
            headers: {
              'X-Data-Stale': 'true',
              'X-Data-Updated-At': '2026-09-10T08:30:00.000Z',
            },
          }),
        ),
      ),
    );

    // When
    const result = await fetchDiplomas();

    // Then
    expect(result).toEqual({
      items: [DIPLOMA],
      stale: true,
      updatedAt: '2026-09-10T08:30:00.000Z',
    });
  });
});

describe('fetchDiplomaAbstracts', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks again for the abstracts of an updated list', async () => {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(() =>
      Promise.resolve(Response.json([DIPLOMA])),
    );
    vi.stubGlobal('fetch', fetchMock);

    await fetchDiplomaAbstracts({ listUpdatedAt: 'first', year: '2026' });
    await fetchDiplomaAbstracts({ listUpdatedAt: 'second', year: '2026' });
    await fetchDiplomaAbstracts({ listUpdatedAt: null });

    expect(fetchMock.mock.calls.map(([url]) => new URL(url).search)).toEqual([
      '?abstracts=2026&list=first',
      '?abstracts=2026&list=second',
      '',
    ]);
  });
});

describe('fetchMasterTheses', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows a matched index number like one FINKI gives', async () => {
    const thesis = {
      dateOfPresentation: '',
      description: '',
      fileId: null,
      member: '',
      mentor: 'Mentor',
      president: '',
      status: '',
      title: 'Title',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          Response.json([
            { ...thesis, matchedIndex: '199001', student: 'Matched' },
            { ...thesis, student: '209002 - Listed' },
            { ...thesis, student: 'Unknown' },
          ]),
        ),
      ),
    );

    const { items } = await fetchMasterTheses();

    expect(items.map(({ student }) => student)).toEqual([
      '199001 - Matched',
      '209002 - Listed',
      'Unknown',
    ]);
    expect(items.map(({ matchedIndex }) => matchedIndex)).toEqual([
      '199001',
      undefined,
      undefined,
    ]);
  });
});

/* eslint-disable camelcase -- Directus field names. */
describe('fetchDoctoralDissertations', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('normalizes data API rows into defended theses with a mentor', async () => {
    // Given
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          Response.json({
            data: [
              {
                abstract: 'Апстракт',
                document: 'https://repository.ukim.mk/bitstreams/1/content',
                mentor: { name: 'Ментор' },
                mentor_name: 'Ментор (како е напишано)',
                presented: '2012-05-17',
                repository: 'https://repository.ukim.mk/handle/1',
                student_name: 'Кандидат',
                title: 'Наслов',
                title_en: 'Title',
              },
              {
                mentor_name: 'Ментор',
                // Known only by its year.
                presented: '2013',
                // Not kept: only a full secure address is linked.
                repository: '/handle/2',
                student_name: 'Друг кандидат',
                title: null,
                title_en: 'English only',
              },
              {
                mentor_name: null,
                presented: '2014-03-04',
                student_name: 'Без ментор',
                title: 'Наслов',
                title_en: null,
              },
            ],
          }),
        ),
      ),
    );

    // When
    const result = await fetchDoctoralDissertations();

    // Then
    expect(result).toEqual({
      items: [
        {
          dateOfSubmission: '17.05.2012',
          description: 'Апстракт',
          englishTitle: 'Title',
          fileId: 'https://repository.ukim.mk/bitstreams/1/content',
          member1: '',
          member2: '',
          mentor: 'Ментор',
          repositoryUrl: 'https://repository.ukim.mk/handle/1',
          status: DOCTORAL_STATUS,
          student: 'Кандидат',
          title: 'Наслов',
        },
        {
          dateOfSubmission: '2013',
          description: '',
          fileId: null,
          member1: '',
          member2: '',
          mentor: 'Ментор',
          status: DOCTORAL_STATUS,
          student: 'Друг кандидат',
          title: 'English only',
        },
      ],
      stale: false,
      updatedAt: null,
    });
  });
});
/* eslint-enable camelcase -- Re-enable after the Directus fixtures. */
