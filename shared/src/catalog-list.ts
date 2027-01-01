import type { KVNamespace } from '@cloudflare/workers-types';
import type { Context } from 'hono';

import { type AuthManager, casAuthErrorMessage } from './auth.js';
import {
  assertComplete,
  assertNotShrunken,
  CatalogRejectedError,
  type SavedCatalog,
} from './catalog-check.js';
import { telemetryMetadata } from './telemetry.js';
import {
  type AnalyticsConfig,
  captureAnalytics,
  captureFailure,
  type CatalogWorkerEnv,
  createCachedJsonResponse,
} from './worker-utils.js';

export type CatalogListOptions<Item> = {
  readonly analytics: AnalyticsConfig;
  readonly cacheKey: string;
  readonly emptyError: string;
  readonly fetchItems: (
    auth: AuthManager,
    signal: AbortSignal,
  ) => Promise<readonly Item[]>;
  readonly listPath: string;
  // Fields every item has; many items without them mean the page changed.
  readonly requiredFields: ReadonlyArray<keyof Item>;
  readonly staleTtlSeconds: number;
  readonly timeoutMs: number;
  readonly ttlSeconds: number;
};

export class CatalogUpstreamResponseError extends Error {
  public readonly status: number;

  public constructor(status: number, options?: ErrorOptions) {
    super(`Upstream service returned ${String(status)}`, options);
    this.name = 'CatalogUpstreamResponseError';
    this.status = status;
  }
}

export class CatalogUpstreamTimeoutError extends Error {
  public readonly timeoutMs: number;

  public constructor(timeoutMs: number, options?: ErrorOptions) {
    super(`Catalog upstream timed out after ${String(timeoutMs)} ms`, options);
    this.name = 'CatalogUpstreamTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

const createStaleCacheKey = (cacheKey: string): string => {
  const staleUrl = new URL(cacheKey);

  staleUrl.searchParams.set('__catalog_stale', '1');

  return staleUrl.href;
};

// After a failed refresh, the last good copy is served at once for this long:
// waiting for an upstream that hangs would hold up every visitor.
const RETRY_AFTER_SECONDS = 120;

const createFailureKey = (cacheKey: string): string => {
  const failureUrl = new URL(cacheKey);

  failureUrl.searchParams.set('__catalog_failed', '1');

  return failureUrl.href;
};

const rememberFailure = (
  c: Context<CatalogWorkerEnv>,
  cacheKey: string,
): void => {
  c.executionCtx.waitUntil(
    caches.default.put(
      createFailureKey(cacheKey),
      new Response('failed', {
        headers: {
          'Cache-Control': `public, max-age=${String(RETRY_AFTER_SECONDS)}`,
        },
      }),
    ),
  );
};

// One copy for every data center, unlike the edge cache, and it never expires.
// A copy younger than this is not rewritten, to stay far below KV's write limit.
const KV_REFRESH_MS = 6 * 60 * 60 * 1_000;

const kvKeys = (cacheKey: string) => ({
  body: `catalog:${cacheKey}`,
  count: `catalog:${cacheKey}:count`,
  updatedAt: `catalog:${cacheKey}:updated-at`,
});

type KvCopy = {
  readonly body: string;
  readonly cacheKey: string;
  readonly count: number;
  readonly kv: KVNamespace;
  readonly updatedAt: string;
};

const saveToKv = async ({
  body,
  cacheKey,
  count,
  kv,
  updatedAt,
}: KvCopy): Promise<void> => {
  const keys = kvKeys(cacheKey);
  const savedAt = await kv.get(keys.updatedAt);

  if (
    savedAt !== null &&
    // eslint-disable-next-line unicorn/prefer-temporal -- Temporal is not available in the target Workers runtime.
    Date.parse(updatedAt) - Date.parse(savedAt) < KV_REFRESH_MS
  ) {
    return;
  }

  await kv.put(keys.body, body);
  await kv.put(keys.count, String(count));
  await kv.put(keys.updatedAt, updatedAt);
};

// A failed save only costs the next outage its fallback, so it is logged, not thrown.
const saveCopy = async (copy: KvCopy, service: string): Promise<void> => {
  try {
    await saveToKv(copy);
  } catch (error) {
    console.warn(
      JSON.stringify({
        ...telemetryMetadata(),
        error: error instanceof Error ? error.name : 'unknown',
        event: 'catalog_kv_save_failed',
        service,
      }),
    );
  }
};

// The size and age of the copy in KV. Without them, or when KV fails, a new
// list is accepted at any size.
const readSavedCatalog = async (
  kv: KVNamespace | undefined,
  cacheKey: string,
): Promise<SavedCatalog | undefined> => {
  if (kv === undefined) return undefined;

  const keys = kvKeys(cacheKey);

  try {
    const [count, updatedAt] = await Promise.all([
      kv.get(keys.count),
      kv.get(keys.updatedAt),
    ]);

    return count === null || updatedAt === null
      ? undefined
      : // eslint-disable-next-line unicorn/prefer-temporal -- Temporal is not available in the target Workers runtime.
        { ageMs: Date.now() - Date.parse(updatedAt), count: Number(count) };
  } catch {
    return undefined;
  }
};

const readFromKv = async (
  kv: KVNamespace | undefined,
  cacheKey: string,
): Promise<Response | undefined> => {
  if (kv === undefined) {
    return undefined;
  }

  const keys = kvKeys(cacheKey);
  const [body, updatedAt] = await Promise.all([
    kv.get(keys.body),
    kv.get(keys.updatedAt),
  ]);

  if (body === null) {
    return undefined;
  }

  return new Response(body, {
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      ...(updatedAt !== null && { 'X-Data-Updated-At': updatedAt }),
    },
  });
};

// The edge cache's last good copy, or else the one in KV.
const lastGoodResponse = async (
  c: Context<CatalogWorkerEnv>,
  cacheKey: string,
  staleCacheKey: string,
): Promise<Response | undefined> =>
  (await caches.default.match(staleCacheKey)) ??
  (await readFromKv(c.env.CATALOG_KV, cacheKey));

const fetchItemsWithDeadline = async <Item>(
  options: CatalogListOptions<Item>,
  auth: AuthManager,
): Promise<readonly Item[]> => {
  const controller = new AbortController();
  const timeoutError = new CatalogUpstreamTimeoutError(options.timeoutMs);
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort(timeoutError);
      reject(timeoutError);
    }, options.timeoutMs);
  });

  try {
    return await Promise.race([
      options.fetchItems(auth, controller.signal),
      timeout,
    ]);
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
};

