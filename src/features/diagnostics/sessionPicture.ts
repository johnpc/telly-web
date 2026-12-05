// The picture facts of a session: what the element renders and, when hls.js
// plays, which level that is (the only way to tell which level plays on Auto —
// and the only thing that knows the bitrate). Split from `sessionRecorder.ts`.
import type { PlayerEngine, StreamDetails, VideoTrack } from '@/core/player';
import type { PlaybackSessionSummary } from './playbackSession';

export type EngineFacts = Pick<
  PlayerEngine,
  'state' | 'tracks' | 'video' | 'subscribe' | 'streamDetails' | 'buffered'
>;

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
