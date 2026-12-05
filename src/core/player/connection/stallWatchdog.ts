// Samples playback every TICK_MS through the engine's ticker seam and asks
// `StallDetector` whether the stream is silently wedged (frozen frame, or a
// buffering wait with nothing arriving). `onStall` then recovers exactly like
// a dropped stream — the fix that used to require backing out of the player
// and tuning again by hand. Port of Android's `EngineStallWatchdog`; the
// ticker is injectable so tests drive ticks.
import type { EngineState } from './engineState';
import type { StallDetector, StallSample } from './stallDetector';
import { bufferedRangesOf, positionMsOf } from '../video/videoElement';

/** 2 s sampling: a frozen picture or a starved wait recovers in ~8 s. */
export const TICK_MS = 2_000;

/** Starts a repeating tick; the returned function cancels it. */
export type Ticker = (intervalMs: number, tick: () => void) => () => void;

export const intervalTicker: Ticker = (intervalMs, tick) => {
  const id = setInterval(tick, intervalMs);
  return () => clearInterval(id);
};

/** The two facts the element cannot tell by itself: the viewer's pause flag and the transport's byte flow. */
export interface SampleContext {
  userPaused: boolean;
  receiving: boolean;
}

/** Total buffered media in ms, every range counted. */
export function bufferedMsOf(video: HTMLVideoElement): number {
  return bufferedRangesOf(video).reduce((total, range) => total + range.endMs - range.startMs, 0);
}

/** What one tick reads off the element for the detector. */
export function sampleOf(video: HTMLVideoElement, state: EngineState, context: SampleContext): StallSample {
  return {
    state: state.kind,
    playWhenReady: !context.userPaused,
    positionMs: positionMsOf(video),
    bufferedMs: bufferedMsOf(video),
    receiving: context.receiving,
  };
}

export class StallWatchdog {
  private cancel: (() => void) | null = null;

  constructor(
    private readonly detector: StallDetector,
    private readonly ticker: Ticker,
    private readonly read: () => StallSample,
    private readonly onStall: () => void,
    /** Each sample also feeds the playback telemetry (frozen-video check). */
    private readonly onSample: () => void = () => undefined,
  ) {}

  get running(): boolean {
    return this.cancel !== null;
  }

  start(): void {
    if (this.cancel !== null) return;
    this.cancel = this.ticker(TICK_MS, () => this.tick());
  }

  /** Engine release: the periodic sampling must not outlive the player. */
  stop(): void {
    this.cancel?.();
    this.cancel = null;
  }

  private tick(): void {
    this.onSample();
    if (this.detector.onSample(this.read())) this.onStall();
  }
}
