import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { warmSearchCache } from './utils';

describe('warmSearchCache', () => {
  const values = Array.from({ length: 120 }, (_, index) => `Апстракт ${index}`);

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('works in batches and reports when it is done', () => {
    const onDone = vi.fn();
    warmSearchCache(values, onDone);

    vi.advanceTimersToNextTimer();
    vi.advanceTimersToNextTimer();
    expect(onDone).not.toHaveBeenCalled();

    vi.advanceTimersToNextTimer();
    expect(onDone).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops when cancelled', () => {
    const onDone = vi.fn();
    const stop = warmSearchCache(values, onDone);
    vi.advanceTimersToNextTimer();
    stop();
    vi.runAllTimers();

    expect(onDone).not.toHaveBeenCalled();
  });

  it('is done at once with nothing to prepare', () => {
    const onDone = vi.fn();
    warmSearchCache([], onDone);
    vi.runAllTimers();

    expect(onDone).toHaveBeenCalledOnce();
  });
});
