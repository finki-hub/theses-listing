import type { Page } from '@playwright/test';
import type { z } from 'zod';

import type {
  Diploma,
  doctoralDissertationSchema,
  masterThesisSchema,
} from '../src/types';

import {
  DIPLOMAS_LIST_URL,
  DIPLOMAS_SHORT_LIST_URL,
  DOCTORAL_LIST_URL,
  getDiplomaAbstractsUrl,
  MASTERS_LIST_URL,
} from '../src/features/mentors/constants';

const GORAN = 'Goran Iliev';

// Small, made-up catalogs: enough to exercise search, the state filter,
// expansion and both sections without depending on the live APIs.
const robotsThesis: Diploma = {
  dateOfSubmission: '12.03.2025',
  description: 'A study of path planning for warehouse robots.',
  fileId: 'file-1',
  member1: 'Elena Trajkovska',
  member2: GORAN,
  mentor: 'Ana Petrovska',
  status: 'Одбрана',
  student: 'Ivan Stojanov',
  title: 'Path planning for warehouse robots',
};

export const diplomas: Diploma[] = [
  robotsThesis,
  {
    dateOfSubmission: '02.10.2026',
    description: 'A mobile app for planning trips.',
    fileId: null,
    member1: 'Elena Trajkovska',
    member2: GORAN,
    mentor: 'Ana Petrovska',
    status: 'Пријава',
    student: 'Maja Kostova',
    title: 'Trip planner for mobile devices',
  },
  {
    dateOfSubmission: '15.05.2026',
    description: 'Comparing compression codecs.',
    fileId: null,
    member1: 'Ana Petrovska',
    member2: GORAN,
    mentor: 'Marko Nikolov',
    status: 'Откажана',
    student: 'Petar Ristov',
    title: 'Comparing lossless compression codecs',
  },
];

export const masters: Array<z.infer<typeof masterThesisSchema>> = [
  {
    dateOfPresentation: '11.11.2026',
    description: 'Language models for medical text.',
    fileId: null,
    member: GORAN,
    mentor: 'Elena Trajkovska',
    president: 'Ana Petrovska',
    status: '13. Додавање точка за ННС за предлог на комисија.',
    student: 'Sara Velkova',
    title: 'Language models for medical records',
  },
];

/* eslint-disable camelcase -- Directus field names. */
export const DOCTORAL_DOCUMENT =
  'https://repository.ukim.mk/server/api/core/bitstreams/1/content';

export const DOCTORAL_REPOSITORY_PAGE =
  'https://repository.ukim.mk/handle/20.500.12188/1';

export const doctoral: Array<z.infer<typeof doctoralDissertationSchema>> = [
  {
    document: DOCTORAL_DOCUMENT,
    mentor_name: GORAN,
    presented: '2024-06-14',
    repository: DOCTORAL_REPOSITORY_PAGE,
    student_name: 'Vesna Dimova',
    title: 'Graph neural networks for traffic forecasting',
    title_en: 'Graph neural networks for traffic forecasting (EN)',
  },
];
/* eslint-enable camelcase -- Re-enable after the Directus fixture. */

const jsonResponse = (body: unknown) => ({
  body: JSON.stringify(body),
  contentType: 'application/json',
  headers: {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'X-Data-Updated-At, X-Data-Stale',
    'X-Data-Updated-At': '2026-11-20T08:00:00.000Z',
  },
  status: 200,
});

// Enough mentors for the list to span several screens.
export const createLongCatalog = (mentors: number): Diploma[] =>
  Array.from({ length: mentors }, (_, index) => ({
    ...robotsThesis,
    // Spread over five years, so the per-year chart has something to show.
    dateOfSubmission: `01.06.${2_018 + (index % 5)}`,
    mentor: `Mentor ${String(index + 1).padStart(3, '0')}`,
    title: `Thesis ${index + 1}`,
  }));

export const mockCatalogs = async (
  page: Page,
  options: {
    diplomas?: Diploma[];
    doctoral?: typeof doctoral;
    failAbstractsOnce?: boolean;
    failDiplomasOnce?: boolean;
    masters?: typeof masters;
  } = {},
) => {
  const diplomaCatalog = options.diplomas ?? diplomas;
  const masterCatalog = options.masters ?? masters;
  let abstractFailures = options.failAbstractsOnce ? 1 : 0;
  let diplomaFailures = options.failDiplomasOnce ? 1 : 0;

  // The whole list, and a year's abstracts: both are asked for abstracts.
  const abstractUrls = new Set([
    DIPLOMAS_LIST_URL,
    ...diplomaCatalog.map(({ dateOfSubmission }) =>
      getDiplomaAbstractsUrl(dateOfSubmission.slice(-4)),
    ),
  ]);
  await page.route(
    (url) => abstractUrls.has(url.href),
    async (route) => {
      if (abstractFailures > 0) {
        abstractFailures -= 1;
        await route.fulfill({
          headers: { 'Access-Control-Allow-Origin': '*' },
          status: 500,
        });
        return;
      }

      const year = new URL(route.request().url()).searchParams.get('abstracts');
      await route.fulfill(
        jsonResponse(
          diplomaCatalog.filter(
            ({ dateOfSubmission }) =>
              year === null || dateOfSubmission.endsWith(year),
          ),
        ),
      );
    },
  );
  await page.route(DIPLOMAS_SHORT_LIST_URL, async (route) => {
    if (diplomaFailures > 0) {
      diplomaFailures -= 1;
      await route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        status: 500,
      });
      return;
    }

    await route.fulfill(
      jsonResponse(
        diplomaCatalog.map((diploma) => ({
          ...diploma,
          description: undefined,
        })),
      ),
    );
  });
  await page.route(MASTERS_LIST_URL, async (route) => {
    await route.fulfill(jsonResponse(masterCatalog));
  });
  await page.route(DOCTORAL_LIST_URL, async (route) => {
    await route.fulfill(jsonResponse({ data: options.doctoral ?? doctoral }));
  });
};

// English UI, so assertions read naturally and don't depend on the default.
export const useEnglish = async (page: Page) => {
  await page.addInitScript(() => {
    localStorage.setItem('finki-hub-lang', 'en');
  });
};
