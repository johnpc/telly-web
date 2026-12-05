import { beforeEach, describe, expect, it } from 'vitest';
import type { EngineStateKind } from './engineState';
import { BUFFERING_TICKS, FROZEN_TICKS, StallDetector, type StallSample } from './stallDetector';

function sample(
  state: EngineStateKind,
  positionMs: number,
  extra: Partial<Pick<StallSample, 'playWhenReady' | 'bufferedMs' | 'receiving'>> = {},
): StallSample {
  return { state, positionMs, playWhenReady: true, bufferedMs: 0, receiving: false, ...extra };
}

describe('StallDetector', () => {
  let detector: StallDetector;

  beforeEach(() => {
    detector = new StallDetector(3, 4);
  });

  it('has the contract thresholds by default: a reconnect starts within 10 s of a stall (2 s ticks)', () => {
    expect(FROZEN_TICKS).toBe(4);
    expect(BUFFERING_TICKS).toBe(4);
  });

  it('a frozen position while playing fires after the frozen threshold', () => {
    expect(detector.onSample(sample('Playing', 42))).toBe(false);
    expect(detector.onSample(sample('Playing', 42))).toBe(false);
    expect(detector.mode).toEqual({ kind: 'FrozenRun', run: 1 });
    expect(detector.onSample(sample('Playing', 42))).toBe(false);
    expect(detector.onSample(sample('Playing', 42))).toBe(true);
  });

  it('an advancing position never fires', () => {
    let position = 0;
    for (let i = 0; i < 20; i += 1) {
      position += 2_000;
      expect(detector.onSample(sample('Playing', position))).toBe(false);
    }
    expect(detector.mode).toEqual({ kind: 'Healthy' });
  });

  it('a user pause is never a stall (the gate holding the element paused is not a user pause)', () => {
    for (let i = 0; i < 20; i += 1) {
      expect(detector.onSample(sample('Playing', 42, { playWhenReady: false }))).toBe(false);
      expect(detector.onSample(sample('Buffering', 42, { playWhenReady: false }))).toBe(false);
    }
  });

  it('movement resets the frozen count', () => {
    for (let i = 0; i < 3; i += 1) detector.onSample(sample('Playing', 42));
    expect(detector.onSample(sample('Playing', 43))).toBe(false);
    for (let i = 0; i < 2; i += 1) expect(detector.onSample(sample('Playing', 43))).toBe(false);
    expect(detector.onSample(sample('Playing', 43))).toBe(true);
  });

  it('buffering with nothing arriving — no bytes, no buffered growth — fires after its threshold', () => {
    // An empty element reads 0 buffered, so a dead connection's very first sample already counts.
    for (let i = 0; i < 3; i += 1) expect(detector.onSample(sample('Buffering', 0))).toBe(false);
    expect(detector.mode).toEqual({ kind: 'BufferingRun', run: 3 });
    expect(detector.onSample(sample('Buffering', 0))).toBe(true);
  });

  it('buffering while the buffer grows is the gate building its runway, never a stall', () => {
    for (let i = 1; i <= 20; i += 1) {
      expect(detector.onSample(sample('Buffering', 0, { bufferedMs: i * 500 }))).toBe(false);
    }
    expect(detector.mode).toEqual({ kind: 'Healthy' });
  });

  it('buffering while the transport still receives bytes (slow TTFB, a demuxer stash) is healthy', () => {
    for (let i = 0; i < 20; i += 1) {
      expect(detector.onSample(sample('Buffering', 0, { receiving: true }))).toBe(false);
    }
    expect(detector.mode).toEqual({ kind: 'Healthy' });
  });

  it('a slow source (starve) rebuffers but never fires: every wait sees the buffer grow', () => {
    let buffered = 0;
    for (let cycle = 0; cycle < 5; cycle += 1) {
      for (let i = 0; i < 6; i += 1) {
        buffered += 300;
        expect(detector.onSample(sample('Buffering', 1_000, { bufferedMs: buffered }))).toBe(false);
      }
      expect(detector.onSample(sample('Playing', 2_000, { bufferedMs: buffered }))).toBe(false);
    }
  });

  it('buffering that resolves to playing resets', () => {
    for (let i = 0; i < 3; i += 1) detector.onSample(sample('Buffering', 0));
    expect(detector.onSample(sample('Playing', 1_000))).toBe(false);
    for (let i = 0; i < 3; i += 1) expect(detector.onSample(sample('Buffering', 1_000))).toBe(false);
    expect(detector.onSample(sample('Buffering', 1_000))).toBe(true);
  });

  it('idle, ended, error and reconnecting (backoff) states never fire', () => {
    for (let i = 0; i < 20; i += 1) {
      expect(detector.onSample(sample('Idle', 0))).toBe(false);
      expect(detector.onSample(sample('Ended', 0))).toBe(false);
      expect(detector.onSample(sample('Error', 0))).toBe(false);
      expect(detector.onSample(sample('Reconnecting', 0))).toBe(false);
    }
  });

  it('after firing the count restarts instead of firing every tick', () => {
    for (let i = 0; i < 3; i += 1) detector.onSample(sample('Playing', 42));
    expect(detector.onSample(sample('Playing', 42))).toBe(true);
    for (let i = 0; i < 2; i += 1) expect(detector.onSample(sample('Playing', 42))).toBe(false);
    expect(detector.onSample(sample('Playing', 42))).toBe(true);
  });
});
