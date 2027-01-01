import type { Context } from 'hono';

import { type CatalogListOptions, handleCatalogList } from './catalog-list.js';
import { type CatalogWorkerEnv, JSON_CONTENT_TYPE } from './worker-utils.js';

// The list in two parts, so a page can show it before the abstracts, which are
// most of its size: `?abstracts=none` leaves them out, and `?abstracts=2026`
// gives only them, for the theses of a year. Without it the list is whole.
export type AbstractViews<Item> = {
  readonly toAbstract: (item: Item) => object;
  readonly toListed: (item: Item) => object;
  // The year a thesis is asked for by; null when it has no date.
  readonly yearOf: (item: Item) => null | string;
};

export const ABSTRACTS_PARAM = /^(?:none|undated|\d{4})$/u;

const UNDATED = 'undated';

const selectView = <Item>(
  items: readonly Item[],
  views: AbstractViews<Item>,
  view: string,
): object[] =>
  view === 'none'
    ? items.map((item) => views.toListed(item))
    : items
        .filter((item) => (views.yearOf(item) ?? UNDATED) === view)
        .map((item) => views.toAbstract(item));

// Parsing the whole list takes most of the worker's CPU time, so a view is
// cached for as long as the list it was made from.
const remainingSeconds = (updatedAt: null | string, ttlSeconds: number) => {
  // eslint-disable-next-line unicorn/prefer-temporal -- Temporal is not available in the target Workers runtime.
  const age = (Date.now() - Date.parse(updatedAt ?? '')) / 1_000;
  return Number.isNaN(age) ? 0 : Math.floor(ttlSeconds - age);
};

type CatalogViewOptions<Item> = CatalogListOptions<Item> & {
  readonly view: string;
  readonly views: AbstractViews<Item>;
};

export const handleCatalogView = async <Item extends object>(
  c: Context<CatalogWorkerEnv>,
  options: CatalogViewOptions<Item>,
): Promise<Response> => {
  const { view, views } = options;
  const cache = caches.default;
  const viewUrl = new URL(options.cacheKey);
  viewUrl.searchParams.set('abstracts', view);

  const cached = await cache.match(viewUrl.href);
  if (cached) {
    c.set('catalog', { cacheHit: true });
    return new Response(cached.body, cached);
  }

  // A list fetched just now need not be parsed back from its own JSON.
  let fetched: readonly Item[] | undefined;
  const response = await handleCatalogList(c, {
    ...options,
    fetchItems: async (auth, signal) => {
      fetched = await options.fetchItems(auth, signal);
      return fetched;
    },
  });
  if (!response.ok) return response;

  const isStale = response.headers.get('X-Data-Stale') === 'true';
  const items =
    isStale || fetched === undefined
      ? await response.json<readonly Item[]>()
      : fetched;
  const body = JSON.stringify(selectView(items, views, view));

  const updatedAt = response.headers.get('X-Data-Updated-At');
  const maxAge = remainingSeconds(updatedAt, options.ttlSeconds);
  if (!isStale && maxAge > 0) {
    c.executionCtx.waitUntil(
      cache.put(
        viewUrl.href,
        new Response(body, {
          headers: {
            'Cache-Control': `public, max-age=${String(maxAge)}`,
            'Content-Type': JSON_CONTENT_TYPE,
            'X-Data-Updated-At': updatedAt ?? '',
          },
        }),
      ),
    );
  }

  const headers = new Headers({ 'Content-Type': JSON_CONTENT_TYPE });
  for (const name of [
    'Cache-Control',
    'Warning',
    'X-Data-Stale',
    'X-Data-Updated-At',
  ]) {
    const value = response.headers.get(name);
    if (value !== null) headers.set(name, value);
  }

  return new Response(body, { headers });
};
