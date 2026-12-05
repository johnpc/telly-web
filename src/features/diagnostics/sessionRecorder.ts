// Fills a `PlaybackSessionSummary` from what the player seam already
// publishes: the engine's connection state (first Playing = first frame,
// Error = the message), its stream details and track snapshot (the picture
// and the playing level's bitrate — `sessionPicture.ts`), plus three facts only
// the element knows — `waiting` events after the first frame (rebuffers),
// `getVideoPlaybackQuality().droppedVideoFrames`, and how fast the buffered
// end advances against the wall clock (the source rate, contract C10).
// Observation only: the recorder never calls a player method.
import { playbackQualityOf } from '@/core/player';
import {
  emptySession,
  type PlaybackSessionStore,
  type PlaybackSessionSummary,
  type RateOrigin,
  sourceRateOf,
} from './playbackSession';
import { type EngineFacts, pictureOf } from './sessionPicture';

export { pictureOf, playingLevel } from './sessionPicture';

export interface SessionStart {
  channelNumber: number;
  channelName: string;
  /** Already-redacted stream URL. */
  streamUrl: string;
  proxied: boolean;
}

/** The end of the furthest buffered range in ms; 0 while nothing is buffered. */
function bufferedEndOf(engine: EngineFacts): number {
  return engine.buffered.reduce((end, range) => Math.max(end, range.endMs), 0);
}

/**
 * Records ONE channel play into `store`. `start` opens a session, the engine
 * subscription and the element's `waiting` listener keep it current, and
 * `stop` detaches (the summary stays — it is the thing the report prints).
 */
export class SessionRecorder {
  private summary: PlaybackSessionSummary | null = null;
  private unsubscribe: (() => void) | null = null;
  private element: HTMLVideoElement | null = null;
  private origin: RateOrigin | null = null;
  private readonly onWaiting = (): void => this.countStall();

  constructor(
    private readonly engine: EngineFacts,
    private readonly store: PlaybackSessionStore,
    private readonly clock: () => number = () => Date.now(),
  ) {}

  start(session: SessionStart): void {
    this.stop();
    this.origin = null;
    this.summary = emptySession(
      session.channelNumber,
      session.channelName,
      session.streamUrl,
      session.proxied,
      this.clock(),
    );
    this.store.set(this.summary);
    this.unsubscribe = this.engine.subscribe(() => this.sample());
    this.element = this.engine.video;
    this.element?.addEventListener('waiting', this.onWaiting);
    this.sample();
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.element?.removeEventListener('waiting', this.onWaiting);
    this.element = null;
  }

  /** One sample of everything the seam exposes; publishing only on a real change. */
  sample(): void {
    const current = this.summary;
    if (current === null) return;
    const state = this.engine.state;
    const now = this.clock();
    this.publish({
      ...current,
      ...pictureOf(this.engine),
      timeToFirstFrameMs: this.firstFrame(current, now),
      droppedFrames: this.dropped(current.droppedFrames),
      lastError: state.kind === 'Error' ? state.message : current.lastError,
      sourceRate: this.rate(current, now),
    });
  }

  /** Time to the first frame, stamped once; the rate origin is set at that moment. */
  private firstFrame(current: PlaybackSessionSummary, now: number): number | null {
    const known = current.timeToFirstFrameMs;
    if (known !== null) return known;
    if (this.engine.state.kind !== 'Playing') return null;
    this.origin ??= { wallMs: now, bufferedEndMs: bufferedEndOf(this.engine) };
    return now - current.startedAtMs;
  }

  /** The source rate as of `now`, keeping the last reading while the window is too short. */
  private rate(current: PlaybackSessionSummary, now: number): number | null {
    return sourceRateOf(this.origin, now, bufferedEndOf(this.engine)) ?? current.sourceRate;
  }

  private countStall(): void {
    const current = this.summary;
    if (current === null || current.timeToFirstFrameMs === null) return;
    const rate = sourceRateOf(this.origin, this.clock(), bufferedEndOf(this.engine));
    this.publish({ ...current, stalls: current.stalls + 1, sourceRate: rate ?? current.sourceRate });
  }

  private dropped(previous: number): number {
    const video = this.engine.video;
    const quality = video === null ? null : playbackQualityOf(video);
    return quality === null ? previous : quality.droppedVideoFrames;
  }

  private publish(next: PlaybackSessionSummary): void {
    const changed = JSON.stringify(next) !== JSON.stringify(this.summary);
    this.summary = next;
    if (changed) this.store.set(next);
  }
}
