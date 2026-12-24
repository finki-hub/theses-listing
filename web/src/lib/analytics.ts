/* eslint-disable camelcase -- PostHog wire contract. */
import type { CaptureResult, PostHog } from 'posthog-js';

import { observeErrors, sanitizeException } from './analytics-errors';
import { pageviewReferrerKind } from './analytics-referrer';
import { BUILD_REVISION } from './build-revision.generated';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const REVISION = /^[a-f0-9]{40}$/u;
const LIB = /^[a-z][a-z-]{0,31}$/u;
const LIB_VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[\w.]{1,32})?$/u;
const SERVICE = 'theses-listing';
const DEVICE_FIELDS = ['$browser', '$device_type', '$os'];
const MAX_DEVICE_LENGTH = 64;
const EVENTS = new Set([
  '$exception',
  '$pageview',
  '$web_vitals',
  'catalog_load_result',
  'catalog_search',
  'document_download_result',
  'result_clicked',
  'search_zero_results',
  'service_visit',
]);
const WEB_VITALS = ['CLS', 'FCP', 'INP', 'LCP'];
const HOST = /^[\da-z](?:[\da-z.-]{0,251}[\da-z])?(?::\d{1,5})?$/iu;
const DEFAULT_POSTHOG_HOST = 'https://eu.i.posthog.com';
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

const SECTIONS: ReadonlySet<unknown> = new Set([
  'diplomas',
  'doctoral',
  'masters',
]);
const hasValidSection = (input: Record<string, unknown>) =>
  SECTIONS.has(input['section']);

const isAllowedString = (
  value: unknown,
  allowed: readonly string[],
): value is string => typeof value === 'string' && allowed.includes(value);

const documentDownloadDimensions = (
  input: Record<string, unknown>,
): null | Record<string, unknown> => {
  const outcome = input['outcome'];
  if (
    !hasValidSection(input) ||
    !isAllowedString(outcome, [
      'browser_handoff',
      'client_error',
      'http_error',
      'invalid_response',
      'not_found',
    ])
  )
    return null;
  const dimensions: Record<string, unknown> = {
    outcome,
    section: input['section'],
  };
  const attempt = input['search_attempt_id'];
  if (typeof attempt === 'string' && UUID.test(attempt))
    dimensions['search_attempt_id'] = attempt;
  return dimensions;
};

const catalogLoadDimensions = (
  input: Record<string, unknown>,
): null | Record<string, unknown> => {
  const outcome = input['outcome'];
  const trigger = input['trigger'];
  if (
    !hasValidSection(input) ||
    !isAllowedString(outcome, ['error', 'fresh', 'stale']) ||
    !isAllowedString(trigger, ['initial', 'retry'])
  )
    return null;
  const dimensions: Record<string, unknown> = {
    outcome,
    section: input['section'],
    trigger,
  };
  if (outcome === 'error' && typeof input['retained_data'] === 'boolean')
    dimensions['retained_data'] = input['retained_data'];
  return dimensions;
};

// The shape of the search, never its text.
const queryDimensions = (
  input: Record<string, unknown>,
): Record<string, unknown> => {
  const dimensions: Record<string, unknown> = {};
  if (typeof input['has_filter'] === 'boolean')
    dimensions['has_filter'] = input['has_filter'];
  if (
    isAllowedString(input['query_script'], [
      'cyrillic',
      'latin',
      'mixed',
      'other',
    ])
  )
    dimensions['query_script'] = input['query_script'];
  if (isCount(input['query_word_count']))
    dimensions['query_word_count'] = input['query_word_count'];
  return dimensions;
};

const rankClickDimensions = (
  input: Record<string, unknown>,
  properties: Record<string, unknown>,
): null | Record<string, unknown> => {
  if (!isCount(input['position'])) return null;
  properties['position'] = input['position'];
  return properties;
};

const searchResultDimensions = (
  event: string,
  input: Record<string, unknown>,
  properties: Record<string, unknown>,
): null | Record<string, unknown> => {
  const trigger = input['trigger'];
  if (
    event === 'catalog_search' &&
    !isAllowedString(trigger, [
      'data_refresh',
      'filter_change',
      'initial',
      'query_edit',
      'sort_change',
    ])
  )
    return null;
  if (event === 'search_zero_results' && input['result_count'] !== 0)
    return null;
  if (
    !isCount(input['result_count']) ||
    properties['search_attempt_id'] === undefined
  )
    return null;
  properties['result_count'] = input['result_count'];
  Object.assign(properties, queryDimensions(input));
  if (event === 'catalog_search') {
    properties['trigger'] = trigger;
    // How many mentors opened on their own, showing matches without a click.
    if (isCount(input['auto_expanded_count']))
      properties['auto_expanded_count'] = input['auto_expanded_count'];
  }
  return properties;
};

