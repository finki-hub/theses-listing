import { createCatalogApp } from 'theses-listing-shared/src/catalog-app.js';
import { CatalogUpstreamResponseError } from 'theses-listing-shared/src/catalog-list.js';
import { createCachedJsonResponse } from 'theses-listing-shared/src/worker-utils.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const CACHE_KEY = 'https://example.com/diplomas';
const STALE_CACHE_KEY = 'https://example.com/diplomas?__catalog_stale=1';
const STALE_HEADER = 'X-Data-Stale';
const UPDATED_AT_HEADER = 'X-Data-Updated-At';
const ENV = {
  CAS_PASSWORD: 'password',
  CAS_USERNAME: 'username',
  POSTHOG_HOST: '',
  POSTHOG_KEY: '',
};

type DiplomaFixture = {
  readonly fileId?: null | string;
  readonly title: string;
};

class MemoryCache {
  private readonly responses = new Map<string, Response>();

  public match(cacheKey: string): Promise<Response | undefined> {
    return Promise.resolve(this.responses.get(cacheKey)?.clone());
  }

  public put(cacheKey: string, response: Response): Promise<void> {
    this.responses.set(cacheKey, response.clone());

    return Promise.resolve();
  }

  public seed(cacheKey: string, response: Response): void {
    this.responses.set(cacheKey, response);
  }
}

const createTestApp = (
  fetchItems: (signal: AbortSignal) => Promise<readonly DiplomaFixture[]>,
) =>
  createCatalogApp({
    analytics: {
      distinctId: 'catalog-test',
      service: 'catalog-test',
    },
    cacheKey: CACHE_KEY,
    corsExposeHeaders: [],
    emptyError: 'No items found',
    fetchItems: (_auth, signal) => fetchItems(signal),
    listPath: '/diplomas',
    requiredFields: ['title'],
    staleTtlSeconds: 86_400,
    timeoutMs: 5,
    ttlSeconds: 3_600,
  });

const waitForAbort = (
  signal: AbortSignal,
): Promise<readonly DiplomaFixture[]> =>
  new Promise((_resolve, reject) => {
    signal.addEventListener(
      'abort',
      () => {
        reject(
          signal.reason instanceof Error
            ? signal.reason
            : new Error('Request aborted'),
        );
      },
      { once: true },
    );
  });

const ask = async (
  app: ReturnType<typeof createTestApp>,
  headers: Record<string, string> = {},
) => {
  const tasks: Array<Promise<unknown>> = [];
  const response = await app.request(CACHE_KEY, { headers }, ENV, {
    passThroughOnException: () => {},
    props: {},
    waitUntil: (promise: Promise<unknown>) => {
      tasks.push(promise);
    },
  });
  await Promise.all(tasks);

  return response;
};

describe('catalog list resilience', () => {
  let cache: MemoryCache;

  beforeEach(() => {
    cache = new MemoryCache();
    vi.stubGlobal('caches', { default: cache });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('returns 504 when the upstream operation exceeds its deadline', async () => {
    // Given
    const app = createTestApp(waitForAbort);

    // When
    const response = await app.request(CACHE_KEY, undefined, ENV);

    // Then
    expect(response.status).toBe(504);
    await expect(response.json()).resolves.toEqual({
      error: 'Upstream service timed out',
    });
  });

  it('serves the last successful response when a refresh fails', async () => {
    // Given
    const diplomas = [{ title: 'Available diploma' }] as const;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const app = createTestApp(() => {
      const error = new Error('Private Student Thesis');
      // eslint-disable-next-line unicorn/no-error-property-assignment -- Exercise a hostile upstream error name, not only its message.
      error.name = 'Private Student Thesis';
      throw error;
    });
    cache.seed(
      STALE_CACHE_KEY,
      Response.json(diplomas, {
        headers: {
          'Cache-Control': 'public, max-age=86400',
          [UPDATED_AT_HEADER]: '2026-09-10T08:30:00.000Z',
        },
      }),
    );

    // When
    const response = await ask(app);

    // Then
    expect(response.status).toBe(200);
    expect(response.headers.get('Warning')).toBe('110 - "Response is stale"');
    expect(response.headers.get(STALE_HEADER)).toBe('true');
    expect(response.headers.get(UPDATED_AT_HEADER)).toBe(
      '2026-09-10T08:30:00.000Z',
    );
    await expect(response.json()).resolves.toEqual(diplomas);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(
      'Private Student Thesis',
    );
    expect(JSON.stringify(warn.mock.calls)).toContain('upstream_failure');
  });

  it('returns 502 when the upstream responds with an error status', async () => {
    // Given
    const app = createTestApp(() => {
      throw new CatalogUpstreamResponseError(503);
    });

    // When
    const response = await app.request(CACHE_KEY, undefined, ENV);

    // Then
    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: 'Upstream service returned 503',
    });
  });

  it('uses the fresh cache without contacting the upstream again', async () => {
    // Given
    const fetchItems = vi.fn<() => Promise<readonly DiplomaFixture[]>>();
    const app = createTestApp(fetchItems);
    cache.seed(CACHE_KEY, Response.json([{ title: 'Cached diploma' }]));

    // When
    const response = await app.request(CACHE_KEY, undefined, ENV);

    // Then
    expect(response.status).toBe(200);
    expect(fetchItems).not.toHaveBeenCalled();
  });

  it('retains a separate last-known-good response after a refresh', async () => {
    // Given
    const backgroundTasks: Array<Promise<unknown>> = [];

    // When
    const response = createCachedJsonResponse({
      cache,
      cacheKey: CACHE_KEY,
      executionCtx: {
        waitUntil: (promise) => {
          backgroundTasks.push(promise);
        },
      },
      staleCacheKey: STALE_CACHE_KEY,
      staleTtlSeconds: 86_400,
      ttlSeconds: 3_600,
      updatedAt: '2026-09-13T20:00:00.000Z',
      value: [{ title: 'Fresh diploma' }],
    });
    await Promise.all(backgroundTasks);

    // Then
    expect(response.status).toBe(200);
    const staleResponse = await cache.match(STALE_CACHE_KEY);
    expect(response.headers.get(UPDATED_AT_HEADER)).toBe(
      '2026-09-13T20:00:00.000Z',
    );
    expect(staleResponse?.headers.get('Cache-Control')).toBe(
      'public, max-age=86400',
    );
    expect(staleResponse?.headers.get(UPDATED_AT_HEADER)).toBe(
      '2026-09-13T20:00:00.000Z',
    );
    await expect(staleResponse?.json()).resolves.toEqual([
      { title: 'Fresh diploma' },
    ]);
  });
});

