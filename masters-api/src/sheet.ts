import type { MasterThesis } from '@/utils.js';

// FINKI's own record of every defended master's thesis since 2011, embedded
// on the old faculty site ("Одбрани на магистерски тези"). The thesis system
// only holds the theses since it was introduced, so this fills in the rest.
export const SHEET_CSV_URL =
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vSRMnwMU0TJLVOe-9aTrvgHzasGqMspRpMMxIfTisq99qv49LUbagT0SdMnZoujEkdynmSFIrZTuVWD/pub?gid=0&single=true&output=csv';

// The thesis system's status for a finished thesis, so these filter and
// translate like the others.
export const DEFENDED_STATUS = '24. Магистерската е завршена.';

const COLUMNS = {
  date: 'Датум на одбрана',
  mentor: 'Ментор',
  student: 'Име и презиме',
  title: 'Тема',
} as const;

// Hand-typed titles in every spelling: "Вон.проф.д-р", "проф. Д-р",
// "академик", a cut-off "оф.", or "ментор" in front.
const MENTOR_TITLES = new Set([
  'акад',
  'академик',
  'асист',
  'асистент',
  'вон',
  'вонр',
  'вонреден',
  'д-',
  'д-р',
  'доц',
  'доцент',
  'др',
  'м-р',
  'ментор',
  'оф',
  'проф',
  'професор',
  'ред',
  'редовен',
]);
const LEADING_WORD = /^(?<word>[^\s.]+)[\s.]+/u;
const SPACED_DOCTOR = /д-\s+р/giu;
const CO_MENTOR = /[/,]/u;
const WHITESPACE = /\s+/gu;
const LATIN_LOOKALIKES: Record<string, string> = {
  A: 'А',
  a: 'а',
  B: 'В',
  C: 'С',
  c: 'с',
  E: 'Е',
  e: 'е',
  H: 'Н',
  K: 'К',
  M: 'М',
  O: 'О',
  o: 'о',
  P: 'Р',
  p: 'р',
  T: 'Т',
  X: 'Х',
  x: 'х',
  y: 'у',
};
const LATIN_LOOKALIKE = /[ABCEHKMOPTXacepoxy]/gu;
const CYRILLIC = /\p{Script=Cyrillic}/u;
// Misspelled mentors, by the name they go by everywhere else.
const MENTOR_SPELLINGS: Record<string, string> = {
  'Данило Глигоровски': 'Данило Глигороски',
  'Димитср Трајанов': 'Димитар Трајанов',
  'Жанета Попоска': 'Жанета Попеска',
  'Коста Митревски': 'Коста Митрески',
  'Маргита Кон Поповска': 'Маргита Кон-Поповска',
  'Соња Филиповска': 'Соња Филипоска',
  'Христина Михајлоска': 'Христина Михајлоска Трпческа',
};

// One mentor's bare name: the first of co-mentors ("Соња Гиевска/ Андреа
// Кулаков"), without academic titles, a trailing rank (", вонреден
// професор") or full stop.
const withoutTitles = (value: string): string => {
  let rest = value.replaceAll(SPACED_DOCTOR, 'д-р');

  for (;;) {
    const word = LEADING_WORD.exec(rest);
    const title = word?.groups?.word?.toLocaleLowerCase('mk') ?? '';
    if (word === null || !MENTOR_TITLES.has(title)) return rest;
    rest = rest.slice(word[0].length);
  }
};

const withoutFullStops = (value: string): string => {
  let end = value.length;
  while (end > 0 && value.charAt(end - 1) === '.') end -= 1;
  return value.slice(0, end);
};

export const cleanMentor = (value: string): string => {
  const first = (value.split(CO_MENTOR, 1)[0] ?? '').trim();
  const name = withoutFullStops(withoutTitles(first))
    .replaceAll(WHITESPACE, ' ')
    .trim();
  const cyrillic = CYRILLIC.test(name)
    ? name.replaceAll(
        LATIN_LOOKALIKE,
        (letter) => LATIN_LOOKALIKES[letter] ?? letter,
      )
    : name;

  return MENTOR_SPELLINGS[cyrillic] ?? cyrillic;
};

type Field = {
  readonly end: string;
  readonly next: number;
  readonly value: string;
};

