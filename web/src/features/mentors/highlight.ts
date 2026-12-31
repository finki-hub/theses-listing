import { matchesNormalizedSearch, normalizeSearchText } from './utils';

export type HighlightRange = readonly [start: number, end: number];

const SEARCHABLE_CHARACTER = /[\p{Letter}\p{Mark}\p{Number}]/u;

// Texts share few distinct characters, and normalizing each one is slow.
const fragments = new Map<string, string>();

const normalizeCharacter = (character: string): string => {
  let fragment = fragments.get(character);
  if (fragment === undefined) {
    fragment =
      normalizeSearchText(character) ||
      (SEARCHABLE_CHARACTER.test(character) ? '' : ' ');
    fragments.set(character, fragment);
  }

  return fragment;
};

// Builds the same normalized form used for searching, while remembering which
// original character produced each normalized character, so matches can be
// mapped back onto the displayed text.
const buildNormalizedIndex = (text: string) => {
  let normalized = '';
  const sourceIndex: number[] = [];
  let offset = 0;

  for (const character of text) {
    for (const normalizedCharacter of normalizeCharacter(character)) {
      const isRepeatedSpace =
        normalizedCharacter === ' ' &&
        (normalized.length === 0 || normalized.endsWith(' '));

      if (isRepeatedSpace) {
        continue;
      }

      normalized += normalizedCharacter;
      sourceIndex.push(offset);
    }

    offset += character.length;
  }

  // Mirror the two-letter Latin equivalent folded by normalizeSearchText.
  return { normalized: normalized.replaceAll('dj', 'gj'), sourceIndex };
};

const EXCERPT_BEFORE = 60;
const EXCERPT_AFTER = 120;

export const findHighlightRanges = (
  text: string,
  query: string,
): HighlightRange[] => {
  const normalizedQuery = normalizeSearchText(query);
  // Cheap check first, and it keeps highlighting in sync with what the search
  // itself considers a match.
  if (
    normalizedQuery.length === 0 ||
    !matchesNormalizedSearch(text, normalizedQuery)
  ) {
    return [];
  }

  const { normalized, sourceIndex } = buildNormalizedIndex(text);
  const ranges: HighlightRange[] = [];
  let from = normalized.indexOf(normalizedQuery);

  while (from !== -1) {
    const last = from + normalizedQuery.length - 1;
    const start = sourceIndex[from] ?? 0;
    const lastSource = sourceIndex[last] ?? start;
    const end =
      lastSource + ((text.codePointAt(lastSource) ?? 0) > 0xff_ff ? 2 : 1);
    const previous = ranges.at(-1);

    if (previous && start <= previous[1]) {
      ranges[ranges.length - 1] = [previous[0], Math.max(previous[1], end)];
    } else {
      ranges.push([start, end]);
    }

    from = normalized.indexOf(normalizedQuery, from + normalizedQuery.length);
  }

  return ranges;
};

// The part of a long text around the first match, cut between words.
export const findExcerpt = (text: string, query: string): null | string => {
  const [match] = findHighlightRanges(text, query);
  if (match === undefined) return null;

  const [matchStart, matchEnd] = match;
  let start = Math.max(0, matchStart - EXCERPT_BEFORE);
  while (start > 0 && start < matchStart && text.charAt(start - 1).trim()) {
    start += 1;
  }

  let end = Math.min(text.length, matchEnd + EXCERPT_AFTER);
  while (end < text.length && end > matchEnd && text.charAt(end).trim()) {
    end -= 1;
  }

  const excerpt = text.slice(start, end).trim().replaceAll(/\s+/gu, ' ');
  return `${start > 0 ? '…' : ''}${excerpt}${end < text.length ? '…' : ''}`;
};
