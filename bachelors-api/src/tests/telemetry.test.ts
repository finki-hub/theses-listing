/* eslint-disable camelcase -- Assert the PostHog protocol. */
import { casAuthErrorMessage } from 'theses-listing-shared/src/auth.js';
import { createCatalogApp } from 'theses-listing-shared/src/catalog-app.js';
import {
  CatalogUpstreamResponseError,
  CatalogUpstreamTimeoutError,
} from 'theses-listing-shared/src/catalog-list.js';
import { sanitizeProperties } from 'theses-listing-shared/src/telemetry.js';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('theses-listing-shared/src/build-revision.generated.js', () => ({
  BUILD_REVISION: 'a'.repeat(40),
}));

const PRIVATE = 'Private Student Thesis Advisor 123456';
const EXCEPTION = '$exception';
const DIPLOMAS_URL = 'https://example.test/diplomas';
const BROWSER = {
  headers: {
    'user-agent':
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  },
};
const ENV = {
  CAS_PASSWORD: 'fake',
  CAS_USERNAME: 'fake',
  POSTHOG_HOST: 'https://telemetry.invalid',
  POSTHOG_KEY: 'fake',
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(['diplomas', 'masters'])(
  'minimizes %s request bodies and owned error logs without changing responses',
  async (service) => {
    const requests: string[] = [];
    const tasks: Array<Promise<unknown>> = [];
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', (_url: unknown, options: { body: string }) => {
      requests.push(options.body);
      return Promise.resolve(Response.json({ status: 1 }));
    });
    vi.stubGlobal('caches', {
      default: {
        match: () => Promise.resolve(undefined),
        put: () => Promise.resolve(),
      },
    });
    const app = createCatalogApp({
      analytics: {
        distinctId: `${service}-api-worker`,
        service: `${service}-api`,
      },
      cacheKey: `https://example.test/${service}`,
      corsExposeHeaders: [],
      download: {
        fallbackFilename: () => 'file.pdf',
        fetchFile: () => {
          throw new Error(PRIVATE, { cause: { cookie: PRIVATE } });
        },
        path: `/${service}/download/:id`,
      },
      emptyError: 'No items',
      fetchItems: () => Promise.resolve([{ student: PRIVATE, title: PRIVATE }]),
      listPath: `/${service}`,
      requiredFields: [],
      staleTtlSeconds: 60,
      timeoutMs: 50,
      ttlSeconds: 60,
    });
    const ctx = {
      passThroughOnException: () => {},
      props: {},
      waitUntil: (task: Promise<unknown>) => {
        tasks.push(task);
      },
    };
    const list = await app.request(
      `https://example.test/${service}?q=${encodeURIComponent(PRIVATE)}`,
      {
        headers: { authorization: PRIVATE, 'x-build-revision': 'b'.repeat(40) },
      },
      ENV,
      ctx,
    );
    expect(await list.json()).toEqual([{ student: PRIVATE, title: PRIVATE }]);
    const download = await app.request(
      `https://example.test/${service}/download/123456?q=${encodeURIComponent(PRIVATE)}`,
      undefined,
      ENV,
      ctx,
    );
    expect(download.status).toBe(500);
    const missing = await app.request(
      `https://example.test/${encodeURIComponent(PRIVATE)}`,
      undefined,
      ENV,
      ctx,
    );
    expect(missing.status).toBe(404);
    await Promise.all(tasks);
    const output = requests.join('') + JSON.stringify(errors.mock.calls);
    expect(output).not.toContain(PRIVATE);
    expect(output).not.toContain(encodeURIComponent(PRIVATE));
    expect(output).not.toContain('123456');
    expect(output).not.toContain('b'.repeat(40));
    expect(output).toContain('a'.repeat(40));
    const events = requests.map(
      (body) =>
        JSON.parse(body) as { event: string; properties: { route: string } },
    );
    expect(events.map((event) => event.properties.route)).toContain(
      `/${service}/download/:id`,
    );
    expect(events.map((event) => event.properties.route)).not.toContain(
      'unmatched',
    );
    const failures = events.filter((event) => event.event === EXCEPTION);
    expect(failures).toHaveLength(1);
    expect(failures[0]?.properties).toMatchObject({
      $exception_fingerprint: `${service}-api:/${service}/download/:id:handler_error`,
      $exception_list: [{ type: 'handler_error', value: 'handler_error' }],
      $geoip_disable: true,
      $process_person_profile: false,
      category: 'handler_error',
    });
    expect(errors).toHaveBeenCalledOnce();
    const beforeMissingKey = requests.length;
    const withoutAnalytics = await app.request(
      `https://example.test/${service}`,
      undefined,
      { ...ENV, POSTHOG_KEY: '' },
      ctx,
    );
    await Promise.all(tasks);
    expect(withoutAnalytics.status).toBe(200);
    expect(requests).toHaveLength(beforeMissingKey);
  },
);

