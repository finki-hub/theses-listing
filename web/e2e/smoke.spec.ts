import { expect, type Page, test } from '@playwright/test';

import type { Diploma } from '../src/types';

import {
  createLongCatalog,
  DOCTORAL_DOCUMENT,
  DOCTORAL_REPOSITORY_PAGE,
  masters,
  mockCatalogs,
  useEnglish,
} from './fixtures';

const ANA = 'Ana Petrovska';
const MARKO = 'Marko Nikolov';
const ROBOTS = 'Path planning for warehouse robots';
const MASTERS_TAB = 'Master’s theses';
const DOCTORAL_TAB = 'Doctoral dissertations';

const EXPANDED_MENTOR_URL = /mentor=Ana\+Petrovska/u;
const IN_PROGRESS_CHIP = /^In progress ?\d/u;
const THREE_IN_PROGRESS = /In progress\s*3/u;
const ABSTRACT_SEARCH_URL = /q=study&abstracts=1/u;
const SEARCH_URL = /q=lossless/u;
const CANCELLED_CHIP = /Cancelled/u;
const COMPLETED_CHIP = /Completed/u;
const COMPLETED_URL = /status=tone%3Acomplete/u;
const MASTERS_PATH = /\/masters$/u;
const MASTERS_URL = /\/masters\?q=medical/u;
const MASTERS_YEAR_URL = /\/masters\?year=2025/u;
const DOCTORAL_URL = /\/doctoral\?q=traffic/u;
const YEAR_URL = /year=2019/u;
const IN_PROGRESS_URL = /sort=inProgress/u;
const RECENT_URL = /year=recent/u;
const MENTOR_NAME = /Ana Petrovska|Marko Nikolov/u;
const ROOT_PATH = /\/$/u;
const THESIS_URL = /[?&]thesis=[\da-z]+/u;
const POSITION = /^[12] of 2$/u;
const PERSON_SEARCH_URL = /q=Goran\+Iliev/u;
const THEME_DARK = /Theme: Dark/u;
const THEME_LIGHT = /Theme: Light/u;
const THEME_SYSTEM = /Theme: System/u;

// Names are matched as substrings, so rank prefixes and counts don't matter.
const mentorButton = (page: Page, name: string) =>
  page.getByRole('button', { name });

const expectNoHorizontalScroll = async (page: Page) => {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
};

test.beforeEach(async ({ page }) => {
  await useEnglish(page);
});

test('lists mentors and expands one into its theses', async ({ page }) => {
  await mockCatalogs(page);
  await page.goto('/');

  await expect(mentorButton(page, ANA)).toBeVisible();
  await expect(mentorButton(page, MARKO)).toBeVisible();
  await expectNoHorizontalScroll(page);

  await mentorButton(page, ANA).click();

  await expect(mentorButton(page, ANA)).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(page.getByText(ROBOTS)).toBeVisible();
  await expect(page).toHaveURL(EXPANDED_MENTOR_URL);
  await expectNoHorizontalScroll(page);
});

test('searches theses and clears the search', async ({ page }) => {
  await mockCatalogs(page);
  await page.goto('/');

  const search = page.getByRole('searchbox');
  await search.fill('lossless');

  await expect(page).toHaveURL(SEARCH_URL);
  await expect(mentorButton(page, ANA)).toHaveCount(0);
  // A narrow search opens the matching mentors on its own.
  await expect(
    page.getByText('Comparing lossless compression codecs'),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Clear search' }).click();

  await expect(search).toHaveValue('');
  await expect(mentorButton(page, ANA)).toBeVisible();
});

test('searches abstracts when asked to and links the choice', async ({
  page,
}) => {
  await mockCatalogs(page);
  await page.goto('/?q=study');
  await expect(page.getByText('No results')).toBeVisible();

  await page.getByRole('checkbox', { name: 'Search abstracts too' }).check();

  await expect(page.getByText('Abstract: A study of path')).toBeVisible();
  // Tab order follows the layout: the checkbox, then the state filter.
  await page.getByRole('checkbox', { name: 'Search abstracts too' }).focus();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('button', { name: IN_PROGRESS_CHIP }),
  ).toBeFocused();
  await expect(page).toHaveURL(ABSTRACT_SEARCH_URL);

  await page.reload();
  await expect(
    page.getByRole('checkbox', { name: 'Search abstracts too' }),
  ).toBeChecked();
  await expect(page.getByText('Abstract: A study of path')).toBeVisible();
});

