import { zValidator } from '@hono/zod-validator';
import { Hono, type ValidationTargets } from 'hono';
import { cors } from 'hono/cors';
import { z, type ZodType } from 'zod';

import { type AuthManager, casAuthErrorMessage } from './auth.js';
import { type CatalogListOptions, handleCatalogList } from './catalog-list.js';
import {
  ABSTRACTS_PARAM,
  type AbstractViews,
  handleCatalogView,
} from './catalog-views.js';
import { withRevalidation } from './not-modified.js';
import {
  matchTelemetryRoute,
  safeMethod,
  telemetryMetadata,
} from './telemetry.js';
import {
  captureFailure,
  type CatalogWorkerEnv,
  createAuthMiddleware,
  createAuthResolver,
  createRequestAnalyticsMiddleware,
} from './worker-utils.js';

type CatalogAppOptions<Item> = CatalogListOptions<Item> & {
  readonly abstractViews?: AbstractViews<Item>;
  readonly corsExposeHeaders: readonly string[];
  readonly download?: DownloadRouteOptions;
};

type DownloadRouteOptions = {
  readonly fallbackFilename: (id: string) => string;
  readonly fetchFile: (auth: AuthManager, id: string) => Promise<Response>;
  readonly path: string;
};

const STATIC_FILE_CACHE_TTL = 31_536_000; // 1 year

const FILE_ID_PARAM_SCHEMA = z.object({
  id: z.string().regex(/^\d+$/u, 'Invalid file ID'),
});

const ABSTRACTS_QUERY_SCHEMA = z.object({
  abstracts: z.string().regex(ABSTRACTS_PARAM, 'Invalid year').optional(),
});

const validate = <
  Target extends keyof ValidationTargets,
  Schema extends ZodType,
>(
  target: Target,
  schema: Schema,
) =>
  // eslint-disable-next-line sonarjs/no-inconsistent-returns -- zValidator requires returning a response only when validation fails.
  zValidator(target, schema, (result, c) => {
    if (!result.success) {
      const errorMessage = result.error.issues[0]?.message ?? 'Invalid input';

      return c.json({ error: errorMessage }, 400);
    }

    // eslint-disable-next-line @typescript-eslint/consistent-return, no-useless-return, sonarjs/no-redundant-jump -- Returning no response tells zValidator to continue to the route handler.
    return;
  });

export const createCatalogApp = <Item extends object>(
  options: CatalogAppOptions<Item>,
): Hono<CatalogWorkerEnv> => {
  const resolveAuth = createAuthResolver();
  const routes = [
    options.listPath,
    ...(options.download ? [options.download.path] : []),
  ];

  const app = new Hono<CatalogWorkerEnv>();

  app
    .onError((err, c) => {
      const isAuthError = err.message === casAuthErrorMessage;

      captureFailure({
        c,
        category: isAuthError ? 'upstream_auth' : 'handler_error',
        config: options.analytics,
        route: matchTelemetryRoute(c.req.path, routes),
      });
      if (isAuthError) {
        return c.json({ error: 'CAS authentication failed' }, 401);
      }

      console.error(
        JSON.stringify({
          ...telemetryMetadata(),
          category: 'handler_error',
          event: 'request_failed',
          method: safeMethod(c.req.method),
          route: matchTelemetryRoute(c.req.path, routes),
          service: options.analytics.service,
          status: 500,
        }),
      );
      return c.json({ error: 'Internal Server Error' }, 500);
    })
    .use('*', createRequestAnalyticsMiddleware(options.analytics, routes))
    .use(
      '*',
      cors({
        allowMethods: ['GET'],
        exposeHeaders: [...options.corsExposeHeaders],
        origin: '*',
      }),
    )
    .use('*', createAuthMiddleware(resolveAuth))
    .get(
      options.listPath,
      validate('query', ABSTRACTS_QUERY_SCHEMA),
      async (c) => {
        const { abstracts } = c.req.valid('query');

        const response =
          abstracts === undefined || options.abstractViews === undefined
            ? await handleCatalogList(c, options)
            : await handleCatalogView(c, {
                ...options,
                view: abstracts,
                views: options.abstractViews,
              });

        return withRevalidation(c.req.raw, response);
      },
    );

  const { download } = options;

  if (download) {
    app.get(
      download.path,
      validate('param', FILE_ID_PARAM_SCHEMA),
      async (c) => {
        const { id } = c.req.valid('param');

        const fileResponse = await download.fetchFile(c.get('auth'), id);

        if (!fileResponse.ok) {
          captureFailure({
            c,
            category: 'upstream_response',
            config: options.analytics,
            route: download.path,
          });

          return c.json(
            { error: `Upstream error: ${fileResponse.status}` },
            502,
          );
        }

        // Without a valid session the upstream redirects to its login page, a
        // 200 that would otherwise be saved, and cached, as the thesis.
        if (fileResponse.headers.get('Content-Type')?.startsWith('text/html')) {
          await fileResponse.body?.cancel();

          throw new Error(casAuthErrorMessage);
        }

        // Both upstreams report a missing file as 200 with an empty body
        // instead of an error status.
        if (fileResponse.headers.get('Content-Length') === '0') {
          return c.json({ error: 'File not found' }, 404);
        }

        const contentLength = fileResponse.headers.get('Content-Length');

        return new Response(fileResponse.body, {
          headers: {
            'Cache-Control': `public, max-age=${String(STATIC_FILE_CACHE_TTL)}, immutable`,
            'Content-Disposition':
              fileResponse.headers.get('Content-Disposition') ??
              `attachment; filename="${download.fallbackFilename(id)}"`,
            ...(contentLength !== null && { 'Content-Length': contentLength }),
            'Content-Type':
              fileResponse.headers.get('Content-Type') ??
              'application/octet-stream',
          },
          status: fileResponse.status,
        });
      },
    );
  }

  return app;
};
