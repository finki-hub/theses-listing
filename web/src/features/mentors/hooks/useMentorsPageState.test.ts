/* eslint-disable camelcase -- Assert the telemetry protocol. */
import { type Accessor, createRoot, createSignal, flush } from 'solid-js';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import type { Language } from '@/lib/i18n';
import type { Diploma } from '@/types';

import { captureAnalytics } from '@/lib/analytics';

import type { CatalogResult } from '../api';
import type { SectionConfig } from '../section';

import { useMentorsPageState } from './useMentorsPageState';

vi.mock('@/lib/analytics', () => ({ captureAnalytics: vi.fn() }));

const DIPLOMA: Diploma = {
  dateOfSubmission: '13.09.2026',
  description: 'Description',
  fileId: null,
  member1: 'Member one',
  member2: 'Member two',
  mentor: 'Mentor',
  status: 'Одбран',
  student: 'Student',
  title: 'Recovered diploma',
};

const createCatalogResult = (
  items: Diploma[],
  options?: Partial<Omit<CatalogResult, 'items'>>,
): CatalogResult => ({
  items,
  stale: options?.stale ?? false,
  updatedAt: options?.updatedAt ?? '2026-09-13T20:00:00.000Z',
});

const createTestState = (
  fetchTheses: SectionConfig['fetchTheses'],
  language?: Accessor<Language>,
  fetchAbstracts?: SectionConfig['fetchAbstracts'],
) => {
  const config: SectionConfig = {
    basePath: '/',
    ...(fetchAbstracts && { fetchAbstracts }),
    fetchTheses,
    getFileUrl: () => null,
    getStatusStage: () => null,
    id: 'diplomas',
    isComplete: () => false,
    maxStatusStage: 9,
  };
  let dispose: (() => void) | undefined;
  const state = createRoot((rootDispose) => {
    dispose = rootDispose;

    return useMentorsPageState(config, language);
  });

  onTestFinished(() => {
    dispose?.();
  });

  return { ...state, dispose: () => dispose?.() };
};

const stubBrowserLocation = (search: string): ReturnType<typeof vi.fn> => {
  const replaceState = vi.fn();
  vi.stubGlobal('location', { pathname: '/', search });
  vi.stubGlobal('history', { replaceState });
  return replaceState;
};

const defineSearchShapeTests = () => {
  it.each([
    ['Петар  Петровски-Иванов', 'cyrillic', 3],
    ['Petar', 'latin', 1],
    ['ФИНКИ web', 'mixed', 2],
    ['2024', 'other', 1],
  ])(
    'describes the search %s without its text',
    async (query, script, words) => {
      vi.useFakeTimers();
      stubBrowserLocation('');
      const state = createTestState(() =>
        Promise.resolve(createCatalogResult([DIPLOMA])),
      );
      await vi.advanceTimersByTimeAsync(0);
      state.setSearch(query);
      await vi.advanceTimersByTimeAsync(500);
      expect(captureAnalytics).toHaveBeenLastCalledWith(
        'search_zero_results',
        expect.objectContaining({
          has_filter: false,
          query_script: script,
          query_word_count: words,
        }),
      );
      state.setYearFilter('2026');
      await vi.advanceTimersByTimeAsync(500);
      expect(captureAnalytics).toHaveBeenLastCalledWith(
        'search_zero_results',
        expect.objectContaining({ has_filter: true }),
      );
      expect(
        JSON.stringify(vi.mocked(captureAnalytics).mock.calls),
      ).not.toContain(query);
    },
  );
};

