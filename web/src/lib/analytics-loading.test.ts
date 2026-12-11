/* eslint-disable camelcase -- PostHog option names are snake_case. */
import { afterEach, expect, it, vi } from 'vitest';

const posthog = vi.hoisted(() => ({
  capture: vi.fn<
    (
      event: string,
      // eslint-disable-next-line unicorn/prefer-options-parameter -- Mirrors PostHog's capture signature.
      properties?: object,
      options?: { timestamp?: Date },
    ) => void
  >(),
  init: vi.fn(),
}));

const webVitals = vi.hoisted(() => ({ loaded: vi.fn() }));

vi.mock('posthog-js', () => ({ posthog }));

// 2026-01-01T00:00:00.000Z
const VISIT_START = 1_767_225_600_000;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.doUnmock('posthog-js/dist/web-vitals');
  posthog.capture.mockReset();
  posthog.init.mockReset();
  webVitals.loaded.mockReset();
});

it('queues events captured before the lazily loaded SDK is ready', async () => {
  vi.useFakeTimers({ now: VISIT_START });
  vi.stubEnv('VITE_POSTHOG_KEY', 'phc_fake_test_key');
  const { captureAnalytics, initAnalytics } = await import('./analytics');

  const loading = initAnalytics();
  vi.setSystemTime(VISIT_START + 1_000);
  captureAnalytics('result_clicked', { position: 1, section: 'diplomas' });
  expect(posthog.capture).not.toHaveBeenCalled();
  vi.setSystemTime(VISIT_START + 5_000);

  await loading;

  expect(posthog.init).toHaveBeenCalledTimes(1);
  expect(
    posthog.capture.mock.calls.map(([event, , options]) => [
      event,
      options?.timestamp?.toISOString(),
    ]),
  ).toEqual([
    ['service_visit', '2026-01-01T00:00:00.000Z'],
    ['result_clicked', '2026-01-01T00:00:01.000Z'],
  ]);

  captureAnalytics('result_clicked', { position: 2, section: 'diplomas' });
  expect(posthog.capture).toHaveBeenCalledTimes(3);
});

it('loads nothing and queues nothing without a key', async () => {
  vi.stubEnv('VITE_POSTHOG_KEY', '');
  const { captureAnalytics, initAnalytics } = await import('./analytics');

  captureAnalytics('result_clicked', { position: 1, section: 'diplomas' });
  await initAnalytics();

  expect(posthog.init).not.toHaveBeenCalled();
  expect(posthog.capture).not.toHaveBeenCalled();
});

it('bundles the web vitals extension and enables only core vitals', async () => {
  vi.stubEnv('VITE_POSTHOG_KEY', 'phc_fake_test_key');
  vi.doMock('posthog-js/dist/web-vitals', () => {
    webVitals.loaded();
    return {};
  });
  const { initAnalytics } = await import('./analytics');

  await initAnalytics();

  expect(webVitals.loaded).toHaveBeenCalledTimes(1);
  expect(posthog.init.mock.calls[0]?.[1]).toMatchObject({
    capture_performance: {
      network_timing: false,
      web_vitals: true,
      web_vitals_attribution: false,
    },
    disable_external_dependency_loading: true,
  });
});

it.each([
  ['', 'https://eu.i.posthog.com'],
  [' '.repeat(3), 'https://eu.i.posthog.com'],
  [' https://ph.example.test ', 'https://ph.example.test'],
])('resolves the host %j to %s', async (configured, expected) => {
  vi.stubEnv('VITE_POSTHOG_KEY', 'phc_fake_test_key');
  vi.stubEnv('VITE_POSTHOG_HOST', configured);
  const { initAnalytics } = await import('./analytics');

  await initAnalytics();

  expect(posthog.init.mock.calls[0]?.[1]).toMatchObject({ api_host: expected });
});

it('keeps the rest of the telemetry when the web vitals chunk fails', async () => {
  vi.stubEnv('VITE_POSTHOG_KEY', 'phc_fake_test_key');
  vi.doMock('posthog-js/dist/web-vitals', () => {
    throw new Error('chunk blocked');
  });
  const { initAnalytics } = await import('./analytics');

  await initAnalytics();

  expect(posthog.init).toHaveBeenCalledTimes(1);
  expect(posthog.capture).toHaveBeenCalledWith(
    'service_visit',
    {},
    expect.anything(),
  );
});
