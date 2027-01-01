import { createCatalogApp } from 'theses-listing-shared/src/catalog-app.js';
import { CatalogUpstreamResponseError } from 'theses-listing-shared/src/catalog-list.js';
import { redirectAliasHost } from 'theses-listing-shared/src/host-redirect.js';

import { fetchDiplomaFile, fetchDiplomaList } from '@/fetch.js';

import { type Diploma, parseDiplomas } from './utils.js';

const CACHE_KEY = 'https://diplomski-api.finki-hub.com/diplomas';
const DIPLOMA_LIST_CACHE_TTL = 3_600; // 1 hour
const DIPLOMA_LIST_STALE_TTL = 604_800; // 7 days
const UPSTREAM_TIMEOUT_MS = 30_000;
const ANALYTICS = {
  distinctId: 'bachelors-api-worker',
  service: 'bachelors-api',
} as const;

const DATE_YEAR = /^\d{1,2}\.\d{1,2}\.(?<year>\d{4})(?:\s|$)/u;

const app = createCatalogApp<Diploma>({
  abstractViews: {
    toAbstract: ({
      dateOfSubmission,
      description,
      mentor,
      student,
      title,
    }) => ({
      dateOfSubmission,
      description,
      mentor,
      student,
      title,
    }),
    toListed: (thesis) => ({ ...thesis, description: undefined }),
    yearOf: ({ dateOfSubmission }) =>
      DATE_YEAR.exec(dateOfSubmission.trim())?.groups?.year ?? null,
  },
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
    fallbackFilename: (id) => `diploma_${id}.pdf`,
    fetchFile: fetchDiplomaFile,
    path: '/diplomas/download/:id',
  },
  emptyError: 'No diplomas found — authentication may have failed',
  fetchItems: async (auth, signal) => {
    const diplomasResponse = await fetchDiplomaList(auth, signal);
    if (!diplomasResponse.ok) {
      throw new CatalogUpstreamResponseError(diplomasResponse.status);
    }

    const diplomasHtml = await diplomasResponse.text();

    return parseDiplomas(diplomasHtml);
  },
  listPath: '/diplomas',
  requiredFields: ['mentor', 'status', 'student', 'title'],
  staleTtlSeconds: DIPLOMA_LIST_STALE_TTL,
  timeoutMs: UPSTREAM_TIMEOUT_MS,
  ttlSeconds: DIPLOMA_LIST_CACHE_TTL,
});

const API_HOST_ALIASES = {
  'diplomas-api.finki-hub.com': 'bachelors-api.finki-hub.com',
  'diplomski-api.finki-hub.com': 'bachelors-api.finki-hub.com',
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
