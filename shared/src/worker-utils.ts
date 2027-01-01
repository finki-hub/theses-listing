import type { KVNamespace } from '@cloudflare/workers-types';
import type { Context, MiddlewareHandler } from 'hono';

import { AuthManager } from './auth.js';
import { classifyClient, shouldCaptureRequest } from './client-kind.js';
import {
  type FailureCategory,
  matchTelemetryRoute,
  sanitizeProperties,
} from './telemetry.js';

export type AnalyticsConfig = {
  readonly distinctId: string;
  readonly service: string;
};

export type CatalogBindings = {
  CAS_PASSWORD: string;
  CAS_USERNAME: string;
  // The last good list, kept for as long as the upstream is down.
  CATALOG_KV?: KVNamespace;
  POSTHOG_HOST: string;
  POSTHOG_KEY: string;
};

export type CatalogWorkerEnv = {
  Bindings: CatalogBindings;
  Variables: {
    auth: AuthManager;
    catalog?: {
      cacheHit: boolean;
      fallbackReason?: string;
      resultCount?: number;
      stale?: boolean;
    };
  };
};

type AnalyticsEventOptions = {
  readonly c: Context<CatalogWorkerEnv>;
  readonly config: AnalyticsConfig;
  readonly event: string;
  readonly properties: AnalyticsProperties;
};

type AnalyticsProperties = Record<string, unknown>;

type CachedJsonResponseOptions = {
  readonly cache: {
    readonly put: (cacheKey: string, response: Response) => Promise<void>;
  };
  readonly cacheKey: string;
  readonly executionCtx: {
    readonly waitUntil: (promise: Promise<unknown>) => void;
  };
  readonly staleCacheKey: string;
  readonly staleTtlSeconds: number;
  readonly ttlSeconds: number;
  readonly updatedAt: string;
  readonly value: unknown;
};

export const JSON_CONTENT_TYPE = 'application/json; charset=UTF-8';

const getOutcome = (status: number): string => {
  if (status < 400) return 'ok';
  return status < 500 ? 'client_error' : 'server_error';
};

export const createAuthResolver = () => {
  let cached: null | {
    instance: AuthManager;
    password: string;
    username: string;
  } = null;

  return (username: string, password: string): AuthManager => {
    if (cached?.username !== username || cached.password !== password) {
      cached = {
        instance: new AuthManager(username, password),
        password,
        username,
      };
    }

    return cached.instance;
  };
};

export const sendAnalytics = async (
  host: string,
  payload: unknown,
): Promise<void> => {
  try {
    await fetch(`${host}/i/v0/e/`, {
      body: JSON.stringify(payload),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
      signal: AbortSignal.timeout(5_000),
    });
  } catch {} // eslint-disable-line no-empty -- analytics is best-effort.
};

export const captureAnalytics = (options: AnalyticsEventOptions): void => {
  const { c, config, event, properties } = options;

  if (!c.env.POSTHOG_KEY || !c.env.POSTHOG_HOST) return;
  const sanitized = sanitizeProperties(event, {
    ...properties,
    // eslint-disable-next-line camelcase -- PostHog property is snake_case.
    client_kind: classifyClient(c.req.header('user-agent')),
  });
  if (!sanitized) return;

  c.executionCtx.waitUntil(
    sendAnalytics(c.env.POSTHOG_HOST, {
      // eslint-disable-next-line camelcase -- PostHog ingest API requires this key.
      api_key: c.env.POSTHOG_KEY,
      // eslint-disable-next-line camelcase -- PostHog ingest API requires this key.
      distinct_id: config.distinctId,
      event,
      properties: {
        ...sanitized,
        ...(event === '$exception' && {
          // eslint-disable-next-line camelcase -- PostHog Error Tracking property.
          $exception_fingerprint: `${config.service}:${String(sanitized.route)}:${String(sanitized.category)}`,
        }),
        service: config.service,
      },
    }),
  );
};