it.each(['diplomas', 'masters'])(
  'captures one failure for a rejected private string in %s',
  async (service) => {
    const requests: string[] = [];
    const tasks: Array<Promise<unknown>> = [];
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', (_url: unknown, options: { body: string }) => {
      requests.push(options.body);
      return Promise.resolve(Response.json({ status: 1 }));
    });
    const app = createCatalogApp({
      analytics: {
        distinctId: `${service}-api-worker`,
        service: `${service}-api`,
      },
      cacheKey: `https://example.test/${service}`,
      corsExposeHeaders: [],
      download: {
        fallbackFilename: () => 'file.pdf',
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- Reproduce a dependency rejecting a private non-Error value.
        fetchFile: () => Promise.reject(PRIVATE),
        path: `/${service}/download/:id`,
      },
      emptyError: 'No items',
      fetchItems: () => Promise.resolve([]),
      listPath: `/${service}`,
      requiredFields: [],
      staleTtlSeconds: 60,
      timeoutMs: 50,
      ttlSeconds: 60,
    });
    const response = await app.request(
      `https://example.test/${service}/download/123456`,
      undefined,
      ENV,
      {
        passThroughOnException: () => {},
        props: {},
        waitUntil: (task: Promise<unknown>) => {
          tasks.push(task);
        },
      },
    );
    await Promise.all(tasks);
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: 'Internal Server Error',
    });
    const events = requests.map(
      (body) =>
        JSON.parse(body) as {
          event: string;
          properties: { duration_ms: number; status: number };
        },
    );
    expect(events.filter((event) => event.event === EXCEPTION)).toHaveLength(1);
    const completed = events.filter(
      (event) => event.event === 'request_completed',
    );
    expect(completed).toHaveLength(1);
    expect(completed[0]?.properties.status).toBe(500);
    expect(completed[0]?.properties.duration_ms).toBeGreaterThanOrEqual(0);
    expect(errors).toHaveBeenCalledOnce();
    const output = requests.join('') + JSON.stringify(errors.mock.calls);
    expect(output).not.toContain(PRIVATE);
    expect(output).not.toContain('123456');
  },
);

it('reports a login page served as a file instead of passing it on', async () => {
  const requests: string[] = [];
  const tasks: Array<Promise<unknown>> = [];
  vi.stubGlobal('fetch', (_url: unknown, options: { body: string }) => {
    requests.push(options.body);
    return Promise.resolve(Response.json({ status: 1 }));
  });
  const app = createCatalogApp({
    analytics: { distinctId: 'diplomas-api-worker', service: 'diplomas-api' },
    cacheKey: DIPLOMAS_URL,
    corsExposeHeaders: [],
    download: {
      fallbackFilename: () => 'file.pdf',
      fetchFile: () =>
        Promise.resolve(
          new Response('<title>Log in</title>', {
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          }),
        ),
      path: '/diplomas/download/:id',
    },
    emptyError: 'No items',
    fetchItems: () => Promise.resolve([]),
    listPath: '/diplomas',
    requiredFields: [],
    staleTtlSeconds: 60,
    timeoutMs: 50,
    ttlSeconds: 60,
  });
  const response = await app.request(
    'https://example.test/diplomas/download/123456',
    undefined,
    ENV,
    {
      passThroughOnException: () => {},
      props: {},
      waitUntil: (task: Promise<unknown>) => {
        tasks.push(task);
      },
    },
  );
  await Promise.all(tasks);

  expect(response.status).toBe(401);
  expect(response.headers.get('Cache-Control')).toBeNull();
  const failures = requests
    .map(
      (body) =>
        JSON.parse(body) as { event: string; properties: { category: string } },
    )
    .filter((event) => event.event === EXCEPTION);
  expect(failures).toHaveLength(1);
  expect(failures[0]?.properties.category).toBe('upstream_auth');
});