type StaleResponseOptions = {
  readonly cachedResponse: Response;
  readonly durationMs: number;
  readonly reason: string;
  readonly route: string;
  readonly service: string;
};

const createStaleResponse = (options: StaleResponseOptions): Response => {
  console.warn(
    JSON.stringify({
      ...telemetryMetadata(),
      durationMs: options.durationMs,
      event: 'catalog_stale_fallback',
      reason: options.reason,
      route: options.route,
      service: options.service,
    }),
  );

  const headers = new Headers(options.cachedResponse.headers);

  headers.set('Cache-Control', 'no-store');
  headers.set('Warning', '110 - "Response is stale"');
  headers.set('X-Data-Stale', 'true');

  return new Response(options.cachedResponse.body, {
    headers,
    status: options.cachedResponse.status,
  });
};

const getErrorReason = (error: unknown): string => {
  if (error instanceof CatalogRejectedError) return error.reason;
  if (error instanceof CatalogUpstreamTimeoutError) return 'upstream_timeout';
  if (error instanceof Error && error.message === casAuthErrorMessage)
    return 'upstream_auth';
  return error instanceof CatalogUpstreamResponseError
    ? 'upstream_response'
    : 'upstream_failure';
};

const logRejection = (
  error: CatalogRejectedError,
  route: string,
  service: string,
): void => {
  console.error(
    JSON.stringify({
      ...telemetryMetadata(),
      affected: error.affected,
      event: 'catalog_result_rejected',
      reason: error.reason,
      route,
      service,
      total: error.total,
    }),
  );
};

