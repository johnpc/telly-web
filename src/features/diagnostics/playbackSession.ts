// @stateMachine('Playback session summary')
//
// What one channel play actually did, kept so the next question — "it
// stutters" / "nothing plays" — can be answered with numbers instead of a
// guess: which URL (redacted), direct or proxied, what the picture was, how
// long the first frame took, how often it stalled, how many frames the
// decoder dropped and the last error the player saw. ONE owner: the recorder
// writes, the Stream-info overlay and the diagnostics report read. Never
// drives playback.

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
  startedAtMs: number;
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
