import { describe, expect, it, vi } from 'vitest';
import {
  BUFFERING,
  buffering,
  ENDED,
  EngineStateStore,
  errorState,
  IDLE,
  isStreaming,
  PLAYING,
  reconnecting,
  retryOf,
  sameState,
} from './engineState';

describe('EngineState', () => {
  it('streams while Buffering, Playing or Reconnecting and nowhere else', () => {
    expect(isStreaming(BUFFERING)).toBe(true);
    expect(isStreaming(PLAYING)).toBe(true);
    expect(isStreaming(reconnecting(1, 6, 0))).toBe(true);
    expect(isStreaming(IDLE)).toBe(false);
    expect(isStreaming(ENDED)).toBe(false);
    expect(isStreaming(errorState('boom'))).toBe(false);
  });

  it('compares structurally, including the payload of Error and Reconnecting', () => {
    expect(sameState(PLAYING, PLAYING)).toBe(true);
    expect(sameState(PLAYING, BUFFERING)).toBe(false);
    expect(sameState(errorState('a'), errorState('a'))).toBe(true);
    expect(sameState(errorState('a'), errorState('b'))).toBe(false);
    expect(sameState(reconnecting(1, 6, 2), reconnecting(1, 6, 2))).toBe(true);
    expect(sameState(reconnecting(1, 6, 2), reconnecting(2, 6, 2))).toBe(false);
    expect(sameState(reconnecting(1, 6, 2), reconnecting(1, 6, 3))).toBe(false);
    expect(sameState(buffering(0, 6), BUFFERING)).toBe(false);
    expect(sameState(buffering(2, 6), buffering(2, 6))).toBe(true);
    expect(sameState(buffering(1, 6), buffering(2, 6))).toBe(false);
  });

  it('names the retry a viewer waits on: armed (Reconnecting) or loading (Buffering past attempt 0)', () => {
    expect(retryOf(reconnecting(2, 6, 0))).toEqual({ attempt: 2, of: 6 });
    expect(retryOf(buffering(2, 6))).toEqual({ attempt: 2, of: 6 });
    expect(retryOf(buffering(0, 6))).toBeNull();
    expect(retryOf(BUFFERING)).toBeNull();
    expect(retryOf(PLAYING)).toBeNull();
    expect(retryOf(errorState('x'))).toBeNull();
  });
});

describe('EngineStateStore', () => {
  it('starts Idle, notifies on distinct writes only and keeps the snapshot stable', () => {
    const store = new EngineStateStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    expect(store.get()).toBe(IDLE);

    store.set(BUFFERING);
    const snapshot = store.get();
    store.set(BUFFERING);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.get()).toBe(snapshot);

    store.set(errorState('x'));
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    store.set(PLAYING);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
