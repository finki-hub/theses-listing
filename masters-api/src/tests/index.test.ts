import { AuthManager } from 'theses-listing-shared/src/auth.js';
import { assert, describe, expect, it } from 'vitest';

import { fetchMastersListPage, fetchMasterThesisFile } from '../fetch.js';
import { parseMasterTheses } from '../utils.js';

const ACADEMIC_TITLE_PREFIX_REGEX =
  /^(?:(?:ред|вонр|проф|доц|ас{2}|асист|акад)\.?|д-р|м-р)\s/iu;
const DATE_ONLY_REGEX = /^(?:\d{1,2}\.\d{1,2}\.\d{4})?$/u;
const STUDENT_FORMAT_REGEX = /^(?:\d+ - )?\p{Letter}/u;

const getCredentials = (): null | { password: string; username: string } => {
  const username = process.env.CAS_USERNAME;
  const password = process.env.CAS_PASSWORD;

  return username && password ? { password, username } : null;
};

describe('Masters E2E', () => {
  it('defines credential lookup for optional e2e tests', () => {
    expect(typeof getCredentials).toBe('function');
  });

  it('parses text without preserving encoded HTML delimiters', () => {
    const theses = parseMasterTheses(`
      <article class="card thesis-card">
        <div class="card-header">
          <h2 class="h5 mb-0">&lt;scrip&lt;script&gt;removed&lt;/script&gt;t&gt;Clean title&lt;/script&gt;</h2>
        </div>
        <div class="card-body">
          <dl class="row facts mb-3">
            <dt class="col-sm-3">Студент</dt>
            <dd class="col-sm-9"><span>123456</span> · <span>Test Student</span></dd>
            <dt class="col-sm-3">Ментор</dt>
            <dd class="col-sm-9">вонр. проф. д-р Test Mentor</dd>
            <dt class="col-sm-3">Претседател</dt>
            <dd class="col-sm-9">проф. Test President</dd>
            <dt class="col-sm-3">Член</dt>
            <dd class="col-sm-9">доц. Test Member</dd>
            <dt class="col-sm-3">Статус</dt>
            <dd class="col-sm-9">12. Архивирање</dd>
            <dt class="col-sm-3">Презентација</dt>
            <dd class="col-sm-9"><span>03.12.2026 13:00</span>
              <span>· Амфитеатар</span></dd>
          </dl>
          <p class="mb-3">&lt;script&gt;not markup&lt;/script&gt;</p>
          <a class="btn" href="/master-thesis/download/12345/text"><span>Преземи текст</span></a>
        </div>
      </article>
      <article class="card thesis-card">
        <div class="card-header"><h2 class="h5 mb-0">Second</h2></div>
        <div class="card-body">
          <dl class="row facts mb-3">
            <dt class="col-sm-3">Студент</dt>
            <dd class="col-sm-9"><span>Other Student</span></dd>
          </dl>
        </div>
      </article>
      <div class="paging-bar"><p>Page 1</p></div>
    `);

    expect(theses).toHaveLength(2);
    expect(theses[0]?.title).not.toContain('<');
    expect(theses[0]?.title).not.toContain('>');
    expect(theses[0]?.description).not.toContain('<script');
    expect(theses[0]?.description).not.toBe('');
    expect(theses[0]?.student).toBe('123456 - Test Student');
    expect(theses[0]?.mentor).toBe('Test Mentor');
    expect(theses[0]?.president).toBe('Test President');
    expect(theses[0]?.member).toBe('Test Member');
    expect(theses[0]?.status).toBe('12. Архивирање');
    expect(theses[0]?.dateOfPresentation).toBe('03.12.2026');
    expect(theses[0]?.fileId).toBe('12345');
    expect(theses[1]).toStrictEqual({
      dateOfPresentation: '',
      description: '',
      fileId: null,
      member: '',
      mentor: '',
      president: '',
      status: '',
      student: 'Other Student',
      title: 'Second',
    });
  });

  it.skipIf(!getCredentials())(
    'should fetch and parse real master thesis data with non-empty fields',
    { timeout: 30_000 },
    async () => {
      const credentials = getCredentials();
      if (!credentials) return;

      const { password, username } = credentials;

      const authManager = new AuthManager(username, password);
      const listResponse = await fetchMastersListPage(authManager, 1);

      expect(listResponse.ok).toBe(true);

      const listHtml = await listResponse.text();

      expect(listHtml.length).toBeGreaterThan(0);

      const theses = parseMasterTheses(listHtml);

      expect(theses.length).toBeGreaterThan(0);

      for (const thesis of theses) {
        expect(thesis.title, 'title should not be empty').not.toBe('');
        expect(thesis.student, 'student should not be empty').not.toBe('');
        expect(thesis.mentor, 'mentor should not be empty').not.toBe('');

        expect(
          thesis.student,
          'student should be a name, with or without an index',
        ).toMatch(STUDENT_FORMAT_REGEX);

        expect(
          thesis.mentor,
          'mentor should have no academic title prefix',
        ).not.toMatch(ACADEMIC_TITLE_PREFIX_REGEX);
        expect(
          thesis.president,
          'president should have no academic title prefix',
        ).not.toMatch(ACADEMIC_TITLE_PREFIX_REGEX);
        expect(
          thesis.member,
          'member should have no academic title prefix',
        ).not.toMatch(ACADEMIC_TITLE_PREFIX_REGEX);

        expect(
          thesis.dateOfPresentation,
          'dateOfPresentation should be a bare date without a time',
        ).toMatch(DATE_ONLY_REGEX);
        expect(typeof thesis.status).toBe('string');
        expect(typeof thesis.description).toBe('string');
        expect(
          thesis.fileId === null || typeof thesis.fileId === 'string',
          'fileId should be null or a string',
        ).toBe(true);
      }
    },
  );

  it.skipIf(!getCredentials())(
    'should successfully fetch a real master thesis file',
    { timeout: 30_000 },
    async () => {
      const credentials = getCredentials();
      if (!credentials) return;

      const authManager = new AuthManager(
        credentials.username,
        credentials.password,
      );

      const listResponse = await fetchMastersListPage(authManager, 1);

      expect(listResponse.ok).toBe(true);

      const theses = parseMasterTheses(await listResponse.text());
      const firstThesis = theses.find((thesis) => thesis.fileId !== null);
      assert(firstThesis?.fileId, 'No thesis with fileId found');

      const fileResponse = await fetchMasterThesisFile(
        authManager,
        firstThesis.fileId,
      );

      expect(fileResponse.ok).toBe(true);
      expect(fileResponse.status).toBe(200);
      // Without a session the site sends the CAS login page instead.
      expect(fileResponse.headers.get('Content-Type')).not.toContain(
        'text/html',
      );

      const contentLength = fileResponse.headers.get('Content-Length');

      expect(contentLength, 'Content-Length header should be present').not.toBe(
        null,
      );

      // A handful of listed theses have empty files upstream (Content-Length
      // 0); only assert on the body when this one is non-empty.
      if (contentLength === '0') return;

      const blob = await fileResponse.blob();
      expect(blob.size, 'file should not be empty').toBeGreaterThan(0);
    },
  );
});
