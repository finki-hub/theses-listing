import { describe, expect, it } from 'vitest';

import { getInitialMentorsPageState } from './query-state';

describe('sort from the URL', () => {
  it.each([
    ['', 'totalDiplomas', 'desc'],
    ['?sort=inProgress', 'inProgress', 'desc'],
    ['?sort=inProgress&dir=asc', 'inProgress', 'asc'],
    ['?sort=mentor', 'mentor', 'asc'],
    ['?sort=bogus', 'totalDiplomas', 'desc'],
  ])('%s sorts by %s, %s', (search, field, direction) => {
    const state = getInitialMentorsPageState(search);

    expect(state.sortField).toBe(field);
    expect(state.sortDirection).toBe(direction);
  });
});

describe('abstract search from the URL', () => {
  it.each([
    ['?q=react', false],
    ['?q=react&abstracts=1', true],
  ])('%s searches abstracts: %s', (search, expected) => {
    expect(getInitialMentorsPageState(search).searchAbstracts).toBe(expected);
  });
});

describe('status from the URL', () => {
  it.each([
    ['?status=tone%3Acomplete', 'tone:complete'],
    ['?status=tone%3Acancelled', ''],
    ['?status=Пријава', 'Пријава'],
  ])('%s filters by "%s"', (search, status) => {
    expect(getInitialMentorsPageState(search).statusFilter).toBe(status);
  });
});

describe('a section without progress', () => {
  it('drops the status filter and the in-progress sort from the URL', () => {
    const state = getInitialMentorsPageState(
      '?status=tone%3Aprogress&sort=inProgress&year=2024',
      'doctoral',
    );

    expect(state.statusFilter).toBe('');
    expect(state.sortField).toBe('totalDiplomas');
    expect(state.sortDirection).toBe('desc');
    expect(state.yearFilter).toBe('2024');
  });

  it('keeps the other sorts', () => {
    expect(
      getInitialMentorsPageState('?sort=mentor', 'doctoral').sortField,
    ).toBe('mentor');
  });
});