export const captureFailure = (options: {
  readonly c: Context<CatalogWorkerEnv>;
  readonly category: FailureCategory;
  readonly config: AnalyticsConfig;
  readonly route: string;
}): void => {
  captureAnalytics({
    c: options.c,
    config: options.config,
    event: '$exception',
    properties: { category: options.category, route: options.route },
  });
};

export const createRequestAnalyticsMiddleware =
  (
    config: AnalyticsConfig,
    routes: readonly string[] = [],
  ): MiddlewareHandler<CatalogWorkerEnv> =>
  async (c, nextFn) => {
    const start = Date.now();
    let caughtError: unknown;

    try {
      await nextFn();
    } catch (error) {
      caughtError = error;
    }

    const status = caughtError === undefined ? c.res.status : 500;
    const route = matchTelemetryRoute(c.req.path, routes);
    // An address that is not part of the API is almost always a scanner.
    const isUnknownRoute = status === 404 && route === 'unmatched';

    if (
      isUnknownRoute ||
      !c.env.POSTHOG_KEY ||
      !c.env.POSTHOG_HOST ||
      !shouldCaptureRequest(
        c.req.method,
        status,
        classifyClient(c.req.header('user-agent')),
      )
    ) {
      if (caughtError instanceof Error) throw caughtError;
      if (caughtError !== undefined) {
        throw new Error('Non-error thrown by request handler', {
          cause: caughtError,
        });
      }

      return;
    }

    const catalog = c.get('catalog');

    captureAnalytics({
      c,
      config,
      event: 'request_completed',
      properties: {
        // eslint-disable-next-line camelcase -- PostHog property is snake_case.
        cache_hit: catalog?.cacheHit,
        // eslint-disable-next-line camelcase -- PostHog property is snake_case.
        duration_ms: Date.now() - start,
        // eslint-disable-next-line camelcase -- PostHog property is snake_case.
        fallback_reason: catalog?.fallbackReason,
        method: c.req.method,
        outcome: getOutcome(status),
        // eslint-disable-next-line camelcase -- PostHog property is snake_case.
        result_count: catalog?.resultCount,
        route,
        stale: catalog?.stale,
        status,
      },
    });

    if (caughtError === undefined) return;

    // onError owns failure capture, including wrapped non-Error rejections.
    if (caughtError instanceof Error) throw caughtError;
    throw new Error('Non-error thrown by request handler', {
      cause: caughtError,
    });
  };

export const createAuthMiddleware =
  (
    resolveAuth: ReturnType<typeof createAuthResolver>,
  ): MiddlewareHandler<CatalogWorkerEnv> =>
  async (c, nextFn) => {
    if (!c.env.CAS_USERNAME || !c.env.CAS_PASSWORD) {
      c.res = c.json({ error: 'CAS credentials are not configured' }, 500);
      return;
    }

    c.set('auth', resolveAuth(c.env.CAS_USERNAME, c.env.CAS_PASSWORD));

    await nextFn();
  };

export const createCachedJsonResponse = (
  options: CachedJsonResponseOptions,
): Response => {
  const body = JSON.stringify(options.value);

  options.executionCtx.waitUntil(
    Promise.all([
      options.cache.put(
        options.cacheKey,
        new Response(body, {
          headers: {
            'Cache-Control': `public, max-age=${String(options.ttlSeconds)}`,
            'Content-Type': JSON_CONTENT_TYPE,
            'X-Data-Updated-At': options.updatedAt,
          },
        }),
      ),
      options.cache.put(
        options.staleCacheKey,
        new Response(body, {
          headers: {
            'Cache-Control': `public, max-age=${String(options.staleTtlSeconds)}`,
            'Content-Type': JSON_CONTENT_TYPE,
            'X-Data-Updated-At': options.updatedAt,
          },
        }),
      ),
    ]),
  );

  return new Response(body, {
    headers: {
      'Content-Type': JSON_CONTENT_TYPE,
      'X-Data-Updated-At': options.updatedAt,
    },
  });
};
