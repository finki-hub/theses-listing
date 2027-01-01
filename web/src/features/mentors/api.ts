import { z } from 'zod';

import {
  type Abstract,
  abstractsResponseSchema,
  type Diploma,
  diplomasResponseSchema,
  type DoctoralDissertation,
  doctoralResponseSchema,
  mastersResponseSchema,
} from '@/types';

import {
  DIPLOMAS_LIST_URL,
  DIPLOMAS_SHORT_LIST_URL,
  DOCTORAL_LIST_URL,
  MASTERS_LIST_URL,
} from './constants';

const UPDATED_AT_SCHEMA = z.iso.datetime();

export type CatalogResult = {
  readonly items: Diploma[];
  readonly stale: boolean;
  readonly updatedAt: null | string;
};

const getCatalogMetadata = (
  response: Response,
): Pick<CatalogResult, 'stale' | 'updatedAt'> => {
  const updatedAtHeader = response.headers.get('X-Data-Updated-At');
  const updatedAtResult = UPDATED_AT_SCHEMA.safeParse(updatedAtHeader);

  return {
    stale: response.headers.get('X-Data-Stale') === 'true',
    updatedAt: updatedAtResult.success ? updatedAtResult.data : null,
  };
};

// Browsers may keep a list for hours, so ask each time whether it is still the
// newest. When it is, the answer is short and the saved list is used.
const RECHECK: RequestInit = { cache: 'no-cache' };

export const fetchDiplomas = async (): Promise<CatalogResult> => {
  const response = await fetch(DIPLOMAS_SHORT_LIST_URL, RECHECK);
  if (!response.ok) {
    throw new Error('Failed to fetch diplomas');
  }

  return {
    items: diplomasResponseSchema.parse(await response.json()),
    ...getCatalogMetadata(response),
  };
};

export type AbstractsRequest = {
  // When the list was updated. The API ignores it, but it keeps the browser
  // from pairing a new list with abstracts it saved earlier.
  readonly listUpdatedAt: null | string;
  // Every year's when not given: the whole list.
  readonly year?: string;
};

export const fetchDiplomaAbstracts = async ({
  listUpdatedAt,
  year,
}: AbstractsRequest): Promise<Abstract[]> => {
  const params = new URLSearchParams({
    ...(year !== undefined && { abstracts: year }),
    ...(listUpdatedAt !== null && { list: listUpdatedAt }),
  });
  const response = await fetch(`${DIPLOMAS_LIST_URL}?${params.toString()}`);
  if (!response.ok) {
    throw new Error('Failed to fetch abstracts');
  }

  return abstractsResponseSchema.parse(await response.json());
};

// Master theses are normalized into the Diploma shape so the rest of the app
// works with a single type.
export const fetchMasterTheses = async (): Promise<CatalogResult> => {
  const response = await fetch(MASTERS_LIST_URL, RECHECK);
  if (!response.ok) {
    throw new Error('Failed to fetch master theses');
  }

  return {
    items: mastersResponseSchema.parse(await response.json()).map((thesis) => ({
      dateOfSubmission: thesis.dateOfPresentation,
      description: thesis.description,
      fileId: thesis.fileId,
      matchedIndex: thesis.matchedIndex,
      member1: thesis.president,
      member2: thesis.member,
      mentor: thesis.mentor,
      status: thesis.status,
      student:
        thesis.matchedIndex === undefined
          ? thesis.student
          : `${thesis.matchedIndex} - ${thesis.student}`,
      title: thesis.title,
    })),
    ...getCatalogMetadata(response),
  };
};

// Every listed dissertation has been defended; the data API keeps no status,
// so they all carry this one.
export const DOCTORAL_STATUS = 'Одбранета';

const ISO_DATE_REGEX = /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})$/u;

// The matched staff member's name, so that spellings of one mentor group
// together; the name as written when no staff member is matched.
const mentorOf = (dissertation: DoctoralDissertation): string =>
  (dissertation.mentor?.name ?? dissertation.mentor_name ?? '').trim();

// The data API writes dates as YYYY-MM-DD; the app reads DD.MM.YYYY.
const toCatalogDate = (date: string): string => {
  const groups = ISO_DATE_REGEX.exec(date.trim())?.groups;
  return groups
    ? `${groups['day'] ?? ''}.${groups['month'] ?? ''}.${groups['year'] ?? ''}`
    : date;
};

// Doctoral dissertations are normalized into the Diploma shape too: they
// have no committee, their document is the full text's address in the UKIM
// repository (when it holds one) and a date may be only the year. The
// listing groups by mentor, so a dissertation with no known
// mentor is left out here, keeping the totals in step with the list.
export const fetchDoctoralDissertations = async (): Promise<CatalogResult> => {
  const response = await fetch(DOCTORAL_LIST_URL);
  if (!response.ok) {
    throw new Error('Failed to fetch doctoral dissertations');
  }

  const { data } = doctoralResponseSchema.parse(await response.json());

  return {
    items: data
      .filter((dissertation) => mentorOf(dissertation) !== '')
      .map((dissertation) => {
        const title = dissertation.title ?? dissertation.title_en ?? '';
        const englishTitle = dissertation.title_en ?? '';

        return {
          dateOfSubmission: toCatalogDate(dissertation.presented),
          description: dissertation.abstract ?? '',
          ...(englishTitle !== '' &&
            englishTitle !== title && { englishTitle }),
          fileId: dissertation.document ?? null,
          member1: '',
          member2: '',
          mentor: mentorOf(dissertation),
          ...(dissertation.repository?.startsWith('https://') === true && {
            repositoryUrl: dissertation.repository,
          }),
          status: DOCTORAL_STATUS,
          student: dissertation.student_name,
          title,
        };
      }),
    stale: false,
    updatedAt: null,
  };
};