it('drops arbitrary properties, event names, dynamic routes and revision overrides', () => {
  expect(sanitizeProperties('request_failed', {})).toBeNull();
  expect(
    sanitizeProperties(EXCEPTION, { category: PRIVATE, value: PRIVATE }),
  ).toEqual({
    $exception_list: [{ type: 'handler_error', value: 'handler_error' }],
    $geoip_disable: true,
    $lib: 'cloudflare-worker',
    $process_person_profile: false,
    analytics_schema_version: 2,
    app_revision: 'a'.repeat(40),
    category: 'handler_error',
    route: 'unmatched',
  });
  expect(
    sanitizeProperties('request_completed', {
      fallback_reason: PRIVATE,
      stale: 'true',
    }),
  ).not.toHaveProperty('fallback_reason');
  expect(
    sanitizeProperties('request_completed', { stale: 'true' }),
  ).not.toHaveProperty('stale');
  expect(
    sanitizeProperties('request_completed', {
      analytics_schema_version: 99,
      app_revision: 'b'.repeat(40),
      cache_hit: true,
      query: PRIVATE,
      result_count: 3,
      route: `/diplomas/${PRIVATE}`,
    }),
  ).toMatchObject({
    $geoip_disable: true,
    $lib: 'cloudflare-worker',
    $process_person_profile: false,
    analytics_schema_version: 2,
    cache_hit: true,
    result_count: 3,
    route: 'unmatched',
  });
  expect(
    JSON.stringify(sanitizeProperties('request_completed', { query: PRIVATE })),
  ).not.toContain(PRIVATE);
  expect(sanitizeProperties('catalog_query', { cache_hit: true })).toBeNull();
});

const captureUpstreamFailure = async (
  fetchItems: () => Promise<readonly unknown[]>,
  stale?: Response,
) => {
  const requests: string[] = [];
  const tasks: Array<Promise<unknown>> = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', (_url: unknown, options: { body: string }) => {
    requests.push(options.body);
    return Promise.resolve(Response.json({ status: 1 }));
  });
  vi.stubGlobal('caches', {
    default: {
      match: (key: string) =>
        Promise.resolve(key.includes('__catalog_stale') ? stale : undefined),
      put: () => Promise.resolve(),
    },
  });
  const app = createCatalogApp({
    analytics: { distinctId: 'diplomas-api-worker', service: 'diplomas-api' },
    cacheKey: DIPLOMAS_URL,
    corsExposeHeaders: [],
    emptyError: 'No items',
    fetchItems,
    listPath: '/diplomas',
    requiredFields: [],
    staleTtlSeconds: 60,
    timeoutMs: 50,
    ttlSeconds: 60,
  });
  const response = await app.request(DIPLOMAS_URL, BROWSER, ENV, {
    passThroughOnException: () => {},
    props: {},
    waitUntil: (task: Promise<unknown>) => {
      tasks.push(task);
    },
  });
  await Promise.all(tasks);
  return {
    events: requests.map(
      (body) =>
        JSON.parse(body) as {
          event: string;
          properties: Record<string, unknown>;
        },
    ),
    response,
  };
};

it.each([
  ['upstream_auth', 401, () => Promise.reject(new Error(casAuthErrorMessage))],
  [
    'upstream_timeout',
    504,
    () => Promise.reject(new CatalogUpstreamTimeoutError(50)),
  ],
  [
    'upstream_response',
    502,
    () => Promise.reject(new CatalogUpstreamResponseError(503)),
  ],
] as const)(
  'reports %s upstream failures as exceptions',
  async (category, status, fetchItems) => {
    const { events, response } = await captureUpstreamFailure(fetchItems);
    expect(response.status).toBe(status);
    expect(events.map((event) => event.event)).toHaveLength(2);
    expect(events.map((event) => event.event)).toEqual(
      expect.arrayContaining([EXCEPTION, 'request_completed']),
    );
    expect(
      events.find((event) => event.event === EXCEPTION)?.properties,
    ).toMatchObject({
      $exception_fingerprint: `diplomas-api:/diplomas:${category}`,
      $exception_list: [{ type: category, value: category }],
      $geoip_disable: true,
      $process_person_profile: false,
      category,
      route: '/diplomas',
      service: 'diplomas-api',
    });
  },
);

it.each([
  ['upstream_auth', () => Promise.reject(new Error(casAuthErrorMessage))],
  [
    'upstream_timeout',
    () => Promise.reject(new CatalogUpstreamTimeoutError(50)),
  ],
  ['empty_result', () => Promise.resolve([])],
] as const)(
  'marks stale fallbacks caused by %s on request_completed',
  async (reason, fetchItems) => {
    const { events, response } = await captureUpstreamFailure(
      fetchItems,
      Response.json([{ title: 'a' }]),
    );
    expect(response.status).toBe(200);
    expect(events.map((event) => event.event)).not.toContain(EXCEPTION);
    expect(
      events.find((event) => event.event === 'request_completed')?.properties,
    ).toMatchObject({
      cache_hit: true,
      fallback_reason: reason,
      outcome: 'ok',
      stale: true,
    });
  },
);
