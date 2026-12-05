// Public surface of the player seam. Feature slices import from here; the
// media libraries never leak past this directory.
export type { AudioSyncSupport, LoadOptions, PlayerEngine } from './engine/PlayerEngine';
export type { EngineState, EngineStateKind, RetryProgress } from './connection/engineState';
export { isStreaming, retryOf } from './connection/engineState';
export { STALLED } from './connection/engineReconnector';
export { STREAM_ENDED } from './engine/sessionDeps';
export { EMPTY_STREAM } from './transport/mpegtsConfig';
export type { StreamEnd, StreamHandle, StreamLimit } from './connection/streamConcurrency';
export {
  STREAM_LIMIT_MESSAGE,
  StreamConcurrency,
  isStreamLimited,
  streamConcurrency,
  streamHostOf,
} from './connection/streamConcurrency';
export type { ResizeMode } from './video/resizeMode';
export { objectFitOf, resizeModeOf } from './video/resizeMode';
export type { StreamDetails } from './telemetry/streamDetails';
export {
  badges,
  channelLayoutLabel,
  formatResolution,
  fpsLabel,
  resolutionLabel,
} from './telemetry/streamDetails';
export type { AudioTrack, TextTrack, TrackSnapshot, VideoTrack } from './engine/trackModels';
export { NO_TRACKS } from './engine/trackModels';
export type { Lease } from './engine/sharedPlayerEngine';
export { SharedPlayerEngine } from './engine/sharedPlayerEngine';
export type { EngineCapabilities, EngineKind } from './transport/createEngine';
export {
  createEngine,
  createSharedEngine,
  detectCapabilities,
  resolveEngineKind,
} from './transport/createEngine';
export { WebPlayerEngine } from './engine/webPlayerEngine';
export type { EngineDeps } from './engine/engineDeps';
export { createVideoElement, playbackQualityOf, VIDEO_TESTID } from './video/videoElement';
export {
  useEnginePaused,
  useEngineState,
  useHeldFrame,
  useLeasedEngine,
  usePlayerEngine,
  useRunway,
} from './video/usePlayerEngine';
export type { RunwayProgress } from './gate/runwayProgress';
export { NO_RUNWAY, runwayPermille, runwaySeconds } from './gate/runwayProgress';
export type { HeldFrame } from './video/frameHold';
export { HELD_FRAME_TESTID } from './video/frameHold';
export { VideoSurface, type VideoSurfaceProps } from './video/VideoSurface';
export { LOG_TAG } from './telemetry/playbackTelemetry';