const searchDimensions = (
  event: string,
  input: Record<string, unknown>,
): null | Record<string, unknown> => {
  if (!hasValidSection(input)) return null;
  const properties: Record<string, unknown> = { section: input['section'] };
  const attempt = input['search_attempt_id'];
  if (typeof attempt === 'string' && UUID.test(attempt))
    properties['search_attempt_id'] = attempt;
  return event === 'result_clicked'
    ? rankClickDimensions(input, properties)
    : searchResultDimensions(event, input, properties);
};

// The routes of App.tsx; any other path is a mistyped or foreign one.
const PAGE_PATHS = new Set(['/', '/doctoral', '/masters', '/mentors']);
const TRAILING_SLASH = /\/$/u;
const knownPath = (pathname: string): string => {
  // The router ignores case too.
  const route = pathname.toLowerCase().replace(TRAILING_SLASH, '') || '/';
  return PAGE_PATHS.has(route) ? route : '/:other';
};

const originAndPath = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? `${url.origin}${knownPath(url.pathname)}`
      : undefined;
  } catch {
    return undefined;
  }
};

const webVitalsDimensions = (
  input: Record<string, unknown>,
): null | Record<string, unknown> => {
  const dimensions: Record<string, unknown> = {};
  // Only the metric values: the `_event` objects carry URLs and DOM targets.
  for (const metric of WEB_VITALS) {
    const key = `$web_vitals_${metric}_value`;
    const value = input[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0)
      dimensions[key] = value;
  }
  if (Object.keys(dimensions).length === 0) return null;
  const host = input['$host'];
  if (typeof host === 'string' && HOST.test(host)) dimensions['$host'] = host;
  const currentUrl = originAndPath(input['$current_url']);
  if (currentUrl !== undefined) {
    dimensions['$current_url'] = currentUrl;
    dimensions['$pathname'] = new URL(currentUrl).pathname;
  }
  return dimensions;
};

const pageviewDimensions = (
  input: Record<string, unknown>,
): null | Record<string, unknown> => {
  const page = originAndPath(input['$current_url']);
  if (page === undefined) return null;
  const { host, pathname } = new URL(page);
  return {
    $current_url: page,
    $host: host,
    $pathname: pathname,
    referrer_kind: pageviewReferrerKind(input['navigation_type']),
  };
};

const eventDimensions = (
  event: string,
  input: Record<string, unknown>,
): null | Record<string, unknown> => {
  if (event === 'service_visit') return {};
  if (event === '$web_vitals') return webVitalsDimensions(input);
  if (event === '$pageview') return pageviewDimensions(input);
  if (event === '$exception') return sanitizeException(input, SERVICE);
  if (event === 'document_download_result')
    return documentDownloadDimensions(input);
  return event === 'catalog_load_result'
    ? catalogLoadDimensions(input)
    : searchDimensions(event, input);
};

const deviceProperties = (input: Record<string, unknown>) =>
  Object.fromEntries(
    DEVICE_FIELDS.map((key) => [key, input[key]] as const).filter(
      ([, value]) =>
        typeof value === 'string' &&
        value.length > 0 &&
        value.length <= MAX_DEVICE_LENGTH,
    ),
  );

// Reconstruct both envelope and properties: SDK defaults include URLs and referrers.
export const sanitizeAnalytics = (
  event: CaptureResult | null,
): CaptureResult | null => {
  if (!event || !EVENTS.has(event.event) || !UUID.test(event.uuid)) return null;
  const input = event.properties;
  const dimensions = eventDimensions(event.event, input);
  if (!dimensions) return null;
  const properties: Record<string, unknown> = {
    ...deviceProperties(input),
    ...dimensions,
    // Keep PostHog from resolving the sender IP to city, postcode or coordinates.
    $geoip_disable: true,
    $process_person_profile: false,
    analytics_schema_version: 2,
    service: SERVICE,
    token: import.meta.env.VITE_POSTHOG_KEY?.trim(),
  };
  if (BUILD_REVISION?.length === 40 && REVISION.test(BUILD_REVISION))
    properties['app_revision'] = BUILD_REVISION;
  for (const key of [
    'distinct_id',
    '$device_id',
    '$session_id',
    '$window_id',
  ]) {
    const value: unknown = input[key];
    if (typeof value === 'string' && UUID.test(value)) properties[key] = value;
  }
  for (const [key, pattern] of [
    ['$lib', LIB],
    ['$lib_version', LIB_VERSION],
  ] as const) {
    const value: unknown = input[key];
    if (typeof value === 'string' && pattern.test(value))
      properties[key] = value;
  }
  return {
    event: event.event,
    properties,
    timestamp:
      event.timestamp instanceof Date &&
      Number.isFinite(event.timestamp.getTime())
        ? // eslint-disable-next-line unicorn/prefer-temporal -- PostHog requires a Date timestamp.
          new Date(event.timestamp)
        : undefined,
    uuid: event.uuid,
  };
};

