export type MasterThesis = {
  dateOfPresentation: string;
  description: string;
  fileId: null | string;
  // The student's index number, where FINKI gives none and FINKI Hub's data
  // found it by the name.
  matchedIndex?: string;
  member: string;
  mentor: string;
  president: string;
  status: string;
  student: string;
  title: string;
};

type Fact = {
  label: string;
  value: string;
};

// Each thesis is a card: a title, a list of facts (a <dt> label followed by
// its <dd> value), a description paragraph and a download button.
const CARD_MARKER = 'class="card thesis-card';
const CARD_END = '</article>';
const FACT_REGEX =
  /<dt[^>]*>(?<label>[\s\S]*?)<\/dt>\s*<dd[^>]*>(?<value>[\s\S]*?)<\/dd>/giu;
const SPAN_REGEX = /<span[^>]*>(?<span>[\s\S]*?)<\/span>/giu;
const TITLE_REGEX = /<h2[^>]*>(?<heading>[\s\S]*?)<\/h2>/iu;
const DESCRIPTION_REGEX = /<\/dl>\s*<p[^>]*>(?<description>[\s\S]*?)<\/p>/iu;
// Download buttons link to ".../master-thesis/download/{fileId}/text".
const DOWNLOAD_HREF_REGEX =
  /href="[^"]*\/master-thesis\/download\/(?<fileId>[^"/]+)\/text"/iu;
const ENTITY_REGEX =
  /&(?:#x(?<hex>[\da-f]+)|#(?<dec>\d+)|(?<named>[a-z]+));/giu;
const MAX_CODE_POINT = 0x10_ff_ff;
const HTML_DELIMITER_REGEX = /[<>]/gu;

// Names come prefixed with academic titles ("вонр. проф. д-р Име Презиме");
// the diplomas listing serves bare names, so strip them for parity.

const ACADEMIC_TITLE_REGEX =
  /^(?:(?:ред|вонр|проф|доц|ас{2}|асист|акад|д-р|м-р)\.?\s+)+/iu;

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  gt: '>',
  lt: '<',
  nbsp: ' ',
  quot: '"',
};

const decodeEntities = (value: string): string =>
  value.replaceAll(ENTITY_REGEX, (match, ...args) => {
    const groups = args.at(-1) as {
      dec?: string;
      hex?: string;
      named?: string;
    };

    if (groups.hex !== undefined || groups.dec !== undefined) {
      const codePoint =
        groups.hex === undefined
          ? Number(groups.dec)
          : Number.parseInt(groups.hex, 16);

      return codePoint > 0 && codePoint <= MAX_CODE_POINT
        ? String.fromCodePoint(codePoint)
        : match;
    }

    return NAMED_ENTITIES[groups.named?.toLowerCase() ?? ''] ?? match;
  });

const stripHtmlTags = (html: string): string => {
  let text = '';
  let insideTag = false;

  for (const char of html) {
    if (char === '<') {
      insideTag = true;
    } else if (char === '>') {
      insideTag = false;
    } else if (!insideTag) {
      text += char;
    }
  }

  return text;
};

const toText = (html: string): string =>
  decodeEntities(stripHtmlTags(html))
    .replaceAll(HTML_DELIMITER_REGEX, '')
    .replaceAll(/\s+/gu, ' ')
    .trim();

const stripAcademicTitles = (name: string): string =>
  name.replace(ACADEMIC_TITLE_REGEX, '').trim();

// Presentation dates come as "03.12.2026 13:00"; the diplomas listing serves
// bare dates, so drop the time for parity.
const stripTimeOfDay = (value: string): string => {
  const separatorIndex = value.indexOf(' ');

  return separatorIndex === -1 ? value : value.slice(0, separatorIndex);
};

const parseFacts = (block: string): Fact[] =>
  // eslint-disable-next-line unicorn/prefer-iterator-to-array -- Iterator#toArray() defeats eslint-plugin-regexp's named-group tracing.
  [...block.matchAll(FACT_REGEX)].map((match) => ({
    label: toText(match.groups?.label ?? ''),
    value: match.groups?.value ?? '',
  }));

const getByLabel = (facts: Fact[], label: string): string =>
  facts.find((fact) => fact.label === label)?.value ?? '';

// The texts of a value's spans: the student's index and name, or the
// presentation's date and time followed by its place.
const spanTexts = (html: string): string[] =>
  // eslint-disable-next-line unicorn/prefer-iterator-to-array -- Iterator#toArray() defeats eslint-plugin-regexp's named-group tracing.
  [...html.matchAll(SPAN_REGEX)].map((match) =>
    toText(match.groups?.span ?? ''),
  );

// The student comes as a name, or as "<span>index</span> · <span>name</span>",
// which the API serves as "index - name". The site stopped listing the index
// in December 2026; student-indexes.ts keeps the ones it had listed.
const toStudent = (html: string): string => {
  const [index, name] = spanTexts(html);

  return index === undefined || name === undefined
    ? toText(html)
    : `${index} - ${name}`;
};

const findCards = (html: string): string[] => {
  const cards: string[] = [];
  let searchFrom = 0;

  for (;;) {
    const markerIndex = html.indexOf(CARD_MARKER, searchFrom);
    if (markerIndex === -1) break;

    const start = html.lastIndexOf('<', markerIndex);
    const endIndex = html.indexOf(CARD_END, markerIndex);
    const end = endIndex === -1 ? html.length : endIndex + CARD_END.length;

    cards.push(html.slice(start, end));
    searchFrom = end;
  }

  return cards;
};

export const parseMasterTheses = (html: string): MasterThesis[] =>
  findCards(html).map((card) => {
    const facts = parseFacts(card);
    const text = (label: string) => toText(getByLabel(facts, label));
    const presentation = getByLabel(facts, 'Презентација');

    return {
      dateOfPresentation: stripTimeOfDay(
        spanTexts(presentation)[0] ?? toText(presentation),
      ),
      description: toText(
        DESCRIPTION_REGEX.exec(card)?.groups?.description ?? '',
      ),
      fileId: DOWNLOAD_HREF_REGEX.exec(card)?.groups?.fileId ?? null,
      member: stripAcademicTitles(text('Член')),
      mentor: stripAcademicTitles(text('Ментор')),
      president: stripAcademicTitles(text('Претседател')),
      status: text('Статус'),
      student: toStudent(getByLabel(facts, 'Студент')),
      title: toText(TITLE_REGEX.exec(card)?.groups?.heading ?? ''),
    };
  });