// The answer when there is no good copy to serve instead.
const createErrorResponse = <Item>(
  c: Context<CatalogWorkerEnv>,
  options: CatalogListOptions<Item>,
  error: unknown,
): Response => {
  if (error instanceof CatalogUpstreamTimeoutError) {
    captureFailure({
      c,
      category: 'upstream_timeout',
      config: options.analytics,
      route: options.listPath,
    });
    console.error(
      JSON.stringify({
        ...telemetryMetadata(),
        event: 'catalog_upstream_timeout',
        route: options.listPath,
        service: options.analytics.service,
        timeoutMs: error.timeoutMs,
      }),
    );

    return c.json({ error: 'Upstream service timed out' }, 504, {
      'Cache-Control': 'no-store',
    });
  }

  if (error instanceof CatalogRejectedError) {
    captureFailure({
      c,
      category: 'upstream_response',
      config: options.analytics,
      route: options.listPath,
    });

    return c.json({ error: error.message }, 502, {
      'Cache-Control': 'no-store',
    });
  }

  if (error instanceof CatalogUpstreamResponseError) {
    captureFailure({
      c,
      category: 'upstream_response',
      config: options.analytics,
      route: options.listPath,
    });
    console.error(
      JSON.stringify({
        ...telemetryMetadata(),
        event: 'catalog_upstream_response_error',
        route: options.listPath,
        service: options.analytics.service,
        status: error.status,
      }),
    );

    return c.json({ error: error.message }, 502, {
      'Cache-Control': 'no-store',
    });
  }

  throw error;
};

export const handleCatalogList = async <Item extends object>(
  c: Context<CatalogWorkerEnv>,
  options: CatalogListOptions<Item>,
): Promise<Response> => {
  const cache = caches.default;
  const cachedResponse = await cache.match(options.cacheKey);

  if (cachedResponse) {
    c.set('catalog', { cacheHit: true });

    return new Response(cachedResponse.body, cachedResponse);
  }

  const staleCacheKey = createStaleCacheKey(options.cacheKey);
  const startedAt = Date.now();

  if (await cache.match(createFailureKey(options.cacheKey))) {
    const lastGood = await lastGoodResponse(c, options.cacheKey, staleCacheKey);

    if (lastGood) {
      const reason = 'recent_failure';

      c.set('catalog', { cacheHit: true, fallbackReason: reason, stale: true });

      return createStaleResponse({
        cachedResponse: lastGood,
        durationMs: Date.now() - startedAt,
        reason,
        route: options.listPath,
        service: options.analytics.service,
      });
    }
  }

  try {
    const items = await fetchItemsWithDeadline(options, c.get('auth'));

    if (items.length === 0) {
      captureAnalytics({
        c,
        config: options.analytics,
        event: 'query_zero_results',
        properties: {
          // eslint-disable-next-line camelcase -- PostHog property is snake_case.
          cache_hit: false,
          route: options.listPath,
        },
      });

      const staleResponse = await lastGoodResponse(
        c,
        options.cacheKey,
        staleCacheKey,
      );

      if (staleResponse) {
        rememberFailure(c, options.cacheKey);
        c.set('catalog', {
          cacheHit: true,
          fallbackReason: 'empty_result',
          stale: true,
        });

        return createStaleResponse({
          cachedResponse: staleResponse,
          durationMs: Date.now() - startedAt,
          reason: 'empty_result',
          route: options.listPath,
          service: options.analytics.service,
        });
      }

      return c.json({ error: options.emptyError }, 502);
    }

    const kv = c.env.CATALOG_KV;

    assertComplete(items, options.requiredFields);
    assertNotShrunken(
      items.length,
      await readSavedCatalog(kv, options.cacheKey),
    );

    c.set('catalog', { cacheHit: false, resultCount: items.length });

    // eslint-disable-next-line unicorn/prefer-temporal -- Temporal is not available in the target Workers runtime.
    const updatedAt = new Date().toISOString();

    if (kv !== undefined) {
      c.executionCtx.waitUntil(
        saveCopy(
          {
            body: JSON.stringify(items),
            cacheKey: options.cacheKey,
            count: items.length,
            kv,
            updatedAt,
          },
          options.analytics.service,
        ),
      );
    }

    return createCachedJsonResponse({
      cache,
      cacheKey: options.cacheKey,
      executionCtx: c.executionCtx,
      staleCacheKey,
      staleTtlSeconds: options.staleTtlSeconds,
      ttlSeconds: options.ttlSeconds,
      updatedAt,
      value: items,
    });
  } catch (error) {
    if (error instanceof CatalogRejectedError) {
      logRejection(error, options.listPath, options.analytics.service);
    }

    const staleResponse = await lastGoodResponse(
      c,
      options.cacheKey,
      staleCacheKey,
    );

    if (staleResponse) {
      const reason = getErrorReason(error);

      rememberFailure(c, options.cacheKey);

      c.set('catalog', { cacheHit: true, fallbackReason: reason, stale: true });

      return createStaleResponse({
        cachedResponse: staleResponse,
        durationMs: Date.now() - startedAt,
        reason,
        route: options.listPath,
        service: options.analytics.service,
      });
    }

    return createErrorResponse(c, options, error);
  }
};
