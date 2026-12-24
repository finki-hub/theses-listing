/* eslint-disable camelcase -- PostHog wire contract. */
import type { CaptureResult } from 'posthog-js';

import { expect, it, vi } from 'vitest';

import { sanitizeAnalytics } from './analytics';

vi.mock('./build-revision.generated', () => ({
  BUILD_REVISION: 'a'.repeat(40),
}));

const UUID = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const SENTINEL = 'Private Student Thesis Advisor 123456';

const webVitals = (
  properties: Record<string, unknown>,
  name = '$web_vitals',
): CaptureResult => ({
  event: name,
  properties: {
    $current_url: `https://example.test/masters?q=${SENTINEL}#${SENTINEL}`,
    $host: 'example.test',
    $pathname: '/masters',
    $referrer: `https://example.test/${SENTINEL}`,
    $web_vitals_CLS_event: { target: SENTINEL, value: 0.1 },
    $web_vitals_CLS_value: 0.1,
    $web_vitals_FCP_value: 800,
    $web_vitals_INP_value: 120,
    $web_vitals_LCP_value: 1_500,
    $web_vitals_TTFB_value: 50,
    distinct_id: UUID,
    ...properties,
  },
  // eslint-disable-next-line unicorn/prefer-temporal -- PostHog requires a Date timestamp.
  timestamp: new Date('2026-12-01T10:00:00Z'),
  uuid: UUID,
});

it('keeps only vitals values and a reduced URL on $web_vitals', () => {
  const result = sanitizeAnalytics(webVitals({}));

  expect(result?.event).toBe('$web_vitals');
  expect(result?.properties).toMatchObject({
    $current_url: 'https://example.test/masters',
    $geoip_disable: true,
    $host: 'example.test',
    $pathname: '/masters',
    $process_person_profile: false,
    $web_vitals_CLS_value: 0.1,
    $web_vitals_FCP_value: 800,
    $web_vitals_INP_value: 120,
    $web_vitals_LCP_value: 1_500,
    distinct_id: UUID,
    service: 'theses-listing',
  });
  const keys = Object.keys(result?.properties ?? {});
  expect(keys).not.toContain('$web_vitals_CLS_event');
  expect(keys).not.toContain('$web_vitals_TTFB_value');
  expect(keys).not.toContain('$referrer');
  const serialized = JSON.stringify(result);
  expect(serialized).not.toContain('q=');
  expect(serialized).not.toContain('#');
});

it('masks an unknown path on $web_vitals', () => {
  const result = sanitizeAnalytics(
    webVitals({ $current_url: `https://example.test/${SENTINEL}` }),
  );
  expect(result?.properties).toMatchObject({
    $current_url: 'https://example.test/:other',
    $pathname: '/:other',
  });
  expect(JSON.stringify(result)).not.toContain(SENTINEL);
});

it('drops vitals without a valid metric value and bad URLs or hosts', () => {
  expect(
    sanitizeAnalytics(
      webVitals({
        $web_vitals_CLS_value: -1,
        $web_vitals_FCP_value: 'x',
        $web_vitals_INP_value: NaN,
        $web_vitals_LCP_value: undefined,
      }),
    ),
  ).toBeNull();

  const result = sanitizeAnalytics(
    webVitals({ $current_url: 'data:text/plain,x', $host: 'bad host/x' }),
  );
  expect(result?.properties).not.toHaveProperty('$current_url');
  expect(result?.properties).not.toHaveProperty('$pathname');
  expect(result?.properties).not.toHaveProperty('$host');
});

it('reduces a pageview to a known route and a referrer category', () => {
  const result = sanitizeAnalytics(
    webVitals(
      { $browser: 'Firefox', $device_type: 'Mobile', $os: 'x'.repeat(65) },
      '$pageview',
    ),
  );
  expect(result?.properties).toMatchObject({
    $browser: 'Firefox',
    $current_url: 'https://example.test/masters',
    $device_type: 'Mobile',
    $host: 'example.test',
    $pathname: '/masters',
    referrer_kind: 'direct',
  });
  expect(result?.properties).not.toHaveProperty('$os');
  expect(JSON.stringify(result)).not.toContain(SENTINEL);

  const other = sanitizeAnalytics(
    webVitals(
      {
        $current_url: `https://example.test/${SENTINEL}`,
        navigation_type: 'pushState',
      },
      '$pageview',
    ),
  );
  expect(other?.properties).toMatchObject({
    $pathname: '/:other',
    referrer_kind: 'internal',
  });
});

it('counts a trailing slash as the same route', () => {
  for (const [path, route] of [
    ['/', '/'],
    ['/mentors/', '/mentors'],
    ['/Masters', '/masters'],
    ['/mentors//', '/:other'],
  ] as const)
    expect(
      sanitizeAnalytics(
        webVitals({ $current_url: `https://example.test${path}` }, '$pageview'),
      )?.properties,
    ).toMatchObject({
      $current_url: `https://example.test${route}`,
      $pathname: route,
    });
});

it('does not let other SDK events through', () => {
  expect(sanitizeAnalytics(webVitals({}, '$pageleave'))).toBeNull();
  expect(sanitizeAnalytics(webVitals({}, '$web_vitals_other'))).toBeNull();
});
