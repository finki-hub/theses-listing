export type Diploma = {
  dateOfSubmission: string;
  description: string;
  fileId: null | string;
  member1: string;
  member2: string;
  mentor: string;
  status: string;
  student: string;
  title: string;
};

type TableRow = {
  label: string;
  valueCell: string;
};

const ROW_REGEX = /<tr[^>]*>(?<content>[\s\S]*?)<\/tr>/giu;
const CELL_REGEX = /<td[^>]*>(?<cell>[\s\S]*?)<\/td>/giu;
const STRONG_REGEX = /<strong>(?<text>[\s\S]*?)<\/strong>/iu;
const HREF_REGEX = /<a[^>]*href="(?<url>[^"]*)"[^>]*>/iu;
const HEADING_REGEX =
  /class="[^"]*panel-heading[^"]*"[^>]*>(?<heading>[\s\S]*?)<\/div>/iu;
const JAVASCRIPT_VOID_URL = ['javascript', 'void(0)'].join(':');
const TAG_REGEX = /<[^<>]*>/gu;

const ENTITY_REGEX =
  /&(?:#(?<decimal>\d+)|#x(?<hex>[\da-f]+)|(?<named>[a-z]+));/giu;
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  apos: "'",
  nbsp: ' ',
  quot: '"',
};

const decodeEntity = (
  entity: string,
  groups: Partial<Record<'decimal' | 'hex' | 'named', string>>,
): string => {
  if (groups.named !== undefined) {
    return NAMED_ENTITIES[groups.named.toLowerCase()] ?? entity;
  }
  const code =
    groups.hex === undefined
      ? Number.parseInt(groups.decimal ?? '', 10)
      : Number.parseInt(groups.hex, 16);
  if (code === 0xa0) return ' ';
  // Angle brackets stay escaped: decoding them after the tags are stripped
  // would let a page's text turn into markup.
  const kept =
    code === 0x3c || code === 0x3e || (code >= 0xd8_00 && code <= 0xdf_ff);
  return !kept && code > 0 && code <= 0x10_ff_ff
    ? String.fromCodePoint(code)
    : entity;
};

// The pages escape quotes, ampersands and non-breaking spaces in the text;
// a non-breaking space is read as a plain space.
// Most text has none, and the worker's CPU time is tight, so skip it.
const decodeEntities = (text: string): string =>
  text.includes('&')
    ? text.replaceAll(ENTITY_REGEX, (entity: string, ...rest: unknown[]) =>
        decodeEntity(entity, rest.at(-1) as Record<string, string | undefined>),
      )
    : text;

const stripTags = (html: string): string =>
  html.replaceAll(TAG_REGEX, '').trim();

const textOf = (html: string): string => decodeEntities(stripTags(html)).trim();

const parseTableRows = (panel: string): TableRow[] => {
  const rows: TableRow[] = [];

  for (const rowMatch of panel.matchAll(ROW_REGEX)) {
    const row = rowMatch.groups?.content ?? '';
    // eslint-disable-next-line unicorn/prefer-iterator-to-array -- Iterator#toArray() defeats eslint-plugin-regexp's named-group tracing, triggering a false `no-unused-capturing-group` for `cell`.
    const cells = [...row.matchAll(CELL_REGEX)];

    if (cells.length >= 2) {
      rows.push({
        label: textOf(cells[0]?.groups?.cell ?? ''),
        valueCell: cells[1]?.groups?.cell ?? '',
      });
    }
  }

  return rows;
};

const findRowByLabel = (
  rows: TableRow[],
  label: string,
): TableRow | undefined => rows.find((row) => row.label.includes(label));

const getByLabel = (rows: TableRow[], label: string): string => {
  const row = findRowByLabel(rows, label);
  if (!row) return '';

  const strongMatch = STRONG_REGEX.exec(row.valueCell);

  return strongMatch?.groups?.text ? textOf(strongMatch.groups.text) : '';
};

const getFileId = (rows: TableRow[]): null | string => {
  const row = findRowByLabel(rows, 'Датотека');
  if (!row) return null;

  const hrefMatch = HREF_REGEX.exec(row.valueCell);

  return hrefMatch?.groups?.url && hrefMatch.groups.url !== JAVASCRIPT_VOID_URL
    ? (hrefMatch.groups.url.split('/').pop() ?? null)
    : null;
};

const PANEL_MARKER = 'class="panel ';

const findPanelStartIndices = (html: string): number[] => {
  const indices: number[] = [];
  let searchFrom = 0;

  for (;;) {
    const idx = html.indexOf(PANEL_MARKER, searchFrom);
    if (idx === -1) break;

    const divStart = html.lastIndexOf('<div', idx);
    if (divStart !== -1) {
      indices.push(divStart);
    }

    searchFrom = idx + PANEL_MARKER.length;
  }

  return indices;
};

export const parseDiplomas = (html: string): Diploma[] => {
  const panelStarts = findPanelStartIndices(html);

  return panelStarts.map((start, i) => {
    const end = panelStarts[i + 1] ?? html.length;
    const panel = html.slice(start, end);
    const rows = parseTableRows(panel);

    const headingMatch = HEADING_REGEX.exec(panel);
    const title = headingMatch?.groups?.heading
      ? textOf(headingMatch.groups.heading)
      : '';

    return {
      dateOfSubmission: getByLabel(rows, 'Датум на пријавување'),
      description: getByLabel(rows, 'Краток опис'),
      fileId: getFileId(rows),
      member1: getByLabel(rows, 'Член 1'),
      member2: getByLabel(rows, 'Член 2'),
      mentor: getByLabel(rows, 'Ментор'),
      status: getByLabel(rows, 'Статус'),
      student: getByLabel(rows, 'Студент'),
      title,
    };
  });
};
