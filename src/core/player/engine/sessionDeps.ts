// What a `StreamSession` is built from: the transport tuner, the reconnect
// budget, the one connection-state store, the observers (frame feed,
// telemetry) and the engine's element + hooks. Split from `streamSession.ts`
// so the session file stays a lifecycle.
import type { EngineReconnector } from '../connection/engineReconnector';
import type { EngineStateStore } from '../connection/engineState';
import type { StreamConcurrency } from '../connection/streamConcurrency';
import type { PlaybackTelemetry } from '../telemetry/playbackTelemetry';
import type { VideoFeed } from '../telemetry/videoFeed';
import type { StreamTuner } from '../transport/streamTuner';
import type { TrackSnapshot } from './trackModels';

/** The cause a reconnect carries when a live pipe reaches its end: a provider never means to close one. */
export const STREAM_ENDED = 'STREAM_ENDED';

export interface SessionDeps {
  tuner: StreamTuner;
  reconnector: EngineReconnector;
  store: EngineStateStore;
  feed: VideoFeed;
  telemetry: PlaybackTelemetry | null;
  videoOf: () => HTMLVideoElement | null;
  onTracks: (snapshot: TrackSnapshot) => void;
  /** The stream is bound and wanted: start the element. */
  onTuned: (video: HTMLVideoElement) => void;
  /** The `Provider stream limit` registry; the app's one instance unless a test injects its own. */
  concurrency?: StreamConcurrency | undefined;
  /** The engine's `Zap frame hold` (`FrameHold.capture`); tests without a picture leave it out. */
  frames?: { capture(video: HTMLVideoElement): void } | undefined;
}