test('loads abstracts only when needed, and again after a failure', async ({
  page,
}) => {
  const requested: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/diplomas') requested.push(url.search);
  });
  await mockCatalogs(page, { failAbstractsOnce: true });
  await page.goto('/?q=robots');
  await page.getByRole('button', { name: 'Details' }).first().click();

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Could not load the abstracts.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog.getByText('A study of path planning')).toBeVisible();
  expect(requested).toEqual([
    '?abstracts=none',
    '?abstracts=2025',
    '?abstracts=2025',
  ]);

  await page.keyboard.press('Escape');
  await page.getByRole('checkbox', { name: 'Search abstracts too' }).check();
  await expect.poll(() => requested.at(-1)).toBe('');
});

test('offers to load the abstracts again when a search of them fails', async ({
  page,
}) => {
  await mockCatalogs(page, { failAbstractsOnce: true });
  await page.goto('/?q=study&abstracts=1');

  await expect(page.getByText('Could not load the abstracts.')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Abstract: A study of path')).toBeVisible();
});

test('filters by state and clears the filters', async ({ page }) => {
  await mockCatalogs(page);
  await page.goto('/');

  await expect(page.getByRole('button', { name: CANCELLED_CHIP })).toHaveCount(
    0,
  );

  const completed = page.getByRole('button', { name: COMPLETED_CHIP });
  await completed.click();

  await expect(completed).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(COMPLETED_URL);
  await expect(mentorButton(page, ANA)).toBeVisible();
  await expect(mentorButton(page, MARKO)).toHaveCount(0);

  await page.getByRole('button', { name: 'Clear filters' }).first().click();

  await expect(completed).toHaveAttribute('aria-pressed', 'false');
  await expect(mentorButton(page, MARKO)).toBeVisible();
});

test('switches to master’s theses and keeps the search', async ({ page }) => {
  await mockCatalogs(page);
  await page.goto('/?q=medical');

  await page.getByRole('link', { name: MASTERS_TAB }).click();

  await expect(page).toHaveURL(MASTERS_URL);
  await expect(page.getByRole('link', { name: MASTERS_TAB })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(
    page.getByText('Language models for medical records'),
  ).toBeVisible();
  await expect(page.getByText('Step 13 of 24').first()).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('switches to doctoral dissertations and keeps the search', async ({
  page,
}) => {
  await mockCatalogs(page);
  await page.goto('/?q=traffic');

  await page.getByRole('link', { name: DOCTORAL_TAB }).click();

  await expect(page).toHaveURL(DOCTORAL_URL);
  await expect(page.getByRole('link', { name: DOCTORAL_TAB })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(
    page.getByText('Graph neural networks for traffic forecasting').first(),
  ).toBeVisible();
  // The document is in the UKIM repository, which refuses requests from
  // other sites: it opens there as a link.
  const document = page.getByRole('link', { name: 'Download' }).first();
  await expect(document).toHaveAttribute('href', DOCTORAL_DOCUMENT);
  await expect(document).toHaveAttribute('target', '_blank');
  // The details link the dissertation's page in the repository.
  await page
    .getByRole('button', {
      name: 'Graph neural networks for traffic forecasting',
    })
    .first()
    .click();
  const repositoryPage = page
    .getByRole('dialog')
    .getByRole('link', { name: 'repository.ukim.mk' });
  await expect(repositoryPage).toHaveAttribute(
    'href',
    DOCTORAL_REPOSITORY_PAGE,
  );
  await page.keyboard.press('Escape');
  // Dissertations come without workflow or refresh time, so the controls for
  // those don't show.
  await expect(page.getByRole('combobox', { name: 'Status' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'In progress' })).toHaveCount(
    0,
  );
  await expect(page.getByText('Last updated')).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('shows the per-year chart for master’s theses', async ({ page }) => {
  const thesis = masters[0];
  if (!thesis) throw new Error('Missing master’s fixture');
  await mockCatalogs(page, {
    masters: [
      { ...thesis, dateOfPresentation: '11.11.2026' },
      { ...thesis, dateOfPresentation: '20.06.2025', student: 'Earlier' },
      { ...thesis, dateOfPresentation: '', student: 'Undated' },
    ],
  });
  await page.goto('/masters');

  const chart = page.getByRole('button', {
    name: 'Theses by year of presentation',
  });
  await expect(chart).toBeVisible();
  if ((await chart.getAttribute('aria-expanded')) === 'false') {
    await chart.click();
  }

  await page.getByRole('button', { exact: true, name: '2025: 1' }).click();
  await expect(page).toHaveURL(MASTERS_YEAR_URL);
});

test('counts theses without a date in a mentor’s profile', async ({ page }) => {
  const [thesis] = masters;
  if (!thesis) throw new Error('The masters fixture is empty');
  const mentor = 'Mentor One';
  const undated = { ...thesis, dateOfPresentation: '' };
  await mockCatalogs(page, {
    masters: [
      { ...thesis, dateOfPresentation: '11.11.2026', mentor },
      { ...thesis, dateOfPresentation: '20.06.2025', mentor },
      { ...undated, mentor },
      { ...undated, mentor: 'Mentor Two' },
    ],
  });
  await page.goto('/masters');

  const bars = page.getByRole('img', {
    name: 'Theses by year of presentation',
  });
  const profile = page.getByText('All theses:').locator('..');

  await mentorButton(page, mentor).click();
  await expect(profile).toContainText('All theses: 3');
  await expect(profile).toContainText(THREE_IN_PROGRESS);
  await expect(profile).toContainText('Without a date: 1');
  await expect(bars).toBeVisible();
  await mentorButton(page, mentor).click();

  // Nothing to draw without a single date.
  await mentorButton(page, 'Mentor Two').click();
  await expect(profile).toContainText('Without a date: 1');
  await expect(bars).toHaveCount(0);
});

test('recovers from a failed load with Try again', async ({ page }) => {
  await mockCatalogs(page, { failDiplomasOnce: true });
  await page.goto('/');

  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Could not load the data');

  await alert.getByRole('button', { name: 'Try again' }).click();

  await expect(alert).toHaveCount(0);
  await expect(mentorButton(page, ANA)).toBeVisible();
});

test('keeps navigation in reach in a long list', async ({ isMobile, page }) => {
  await mockCatalogs(page, { diplomas: createLongCatalog(80) });
  await page.goto('/');
  await expect(mentorButton(page, 'Mentor 080')).toBeAttached();

  const backToTop = page.getByRole('button', { name: 'Back to top' });
  await expect(backToTop).toBeHidden();

  await page.evaluate(() => {
    scrollTo(0, document.documentElement.scrollHeight);
  });
  await expect(backToTop).toBeVisible();

  // The desktop table header sticks to the top of the viewport.
  if (!isMobile) {
    const header = await page.locator('thead').first().boundingBox();
    expect(header?.y).toBe(0);
  }

  await backToTop.click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await expect(backToTop).toBeHidden();
});

test('filters by a year from the chart and profiles a mentor', async ({
  page,
}) => {
  await mockCatalogs(page, { diplomas: createLongCatalog(50) });
  await page.goto('/');

  const chartToggle = page.getByRole('button', {
    name: 'Theses by year of submission',
  });
  // Phones start with the chart collapsed.
  if ((await chartToggle.getAttribute('aria-expanded')) === 'false')
    await chartToggle.click();

  await page.getByRole('button', { name: '2020: 10' }).hover();
  await expect(page.getByText('0% vs 2019')).toBeVisible();
  // The records start partway through the first year, so the next one is not
  // compared with it.
  const bar = page.getByRole('button', { name: '2019: 10' });
  await bar.hover();
  await expect(page.getByText('0% vs 2019')).toHaveCount(0);
  await expect(page.getByText('vs 2018')).toHaveCount(0);
  await bar.click();

  await expect(bar).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(YEAR_URL);
  await expect(mentorButton(page, 'Mentor 002')).toBeVisible();
  await expect(mentorButton(page, 'Mentor 001')).toHaveCount(0);

  await mentorButton(page, 'Mentor 002').click();
  await expect(page.getByText('All theses: 1')).toBeVisible();
  await expect(page.getByText('Busiest year: 2019 (1)')).toBeVisible();
});

test('sorts by current workload and shows committee work', async ({
  isMobile,
  page,
}) => {
  await mockCatalogs(page);
  // Reverse name order puts Marko first; Ana has the thesis in progress.
  await page.goto('/?sort=mentor&dir=desc');
  await expect(
    page.getByRole('button', { name: MENTOR_NAME }).first(),
  ).toContainText(MARKO);

  // Phones sort with chips; wider screens with the column header.
  await (
    isMobile
      ? page.getByRole('button', { exact: true, name: 'Active' })
      : page
          .getByRole('columnheader', { name: 'In progress' })
          .getByRole('button')
  ).click();

  await expect(page).toHaveURL(IN_PROGRESS_URL);
  const mentors = page.getByRole('button', { name: MENTOR_NAME });
  await expect(mentors.first()).toContainText(ANA);

  await mentorButton(page, ANA).click();
  await expect(page.getByText('On committees: 1')).toBeVisible();
});

test('shows only theses from the last 30 days', async ({ page }) => {
  // Only the trip planner (02.10.2026) is within 30 days of this date.
  await page.clock.setFixedTime('2026-10-20T12:00:00');
  await mockCatalogs(page);
  await page.goto('/');

  await page.getByRole('combobox', { name: 'Year' }).selectOption('recent');

  await expect(page).toHaveURL(RECENT_URL);
  await expect(mentorButton(page, MARKO)).toHaveCount(0);
  await mentorButton(page, ANA).click();
  await expect(page.getByText('Trip planner for mobile devices')).toBeVisible();
  await expect(page.getByText(ROBOTS)).toHaveCount(0);
});

test('changes the interface language from the Kobalte select', async ({
  page,
}) => {
  await mockCatalogs(page);
  await page.goto('/');

  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await page.getByLabel('Language').click();
  await page.getByRole('option', { name: 'Македонски' }).click();

  await expect(page.locator('html')).toHaveAttribute('lang', 'mk');
});

test('changes the interface language from the keyboard', async ({ page }) => {
  await mockCatalogs(page);
  await page.goto('/');

  await page.getByLabel('Language').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');

  await expect(page.locator('html')).toHaveAttribute('lang', 'mk');
});

test('serves each section its own metadata before JavaScript runs', async ({
  request,
}) => {
  const pages = [
    ['/', 'Ментори и дипломски трудови'],
    ['/masters', 'Ментори и магистерски трудови'],
    ['/doctoral', 'Ментори и докторски дисертации'],
  ] as const;
  for (const [path, title] of pages) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain(`<title>${title}`);
  }
});

test('hard-loads the /mentors route', async ({ page }) => {
  await mockCatalogs(page);
  await page.goto('/mentors');

  await expect(mentorButton(page, ANA)).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Bachelor’s theses' }),
  ).toHaveAttribute('aria-current', 'page');
});

test('reports a missing download file with a toast', async ({ page }) => {
  await mockCatalogs(page);
  await page.route('**/diplomas/download/**', (route) =>
    route.fulfill({ body: '', status: 404 }),
  );
  await page.goto('/');

  await mentorButton(page, ANA).click();
  await page.getByRole('button', { name: 'Download' }).first().click();

  await expect(page.getByText('The file does not exist.')).toBeVisible();
});

test('keeps router history state when the query string changes', async ({
  page,
}) => {
  await mockCatalogs(page);
  await page.goto('/');

  await page.getByRole('link', { name: MASTERS_TAB }).click();
  await expect(page).toHaveURL(MASTERS_PATH);

  const before = await page.evaluate(() => JSON.stringify(history.state));
  await page.getByRole('searchbox').fill('medical');
  const after = await page.evaluate(() => JSON.stringify(history.state));

  expect(after).toBe(before);
  await expect(page).toHaveURL(MASTERS_URL);

  await page.goBack();
  await expect(page).toHaveURL(ROOT_PATH);
  await page.goForward();
  await expect(page).toHaveURL(MASTERS_URL);
});

test('closes the language select on outside click', async ({ page }) => {
  await mockCatalogs(page);
  await page.goto('/');

  await page.getByLabel('Language').click();
  await expect(page.getByRole('listbox')).toBeVisible();

  await page.getByRole('heading', { level: 1 }).click();
  await expect(page.getByRole('listbox')).toBeHidden();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('cycles the theme and updates the document', async ({ page }) => {
  await mockCatalogs(page);
  await page.goto('/');

  await page.getByRole('button', { name: THEME_SYSTEM }).click();
  await expect(page.getByRole('button', { name: THEME_LIGHT })).toBeVisible();

  await page.getByRole('button', { name: THEME_LIGHT }).click();
  await expect(page.locator('html')).toHaveAttribute('data-kb-theme', 'dark');
  await expect(page.getByRole('button', { name: THEME_DARK })).toBeVisible();
});

test('keeps DOM attribute casing and enumerated values', async ({ page }) => {
  await mockCatalogs(page);
  await page.goto('/');

  const missingViewBox = await page.evaluate(
    () =>
      [...document.querySelectorAll('svg')].filter(
        (svg) => svg.getAttribute('viewBox') === null,
      ).length,
  );

  expect(missingViewBox).toBe(0);
  await expect(page.getByRole('searchbox')).toHaveAttribute(
    'spellcheck',
    'false',
  );
});

test('restores filter controls from a deep link', async ({ page }) => {
  await mockCatalogs(page, { diplomas: createLongCatalog(10) });
  await page.goto('/?status=tone%3Acomplete&year=2019');

  await expect(
    page.getByRole('button', { name: COMPLETED_CHIP }).first(),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('combobox', { name: 'Year' })).toHaveValue(
    '2019',
  );
});

const progressTheses = (mentor: string, count: number): Diploma[] =>
  Array.from({ length: count }, (_, index) => ({
    dateOfSubmission: '01.06.2026',
    description: `Progress thesis ${index}`,
    fileId: null,
    member1: 'Member one',
    member2: 'Member two',
    mentor,
    status: 'Пријава',
    student: `Student ${index}`,
    title: `Progress thesis ${index}`,
  }));

/* eslint-disable sonarjs/no-skipped-tests -- Desktop-only alignment assertion; the mobile card uses the labeled variant. */
test('keeps in-progress dots and values aligned', async ({
  isMobile,
  page,
}) => {
  test.skip(isMobile, 'desktop table only');

  await useEnglish(page);
  await mockCatalogs(page, {
    diplomas: [
      ...progressTheses('Mentor Six', 6),
      ...progressTheses('Mentor Fifteen', 15),
      ...progressTheses('Mentor Hundred', 100),
    ],
  });
  await page.goto('/');

  const positions = async (mentor: string) => {
    const row = page.getByRole('row').filter({ hasText: mentor });
    const dot = await row.getByTestId('in-progress-dot').boundingBox();
    const value = await row.getByTestId('in-progress-value').boundingBox();
    return { dotX: dot?.x ?? NaN, valueX: value?.x ?? NaN };
  };

  const [six, fifteen, hundred] = await Promise.all([
    positions('Mentor Six'),
    positions('Mentor Fifteen'),
    positions('Mentor Hundred'),
  ]);

  for (const position of [six, fifteen, hundred]) {
    expect(Number.isFinite(position.dotX)).toBe(true);
    expect(Number.isFinite(position.valueX)).toBe(true);
  }

  for (const other of [fifteen, hundred]) {
    expect(Math.abs(six.dotX - other.dotX)).toBeLessThan(1);
    expect(Math.abs(six.valueX - other.valueX)).toBeLessThan(1);
  }
});
/* eslint-enable sonarjs/no-skipped-tests -- Re-enable after the desktop-only test. */

test('opens the full details of a thesis', async ({ page }) => {
  await mockCatalogs(page);
  await page.goto('/');

  await mentorButton(page, ANA).click();
  const title = page.getByRole('button', {
    name: ROBOTS,
  });
  await title.click();

  const dialog = page.getByRole('dialog', {
    name: ROBOTS,
  });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Ivan Stojanov')).toBeVisible();
  await expect(dialog.getByText('Submission date')).toBeVisible();
  await expect(dialog.getByText('Abstract')).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(title).toBeFocused();
});

test('says when a linked thesis is not found', async ({ page }) => {
  await mockCatalogs(page, { failDiplomasOnce: true });
  await page.goto('/?thesis=missing');

  // A failed load says nothing about the thesis.
  const notice = page.getByText('This thesis was not found.');
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Could not load the data');
  await expect(notice).toHaveCount(0);

  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(notice).toBeVisible();
  await expect(notice).toHaveCount(1);
  await expect(mentorButton(page, ANA)).toBeVisible();
  await expect(page).toHaveURL(ROOT_PATH);
});

test('steps through theses and links to one', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mockCatalogs(page);
  await page.goto('/');

  await mentorButton(page, ANA).click();
  await page.getByRole('button', { name: ROBOTS }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(POSITION)).toBeVisible();
  await expect(page).toHaveURL(THESIS_URL);

  const first = await dialog.getByRole('heading', { level: 2 }).textContent();
  // Shift + arrow selects text rather than switching theses.
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(dialog.getByRole('heading', { level: 2 })).toHaveText(
    first ?? '',
  );
  const step = (await dialog
    .getByRole('button', { name: 'Next thesis' })
    .isEnabled())
    ? 'ArrowRight'
    : 'ArrowLeft';
  await page.keyboard.press(step);
  await expect(dialog.getByRole('heading', { level: 2 })).not.toHaveText(
    first ?? '',
  );

  await dialog.getByRole('button', { name: 'Copy link' }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(THESIS_URL);

  // A fresh visit to the link opens the same thesis.
  await page.goto(link);
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: 'Trip planner' }),
  ).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page).not.toHaveURL(THESIS_URL);
});

test('closes thesis details with the back button', async ({ page }) => {
  await mockCatalogs(page);
  await page.goto('/');

  await mentorButton(page, ANA).click();
  await page.getByRole('button', { name: ROBOTS }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(THESIS_URL);

  await page.goBack();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page).toHaveURL(EXPANDED_MENTOR_URL);
  await expect(page).not.toHaveURL(THESIS_URL);

  await page.goForward();
  await expect(page.getByRole('dialog')).toBeVisible();

  // Closing a dialog opened from the list goes back rather than piling up.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page).not.toHaveURL(THESIS_URL);
});

test('searches for a committee member from thesis details', async ({
  page,
}) => {
  await mockCatalogs(page);
  await page.goto('/');

  await mentorButton(page, ANA).click();
  await page.getByRole('button', { name: ROBOTS }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Search for “Goran Iliev”' })
    .click();

  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('searchbox')).toHaveValue('Goran Iliev');
  await expect(page).toHaveURL(PERSON_SEARCH_URL);
  await expect(page).not.toHaveURL(THESIS_URL);
});

test('fits the header on one row', async ({ page }) => {
  await mockCatalogs(page);
  await page.goto('/');

  const title = await page.getByRole('heading', { level: 1 }).boundingBox();
  const theme = await page
    .getByRole('button', { name: THEME_SYSTEM })
    .boundingBox();
  expect(theme && title && Math.abs(theme.y - title.y)).toBeLessThan(
    title?.height ?? 0,
  );
  await expectNoHorizontalScroll(page);
});