const defineAbstractLoadingTests = () => {
  it('loads the abstracts once a search includes them, and again after the list reloads', async () => {
    vi.useFakeTimers();
    stubBrowserLocation('?q=description');
    const { description = '', ...listed } = DIPLOMA;
    const fetchAbstracts = vi
      .fn<NonNullable<SectionConfig['fetchAbstracts']>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue([{ ...listed, description }]);
    const state = createTestState(
      () => Promise.resolve(createCatalogResult([listed])),
      undefined,
      fetchAbstracts,
    );
    await vi.runAllTimersAsync();
    expect(fetchAbstracts).not.toHaveBeenCalled();

    state.setSearchAbstracts(true);
    await vi.runAllTimersAsync();
    expect(state.abstractsFailed()).toBe(true);
    expect(state.abstractsPending()).toBe(false);

    state.abstracts.loadAllAbstracts();
    await vi.runAllTimersAsync();
    expect(state.abstractsFailed()).toBe(false);
    expect(state.filteredDiplomasCount()).toBe(1);

    await state.refetchDiplomas();
    await vi.runAllTimersAsync();
    expect(fetchAbstracts).toHaveBeenCalledTimes(3);
    expect(state.filteredDiplomasCount()).toBe(1);
  });
};

const defineSearchAndSelectionTests = () => {
  it('adds abstract matches from a link once they are ready, and reports the search only then', async () => {
    vi.useFakeTimers();
    stubBrowserLocation('?q=description&abstracts=1');
    vi.mocked(captureAnalytics).mockClear();
    // More than one batch of abstracts.
    const items = Array.from({ length: 60 }, (_, index) => ({
      ...DIPLOMA,
      student: `Student ${index}`,
    }));
    const state = createTestState(() =>
      Promise.resolve(createCatalogResult(items)),
    );
    expect(state.abstractsPending()).toBe(true);
    await vi.runAllTimersAsync();

    expect(state.abstractsPending()).toBe(false);
    expect(state.filteredDiplomasCount()).toBe(60);
    const searches = vi
      .mocked(captureAnalytics)
      .mock.calls.filter(([event]) => event !== 'catalog_load_result');
    expect(searches).toHaveLength(1);
    expect(searches[0]?.[1]).toMatchObject({ result_count: 1 });
  });

  it('preserves filters, raw mentor identity and loaded data when language changes', async () => {
    vi.useFakeTimers();
    const mentor = 'Ѓорѓи Ќосев';
    const diploma = { ...DIPLOMA, mentor };
    const replaceState = stubBrowserLocation(
      `?q=Defended&status=${encodeURIComponent(diploma.status)}&year=2026&mentor=${encodeURIComponent(mentor)}&sort=mentor`,
    );
    const [language, setLanguage] = createSignal<Language>('mk');
    const fetchTheses = vi.fn(() =>
      Promise.resolve(createCatalogResult([diploma])),
    );
    const state = createTestState(fetchTheses, language);
    await vi.advanceTimersByTimeAsync(0);
    for (const next of ['en', 'sq', 'tr', 'mk'] as const) {
      setLanguage(next);
      await vi.advanceTimersByTimeAsync(0);
      expect(state.search()).toBe('Defended');
      expect(state.statusFilter()).toBe(diploma.status);
      expect(state.yearFilter()).toBe('2026');
      expect(state.expandedMentors()).toEqual([mentor]);
      expect(state.filteredDiplomasCount()).toBe(1);
      expect(state.diplomas()).toEqual([diploma]);
    }
    expect(fetchTheses).toHaveBeenCalledTimes(1);
    const calls = replaceState.mock.calls;
    expect(calls.at(-1)?.[2]).toContain(
      `mentor=${encodeURIComponent(mentor).replaceAll('%20', '+')}`,
    );
  });

  it('settles only the latest search and links rank clicks without identity or stale linkage', async () => {
    vi.useFakeTimers();
    stubBrowserLocation('');
    const state = createTestState(() =>
      Promise.resolve(createCatalogResult([DIPLOMA])),
    );
    await vi.advanceTimersByTimeAsync(0);
    vi.mocked(captureAnalytics).mockClear();
    // Match the mentor's name: thesis-only matches auto-expand (covered in
    // the auto-expansion test), which would turn this toggle into a collapse.
    state.setSearch('Ment');
    await vi.advanceTimersByTimeAsync(300);
    state.setSearch('Mentor');
    await vi.advanceTimersByTimeAsync(499);
    expect(captureAnalytics).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(captureAnalytics).toHaveBeenCalledTimes(1);
    const properties = vi.mocked(captureAnalytics).mock.calls[0]?.[1];
    expect(properties).toMatchObject({
      auto_expanded_count: 0,
      result_count: 1,
      section: 'diplomas',
      trigger: 'query_edit',
    });
    expect(typeof properties?.['search_attempt_id']).toBe('string');
    state.toggleExpanded('Mentor');
    flush();
    expect(captureAnalytics).toHaveBeenLastCalledWith('result_clicked', {
      position: 0,
      search_attempt_id: properties?.['search_attempt_id'],
      section: 'diplomas',
    });
    state.toggleExpanded('Mentor');
    flush();
    state.setSearch('Men');
    flush();
    state.toggleExpanded('Mentor');
    expect(captureAnalytics).toHaveBeenLastCalledWith('result_clicked', {
      position: 0,
      section: 'diplomas',
    });
    expect(
      JSON.stringify(vi.mocked(captureAnalytics).mock.calls),
    ).not.toContain('Ment');
    expect(
      JSON.stringify(vi.mocked(captureAnalytics).mock.calls),
    ).not.toContain('Mentor');
    state.dispose();
    const count = vi.mocked(captureAnalytics).mock.calls.length;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(captureAnalytics).toHaveBeenCalledTimes(count);
  });

  it('auto-expands thesis-only matches, lets users close them and keeps them out of the URL', async () => {
    vi.useFakeTimers();
    const replaceState = stubBrowserLocation('');
    const other = { ...DIPLOMA, mentor: 'Other', student: 'Someone' };
    const state = createTestState(() =>
      Promise.resolve(createCatalogResult([DIPLOMA, other])),
    );
    await vi.advanceTimersByTimeAsync(0);

    state.setSearch('Student');
    expect(state.expandedMentors()).toEqual([]);
    await vi.advanceTimersByTimeAsync(300);
    expect(state.expandedMentors()).toEqual(['Mentor']);
    expect(replaceState.mock.calls.at(-1)?.[2]).not.toContain('mentor=');

    await vi.advanceTimersByTimeAsync(200);
    expect(captureAnalytics).toHaveBeenLastCalledWith(
      'catalog_search',
      expect.objectContaining({ auto_expanded_count: 1, result_count: 1 }),
    );

    state.toggleExpanded('Mentor');
    flush();
    expect(state.isExpanded('Mentor')).toBe(false);

    state.setSearch('Other');
    await vi.advanceTimersByTimeAsync(300);
    expect(state.expandedMentors()).toEqual([]);

    state.toggleExpanded('Other');
    state.setSearch('');
    await vi.advanceTimersByTimeAsync(300);
    expect(state.expandedMentors()).toEqual(['Other']);
    expect(replaceState.mock.calls.at(-1)?.[2]).toContain('mentor=Other');
  });

  it('keeps a mentor closed when it is collapsed right after loading a search link', async () => {
    vi.useFakeTimers();
    stubBrowserLocation('?q=Student');
    const state = createTestState(() =>
      Promise.resolve(createCatalogResult([DIPLOMA])),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(state.expandedMentors()).toEqual(['Mentor']);

    state.toggleExpanded('Mentor');
    await vi.advanceTimersByTimeAsync(300);
    expect(state.isExpanded('Mentor')).toBe(false);
  });

  it('waits for data, handles zero results and cancels cleared searches', async () => {
    vi.useFakeTimers();
    stubBrowserLocation('?q=Student');
    const { promise: pendingCatalog, resolve: resolveCatalog } =
      Promise.withResolvers<CatalogResult>();
    const state = createTestState(() => pendingCatalog);
    state.setSearch('Student');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(captureAnalytics).not.toHaveBeenCalled();
    resolveCatalog(createCatalogResult([DIPLOMA]));
    await vi.advanceTimersByTimeAsync(500);
    expect(captureAnalytics).toHaveBeenCalledWith(
      'catalog_search',
      expect.objectContaining({ result_count: 1 }),
    );
    state.setStatusFilter('Private unmatched status');
    await vi.advanceTimersByTimeAsync(500);
    expect(captureAnalytics).toHaveBeenLastCalledWith(
      'search_zero_results',
      expect.objectContaining({ result_count: 0 }),
    );
    state.setSearch('Private thesis title');
    state.setSearch('');
    const count = vi.mocked(captureAnalytics).mock.calls.length;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(captureAnalytics).toHaveBeenCalledTimes(count);
    expect(
      JSON.stringify(vi.mocked(captureAnalytics).mock.calls),
    ).not.toContain('Private');
  });
};

const defineCatalogRetryAndSearchAttemptTests = () => {
  it('retries the failed catalog request when requested', async () => {
    // Given
    stubBrowserLocation('');
    const fetchTheses = vi
      .fn<() => Promise<CatalogResult>>()
      .mockResolvedValueOnce(createCatalogResult([]))
      .mockRejectedValueOnce(new Error('Catalog unavailable'))
      .mockResolvedValueOnce(createCatalogResult([DIPLOMA]));
    const state = createTestState(fetchTheses);
    flush();
    await Promise.resolve();
    await Promise.resolve();
    await state.refetchDiplomas();
    expect(state.loadError()?.message).toBe('Catalog unavailable');
    expect(captureAnalytics).toHaveBeenLastCalledWith('catalog_load_result', {
      outcome: 'error',
      retained_data: true,
      section: 'diplomas',
      trigger: 'retry',
    });

    // When
    await state.refetchDiplomas();

    // Then
    expect(state.diplomas.loading()).toBe(false);
    expect(state.diplomas()).toEqual([DIPLOMA]);
    expect(state.loadError()).toBeNull();
    expect(fetchTheses).toHaveBeenCalledTimes(3);
    expect(captureAnalytics).toHaveBeenLastCalledWith('catalog_load_result', {
      outcome: 'fresh',
      section: 'diplomas',
      trigger: 'retry',
    });
  });

  it('exposes only the settled current attempt and invalidates its getter synchronously', async () => {
    vi.useFakeTimers();
    stubBrowserLocation('');
    const state = createTestState(() =>
      Promise.resolve(createCatalogResult([DIPLOMA])),
    );
    await vi.advanceTimersByTimeAsync(0);
    state.setSearch('Student');
    await vi.advanceTimersByTimeAsync(500);
    expect(state.getSearchAttemptId()).toEqual(expect.any(String));
    state.setSearch('Changed');
    flush();
    expect(state.getSearchAttemptId()).toBeUndefined();
  });

  it('restores settled linkage after a canceled query edit without another event', async () => {
    vi.useFakeTimers();
    stubBrowserLocation('');
    const state = createTestState(() =>
      Promise.resolve(createCatalogResult([DIPLOMA])),
    );
    await vi.advanceTimersByTimeAsync(0);
    state.setSearch('Student');
    await vi.advanceTimersByTimeAsync(500);
    const initialId = state.getSearchAttemptId();
    expect(initialId).toEqual(expect.any(String));

    const before = vi
      .mocked(captureAnalytics)
      .mock.calls.filter(([event]) => event === 'catalog_search').length;
    state.setSearch('Transient');
    flush();
    expect(state.getSearchAttemptId()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    state.setSearch('Student');
    flush();
    expect(state.getSearchAttemptId()).toBe(initialId);
    await vi.advanceTimersByTimeAsync(500);
    expect(
      vi
        .mocked(captureAnalytics)
        .mock.calls.filter(([event]) => event === 'catalog_search'),
    ).toHaveLength(before);
  });
};

const defineRefreshSearchCausalityTests = () => {
  it('keeps refresh causality through a canceled filter edit and settles one refresh attempt', async () => {
    vi.useFakeTimers();
    stubBrowserLocation('');
    const { promise: pendingRefresh, resolve: resolveRefresh } =
      Promise.withResolvers<CatalogResult>();
    let calls = 0;
    const state = createTestState(() => {
      calls += 1;
      return calls === 1
        ? Promise.resolve(createCatalogResult([DIPLOMA]))
        : pendingRefresh;
    });
    await vi.advanceTimersByTimeAsync(0);
    state.setSearch('Student');
    await vi.advanceTimersByTimeAsync(500);
    const previousId = state.getSearchAttemptId();
    expect(previousId).toEqual(expect.any(String));
    const before = vi
      .mocked(captureAnalytics)
      .mock.calls.filter(([event]) => event === 'catalog_search').length;

    const refresh = state.refetchDiplomas();
    await Promise.resolve();
    expect(state.getSearchAttemptId()).toBeUndefined();
    resolveRefresh(createCatalogResult([DIPLOMA]));
    await refresh;
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(200);
    state.setStatusFilter('Transient filter');
    flush();
    expect(state.getSearchAttemptId()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(100);
    state.setStatusFilter('');
    flush();
    expect(state.getSearchAttemptId()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(499);
    expect(
      vi
        .mocked(captureAnalytics)
        .mock.calls.filter(([event]) => event === 'catalog_search'),
    ).toHaveLength(before);
    await vi.advanceTimersByTimeAsync(1);

    const searches = vi
      .mocked(captureAnalytics)
      .mock.calls.filter(([event]) => event === 'catalog_search');
    expect(searches).toHaveLength(before + 1);
    expect(searches.at(-1)?.[1]).toMatchObject({ trigger: 'data_refresh' });
    expect(state.getSearchAttemptId()).not.toBe(previousId);
    expect(state.getSearchAttemptId()).toBe(
      searches.at(-1)?.[1]['search_attempt_id'],
    );

    state.setStatusFilter('Settled filter');
    flush();
    expect(state.getSearchAttemptId()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(500);
    const filteredSearches = vi
      .mocked(captureAnalytics)
      .mock.calls.filter(([event]) => event === 'catalog_search');
    expect(filteredSearches).toHaveLength(before + 2);
    expect(filteredSearches.at(-1)?.[1]).toMatchObject({
      trigger: 'filter_change',
    });
    expect(state.getSearchAttemptId()).toBe(
      filteredSearches.at(-1)?.[1]['search_attempt_id'],
    );
  });

  it.each([
    { kind: 'query', trigger: 'query_edit' },
    { kind: 'filter', trigger: 'filter_change' },
    { kind: 'sort', trigger: 'sort_change' },
  ])(
    'restarts refresh debounce after a late $kind edit',
    async ({ kind, trigger }) => {
      vi.useFakeTimers();
      stubBrowserLocation('');
      const { promise: pendingRefresh, resolve: resolveRefresh } =
        Promise.withResolvers<CatalogResult>();
      let calls = 0;
      const state = createTestState(() => {
        calls += 1;
        return calls === 1
          ? Promise.resolve(createCatalogResult([DIPLOMA]))
          : pendingRefresh;
      });
      await vi.advanceTimersByTimeAsync(0);
      state.setSearch('Student');
      await vi.advanceTimersByTimeAsync(500);
      const priorId = state.getSearchAttemptId();
      expect(priorId).toEqual(expect.any(String));
      const searchesBeforeRefresh = vi
        .mocked(captureAnalytics)
        .mock.calls.filter(([event]) => event === 'catalog_search').length;

      const refresh = state.refetchDiplomas();
      await Promise.resolve();
      resolveRefresh(createCatalogResult([DIPLOMA]));
      await refresh;
      await vi.advanceTimersByTimeAsync(490);
      if (kind === 'query') state.setSearch('Stud');
      else if (kind === 'filter') state.setStatusFilter('Transient filter');
      else state.handleSort('mentor');
      expect(state.getSearchAttemptId()).toBeUndefined();
      await vi.advanceTimersByTimeAsync(10);
      expect(
        vi
          .mocked(captureAnalytics)
          .mock.calls.filter(([event]) => event === 'catalog_search'),
      ).toHaveLength(searchesBeforeRefresh);
      await vi.advanceTimersByTimeAsync(489);
      expect(
        vi
          .mocked(captureAnalytics)
          .mock.calls.filter(([event]) => event === 'catalog_search'),
      ).toHaveLength(searchesBeforeRefresh);
      await vi.advanceTimersByTimeAsync(1);

      const searches = vi
        .mocked(captureAnalytics)
        .mock.calls.filter(([event]) => event === 'catalog_search');
      expect(searches).toHaveLength(searchesBeforeRefresh + 1);
      expect(searches.at(-1)?.[1]).toMatchObject({ trigger });
      expect(state.getSearchAttemptId()).not.toBe(priorId);
      expect(state.getSearchAttemptId()).toBe(
        searches.at(-1)?.[1]['search_attempt_id'],
      );
      await vi.advanceTimersByTimeAsync(500);
      expect(
        vi
          .mocked(captureAnalytics)
          .mock.calls.filter(([event]) => event === 'catalog_search'),
      ).toHaveLength(searchesBeforeRefresh + 1);
    },
  );
};

const defineCleanupAndRetainedSelectionTests = () => {
  it('preserves the selected mentor through an initial failure and retry', async () => {
    // Given
    stubBrowserLocation('?mentor=Mentor');
    const fetchTheses = vi
      .fn<() => Promise<CatalogResult>>()
      .mockRejectedValueOnce(new Error('Catalog unavailable'))
      .mockResolvedValueOnce(createCatalogResult([DIPLOMA]));
    const state = createTestState(fetchTheses);
    await Promise.resolve();
    await Promise.resolve();

    // When
    await state.refetchDiplomas();

    // Then
    expect(state.expandedMentors()).toEqual(['Mentor']);
    expect(fetchTheses).toHaveBeenCalledTimes(2);
  });

  it('reports only the latest overlapping load and suppresses completion after cleanup', async () => {
    stubBrowserLocation('');
    const pending: Array<(result: CatalogResult) => void> = [];
    const state = createTestState(
      () =>
        new Promise((resolve) => {
          pending.push(resolve);
        }),
    );
    await Promise.resolve();
    expect(pending).toHaveLength(1);

    const retry = state.refetchDiplomas();
    await Promise.resolve();
    expect(pending).toHaveLength(2);
    pending[0]?.(createCatalogResult([DIPLOMA]));
    await Promise.resolve();
    expect(captureAnalytics).not.toHaveBeenCalledWith(
      'catalog_load_result',
      expect.anything(),
    );
    pending[1]?.(createCatalogResult([DIPLOMA], { stale: true }));
    await retry;
    expect(captureAnalytics).toHaveBeenCalledTimes(1);
    expect(captureAnalytics).toHaveBeenCalledWith('catalog_load_result', {
      outcome: 'stale',
      section: 'diplomas',
      trigger: 'retry',
    });

    const cleanedUp = createTestState(
      () =>
        new Promise((resolve) => {
          pending.push(resolve);
        }),
    );
    await Promise.resolve();
    const count = vi.mocked(captureAnalytics).mock.calls.length;
    cleanedUp.dispose();
    pending[2]?.(createCatalogResult([]));
    await Promise.resolve();
    expect(captureAnalytics).toHaveBeenCalledTimes(count);
  });

  it('does not restore a filtered mentor to the URL during a refetch', async () => {
    const other = {
      ...DIPLOMA,
      mentor: 'Other',
      student: 'Someone',
      title: 'Other thesis',
    };
    const { promise: refetchCatalog, resolve: resolveRefetch } =
      Promise.withResolvers<CatalogResult>();
    const fetchTheses = vi
      .fn<() => Promise<CatalogResult>>()
      .mockResolvedValueOnce(createCatalogResult([DIPLOMA, other]))
      .mockImplementationOnce(() => refetchCatalog);
    const replaceState = stubBrowserLocation('?mentor=Mentor');
    const state = createTestState(fetchTheses);
    flush();
    await Promise.resolve();
    await Promise.resolve();
    expect(state.expandedMentors()).toEqual(['Mentor']);

    state.setSearch('Other');
    flush();
    await Promise.resolve();
    expect(replaceState.mock.calls.at(-1)?.[2]).not.toContain('mentor=Mentor');

    const refresh = state.refetchDiplomas();
    flush();
    await Promise.resolve();
    expect(replaceState.mock.calls.at(-1)?.[2]).not.toContain('mentor=Mentor');

    resolveRefetch(createCatalogResult([DIPLOMA, other]));
    await refresh;
    expect(fetchTheses).toHaveBeenCalledTimes(2);
  });

  it('restores a manual expansion when a filter stops hiding it', async () => {
    const other = {
      ...DIPLOMA,
      mentor: 'Other',
      student: 'Someone',
      title: 'Other thesis',
    };
    const fetchTheses = vi.fn(() =>
      Promise.resolve(createCatalogResult([DIPLOMA, other])),
    );
    const replaceState = stubBrowserLocation('?mentor=Mentor');
    const state = createTestState(fetchTheses);
    flush();
    await Promise.resolve();
    await Promise.resolve();
    expect(state.isExpanded('Mentor')).toBe(true);

    state.setSearch('Other');
    flush();
    await Promise.resolve();
    expect(state.isExpanded('Mentor')).toBe(false);
    expect(replaceState.mock.calls.at(-1)?.[2]).not.toContain('mentor=Mentor');

    state.setSearch('');
    flush();
    await Promise.resolve();
    expect(state.isExpanded('Mentor')).toBe(true);
    expect(replaceState.mock.calls.at(-1)?.[2]).toContain('mentor=Mentor');
  });

  it('keeps freshness metadata from the latest overlapping load', async () => {
    stubBrowserLocation('');
    const pending: Array<(result: CatalogResult) => void> = [];
    const state = createTestState(
      () =>
        new Promise((resolve) => {
          pending.push(resolve);
        }),
    );
    await Promise.resolve();
    expect(pending).toHaveLength(1);

    const refresh = state.refetchDiplomas();
    await Promise.resolve();
    expect(pending).toHaveLength(2);

    // The newer request settles first; the superseded one must not overwrite
    // its data or its freshness metadata.
    pending[1]?.(
      createCatalogResult([DIPLOMA], {
        stale: true,
        updatedAt: '2026-11-20T10:00:00.000Z',
      }),
    );
    await Promise.resolve();
    pending[0]?.(
      createCatalogResult([{ ...DIPLOMA, title: 'Older' }], {
        stale: false,
        updatedAt: '2026-11-19T10:00:00.000Z',
      }),
    );
    await Promise.resolve();
    await refresh;

    expect(state.diplomas()).toEqual([DIPLOMA]);
    expect(state.isStale()).toBe(true);
    expect(state.lastUpdatedAt()).toBe('2026-11-20T10:00:00.000Z');
  });
};

const defineThesisSelectionTests = () => {
  it('shows the clicked thesis even when another shares its key', async () => {
    vi.useFakeTimers();
    stubBrowserLocation('');
    const first = { ...DIPLOMA, fileId: 'first' };
    const second = {
      ...DIPLOMA,
      dateOfSubmission: '01.10.2026',
      fileId: 'second',
    };
    const state = createTestState(() =>
      Promise.resolve(createCatalogResult([first, second])),
    );
    await vi.advanceTimersByTimeAsync(0);

    state.openThesis(second);
    flush();
    expect(state.selectedThesis()).toBe(second);

    state.openThesis(null);
    flush();
    expect(state.selectedThesis()).toBeNull();
  });

  it('opens a linked thesis once loaded and drops an unknown one', async () => {
    vi.useFakeTimers();
    stubBrowserLocation('');
    const state = createTestState(() =>
      Promise.resolve(createCatalogResult([DIPLOMA])),
    );
    await vi.advanceTimersByTimeAsync(0);

    state.openThesis(DIPLOMA);
    flush();
    const key = state.urlKey();
    state.openThesis(null);
    state.selectThesisKey(key);
    flush();
    expect(state.selectedThesis()).toBe(DIPLOMA);

    state.selectThesisKey('missing');
    flush();
    expect(state.selectedThesis()).toBeNull();
    expect(state.urlKey()).toBe('');
  });
};

describe('useMentorsPageState', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  defineSearchShapeTests();
  defineAbstractLoadingTests();
  defineSearchAndSelectionTests();
  defineCatalogRetryAndSearchAttemptTests();
  defineRefreshSearchCausalityTests();
  defineCleanupAndRetainedSelectionTests();
  defineThesisSelectionTests();
});
