import type { Language } from '@/lib/i18n';
import type { Diploma, MentorSummary } from '@/types';

const SUBMISSION_YEAR_REGEX = /^\d{4}$/u;
const WHITESPACE_REGEX = /\s+/u;

export const aggregateByMentor = (diplomas: Diploma[]): MentorSummary[] => {
  const mentorMap = new Map<string, Diploma[]>();

  for (const diploma of diplomas) {
    const mentor = diploma.mentor.trim();
    if (!mentor) continue;

    const existing = mentorMap.get(mentor);
    if (existing) {
      existing.push(diploma);
    } else {
      mentorMap.set(mentor, [diploma]);
    }
  }

  return Array.from(mentorMap, ([mentor, mentorDiplomas]) => ({
    diplomas: mentorDiplomas,
    mentor,
    totalDiplomas: mentorDiplomas.length,
  })).sort((a, b) => b.totalDiplomas - a.totalDiplomas);
};

// How many theses each person sat on the committee for (either seat).
export const countCommitteeSeats = (
  diplomas: readonly Diploma[],
): ReadonlyMap<string, number> => {
  const counts = new Map<string, number>();
  for (const diploma of diplomas) {
    for (const member of [diploma.member1, diploma.member2]) {
      const name = member.trim();
      if (name.length > 0) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }

  return counts;
};

// Days since 1970-01-01 for a civil date (Howard Hinnant's algorithm), so
// dates compare as plain numbers without Date objects or time zones.
const toDayNumber = (year: number, month: number, day: number) => {
  const shifted = month <= 2 ? year - 1 : year;
  const era = Math.floor(shifted / 400);
  const yearOfEra = shifted - era * 400;
  const dayOfYear =
    Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 +
    Math.floor(yearOfEra / 4) -
    Math.floor(yearOfEra / 100) +
    dayOfYear;
  return era * 146_097 + dayOfEra - 719_468;
};

// "DD.MM.YYYY" (optionally followed by a time) as a day number.
export const getSubmissionDay = (value: string): null | number => {
  const datePart = value.trim().split(WHITESPACE_REGEX, 1)[0] ?? '';
  const [day, month, year] = datePart.split('.').map(Number);
  return day === undefined ||
    month === undefined ||
    year === undefined ||
    !Number.isSafeInteger(day) ||
    !Number.isSafeInteger(month) ||
    !Number.isSafeInteger(year) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
    ? null
    : toDayNumber(year, month, day);
};

// Today in the reader's time zone, as a day number.
export const getTodayDay = (): number => {
  const parts = new Intl.DateTimeFormat('en', {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  }).formatToParts();
  const part = (type: string) =>
    Number(parts.find((entry) => entry.type === type)?.value);
  return toDayNumber(part('year'), part('month'), part('day'));
};

export const getSubmissionYear = (value: string): null | string => {
  // Masters dates carry a time suffix ("03.07.2026 11:00"); the year lives in
  // the leading date token.
  const datePart = value.trim().split(WHITESPACE_REGEX, 1)[0] ?? '';
  // Some doctoral dissertations are known only by their year.
  if (SUBMISSION_YEAR_REGEX.test(datePart)) return datePart;
  const parts = datePart.split('.').filter(Boolean);
  if (parts.length !== 3) return null;

  const year = parts[2]?.trim();
  return year && SUBMISSION_YEAR_REGEX.test(year) ? year : null;
};

export const createFileUrlGetter =
  (baseUrl: string) =>
  (fileId: null | string): null | string =>
    fileId === null ? null : `${baseUrl}${fileId}`;

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  ѓ: 'gj',
  д: 'd',
  е: 'e',
  ж: 'zh',
  з: 'z',
  ѕ: 'dz',
  и: 'i',
  ј: 'j',
  к: 'k',
  ќ: 'kj',
  л: 'l',
  љ: 'lj',
  м: 'm',
  н: 'n',
  њ: 'nj',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'c',
  ч: 'ch',
  џ: 'dzh',
  ш: 'sh',
};

const LATIN_EQUIVALENTS: Array<[string, string]> = [
  ['ı', 'i'],
  ['dž', 'dzh'],
  ['dj', 'gj'],
  ['đ', 'gj'],
  ['ǵ', 'gj'],
  ['kj', 'kj'],
  ['ḱ', 'kj'],
  ['lj', 'lj'],
  ['nj', 'nj'],
  ['zh', 'zh'],
  ['ž', 'zh'],
  ['ch', 'ch'],
  ['č', 'ch'],
  ['sh', 'sh'],
  ['š', 'sh'],
  ['dz', 'dz'],
  ['c', 'c'],
];

export const transliterateToLatin = (value: string): string =>
  value.replaceAll(/\p{Letter}+/gu, (word) => {
    const allUppercase = word === word.toUpperCase();
    return Array.from(word, (character) => {
      const lower = character.toLowerCase();
      const latin = CYRILLIC_TO_LATIN[lower];
      if (!latin) return character;
      if (character === lower) return latin;
      return allUppercase
        ? latin.toUpperCase()
        : latin.charAt(0).toUpperCase() + latin.slice(1);
    }).join('');
  });

export const displayName = (value: string, language: Language): string =>
  language === 'mk' ? value : transliterateToLatin(value);

const normalizeLatinVariants = (value: string) => {
  let normalized = value;

  for (const [from, to] of LATIN_EQUIVALENTS) {
    normalized = normalized.replaceAll(from, () => to);
  }

  return normalized;
};

// Already lower-cased text needs none of transliterateToLatin's case handling,
// which is too slow for whole abstracts.
const transliterateLowerCase = (value: string) =>
  value.replaceAll(
    /\p{Script=Cyrillic}/gu,
    (character) => CYRILLIC_TO_LATIN[character] ?? character,
  );

export const normalizeSearchText = (value: string) =>
  normalizeLatinVariants(transliterateLowerCase(value.toLowerCase()))
    .normalize('NFKD')
    .replaceAll(/\p{Mark}+/gu, '')
    .replaceAll(/[^\p{Letter}\p{Number}]+/gu, ' ')
    .trim()
    .replaceAll(/\s+/gu, ' ');

// Catalog text repeats on every keystroke; the limit only guards memory.
const NORMALIZED_CACHE_LIMIT = 50_000;
const normalizedCache = new Map<string, string>();

const normalizeCatalogText = (value: string) => {
  const cached = normalizedCache.get(value);
  if (cached !== undefined) return cached;

  if (normalizedCache.size >= NORMALIZED_CACHE_LIMIT) normalizedCache.clear();
  const normalized = normalizeSearchText(value);
  normalizedCache.set(value, normalized);
  return normalized;
};

const WARM_BATCH = 50;

// Normalizing every abstract at once would freeze a phone for seconds, so do it
// ahead of time in short batches. Returns a function that stops it.
export const warmSearchCache = (
  values: readonly string[],
  onDone: () => void,
) => {
  let index = 0;
  let timer: ReturnType<typeof setTimeout>;
  const runBatch = () => {
    const batch = values.slice(index, index + WARM_BATCH);
    for (const value of batch) {
      normalizeCatalogText(value);
    }

    index += WARM_BATCH;
    if (index < values.length) timer = setTimeout(runBatch, 0);
    else onDone();
  };

  timer = setTimeout(runBatch, 0);
  return () => {
    clearTimeout(timer);
  };
};

export const matchesNormalizedSearch = (
  value: string,
  normalizedSearch: string,
) =>
  !normalizedSearch || normalizeCatalogText(value).includes(normalizedSearch);
