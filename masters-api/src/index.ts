import type { AuthManager } from 'theses-listing-shared/src/auth.js';

import { createCatalogApp } from 'theses-listing-shared/src/catalog-app.js';
import { CatalogUpstreamResponseError } from 'theses-listing-shared/src/catalog-list.js';
import { redirectAliasHost } from 'theses-listing-shared/src/host-redirect.js';

import type { MasterThesis } from '@/utils.js';

import {
  fetchMastersListPage,
  fetchMasterThesisFile,
  PAGE_SIZE,
} from '@/fetch.js';

import { fetchMatchedIndexes, withMatchedIndex } from './matched-indexes.js';
import { fetchSheetTheses, mergeTheses } from './sheet.js';
import { withStudentIndex } from './student-indexes.js';
import { parseMasterTheses } from './utils.js';

const CACHE_KEY = 'https://magisterski-api.finki-hub.com/masters';
const MASTERS_LIST_CACHE_TTL = 3_600; // 1 hour
const MASTERS_LIST_STALE_TTL = 604_800; // 7 days
const UPSTREAM_TIMEOUT_MS = 30_000;
// Safety valve in case the catalog ever outgrows the upstream page size.
const MAX_PAGES = 3;
const ANALYTICS = {
  distinctId: 'masters-api-worker',
  service: 'masters-api',
} as const;

const fetchAllMasterTheses = async (
  auth: AuthManager,
  signal: AbortSignal,
): Promise<MasterThesis[]> => {
  const theses: MasterThesis[] = [];

  for (let pageNum = 1; pageNum <= MAX_PAGES; pageNum++) {
    const listResponse = await fetchMastersListPage(auth, pageNum, signal);
    if (!listResponse.ok) {
      throw new CatalogUpstreamResponseError(listResponse.status);
    }

    const parsed = parseMasterTheses(await listResponse.text());

    theses.push(...parsed.map((thesis) => withStudentIndex(thesis)));

    if (parsed.length < PAGE_SIZE) break;

    if (pageNum === MAX_PAGES) {
      throw new Error(
        `Master theses listing exceeded ${String(MAX_PAGES)} pages with page size ${String(PAGE_SIZE)}`,
      );
    }
  }

  return theses;
};

// The thesis system's list with the older theses from FINKI's sheet. An empty
// system list still fails (a sign the login failed), and either source failing
// serves the last good list rather than caching a partial one.
const fetchAllWithSheet = async (
  auth: AuthManager,
  signal: AbortSignal,
): Promise<MasterThesis[]> => {
  const [system, sheet, matchedIndexes] = await Promise.all([
    fetchAllMasterTheses(auth, signal),
    fetchSheetTheses(signal),
    fetchMatchedIndexes(signal),
  ]);

  return system.length === 0
    ? []
    : mergeTheses(system, sheet).map((thesis) =>
        withMatchedIndex(thesis, matchedIndexes),
      );
};

const app = createCatalogApp({
  analytics: ANALYTICS,
  cacheKey: CACHE_KEY,
  corsExposeHeaders: [
    'Content-Disposition',
    'Content-Length',
    'Content-Type',
    'Warning',
    'X-Data-Stale',
    'X-Data-Updated-At',
  ],
  download: {
    fallbackFilename: (id) => `master_thesis_${id}.pdf`,
    fetchFile: fetchMasterThesisFile,
    path: '/masters/download/:id',
  },
  emptyError: 'No master theses found — authentication may have failed',
  fetchItems: fetchAllWithSheet,
  listPath: '/masters',
  requiredFields: ['mentor', 'status', 'student', 'title'],
  staleTtlSeconds: MASTERS_LIST_STALE_TTL,
  timeoutMs: UPSTREAM_TIMEOUT_MS,
  ttlSeconds: MASTERS_LIST_CACHE_TTL,
});

const API_HOST_ALIASES = {
  'magisterski-api.finki-hub.com': 'masters-api.finki-hub.com',
} as const;

const handleRequest = (...args: Parameters<typeof app.fetch>) =>
  redirectAliasHost(args[0], {
    aliases: API_HOST_ALIASES,
    allowAnyOrigin: true,
    skipOptions: true,
    status: 308,
  }) ?? app.fetch(...args);

const worker = { fetch: handleRequest };

export default worker;
