// @stateMachine('Playlist diagnostics')
//
// The per-playlist diagnostics session the two settings rows share: "Test
// playlist" runs it, "Copy diagnostics report" reads the same result (and
// runs one itself when nothing has been tested yet, so the report is never
// built from guesses). One mode, one owner — the panes render from it and
// never keep a copy.
import { ValueStore } from '@/core/state/valueStore';
import { type CopyState, COPY_IDLE } from './clipboardCopy';
import type { PlaylistTestResult } from './playlistTest';

export type PlaylistDiagnostics =
  | { kind: 'Idle' }
  /** A run in flight for `url` (the pane shows a spinner row). */
  | { kind: 'Testing'; url: string }
  | { kind: 'Tested'; url: string; result: PlaylistTestResult };

export const DIAGNOSTICS_IDLE: PlaylistDiagnostics = { kind: 'Idle' };

/** The result for `url`, or null when the session holds another playlist's (or none). */
export function resultFor(state: PlaylistDiagnostics, url: string): PlaylistTestResult | null {
  return state.kind === 'Tested' && state.url === url ? state.result : null;
}

export function isTesting(state: PlaylistDiagnostics, url: string): boolean {
  return state.kind === 'Testing' && state.url === url;
}

/** The two observable values the diagnostics panes read. */
export class DiagnosticsStore {
  readonly test = new ValueStore<PlaylistDiagnostics>(DIAGNOSTICS_IDLE);
  readonly copy = new ValueStore<CopyState>(COPY_IDLE);
}

/** The app's one session; a test constructs its own. */
export const diagnosticsStore = new DiagnosticsStore();
