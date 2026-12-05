// @stateMachine('Playback session summary')
//
// What one channel play actually did, kept so the next question — "it
// stutters" / "nothing plays" — can be answered with numbers instead of a
// guess: which URL (redacted), direct or proxied, what the picture was, how
// long the first frame took, how often it stalled, how many frames the
// decoder dropped and the last error the player saw. ONE owner: the recorder
// writes, the Stream-info overlay and the diagnostics report read. Never
// drives playback. `sourceRate` is the one number that explains a slow
// provider (contract C10): media seconds delivered per wall second since the
// first frame — 0.7 means the source is slower than real time and playback
// must rebuffer no matter what the player does.

export interface PlaybackSessionSummary {
  channelNumber: number;
  channelName: string;
  /** Already redacted — this value is printed into a pasteable report. */
  streamUrl: string;
  proxied: boolean;
  /** Where the picture facts came from: an hls.js level or the `<video>` element itself. */
  source: 'hls-level' | 'video-element' | 'unknown';
  width: number;
  height: number;
  /** Level bitrate in bits/s; 0 when the container declares none (raw TS). */
  bitrate: number;
  /** Time from the tune to the first frame; null while nothing has rendered. */
  timeToFirstFrameMs: number | null;
  /** `waiting` events after the first frame (rebuffers). */
  stalls: number;
  droppedFrames: number;
  /** The last hls.js / media / engine error of this session. */
  lastError: string | null;
  /** Media seconds received per wall second since the first frame; null until RATE_WINDOW_MS have passed. */
  sourceRate: number | null;
  startedAtMs: number;
}

/** The first frame's wall time and buffered end, from which `sourceRate` is measured. */
export interface RateOrigin {
  wallMs: number;
  bufferedEndMs: number;
}

/** A rate needs this much play to mean anything (a pre-roll burst reads as 3× for a few seconds). */
export const RATE_WINDOW_MS = 10_000;

/** Media seconds per wall second since `origin`, rounded; null inside the window or without an origin. */
export function sourceRateOf(origin: RateOrigin | null, nowMs: number, bufferedEndMs: number): number | null {
  if (origin === null) return null;
  const elapsed = nowMs - origin.wallMs;
  if (elapsed < RATE_WINDOW_MS) return null;
  return Math.round(((bufferedEndMs - origin.bufferedEndMs) / elapsed) * 100) / 100;
}

export function emptySession(
  channelNumber: number,
  channelName: string,
  streamUrl: string,
  proxied: boolean,
  startedAtMs: number,
): PlaybackSessionSummary {
  return {
    channelNumber,
    channelName,
    streamUrl,
    proxied,
    source: 'unknown',
    width: 0,
    height: 0,
    bitrate: 0,
    timeToFirstFrameMs: null,
    stalls: 0,
    droppedFrames: 0,
    lastError: null,
    sourceRate: null,
    startedAtMs,
  };
}

/** The ONE observable last-session value (the overlay and the report read it). */
export class PlaybackSessionStore {
  private current: PlaybackSessionSummary | null = null;
  private readonly listeners = new Set<() => void>();

  get last(): PlaybackSessionSummary | null {
    return this.current;
  }

  set(next: PlaybackSessionSummary | null): void {
    this.current = next;
    for (const listener of this.listeners) listener();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}

/** The app's one store; a test constructs its own. */
export const playbackSessions = new PlaybackSessionStore();
