import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EngineReconnector, STABLE_PLAYBACK_MS, STALLED, type ReconnectObserver } from './engineReconnector';
import { ReconnectPolicy } from './reconnectPolicy';

describe('EngineReconnector', () => {
  let scheduled: { delayMs: number; task: () => void }[];
  let observer: { onArmed: ReturnType<typeof vi.fn>; onSpent: ReturnType<typeof vi.fn> };
  let reconnector: EngineReconnector;

  /** Runs every posted retry (never the 30 s stable check) in order. */
  const fireRetries = (): void => {
    for (const s of scheduled.splice(0).filter((s) => s.delayMs !== STABLE_PLAYBACK_MS)) s.task();
  };
  const stableChecks = (): (() => void)[] =>
    scheduled.filter((s) => s.delayMs === STABLE_PLAYBACK_MS).map((s) => s.task);

  beforeEach(() => {
    scheduled = [];
    observer = { onArmed: vi.fn(), onSpent: vi.fn() };
    reconnector = new EngineReconnector(
      new ReconnectPolicy({ maxAttempts: 2 }),
      (delayMs, task) => scheduled.push({ delayMs, task }),
      observer as unknown as ReconnectObserver,
    );
  });

  it('arms a backoff retry, surfaces Reconnecting(attempt, of, epoch) and logs the attempt', () => {
    const retry = vi.fn();
    expect(reconnector.onError('MEDIA_ERR_NETWORK', retry)).toEqual({
      kind: 'Reconnecting',
      attempt: 1,
      of: 2,
      epoch: 0,
    });
    expect(scheduled.map((s) => s.delayMs)).toEqual([1_000]);
    expect(observer.onArmed).toHaveBeenCalledWith(1, 2, 1_000, 'MEDIA_ERR_NETWORK');
    expect(reconnector.loading).toBe(0);
    fireRetries();
    expect(retry).toHaveBeenCalledTimes(1);
    // While the retry's re-tune loads, Buffering carries its number (the pill stays up).
    expect(reconnector.loading).toBe(1);
  });

  it('a spent budget surfaces the hard error instead of another retry, and logs it', () => {
    reconnector.onError('a', vi.fn());
    reconnector.onError('b', vi.fn());
    expect(reconnector.onError('MEDIA_ERR_DECODE', vi.fn())).toEqual({
      kind: 'Error',
      message: 'MEDIA_ERR_DECODE',
    });
    expect(scheduled).toHaveLength(2);
    expect(observer.onSpent).toHaveBeenCalledWith('MEDIA_ERR_DECODE');
  });

  it('reset retires the armed retry: a zap during a reconnect never re-tunes the next channel', () => {
    const stale = vi.fn();
    reconnector.onError('drop', stale);
    reconnector.reset();
    fireRetries();
    expect(stale).not.toHaveBeenCalled();
    expect(reconnector.currentEpoch).toBe(1);
    expect(reconnector.loading).toBe(0);
  });

  it('reset also restores the budget, and new retries carry the new epoch', () => {
    reconnector.onError('a', vi.fn());
    reconnector.onError('b', vi.fn());
    reconnector.reset();
    expect(reconnector.onError('c', vi.fn())).toEqual({ kind: 'Reconnecting', attempt: 1, of: 2, epoch: 1 });
  });

  it('READY retires an armed retry (the stream recovered by itself) but keeps the budget spent', () => {
    const stale = vi.fn();
    reconnector.onError('a', stale);
    reconnector.onReady();
    fireRetries();
    expect(stale).not.toHaveBeenCalled();
    expect(reconnector.loading).toBe(0);
    // Dropping again two seconds later continues the same budget: attempt 2, not 1.
    expect(reconnector.onError('b', vi.fn())).toMatchObject({ kind: 'Reconnecting', attempt: 2 });
  });

  it('30 s of stable playback after READY earns a fresh budget (C13); a new failure before that cancels it', () => {
    reconnector.onError('a', vi.fn());
    fireRetries();
    reconnector.onReady();
    expect(stableChecks()).toHaveLength(1);
    stableChecks()[0]?.();
    expect(reconnector.onError('b', vi.fn())).toMatchObject({ kind: 'Reconnecting', attempt: 1 });

    fireRetries();
    reconnector.onReady();
    const check = stableChecks().at(-1);
    reconnector.onError('c', vi.fn());
    check?.();
    expect(reconnector.onError('d', vi.fn())).toEqual({ kind: 'Error', message: 'd' });
  });

  it('a stall recovers on the same budget and spends it to STREAM_STALLED', () => {
    const retry = vi.fn();
    expect(reconnector.onStall(retry)).toEqual({ kind: 'Reconnecting', attempt: 1, of: 2, epoch: 0 });
    fireRetries();
    expect(retry).toHaveBeenCalledTimes(1);

    reconnector.onStall(vi.fn());
    expect(reconnector.onStall(vi.fn())).toEqual({ kind: 'Error', message: STALLED });
  });
});
