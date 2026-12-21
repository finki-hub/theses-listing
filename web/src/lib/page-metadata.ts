import type { SectionId } from '@/features/mentors/section';

import { type Language, translations } from './i18n.ts';

const SITE_URL = 'https://theses.finki-hub.com';

const sectionPaths: Record<SectionId, string> = {
  diplomas: '/',
  doctoral: '/doctoral',
  masters: '/masters',
};

// The HTML file the build writes for each section, so crawlers and link
// previews see that section's metadata before JavaScript runs.
export const sectionPages: Readonly<Record<SectionId, string>> = {
  diplomas: 'index.html',
  doctoral: 'doctoral.html',
  masters: 'masters.html',
};

const openGraphLocales: Record<Language, string> = {
  en: 'en_GB',
  mk: 'mk_MK',
  sq: 'sq_AL',
  tr: 'tr_TR',
};

const getPageMetadata = (
  language: Language,
  section: SectionId = 'diplomas',
) => {
  const t = translations[language];
  const strings = t.sections[section];
  return {
    author: t.brand,
    description: strings.metadataDescription,
    image: `${SITE_URL}/og-image.png`,
    language,
    locale: openGraphLocales[language],
    title: `${strings.cardTitle} · ${t.appTitle}`,
    url: `${SITE_URL}${sectionPaths[section]}`,
  };
};

const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

export const localizeHtml = (
  html: string,
  language: Language = 'mk',
  section: SectionId = 'diplomas',
): string => {
  let localized = html;
  const entries = Object.entries(getPageMetadata(language, section));
  for (const [key, value] of entries) {
    localized = localized.replaceAll(`__LOCALIZED_${key.toUpperCase()}__`, () =>
      escapeHtml(value),
    );
  }
  return localized;
};

export const updatePageMetadata = (
  language: Language,
  section: SectionId,
  page: Document,
): void => {
  const metadata = getPageMetadata(language, section);
  page.documentElement.lang = language;
  page.title = metadata.title;
  const tags = [
    ['meta[name="author"]', metadata.author],
    ['meta[name="description"]', metadata.description],
    ['meta[property="og:title"]', metadata.title],
    ['meta[property="og:description"]', metadata.description],
    ['meta[property="og:locale"]', metadata.locale],
    ['meta[property="og:url"]', metadata.url],
    ['meta[name="twitter:title"]', metadata.title],
    ['meta[name="twitter:description"]', metadata.description],
  ] as const;
  for (const [selector, content] of tags) {
    page.head.querySelector(selector)?.setAttribute('content', content);
  }
  page.head
    .querySelector('link[rel="canonical"]')
    ?.setAttribute('href', metadata.url);
};
