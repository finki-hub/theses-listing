import type { Abstract } from '@/types';

import {
  type AbstractsRequest,
  type CatalogResult,
  fetchDiplomaAbstracts,
  fetchDiplomas,
  fetchDoctoralDissertations,
  fetchMasterTheses,
} from './api';
import {
  DIPLOMAS_FILE_URL,
  MASTERS_FILE_URL,
  STATUS_STAGES,
} from './constants';
import { createFileUrlGetter } from './utils';

export type SectionConfig = {
  basePath: string;
  // For a section whose list comes without the abstracts: those of a year, or
  // all of them.
  fetchAbstracts?: (request: AbstractsRequest) => Promise<readonly Abstract[]>;
  fetchTheses: () => Promise<CatalogResult>;
  getFileUrl: (fileId: null | string) => null | string;
  getStatusStage: (status: string) => null | number;
  id: SectionId;
  // Whether a (lower-cased, trimmed) status means the thesis is defended or finished.
  isComplete: (status: string, stage: null | number) => boolean;
  maxStatusStage: number;
};

export type SectionId = 'diplomas' | 'doctoral' | 'masters';

// Doctoral dissertations are kept in the data API and listed only once
// defended: their section has no workflow to track progress through and no
// refresh time to report. Their documents are in the UKIM repository, which
// refuses requests from other sites, so a document opens as a link there
// rather than downloading here.
export const linksDocuments = (section: SectionId): boolean =>
  section === 'doctoral';

export const tracksProgress = (section: SectionId): boolean =>
  section !== 'doctoral';

export const reportsRefreshTime = (section: SectionId): boolean =>
  section !== 'doctoral';

// The mentor table's columns: rank (when sorted by count), mentor, in
// progress (where tracked) and count.
export const columnCount = (section: SectionId, showRank: boolean): number =>
  2 + (showRank ? 1 : 0) + (tracksProgress(section) ? 1 : 0);

const findDiplomaStatusStage = (status: string): null | number => {
  const lower = status.toLowerCase();

  for (const [keyword, stage] of STATUS_STAGES) {
    if (lower.includes(keyword)) {
      return stage;
    }
  }

  return null;
};

// Masters statuses are numbered workflow steps ("12. Архивирање…"); the
// cancelled status carries no number and maps to no stage.
const MASTERS_STATUS_STAGE_REGEX = /^(?<stage>\d+)\./u;

const findMastersStatusStage = (status: string): null | number => {
  const stage = MASTERS_STATUS_STAGE_REGEX.exec(status.trim())?.groups?.[
    'stage'
  ];

  return stage ? Number(stage) : null;
};

export type StatusInfo = {
  maxStage: number;
  stage: null | number;
  tone: StatusTone;
};

export type StatusTone = 'cancelled' | 'complete' | 'progress' | 'unknown';

const CANCELLED_KEYWORD = 'откаж';

export const getStatusInfo = (
  config: Pick<
    SectionConfig,
    'getStatusStage' | 'isComplete' | 'maxStatusStage'
  >,
  status: string,
): StatusInfo => {
  const stage = config.getStatusStage(status);
  const normalized = status.trim().toLowerCase();
  let tone: StatusTone = 'progress';

  if (normalized.length === 0) {
    tone = 'unknown';
  } else if (normalized.includes(CANCELLED_KEYWORD)) {
    tone = 'cancelled';
  } else if (config.isComplete(normalized, stage)) {
    tone = 'complete';
  }

  return { maxStage: config.maxStatusStage, stage, tone };
};

// Many theses share a status, so resolve each distinct status's tone once.
export const createStatusToneResolver = (
  config: Pick<
    SectionConfig,
    'getStatusStage' | 'isComplete' | 'maxStatusStage'
  >,
) => {
  const cache = new Map<string, StatusTone>();
  return (status: string): StatusTone => {
    let tone = cache.get(status);
    if (tone === undefined) {
      tone = getStatusInfo(config, status).tone;
      cache.set(status, tone);
    }

    return tone;
  };
};

export const DIPLOMAS_SECTION: SectionConfig = {
  basePath: '/',
  fetchAbstracts: fetchDiplomaAbstracts,
  fetchTheses: fetchDiplomas,
  getFileUrl: createFileUrlGetter(DIPLOMAS_FILE_URL),
  getStatusStage: findDiplomaStatusStage,
  id: 'diplomas',
  // "Одбрана" (defended) and the archiving steps that follow it. Statuses that
  // merely mention the defense, such as scheduling it, are still in progress.
  isComplete: (status) =>
    status.startsWith('одбран') || status.startsWith('архив'),
  maxStatusStage: 9,
};

export const MASTERS_SECTION: SectionConfig = {
  basePath: '/masters',
  fetchTheses: fetchMasterTheses,
  getFileUrl: createFileUrlGetter(MASTERS_FILE_URL),
  getStatusStage: findMastersStatusStage,
  id: 'masters',
  // Step 23 is the post-defense archiving, step 24 marks the thesis finished.
  isComplete: (_status, stage) => stage !== null && stage >= 23,
  maxStatusStage: 24,
};

export const DOCTORAL_SECTION: SectionConfig = {
  basePath: '/doctoral',
  fetchTheses: fetchDoctoralDissertations,
  // The document's address in the UKIM repository, kept only when it is one.
  getFileUrl: (fileId) =>
    fileId?.startsWith('https://') === true ? fileId : null,
  getStatusStage: () => null,
  id: 'doctoral',
  // Only defended dissertations are listed.
  isComplete: () => true,
  maxStatusStage: 0,
};
