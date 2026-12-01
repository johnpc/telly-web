/** Public surface of the diagnostics slice (settings rows + the playback Stream-info overlay). */
export { appBuild, type AppBuild } from './appBuild';
export { type ClipboardLike, type CopyState, COPY_IDLE, copyMessage, copyToClipboard } from './clipboardCopy';
export {
  buildDiagnosticsReport,
  diagnosticsLines,
  type DiagnosticsInput,
  REPORT_TITLE,
} from './diagnosticsReport';
export { createDiagnosticsService, type DiagnosticsEnv, type DiagnosticsService } from './diagnosticsService';
export {
  DiagnosticsStore,
  diagnosticsStore,
  DIAGNOSTICS_IDLE,
  isTesting,
  type PlaylistDiagnostics,
  resultFor,
} from './diagnosticsState';
export { createDefaultDiagnostics, diagnosticsEnv } from './diagnosticsWiring';
export {
  emptySession,
  type PlaybackSessionSummary,
  PlaybackSessionStore,
  playbackSessions,
} from './playbackSession';
export { type PlaylistTestResult, runPlaylistTest } from './playlistTest';
export { redactLine, redactUrl } from './redactUrl';
export { bitrateOf, firstFrameOf, resolutionOf, streamInfoRows } from './reportPlayback';
export { testPanelLines } from './reportPlaylist';
export { SessionRecorder, type SessionStart } from './sessionRecorder';
export { type RecordedChannel, usePlaybackSessionSummary, useSessionRecorder } from './useSessionRecorder';
export { StreamInfoScreen } from './StreamInfoScreen';