class MemoryKv {
  public readonly puts: string[] = [];
  private readonly values = new Map<string, string>();

  public get(key: string): Promise<null | string> {
    return Promise.resolve(this.values.get(key) ?? null);
  }

  public put(key: string, value: string): Promise<void> {
    this.puts.push(key);
    this.values.set(key, value);

    return Promise.resolve();
  }
}

const requestWith = async (
  app: ReturnType<typeof createTestApp>,
  kv: MemoryKv,
) => {
  const backgroundTasks: Array<Promise<unknown>> = [];
  const response = await app.request(
    CACHE_KEY,
    undefined,
    { ...ENV, CATALOG_KV: kv },
    {
      passThroughOnException: () => {},
      props: {},
      waitUntil: (promise: Promise<unknown>) => {
        backgroundTasks.push(promise);
      },
    },
  );
  await Promise.all(backgroundTasks);

  return response;
};

describe('catalog list with a KV copy', () => {
  let cache: MemoryCache;

  beforeEach(() => {
    cache = new MemoryCache();
    vi.stubGlobal('caches', { default: cache });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('serves the KV copy when the edge cache has none and the upstream fails', async () => {
    // Given
    const kv = new MemoryKv();
    const fresh = [{ title: 'Saved diploma' }];
    await requestWith(
      createTestApp(() => Promise.resolve(fresh)),
      kv,
    );
    cache = new MemoryCache();
    vi.stubGlobal('caches', { default: cache });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    // When
    const response = await requestWith(
      createTestApp(() => {
        throw new CatalogUpstreamResponseError(503);
      }),
      kv,
    );

    // Then
    expect(response.status).toBe(200);
    expect(response.headers.get(STALE_HEADER)).toBe('true');
    expect(response.headers.get(UPDATED_AT_HEADER)).not.toBeNull();
    await expect(response.json()).resolves.toEqual(fresh);
  });

  it('does not rewrite a recent KV copy', async () => {
    // Given
    const kv = new MemoryKv();
    const app = createTestApp(() =>
      Promise.resolve([{ title: 'Saved diploma' }]),
    );
    await requestWith(app, kv);
    cache = new MemoryCache();
    vi.stubGlobal('caches', { default: cache });

    // When
    await requestWith(app, kv);

    // Then
    expect(kv.puts).toHaveLength(3);
  });
});

const theses = (count: number, title = 'Diploma'): DiplomaFixture[] =>
  Array.from({ length: count }, () => ({ title }));

describe('catalog list after an upstream page change', () => {
  const DAY_MS = 24 * 60 * 60 * 1_000;
  let kv: MemoryKv;

  // Each data center starts with an empty edge cache.
  const refresh = (items: readonly DiplomaFixture[]) => {
    vi.stubGlobal('caches', { default: new MemoryCache() });

    return requestWith(
      createTestApp(() => Promise.resolve(items)),
      kv,
    );
  };

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['Date'],
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    kv = new MemoryKv();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    [
      'many theses lack a field',
      [...theses(94), ...theses(6, '')],
      'incomplete_result',
    ],
    ['the list shrinks a lot', theses(89), 'shrunken_result'],
  ])('keeps the last good list when %s', async (_name, broken, reason) => {
    await refresh(theses(100));
    // Old enough for the KV copy to be rewritten.
    vi.setSystemTime(Date.now() + DAY_MS);
    const saves = kv.puts.length;

    const response = await refresh(broken);

    expect(response.status).toBe(200);
    expect(response.headers.get(STALE_HEADER)).toBe('true');
    await expect(response.json()).resolves.toEqual(theses(100));
    expect(kv.puts).toHaveLength(saves);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).toContain(
      reason,
    );
  });

  it('keeps the last good list when every document is gone', async () => {
    const withFiles = theses(100).map((thesis, index) => ({
      ...thesis,
      fileId: index === 0 ? '1' : null,
    }));
    const accepted = await refresh(withFiles);
    expect(accepted.headers.get(STALE_HEADER)).toBeNull();

    const response = await refresh(
      withFiles.map((thesis) => ({ ...thesis, fileId: null })),
    );

    expect(response.headers.get(STALE_HEADER)).toBe('true');
    await expect(response.json()).resolves.toEqual(withFiles);
  });

  it('accepts a few blank fields and a slightly shorter list', async () => {
    await refresh(theses(100));

    const response = await refresh([...theses(87), ...theses(4, '')]);

    expect(response.headers.get(STALE_HEADER)).toBeNull();
    await expect(response.json()).resolves.toHaveLength(91);
  });

  it('accepts a list that stays shorter for a week', async () => {
    await refresh(theses(100));
    vi.setSystemTime(Date.now() + 7 * DAY_MS);

    const response = await refresh(theses(50));

    expect(response.headers.get(STALE_HEADER)).toBeNull();
    await expect(response.json()).resolves.toHaveLength(50);
  });

  it('returns 502 for a broken list when there is no good one', async () => {
    const response = await refresh(theses(100, ''));

    expect(response.status).toBe(502);
    expect(kv.puts).toHaveLength(0);
  });
});

