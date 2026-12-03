import { afterEach, expect, it, vi } from 'vitest';

const posthog = vi.hoisted(() => ({
  capture:
    vi.fn<
      (
        event: string,
        properties?: object,
        options?: { timestamp?: Date },
      ) => void
    >(),
  init: vi.fn(),
}));

vi.mock('posthog-js', () => ({ posthog }));

// 2026-01-01T00:00:00.000Z
const VISIT_START = 1_767_225_600_000;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.resetModules();
  posthog.capture.mockReset();
  posthog.init.mockReset();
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
