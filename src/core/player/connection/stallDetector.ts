// @stateMachine('Stall detector')
//
// Detects a silently wedged stream from periodic playback samples — the
// failure auto-reconnect cannot see because no error event ever fires: the
// position freezing while the element still claims to be playing (dead MSE
// pipeline / stalled source), or a buffering wait during which NOTHING arrives
// — no bytes from the network and no growth of the buffered media. Buffering
// while data flows is never a stall: it is the buffer gate building its runway
// (a Large runway on a 1× pipe takes 12 s), or a slow source (`starve`) that
// must rebuffer but never fail. Port of Android's `StallDetector`, retuned to
// contract row C4 (a reconnect starts ≤ 10 s into a stall): the watchdog owns
// the sampling cadence, so the thresholds are consecutive tick counts.
import type { EngineStateKind } from './engineState';

/** Consecutive 2 s samples with zero movement while "playing" (~8 s). */
export const FROZEN_TICKS = 4;

/** Consecutive 2 s samples buffering with nothing arriving (~8 s, never later than 10). */
export const BUFFERING_TICKS = 4;

export type StallMode =
  { kind: 'Healthy' } | { kind: 'FrozenRun'; run: number } | { kind: 'BufferingRun'; run: number };

/** One watchdog sample: engine state kind + what the `<video>` and the transport report. */
export interface StallSample {
  state: EngineStateKind;
  /** The viewer wants playback (not user-paused); the gate's own hold still counts as wanting it. */
  playWhenReady: boolean;
  /** `video.currentTime` in whole ms. */
  positionMs: number;
  /** Total buffered media in ms (any append or trim changes it). */
  bufferedMs: number;
  /** The transport saw bytes from the network since the previous sample (false when it cannot tell). */
  receiving: boolean;
}

type ModeKind = StallMode['kind'];

export class StallDetector {
  private current: ModeKind = 'Healthy';
  private run = 0;
  private lastPositionMs = Number.MIN_SAFE_INTEGER;
  /** An element with nothing buffered reads 0, so the very first starved sample already counts. */
  private lastBufferedMs = 0;

  constructor(
    private readonly frozenTicks: number = FROZEN_TICKS,
    private readonly bufferingTicks: number = BUFFERING_TICKS,
  ) {}

  get mode(): StallMode {
    if (this.current === 'Healthy') return { kind: 'Healthy' };
    return { kind: this.current, run: this.run };
  }

  /** Feeds one sample; true = wedged, recover now (the count restarts). */
  onSample(sample: StallSample): boolean {
    const next = this.modeOf(sample);
    this.run = next === this.current ? this.run + 1 : 1;
    this.current = next;
    this.lastPositionMs = sample.positionMs;
    this.lastBufferedMs = sample.bufferedMs;
    const wedged = this.run >= this.limitOf(next);
    if (wedged) this.run = 0;
    return wedged;
  }

  private limitOf(mode: ModeKind): number {
    if (mode === 'FrozenRun') return this.frozenTicks;
    if (mode === 'BufferingRun') return this.bufferingTicks;
    return Number.POSITIVE_INFINITY;
  }

  /** A user pause is never a stall; a reconnect's backoff runs its own budget; data arriving is health. */
  private modeOf(sample: StallSample): ModeKind {
    if (!sample.playWhenReady) return 'Healthy';
    if (sample.state === 'Buffering') return this.starved(sample) ? 'BufferingRun' : 'Healthy';
    if (sample.state === 'Playing' && sample.positionMs === this.lastPositionMs) return 'FrozenRun';
    return 'Healthy';
  }

  private starved(sample: StallSample): boolean {
    return !sample.receiving && sample.bufferedMs === this.lastBufferedMs;
  }
}