const WITHOUT_ABSTRACTS = '?abstracts=none';
const TEN_MINUTES_OR_LESS = /^public, max-age=(?:598|599|600)$/u;

describe('catalog list without abstracts', () => {
  type Thesis = { abstract: string; title: string; year: null | string };

  const catalog: Thesis[] = [
    { abstract: 'First', title: 'A', year: '2025' },
    { abstract: 'Second', title: 'B', year: '2026' },
    { abstract: 'Third', title: 'C', year: null },
  ];

  const createViewApp = (fetchItems: () => Promise<readonly Thesis[]>) =>
    createCatalogApp<Thesis>({
      abstractViews: {
        toAbstract: ({ abstract, title }) => ({ abstract, title }),
        toListed: ({ title, year }) => ({ title, year }),
        yearOf: ({ year }) => year,
      },
      analytics: { distinctId: 'catalog-test', service: 'catalog-test' },
      cacheKey: CACHE_KEY,
      corsExposeHeaders: [],
      emptyError: 'No items found',
      fetchItems,
      listPath: '/diplomas',
      requiredFields: ['title'],
      staleTtlSeconds: 86_400,
      timeoutMs: 100,
      ttlSeconds: 3_600,
    });

  const get = async (app: ReturnType<typeof createViewApp>, query = '') => {
    const tasks: Array<Promise<unknown>> = [];
    const response = await app.request(`${CACHE_KEY}${query}`, undefined, ENV, {
      passThroughOnException: () => {},
      props: {},
      waitUntil: (promise: Promise<unknown>) => {
        tasks.push(promise);
      },
    });
    await Promise.all(tasks);
    return response;
  };

  let cache: MemoryCache;

  beforeEach(() => {
    cache = new MemoryCache();
    vi.stubGlobal('caches', { default: cache });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('serves every view from one upstream fetch and keeps the whole list whole', async () => {
    const fetchItems = vi.fn(() => Promise.resolve(catalog));
    const app = createViewApp(fetchItems);

    const views = [WITHOUT_ABSTRACTS, '?abstracts=2026', '?abstracts=undated'];
    const expected = [
      catalog.map(({ title, year }) => ({ title, year })),
      [{ abstract: 'Second', title: 'B' }],
      [{ abstract: 'Third', title: 'C' }],
    ];
    // Twice: computed first, then from the cache.
    for (const [index, view] of [...views, ...views].entries()) {
      const response = await get(app, view);
      expect(response.headers.get(UPDATED_AT_HEADER)).not.toBeNull();

      await expect(response.json()).resolves.toEqual(
        expected[index % views.length],
      );
    }

    const whole = await get(app);
    await expect(whole.json()).resolves.toEqual(catalog);
    expect(fetchItems).toHaveBeenCalledTimes(1);
  });

  it('caches a view no longer than the list it came from', async () => {
    cache.seed(
      CACHE_KEY,
      Response.json(catalog, {
        headers: {
          // eslint-disable-next-line unicorn/prefer-temporal -- Temporal is not available in the target Workers runtime.
          [UPDATED_AT_HEADER]: new Date(Date.now() - 3_000_000).toISOString(),
        },
      }),
    );
    await get(
      createViewApp(() => Promise.resolve(catalog)),
      WITHOUT_ABSTRACTS,
    );

    const cached = await cache.match(`${CACHE_KEY}${WITHOUT_ABSTRACTS}`);
    expect(cached?.headers.get('Cache-Control')).toMatch(TEN_MINUTES_OR_LESS);
  });

  it('serves a view of the last good list without caching it', async () => {
    vi.spyOn(console, 'warn').mockReturnValue();
    cache.seed(STALE_CACHE_KEY, Response.json(catalog));
    const app = createViewApp(() => {
      throw new CatalogUpstreamResponseError(503);
    });

    const response = await get(app, '?abstracts=2025');

    expect(response.headers.get(STALE_HEADER)).toBe('true');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual([
      { abstract: 'First', title: 'A' },
    ]);
    await expect(
      cache.match(`${CACHE_KEY}?abstracts=2025`),
    ).resolves.toBeUndefined();
  });

  it('passes on a failure and refuses an unknown view', async () => {
    const app = createViewApp(() => {
      throw new CatalogUpstreamResponseError(503);
    });

    const failed = await get(app, WITHOUT_ABSTRACTS);
    const unknown = await get(app, '?abstracts=all');

    expect(failed.status).toBe(502);
    expect(unknown.status).toBe(400);
  });
});

describe('catalog list asked for again', () => {
  beforeEach(() => {
    vi.stubGlobal('caches', { default: new MemoryCache() });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('answers briefly while the list is the same', async () => {
    const app = createTestApp(() => Promise.resolve([{ title: 'Diploma' }]));
    const first = await ask(app);
    const etag = first.headers.get('ETag') ?? '';

    const same = await ask(app, { 'If-None-Match': etag });
    const other = await ask(app, { 'If-None-Match': 'W/"older"' });

    expect(etag).not.toBe('');
    expect(same.status).toBe(304);
    expect(same.headers.get('Access-Control-Allow-Origin')).toBe('*');
    await expect(same.text()).resolves.toBe('');
    expect(other.status).toBe(200);
    await expect(other.json()).resolves.toEqual([{ title: 'Diploma' }]);
  });

  it('sends a retained list whole, so that the page can say it is old', async () => {
    vi.spyOn(console, 'warn').mockReturnValue();
    const updatedAt = '2026-09-10T08:30:00.000Z';
    const cache = new MemoryCache();
    cache.seed(
      STALE_CACHE_KEY,
      Response.json([{ title: 'Old' }], {
        headers: { [UPDATED_AT_HEADER]: updatedAt },
      }),
    );
    vi.stubGlobal('caches', { default: cache });
    const app = createTestApp(() => {
      throw new CatalogUpstreamResponseError(503);
    });

    const response = await ask(app, { 'If-None-Match': `W/"${updatedAt}"` });

    expect(response.status).toBe(200);
    expect(response.headers.get(STALE_HEADER)).toBe('true');
  });

  it('does not wait for the upstream again right after it failed', async () => {
    vi.spyOn(console, 'warn').mockReturnValue();
    const cache = new MemoryCache();
    cache.seed(STALE_CACHE_KEY, Response.json([{ title: 'Old' }]));
    vi.stubGlobal('caches', { default: cache });
    const fetchItems = vi.fn(waitForAbort);
    const app = createTestApp(fetchItems);

    await ask(app);
    const second = await ask(app);

    expect(fetchItems).toHaveBeenCalledTimes(1);
    expect(second.headers.get(STALE_HEADER)).toBe('true');
    await expect(second.json()).resolves.toEqual([{ title: 'Old' }]);
    const marker = await cache.match(`${CACHE_KEY}?__catalog_failed=1`);
    expect(marker?.headers.get('Cache-Control')).toBe('public, max-age=120');
  });

  it('keeps asking the upstream after a failure when there is no good copy', async () => {
    vi.spyOn(console, 'error').mockReturnValue();
    const fetchItems = vi
      .fn<() => Promise<readonly DiplomaFixture[]>>()
      .mockRejectedValueOnce(new CatalogUpstreamResponseError(503))
      .mockResolvedValue([{ title: 'Fresh' }]);
    const app = createTestApp(fetchItems);

    const failed = await ask(app);
    const recovered = await ask(app);

    expect(failed.status).toBe(502);
    expect(recovered.status).toBe(200);
  });
});
