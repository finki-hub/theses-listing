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

import { fetchSheetTheses, mergeTheses } from './sheet.js';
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

    theses.push(...parsed);

    if (parsed.length < PAGE_SIZE) break;

    if (pageNum === MAX_PAGES) {
      throw new Error(
        `Master theses listing exceeded ${String(MAX_PAGES)} pages with page size ${String(PAGE_SIZE)}`,
      );
    }
  }

  return theses;
};

const sheetOrNothing = async (signal: AbortSignal): Promise<MasterThesis[]> => {
  try {
    return await fetchSheetTheses(signal);
  } catch (error) {
    console.warn(
      JSON.stringify({
        event: 'masters_sheet_failed',
        message: error instanceof Error ? error.message : 'unknown',
      }),
    );
    return [];
  }
};

// The thesis system's list with the older theses from FINKI's sheet. An empty
// system list still fails (a sign the login failed), and the sheet being down
// leaves the system's list as it is.
const fetchAllWithSheet = async (
  auth: AuthManager,
  signal: AbortSignal,
): Promise<MasterThesis[]> => {
  const [system, sheet] = await Promise.all([
    fetchAllMasterTheses(auth, signal),
    sheetOrNothing(signal),
  ]);

  return system.length === 0 ? [] : mergeTheses(system, sheet);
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
