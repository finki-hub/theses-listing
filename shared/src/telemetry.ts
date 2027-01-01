/* eslint-disable camelcase -- PostHog wire contract. */
import { BUILD_REVISION } from './build-revision.generated.js';
import { CLIENT_KINDS } from './client-kind.js';

const REVISION = /^[a-f0-9]{40}$/u;
const OUTCOMES = new Set(['client_error', 'ok', 'server_error']);

const ROUTES = new Set([
  '/diplomas',
  '/diplomas/download/:id',
  '/masters',
  '/masters/download/:id',
]);
const METHODS = new Set([
  'DELETE',
  'GET',
  'HEAD',
  'OPTIONS',
  'PATCH',
  'POST',
  'PUT',
]);
const EVENTS = new Set([
  '$exception',
  'query_zero_results',
  'request_completed',
]);
const FAILURE_CATEGORY_VALUES = [
  'handler_error',
  'upstream_auth',
  'upstream_response',
  'upstream_timeout',
] as const;
export type FailureCategory = (typeof FAILURE_CATEGORY_VALUES)[number];
const FAILURE_CATEGORIES = new Set<string>(FAILURE_CATEGORY_VALUES);
const CLIENT_KIND_VALUES = new Set<string>(CLIENT_KINDS);
const FALLBACK_REASONS = new Set([
  'empty_result',
  'incomplete_result',
  'recent_failure',
  'shrunken_result',
  'upstream_auth',
  'upstream_failure',
  'upstream_response',
  'upstream_timeout',
]);

export const telemetryMetadata = () => ({
  analytics_schema_version: 2,
  ...(BUILD_REVISION?.length === 40 &&
    REVISION.test(BUILD_REVISION) && {
      app_revision: BUILD_REVISION,
    }),
});

export const safeRoute = (route: unknown): string =>
  typeof route === 'string' && ROUTES.has(route) ? route : 'unmatched';

export const matchTelemetryRoute = (
  path: string,
  routes: readonly string[],
): string =>
  safeRoute(
    routes.find((route) => {
      if (!route.endsWith('/:id')) return path === route;
      const prefix = route.slice(0, -3);
      const parameter = path.slice(prefix.length);
      return (
        path.startsWith(prefix) &&
        parameter.length > 0 &&
        !parameter.includes('/')
      );
    }),
  );

export const safeMethod = (method: string): string =>
  METHODS.has(method) ? method : 'OTHER';

const allowedString = (value: unknown, allowed: ReadonlySet<string>) =>
  typeof value === 'string' && allowed.has(value) ? value : undefined;

const requestCompletedProperties = (input: Record<string, unknown>) => ({
  ...(allowedString(input.fallback_reason, FALLBACK_REASONS) !== undefined && {
    fallback_reason: input.fallback_reason,
  }),
  method: safeMethod(typeof input.method === 'string' ? input.method : 'OTHER'),
  ...(allowedString(input.outcome, OUTCOMES) !== undefined && {
    outcome: input.outcome,
  }),
  ...(input.stale === true && { stale: true }),
});

const exceptionProperties = (input: Record<string, unknown>) => {
  const category =
    allowedString(input.category, FAILURE_CATEGORIES) ?? 'handler_error';

  // Error Tracking groups issues by the fingerprint the worker adds.
  return { $exception_list: [{ type: category, value: category }], category };
};

export const sanitizeProperties = (
  event: string,
  input: Record<string, unknown>,
): null | Record<string, unknown> => {
  if (!EVENTS.has(event)) return null;
  const properties: Record<string, unknown> = {
    ...telemetryMetadata(),
    $geoip_disable: true,
    $lib: 'cloudflare-worker',
    $process_person_profile: false,
    route: safeRoute(input.route),
  };
  if (
    (event === 'request_completed' || event === '$exception') &&
    allowedString(input.client_kind, CLIENT_KIND_VALUES) !== undefined
  )
    properties.client_kind = input.client_kind;
  const numericFields =
    event === 'request_completed'
      ? ['duration_ms', 'result_count', 'status']
      : ['result_count'];
  for (const key of numericFields) {
    const value = input[key];
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
      properties[key] = value;
  }
  if (event === 'request_completed')
    Object.assign(properties, requestCompletedProperties(input));
  if (
    (event === 'request_completed' || event === 'query_zero_results') &&
    typeof input.cache_hit === 'boolean'
  )
    properties.cache_hit = input.cache_hit;
  if (event === '$exception')
    Object.assign(properties, exceptionProperties(input));
  return properties;
};