// posthog-js is about half of the bundle, so it is loaded in its own chunk
// after the app starts. Events captured before it arrives are queued.
const MAX_PENDING_EVENTS = 50;
type QueuedEvent = [
  event: string,
  properties: Record<string, unknown>,
  timestamp?: Date,
];

// Queued events keep the time they happened, not the time the SDK arrived.
const pendingEvents: QueuedEvent[] = [];
const sdk: {
  client: null | PostHog;
  loading: null | Promise<void>;
  visitedAt: Date | undefined;
} = {
  client: null,
  loading: null,
  visitedAt: undefined,
};

const captureSafely = (
  posthog: PostHog,
  [event, properties, timestamp]: QueuedEvent,
) => {
  try {
    posthog.capture(event, properties, timestamp ? { timestamp } : undefined);
  } catch {
    // Telemetry is best-effort and must never affect app behavior.
  }
};

const posthogHost = (): string => {
  const configured = import.meta.env.VITE_POSTHOG_HOST?.trim();
  return configured && configured.length > 0
    ? configured
    : DEFAULT_POSTHOG_HOST;
};

const startPostHog = (posthog: PostHog, key: string) => {
  posthog.init(key, {
    advanced_disable_feature_flags: true,
    advanced_disable_flags: true,
    api_host: posthogHost(),
    autocapture: false,
    before_send: sanitizeAnalytics,
    capture_dead_clicks: false,
    capture_exceptions: false,
    capture_heatmaps: false,
    capture_pageleave: false,
    // The first view and the switches between the sections, which are routes.
    capture_pageview: 'history_change',
    capture_performance: {
      network_timing: false,
      web_vitals: true,
      web_vitals_attribution: false,
    },
    debug: false,
    disable_conversations: true,
    disable_external_dependency_loading: true,
    disable_session_recording: true,
    disable_surveys: true,
    disable_web_experiments: true,
    logs: { beforeSend: () => null, captureConsoleLogs: false },
    metrics: { beforeSend: () => null, network: false },
    persistence: 'memory',
    person_profiles: 'never',
    respect_dnt: true,
    save_campaign_params: false,
    save_referrer: false,
  });
  sdk.client = posthog;
  // The visit started when analytics was initialized, before any queued event.
  captureSafely(posthog, ['service_visit', {}, sdk.visitedAt]);
  for (const queued of pendingEvents.splice(0)) {
    captureSafely(posthog, queued);
  }
};

// Bundled because external scripts are never loaded. A failure here only
// loses web vitals, not the rest of the telemetry.
const loadWebVitals = async () => {
  try {
    await import('posthog-js/dist/web-vitals');
  } catch {
    // Web vitals are optional.
  }
};

const loadPostHog = async (key: string) => {
  try {
    const [{ posthog }] = await Promise.all([
      import('posthog-js'),
      loadWebVitals(),
    ]);
    startPostHog(posthog, key);
  } catch {
    // Telemetry is best-effort; a blocked or failed chunk is ignored.
    pendingEvents.length = 0;
  }
};

export const captureAnalytics = (
  event: string,
  properties: Record<string, unknown>,
) => {
  if (!import.meta.env.VITE_POSTHOG_KEY?.trim()) return;
  if (sdk.client) {
    captureSafely(sdk.client, [event, properties]);
  } else if (pendingEvents.length < MAX_PENDING_EVENTS) {
    // eslint-disable-next-line unicorn/prefer-temporal -- PostHog requires a Date timestamp.
    pendingEvents.push([event, properties, new Date()]);
  }
};

export const initAnalytics = (): Promise<void> => {
  const key = import.meta.env.VITE_POSTHOG_KEY?.trim();
  if (!key) return Promise.resolve();

  if (!sdk.loading) {
    // eslint-disable-next-line unicorn/prefer-temporal -- PostHog requires a Date timestamp.
    sdk.visitedAt = new Date();
    sdk.loading = loadPostHog(key);
    observeErrors(SERVICE, captureAnalytics);
  }
  return sdk.loading;
};
