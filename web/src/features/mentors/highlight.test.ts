import { describe, expect, it } from 'vitest';

import { findExcerpt, findHighlightRanges } from './highlight';

const CUT_BETWEEN_WORDS = /^…(?:почеток )+React(?: крај)+…$/u;

const highlighted = (text: string, query: string) =>
  findHighlightRanges(text, query).map(([start, end]) =>
    text.slice(start, end),
  );

describe('findHighlightRanges', () => {
  it('matches case-insensitively and finds every occurrence', () => {
    expect(highlighted('Machine learning and Learning', 'learning')).toEqual([
      'learning',
      'Learning',
    ]);
  });

  it('matches Cyrillic text from a Latin query and vice versa', () => {
    expect(highlighted('Машинско учење', 'mašinsko')).toEqual(['Машинско']);
    expect(highlighted('Ѓорѓи Ќосев', 'gjorgji')).toEqual(['Ѓорѓи']);
    expect(highlighted('Gjorgji Kjosev', 'ѓорѓи')).toEqual(['Gjorgji']);
  });

  it('ignores punctuation and repeated whitespace like the search does', () => {
    expect(
      highlighted('Web-апликација  за  учење', 'web апликација за'),
    ).toEqual(['Web-апликација  за']);
  });

  it('maps characters outside the Basic Multilingual Plane back correctly', () => {
    expect(highlighted('😀 Blockchain за 𝔸 учење', 'учење')).toEqual(['учење']);
    expect(highlighted('😀 Blockchain', 'blockchain')).toEqual(['Blockchain']);
  });

  it('applies the same dj/gj folding as the search', () => {
    expect(highlighted('Djordje', 'gjor')).toEqual(['Djor']);
  });

  it('returns nothing for an empty query or no match', () => {
    expect(findHighlightRanges('Наслов', '')).toEqual([]);
    expect(findHighlightRanges('Наслов', '  ')).toEqual([]);
    expect(findHighlightRanges('Наслов', 'xyz')).toEqual([]);
  });
});

describe('findExcerpt', () => {
  it('returns a short text whole and nothing without a match', () => {
    expect(findExcerpt('Развој со  React.', 'react')).toBe('Развој со React.');
    expect(findExcerpt('Развој', 'react')).toBeNull();
  });

  it('cuts a long text between words around the first match', () => {
    const excerpt = findExcerpt(
      `${'почеток '.repeat(40)}React${' крај'.repeat(60)}`,
      'react',
    );

    expect(excerpt).toMatch(CUT_BETWEEN_WORDS);
    expect(excerpt?.length).toBeLessThan(200);
  });
});
