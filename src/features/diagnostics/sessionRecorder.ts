// Fills a `PlaybackSessionSummary` from what the player seam already
// publishes: the engine's connection state (first Playing = first frame,
// Error = the message), its stream details and track snapshot (the picture
// and the playing level's bitrate), plus two facts only the element knows —
// `waiting` events after the first frame (rebuffers) and
// `getVideoPlaybackQuality().droppedVideoFrames`. Observation only: the
// recorder never calls a player method.
import type { PlayerEngine, StreamDetails, VideoTrack } from '@/core/player';
import { playbackQualityOf } from '@/core/player';
import { emptySession, type PlaybackSessionStore, type PlaybackSessionSummary } from './playbackSession';

export interface SessionStart {
  channelNumber: number;
  channelName: string;
  /** Already-redacted stream URL. */
  streamUrl: string;
  proxied: boolean;
}

type EngineFacts = Pick<PlayerEngine, 'state' | 'tracks' | 'video' | 'subscribe' | 'streamDetails'>;

type Picture = Pick<PlaybackSessionSummary, 'source' | 'width' | 'height' | 'bitrate'>;

const UNKNOWN_PICTURE: Picture = { source: 'unknown', width: 0, height: 0, bitrate: 0 };

/** The level matching what the element renders — the only way to tell which level plays on Auto. */
function matching(
  videos: readonly VideoTrack[],
  size: Pick<StreamDetails, 'width' | 'height'>,
): VideoTrack | undefined {
  return videos.find((video) => video.width === size.width && video.height === size.height);
}

/** The playing level: the override when set, else the level whose picture matches the element's. */
export function playingLevel(engine: EngineFacts): VideoTrack | null {
  const { videos, videoOverrideId } = engine.tracks;
  const override = videos.find((video) => video.id === videoOverrideId);
  const only = videos.length === 1 ? videos[0] : undefined;
  return override ?? matching(videos, engine.streamDetails()) ?? only ?? null;
}

/** What the element itself reports; null while it has no picture. */
function elementPicture(engine: EngineFacts): Picture | null {
  const { width, height } = engine.streamDetails();
  return width > 0 ? { source: 'video-element', width, height, bitrate: 0 } : null;
}

/** What the playing hls.js level declares; null when there is none. */
function levelPicture(engine: EngineFacts): Picture | null {
  const level = playingLevel(engine);
  if (level === null || level.width <= 0) return null;
  return { source: 'hls-level', width: level.width, height: level.height, bitrate: level.bitrate };
}

/** The picture facts and where they came from (a level wins: it alone knows the bitrate). */
export function pictureOf(engine: EngineFacts): Picture {
  return levelPicture(engine) ?? elementPicture(engine) ?? UNKNOWN_PICTURE;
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
  private readonly onWaiting = (): void => this.countStall();

  constructor(
    private readonly engine: EngineFacts,
    private readonly store: PlaybackSessionStore,
    private readonly clock: () => number = () => Date.now(),
  ) {}

  start(session: SessionStart): void {
    this.stop();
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
    const firstFrame =
      current.timeToFirstFrameMs === null && state.kind === 'Playing'
        ? this.clock() - current.startedAtMs
        : current.timeToFirstFrameMs;
    this.publish({
      ...current,
      ...pictureOf(this.engine),
      timeToFirstFrameMs: firstFrame,
      droppedFrames: this.dropped(current.droppedFrames),
      lastError: state.kind === 'Error' ? state.message : current.lastError,
    });
  }

  private countStall(): void {
    const current = this.summary;
    if (current === null || current.timeToFirstFrameMs === null) return;
    this.publish({ ...current, stalls: current.stalls + 1 });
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
