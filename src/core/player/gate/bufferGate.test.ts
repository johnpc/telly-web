import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BufferGate, bufferedAhead, bufferedToEnd, gapTarget, thresholdsFor } from './bufferGate';
import { HOLD_POLL_MS, RUNWAY_EVENTS, attachBufferGate } from './gateWiring';
import { NO_RUNWAY, RunwayStore } from './runwayProgress';
import { defineReadOnly, fakeTimeRanges, fire, stubMediaPlayback } from '../testSupport';

function video(ahead: number, currentTime = 10): HTMLVideoElement {
  const v = document.createElement('video');
  defineReadOnly(v, 'buffered', fakeTimeRanges([[0, currentTime + ahead]]));
  v.currentTime = currentTime;
  return v;
}

describe('bufferGate', () => {
  beforeEach(() => stubMediaPlayback());

  it('maps Buffer size to Android thresholds (Small default)', () => {
    expect(thresholdsFor('Small')).toEqual({ runwaySec: 6 });
    expect(thresholdsFor('Medium')).toEqual({ runwaySec: 8 });
    expect(thresholdsFor('Large')).toEqual({ runwaySec: 12 });
    expect(thresholdsFor('Nonsense')).toEqual(thresholdsFor('Small'));
  });

  it('measures the runway from the range containing the playhead', () => {
    const v = document.createElement('video');
    defineReadOnly(
      v,
      'buffered',
      fakeTimeRanges([
        [0, 4],
        [9.9, 20],
      ]),
    );
    v.currentTime = 10;
    expect(bufferedAhead(v)).toBe(10);
    v.currentTime = 30;
    expect(bufferedAhead(v)).toBe(0);
  });

  it('holds the first play until the runway exists (a 2 s pre-roll burst is not enough), then plays once', () => {
    const v = video(0.5);
    const play = vi.spyOn(v, 'play');
    const pause = vi.spyOn(v, 'pause');
    defineReadOnly(v, 'paused', false);
    const gate = new BufferGate(v, thresholdsFor('Small'));
    gate.onPlay();
    expect(gate.current).toEqual({ kind: 'Starting' });
    expect(pause).toHaveBeenCalledTimes(1);
    expect(gate.holding).toBe(true);
    defineReadOnly(v, 'buffered', fakeTimeRanges([[0, 12.5]]));
    gate.onProgress();
    expect(gate.current).toEqual({ kind: 'Starting' });
    defineReadOnly(v, 'buffered', fakeTimeRanges([[0, 16]]));
    gate.onProgress();
    expect(gate.current).toEqual({ kind: 'Playing' });
    expect(play).toHaveBeenCalledTimes(1);
    expect(gate.holding).toBe(false);
  });

  it('a stall waits for the runway again; the gate-issued pause is not a user pause', () => {
    const v = video(6);
    defineReadOnly(v, 'paused', false);
    const gate = new BufferGate(v, thresholdsFor('Small'));
    gate.onPlay();
    expect(gate.current.kind).toBe('Playing');
    v.currentTime = 12;
    defineReadOnly(v, 'buffered', fakeTimeRanges([[0, 12.2]]));
    gate.onWaiting();
    expect(gate.current).toEqual({ kind: 'Holding' });
    gate.onPause(); // the pause event our own pause() raised
    expect(gate.current.kind).toBe('Holding');
    defineReadOnly(v, 'buffered', fakeTimeRanges([[0, 16]]));
    gate.onProgress();
    expect(gate.current.kind).toBe('Holding');
    defineReadOnly(v, 'buffered', fakeTimeRanges([[0, 18.5]]));
    gate.onProgress();
    expect(gate.current.kind).toBe('Playing');
  });

  it('a user pause is respected until the user plays again', () => {
    const v = video(6);
    defineReadOnly(v, 'paused', false);
    const gate = new BufferGate(v, thresholdsFor('Small'));
    gate.onPlay();
    gate.onPause();
    expect(gate.current).toEqual({ kind: 'UserPaused' });
    expect(gate.holding).toBe(false);
    gate.onProgress();
    expect(gate.current.kind).toBe('UserPaused');
    gate.onPlay();
    expect(gate.current.kind).toBe('Playing');
  });

  it('attachBufferGate wires the element events and detaches cleanly', () => {
    const v = video(0.2);
    const { gate, detach } = attachBufferGate(v, { live: true, buffer: thresholdsFor('Small') });
    fire(v, 'play');
    expect(gate.current.kind).toBe('Starting');
    defineReadOnly(v, 'buffered', fakeTimeRanges([[0, 20]]));
    fire(v, 'progress');
    expect(gate.current.kind).toBe('Playing');
    fire(v, 'waiting');
    expect(gate.current.kind).toBe('Holding');
    detach();
    fire(v, 'timeupdate');
    expect(gate.current.kind).toBe('Holding');
  });

  it('WebKit fires no `progress` during MSE appends: durationchange / canplay release the gate too', () => {
    for (const event of RUNWAY_EVENTS.filter((e) => e !== 'progress' && e !== 'timeupdate')) {
      const v = video(0.2);
      const { gate, detach } = attachBufferGate(v, { live: true, buffer: thresholdsFor('Small') });
      fire(v, 'play');
      expect(gate.current.kind).toBe('Starting');
      defineReadOnly(v, 'buffered', fakeTimeRanges([[0.19, 20]]));
      fire(v, event);
      expect(gate.current.kind, event).toBe('Playing');
      detach();
    }
  });

  it('while holding, the gate re-measures on a clock even if the element stays silent', () => {
    vi.useFakeTimers();
    try {
      const v = video(0.2);
      const play = vi.spyOn(v, 'play');
      const { gate, detach } = attachBufferGate(v, { live: true, buffer: thresholdsFor('Small') });
      fire(v, 'play');
      defineReadOnly(v, 'buffered', fakeTimeRanges([[0, 20]]));
      vi.advanceTimersByTime(HOLD_POLL_MS - 1);
      expect(gate.current.kind).toBe('Starting');
      vi.advanceTimersByTime(1);
      expect(gate.current.kind).toBe('Playing');
      expect(play).toHaveBeenCalledTimes(1);
      // Playing: the poll is idle (no re-check, no extra play()).
      vi.advanceTimersByTime(HOLD_POLL_MS * 4);
      expect(play).toHaveBeenCalledTimes(1);
      detach();
      fire(v, 'waiting');
      vi.advanceTimersByTime(HOLD_POLL_MS * 4);
      expect(gate.current.kind).toBe('Playing');
    } finally {
      vi.useRealTimers();
    }
  });

  it("publishes `blocked` when the browser refuses the gate's play() (Safari without a gesture)", async () => {
    const v = video(0.2);
    v.play = () => Promise.reject(new DOMException('no gesture', 'NotAllowedError'));
    const runway = new RunwayStore();
    const { gate } = attachBufferGate(v, { live: true, buffer: thresholdsFor('Small'), runway });
    fire(v, 'play');
    defineReadOnly(v, 'buffered', fakeTimeRanges([[0, 20]]));
    fire(v, 'canplay');
    expect(gate.current.kind).toBe('Playing');
    await new Promise((r) => setTimeout(r, 0));
    expect(runway.get()).toEqual({ ahead: 10, need: 6, blocked: true });
  });

  it('a live pipe never counts as buffered to its end (WebKit grows the live MSE duration)', () => {
    const v = video(1.2, 0);
    defineReadOnly(v, 'duration', 1.2);
    const live = attachBufferGate(v, { live: true, buffer: thresholdsFor('Small') }, () => false);
    fire(v, 'play');
    fire(v, 'durationchange');
    expect(live.gate.current.kind).toBe('Starting');
    live.detach();
    const file = attachBufferGate(v, { live: false, buffer: thresholdsFor('Small') });
    fire(v, 'play');
    expect(file.gate.current.kind).toBe('Playing');
    file.detach();
  });

  it('steps over a sub-second hole in front of the buffer instead of ping-ponging on `waiting`', () => {
    const v = video(0, 0);
    defineReadOnly(v, 'buffered', fakeTimeRanges([[0.08, 20]]));
    expect(gapTarget(v)).toBe(0.08);
    expect(bufferedAhead(v)).toBeCloseTo(19.92);
    const { gate, detach } = attachBufferGate(v, { live: true, buffer: thresholdsFor('Small') });
    fire(v, 'play');
    expect(gate.current.kind).toBe('Playing');
    expect(v.currentTime).toBeCloseTo(0.08);
    v.currentTime = 0;
    fire(v, 'waiting');
    expect(gate.current.kind).toBe('Playing');
    expect(v.currentTime).toBeCloseTo(0.08);
    v.currentTime = 20;
    fire(v, 'waiting');
    expect(gate.current.kind).toBe('Holding');
    detach();
  });

  it('never jumps to a far range (an old buffer past a seek) or when the playhead is covered', () => {
    const v = video(0, 50);
    defineReadOnly(
      v,
      'buffered',
      fakeTimeRanges([
        [0, 30],
        [200, 260],
      ]),
    );
    expect(gapTarget(v)).toBeNull();
    expect(bufferedAhead(v)).toBe(0);
    v.currentTime = 10;
    expect(gapTarget(v)).toBeNull();
  });

  it('publishes the runway it measures on every check (and zero once detached)', () => {
    const v = video(0.5);
    defineReadOnly(v, 'paused', false);
    const runway = new RunwayStore();
    const readings: { ahead: number; need: number }[] = [];
    runway.subscribe(() => readings.push(runway.get()));
    const { gate, detach } = attachBufferGate(v, { live: true, buffer: thresholdsFor('Medium'), runway });
    expect(runway.get()).toEqual({ ahead: 0, need: 8 });
    fire(v, 'play');
    expect(runway.get()).toEqual({ ahead: 0.5, need: 8 });
    defineReadOnly(v, 'buffered', fakeTimeRanges([[0, 14]]));
    fire(v, 'progress');
    expect(runway.get()).toEqual({ ahead: 4, need: 8 });
    defineReadOnly(v, 'buffered', fakeTimeRanges([[0, 18.5]]));
    fire(v, 'timeupdate');
    expect(gate.current.kind).toBe('Playing');
    expect(runway.get()).toEqual({ ahead: 8.5, need: 8 });
    defineReadOnly(v, 'buffered', fakeTimeRanges([[0, 30]]));
    fire(v, 'timeupdate');
    expect(runway.get()).toEqual({ ahead: 8.5, need: 8 });
    detach();
    expect(runway.get()).toBe(NO_RUNWAY);
    expect(readings.map((r) => r.ahead)).toEqual([0, 0.5, 4, 8.5, 0]);
    expect(attachBufferGate(video(1), { live: true }).gate.current.kind).toBe('Starting');
  });

  it('an edge release needs a quarter second ahead: a live HLS edge with nothing ahead holds for the next segment', () => {
    const edge = video(0.1, 29.4);
    defineReadOnly(edge, 'duration', 29.5);
    defineReadOnly(edge, 'paused', false);
    expect(bufferedToEnd(edge)).toBe(true);
    const growing = (): boolean => false;
    const gate = new BufferGate(edge, thresholdsFor('Small'), undefined, () => true, growing);
    gate.onPlay();
    expect(gate.current.kind).toBe('Starting');
    const shown = video(0.3, 29.2);
    defineReadOnly(shown, 'duration', 29.5);
    const released = new BufferGate(shown, thresholdsFor('Small'), undefined, () => true, growing);
    released.onPlay();
    expect(released.current.kind).toBe('Playing');
  });

  it('two holds in flight (a second play() before the first pause event) are both the gate’s, never the viewer’s', () => {
    const v = video(0.5);
    let paused = true;
    Object.defineProperty(v, 'paused', { configurable: true, get: () => paused });
    v.play = () => {
      paused = false;
      return Promise.resolve();
    };
    v.pause = () => {
      paused = true;
    };
    const gate = new BufferGate(v, thresholdsFor('Small'));
    v.play();
    gate.onPlay();
    v.play();
    gate.onPlay();
    expect(paused).toBe(true);
    gate.onPause();
    gate.onPause();
    expect(gate.current.kind).toBe('Starting');
    expect(v.dataset.gate).toBe('Starting');
    gate.onPause();
    expect(gate.current.kind).toBe('UserPaused');
  });

  it('a COMPLETE file at its very end is released with nothing ahead, so `ended` can fire; a growing edge is not', () => {
    // A catch-up archive fast-forwarded to 60.00 of 60.08 s: buffered to the end, 0 s ahead, download finished.
    const archive = video(0, 60);
    defineReadOnly(archive, 'duration', 60.08);
    defineReadOnly(archive, 'paused', false);
    const done = new BufferGate(
      archive,
      thresholdsFor('Small'),
      undefined,
      () => true,
      () => true,
    );
    done.onPlay();
    expect(done.current.kind).toBe('Playing');
    // The same geometry on a live HLS edge that is still growing: hold for the next segment.
    const growing = new BufferGate(
      archive,
      thresholdsFor('Small'),
      undefined,
      () => true,
      () => false,
    );
    growing.onPlay();
    expect(growing.current.kind).toBe('Starting');
  });

  it('a finite file buffered to its end plays out even below the runway', () => {
    const v = video(0.4, 29);
    defineReadOnly(v, 'duration', 29.5);
    defineReadOnly(v, 'paused', false);
    expect(bufferedToEnd(v)).toBe(true);
    const gate = new BufferGate(v, thresholdsFor('Small'));
    gate.onPlay();
    expect(gate.current.kind).toBe('Playing');
    gate.onWaiting();
    expect(gate.current.kind).toBe('Holding');
    gate.onProgress();
    expect(gate.current.kind).toBe('Playing');
    const live = video(0.4);
    defineReadOnly(live, 'duration', Number.POSITIVE_INFINITY);
    expect(bufferedToEnd(live)).toBe(false);
  });
});
