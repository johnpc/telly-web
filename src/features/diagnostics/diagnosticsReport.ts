// The diagnostics report: ONE pure function from facts to plain text, so it
// is fully unit-testable (including the redaction, which is the part that
// must never regress) and so the same lines can be copied to the clipboard
// AND rendered on screen for a TV browser without one. No clock, no
// `navigator`, no DOM in here — the caller passes what it read.
import { playbackLines } from './reportPlayback';
import { playlistLines } from './reportPlaylist';
import type { PlaybackSessionSummary } from './playbackSession';
import type { PlaylistTestResult } from './playlistTest';

export interface DiagnosticsInput {
  /** ISO 8601, UTC: the moment the report was built. */
  nowIso: string;
  version: string;
  commit: string;
  userAgent: string;
  origin: string;
  /** The playlist under test; null when it has not been tested yet. */
  playlist: PlaylistTestResult | null;
  /** One line about the playlist's EPG (`EpgFreshness`, already worded). */
  epgStatus: string;
  /** The last recorded channel play; null when nothing has played. */
  session: PlaybackSessionSummary | null;
  /** Whether a CORS proxy is configured at all (the playlist attempt may predate a change). */
  proxyConfigured: boolean;
}

export const REPORT_TITLE = 'telly-web diagnostics report';

function header(input: DiagnosticsInput): string[] {
  return [
    REPORT_TITLE,
    `time: ${input.nowIso}`,
    `app: ${input.version} (commit ${input.commit})`,
    `user agent: ${input.userAgent}`,
    `origin: ${input.origin}`,
    `CORS proxy configured: ${input.proxyConfigured ? 'yes' : 'no'}`,
  ];
}

/** The report as individual lines (what the on-screen fallback renders row by row). */
export function diagnosticsLines(input: DiagnosticsInput): string[] {
  return [
    ...header(input),
    '',
    '-- playlist --',
    ...playlistLines(input.playlist),
    '',
    '-- epg --',
    `last status: ${input.epgStatus}`,
    '',
    '-- playback --',
    ...playbackLines(input.session),
  ];
}

/** The report as the one block of text the clipboard receives. */
export function buildDiagnosticsReport(input: DiagnosticsInput): string {
  return `${diagnosticsLines(input).join('\n')}\n`;
}
