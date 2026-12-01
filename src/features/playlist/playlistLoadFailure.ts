// @stateMachine('Playlist load failure')
//
// Why a playlist did not load — ONE typed answer every surface reads (the
// add-playlist wizard's URL step, the Settings refresh toast, the stored
// per-playlist failure, the diagnostics report). Before this union every
// cause collapsed into "Could not load the playlist. Check the URL and try
// again.", which hid the two causes a browser alone suffers: a provider
// that sends no CORS headers, and an http feed on an https page. The copy
// for each kind lives in `playlistFailureCopy.ts` (one line, one cause).
import { failureMessage } from './playlistFailureCopy';

export type PlaylistLoadFailure =
  /** Not an http(s) URL at all; never left the app. */
  | { kind: 'INVALID_URL' }
  /** The request could not complete and a proxy was in play (or the scheme is fine): nobody answered. */
  | { kind: 'UNREACHABLE' }
  /** A network-level block with no proxy configured, or the proxy failed too: the browser was refused. */
  | { kind: 'CORS_BLOCKED' }
  /** https page, http feed, no proxy: the browser blocks the request before it is made. */
  | { kind: 'MIXED_CONTENT' }
  | { kind: 'HTTP_STATUS'; status: number }
  | { kind: 'TIMED_OUT'; elapsedMs: number; bytesReceived: number }
  | { kind: 'EMPTY_BODY' }
  /** 200 with a body that is not an M3U (no `#EXTM3U` and no `#EXTINF`) — usually a login page. */
  | { kind: 'NOT_A_PLAYLIST'; contentType: string | null; firstLine: string }
  /** A real M3U whose entries produced no channels. */
  | { kind: 'NO_CHANNELS' };

export type PlaylistFailureKind = PlaylistLoadFailure['kind'];

export const INVALID_URL: PlaylistLoadFailure = { kind: 'INVALID_URL' };
export const UNREACHABLE: PlaylistLoadFailure = { kind: 'UNREACHABLE' };
export const CORS_BLOCKED: PlaylistLoadFailure = { kind: 'CORS_BLOCKED' };
export const MIXED_CONTENT: PlaylistLoadFailure = { kind: 'MIXED_CONTENT' };
export const EMPTY_BODY: PlaylistLoadFailure = { kind: 'EMPTY_BODY' };
export const NO_CHANNELS: PlaylistLoadFailure = { kind: 'NO_CHANNELS' };

export function httpStatus(status: number): PlaylistLoadFailure {
  return { kind: 'HTTP_STATUS', status };
}

export function timedOut(elapsedMs: number, bytesReceived: number): PlaylistLoadFailure {
  return { kind: 'TIMED_OUT', elapsedMs, bytesReceived };
}

export function notAPlaylist(contentType: string | null, firstLine: string): PlaylistLoadFailure {
  return { kind: 'NOT_A_PLAYLIST', contentType, firstLine };
}

/** The error every load path throws, so a caller can recover the typed cause. */
export class PlaylistLoadError extends Error {
  constructor(
    readonly failure: PlaylistLoadFailure,
    what?: string,
  ) {
    super(
      what === undefined ? failureMessage(failure) : `${failureMessage(failure)} while downloading ${what}`,
    );
    this.name = 'PlaylistLoadError';
  }
}

/** The typed cause behind anything a load path threw; an unknown throw is UNREACHABLE. */
export function failureOf(error: unknown): PlaylistLoadFailure {
  return error instanceof PlaylistLoadError ? error.failure : UNREACHABLE;
}

/** Every kind name, so a stored row from another build cannot smuggle in a foreign one. */
const KINDS: ReadonlySet<string> = new Set<PlaylistFailureKind>([
  'INVALID_URL',
  'UNREACHABLE',
  'CORS_BLOCKED',
  'MIXED_CONTENT',
  'HTTP_STATUS',
  'TIMED_OUT',
  'EMPTY_BODY',
  'NOT_A_PLAYLIST',
  'NO_CHANNELS',
]);

function kindOf(value: unknown): string {
  const kind = value === null ? undefined : (value as { kind?: unknown }).kind;
  return typeof kind === 'string' ? kind : '';
}

/** A persisted failure read back from Dexie: the union, or null when the shape is foreign. */
export function storedFailure(value: unknown): PlaylistLoadFailure | null {
  return KINDS.has(kindOf(value)) ? (value as PlaylistLoadFailure) : null;
}
