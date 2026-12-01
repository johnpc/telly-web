// The playlist-diagnostics rows (telly-web addition). "Test playlist" pushes
// its result pane and runs the REAL load path straight away; "Copy
// diagnostics report" pushes the report pane and tries the clipboard, which
// is only an accelerator — the pane renders the whole report either way, as
// a TV browser may have no clipboard at all.
import { RowIds } from './rowIds';
import type { SettingsController } from './settingsController';
import { activePane } from './settingsUiState';

/** The playlist a diagnostics pane (or the detail pane that opened it) is about. */
export function diagnosticsUrl(c: SettingsController): string | null {
  const pane = activePane(c.state);
  if (pane === null) return null;
  if (pane.kind === 'PlaylistTest' || pane.kind === 'PlaylistReport') return pane.url;
  return pane.kind === 'PlaylistDetail' ? pane.url : null;
}

/** OK on "Test playlist": the pane first, so the run is visible while it happens. */
export function openPlaylistTest(c: SettingsController, url: string): void {
  c.push({ kind: 'PlaylistTest', url });
  void c.deps.diagnostics.runTest(url);
}

/** OK on "Copy diagnostics report": the pane, then the build + copy. */
export function openPlaylistReport(c: SettingsController, url: string): void {
  c.push({ kind: 'PlaylistReport', url });
  void c.deps.diagnostics.copyReport(url);
}

/** Routes a diagnostics row; false when `rowId` is not one. */
export function runDiagnosticsAction(c: SettingsController, rowId: string): boolean {
  const url = diagnosticsUrl(c);
  if (url === null) return false;
  switch (rowId) {
    case RowIds.PLAYLIST_TEST:
      openPlaylistTest(c, url);
      return true;
    case RowIds.PLAYLIST_DIAGNOSTICS:
      openPlaylistReport(c, url);
      return true;
    case RowIds.DIAGNOSTICS_RUN:
      void c.deps.diagnostics.runTest(url);
      return true;
    case RowIds.DIAGNOSTICS_COPY:
      void c.deps.diagnostics.copyReport(url);
      return true;
    default:
      return rowId.startsWith(RowIds.DIAGNOSTICS_LINE_PREFIX);
  }
}
