// The ONE copy table for `PlaylistLoadFailure`: one line per cause, naming
// the fix where the user has one. The wizard's URL step, the Settings
// refresh toast, the stored per-playlist note and the diagnostics report all
// read these, so a cause reads the same everywhere (Android keeps the same
// strings in `strings.xml`).
import type { PlaylistLoadFailure } from './playlistLoadFailure';

/** Where the web's one escape hatch lives, spelled as the settings tree spells it. */
export const PROXY_HINT = 'Set a CORS proxy in Settings → General.';

function secondsLabel(ms: number): string {
  return `${Math.round(ms / 100) / 10} s`;
}

/** One line a TV viewer can act on. */
export function failureMessage(failure: PlaylistLoadFailure): string {
  switch (failure.kind) {
    case 'INVALID_URL':
      return 'Enter a valid http(s) URL';
    case 'UNREACHABLE':
      return "Couldn't load: the provider did not answer.";
    case 'CORS_BLOCKED':
      return `Couldn't load: the provider blocks browser requests (CORS). ${PROXY_HINT}`;
    case 'MIXED_CONTENT':
      return `Couldn't load: this page is https and the playlist is http. ${PROXY_HINT}`;
    case 'HTTP_STATUS':
      return `HTTP ${failure.status} from provider`;
    case 'TIMED_OUT':
      return `Couldn't load: timed out after ${secondsLabel(failure.elapsedMs)} with ${failure.bytesReceived} bytes.`;
    case 'EMPTY_BODY':
      return "Couldn't load: the provider returned an empty playlist.";
    case 'NOT_A_PLAYLIST':
      return `Couldn't load: that URL answered ${failure.contentType ?? 'no content type'}, not an M3U playlist.`;
    case 'NO_CHANNELS':
      return "Couldn't load: the playlist has no channels.";
  }
}

/** The report's typed line: the kind plus whatever it carries. */
export function failureDetail(failure: PlaylistLoadFailure): string {
  switch (failure.kind) {
    case 'HTTP_STATUS':
      return `HTTP_STATUS ${failure.status}`;
    case 'TIMED_OUT':
      return `TIMED_OUT after ${failure.elapsedMs} ms, ${failure.bytesReceived} bytes`;
    case 'NOT_A_PLAYLIST':
      return `NOT_A_PLAYLIST content-type=${failure.contentType ?? 'none'} first-line=${failure.firstLine}`;
    default:
      return failure.kind;
  }
}
