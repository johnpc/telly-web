import { isTesting, resultFor, testPanelLines } from '@/features/diagnostics';
import { failureMessage } from '@/features/playlist/playlistFailureCopy';
import { RowIds } from '../rowIds';
import type { DiagnosticsFeed, PlaylistHealth } from '../settingsFeeds';
import { action, header, note, type SettingsRow, value } from '../settingsRow';

/** A stamp a TV viewer can read ("1 Dec 2026, 14:03"); the report carries the ISO form. */
export function stampLabel(atMs: number): string {
  if (atMs <= 0) return 'unknown time';
  return new Date(atMs).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** The note under the playlist's Diagnostics header: what failed last, and when. */
export function lastFailureNote(health: PlaylistHealth | undefined): SettingsRow[] {
  if (health === undefined || health.lastFailure === null) return [];
  return [
    note(`Last load failed ${stampLabel(health.lastFailureAtMs)}`, true),
    note(failureMessage(health.lastFailure), false),
  ];
}

/** The two diagnostics rows of a playlist's detail pane, plus the stored failure. */
export function playlistDiagnosticsRows(health: PlaylistHealth | undefined): SettingsRow[] {
  return [
    header('Diagnostics'),
    ...lastFailureNote(health),
    action(RowIds.PLAYLIST_TEST, 'Test playlist'),
    action(RowIds.PLAYLIST_DIAGNOSTICS, 'Copy diagnostics report'),
  ];
}

/** "Test playlist" pane: the result panel (one fact per note), then the two actions. */
export function playlistTestRows(url: string, feed: DiagnosticsFeed): SettingsRow[] {
  const result = resultFor(feed.state, url);
  const panel = isTesting(feed.state, url)
    ? [note('Testing the playlist…', true)]
    : result === null
      ? [note('Not tested yet — press OK on "Run test".', false)]
      : testPanelLines(result).map((line, index) => note(line, index === 0));
  return [
    ...panel,
    action(RowIds.DIAGNOSTICS_RUN, 'Run test'),
    action(RowIds.PLAYLIST_DIAGNOSTICS, 'Copy diagnostics report'),
  ];
}

/**
 * "Diagnostics report" pane: the copy action, what the clipboard did, and
 * the whole report as focusable rows — a TV browser may have no clipboard at
 * all, so the report must be readable (and scrollable with the D-pad) here.
 */
export function playlistReportRows(feed: DiagnosticsFeed, copyMessage: string | null): SettingsRow[] {
  const lines = feed.reportLines.map((line, index) =>
    value(`${RowIds.DIAGNOSTICS_LINE_PREFIX}${index}`, line === '' ? ' ' : line),
  );
  return [
    action(RowIds.DIAGNOSTICS_COPY, 'Copy to clipboard'),
    ...(copyMessage === null ? [] : [note(copyMessage, false)]),
    header('Report'),
    ...(lines.length === 0 ? [note('Building the report…', false)] : lines),
  ];
}