const readQuoted = (text: string, start: number): Field => {
  let value = '';
  let index = start + 1;

  while (index < text.length) {
    const char = text.charAt(index);
    if (char !== '"') {
      value += char;
      index += 1;
    } else if (text.charAt(index + 1) === '"') {
      value += '"';
      index += 2;
    } else {
      index += 1;
      break;
    }
  }

  return { end: text.charAt(index), next: index + 1, value };
};

const readPlain = (text: string, start: number): Field => {
  let index = start;
  while (index < text.length && !',\n\r'.includes(text.charAt(index))) {
    index += 1;
  }
  return {
    end: text.charAt(index),
    next: index + 1,
    value: text.slice(start, index),
  };
};

// RFC 4180 rows: quoted fields may hold commas, line breaks and "" quotes.
export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let index = 0;

  while (index < text.length) {
    const field =
      text.charAt(index) === '"'
        ? readQuoted(text, index)
        : readPlain(text, index);
    row.push(field.value);
    index = field.next;

    if (field.end === ',') {
      continue;
    }

    rows.push(row);
    row = [];
    if (field.end === '\r' && text.charAt(index) === '\n') index += 1;
  }

  return rows;
};

const tidy = (value = ''): string => value.replaceAll(/\s+/gu, ' ').trim();

export const parseSheetTheses = (csv: string): MasterThesis[] => {
  const [header, ...rows] = parseCsv(
    csv.startsWith('\u{FEFF}') ? csv.slice(1) : csv,
  );
  if (header === undefined) return [];

  const column = (name: string) =>
    header.findIndex((cell) => tidy(cell) === name);
  const at = {
    date: column(COLUMNS.date),
    mentor: column(COLUMNS.mentor),
    student: column(COLUMNS.student),
    title: column(COLUMNS.title),
  };
  if (Object.values(at).includes(-1)) {
    throw new Error('The master theses sheet changed its columns');
  }

  return (
    rows
      .map((row) => ({
        dateOfPresentation: tidy(row[at.date]),
        description: '',
        fileId: null,
        member: '',
        mentor: cleanMentor(tidy(row[at.mentor])),
        president: '',
        status: DEFENDED_STATUS,
        student: tidy(row[at.student]),
        title: tidy(row[at.title]),
      }))
      // A spreadsheet error ("#NAME?") in place of a mentor is no mentor.
      .filter(
        (thesis) =>
          thesis.student !== '' &&
          thesis.title !== '' &&
          thesis.mentor !== '' &&
          !thesis.mentor.startsWith('#'),
      )
  );
};

const STUDENT_INDEX = /^\d+\s*-\s*/u;
const WORD = /[\p{Letter}\p{Number}]+/gu;

// A student's name as a set of words, so "Петров Марко" (the thesis system,
// after the index) and "Марко Петров" (the sheet) are one person.
export const nameKey = (student: string): string =>
  (student.replace(STUDENT_INDEX, '').toLocaleLowerCase('mk').match(WORD) ?? [])
    .toSorted()
    .join(' ');

export const titleKey = (title: string): string =>
  (title.toLocaleLowerCase('mk').match(WORD) ?? []).join(' ');

const duplicateKey = (thesis: MasterThesis): string =>
  `${nameKey(thesis.student)}\n${thesis.mentor}`;

// The thesis system's records, then the sheet's theses it does not hold: the
// system's record is the richer one (committee, abstract, document). A sheet
// row is the same thesis when its title matches, or when the same student
// had the same mentor (titles get reworded or translated before the defense).
export const mergeTheses = (
  system: readonly MasterThesis[],
  sheet: readonly MasterThesis[],
): MasterThesis[] => {
  const titles = new Set(system.map((thesis) => titleKey(thesis.title)));
  const students = new Set(system.map((thesis) => duplicateKey(thesis)));

  return [
    ...system,
    ...sheet.filter(
      (thesis) =>
        !titles.has(titleKey(thesis.title)) &&
        !students.has(duplicateKey(thesis)),
    ),
  ];
};

export const fetchSheetTheses = async (
  signal: AbortSignal,
): Promise<MasterThesis[]> => {
  const response = await fetch(SHEET_CSV_URL, { signal });
  if (!response.ok) {
    throw new Error(`Master theses sheet returned ${String(response.status)}`);
  }

  return parseSheetTheses(await response.text());
};
