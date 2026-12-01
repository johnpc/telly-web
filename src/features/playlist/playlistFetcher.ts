/**
 * Downloads an M3U playlist body (Android `M3uFetcher`). Web honesty: a
 * browser can neither set the `User-Agent` header nor read a provider that
 * sends no CORS headers, so the per-playlist/global User-Agent settings are
 * kept only for backup parity, and `proxied` routes the request through the
 * user's CORS proxy (Settings → General → Stream & CORS proxy) when one is
 * set. Every failure is a typed `PlaylistLoadFailure` (never a bare
 * `TypeError: Failed to fetch`), carried by `PlaylistLoadError` for callers
 * that only want the body and reported with its measured `FeedAttempt` for
 * the ones that diagnose.
 */
import { decodeText } from './feedBody';
import { type FeedAttempt, type FeedFetchOptions, fetchFeed, proxied } from './feedFetch';
import { bodyFailure, EMPTY_SHAPE, type PlaylistShape, shapeOf } from './playlistBodyShape';
import { httpStatus, INVALID_URL, PlaylistLoadError, type PlaylistLoadFailure } from './playlistLoadFailure';

export type FetchOptions = FeedFetchOptions;
export { proxied };
export type { FeedAttempt };

/** An absolute http(s) URL with a host (OkHttp's `toHttpUrlOrNull()`). */
export function parseFeedUrl(text: string): URL | null {
  try {
    const url = new URL(text.trim());
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '' ? url : null;
  } catch {
    return null;
  }
}

export type PlaylistFetch =
  | { ok: true; text: string; attempt: FeedAttempt; shape: PlaylistShape }
  | { ok: false; failure: PlaylistLoadFailure; attempt: FeedAttempt; shape: PlaylistShape };

const NO_ATTEMPT: FeedAttempt = {
  proxyConfigured: false,
  proxied: false,
  status: null,
  contentType: null,
  finalUrl: null,
  bytes: 0,
  elapsedMs: 0,
};

/**
 * Fetch + body check as ONE measured attempt: the typed cause of a failure
 * plus everything the diagnostics report prints. This is the path "Test
 * playlist", the wizard and "Update playlist" all run.
 */
export async function fetchPlaylist(url: string, options: FetchOptions = {}): Promise<PlaylistFetch> {
  if (parseFeedUrl(url) === null) {
    return { ok: false, failure: INVALID_URL, attempt: { ...NO_ATTEMPT }, shape: EMPTY_SHAPE };
  }
  const result = await fetchFeed(url, options);
  if (result.ok) return checkedBody(decodeText(result.body), result.attempt);
  return { ok: false, failure: result.failure, attempt: result.attempt, shape: EMPTY_SHAPE };
}

/** A 200 body judged: the M3U itself, or why it is not one. */
function checkedBody(text: string, attempt: FeedAttempt): PlaylistFetch {
  const shape = shapeOf(text);
  const failure = bodyFailure(text, shape, attempt.contentType);
  return failure === null ? { ok: true, text, attempt, shape } : { ok: false, failure, attempt, shape };
}

/** Returns the playlist body, or throws `PlaylistLoadError` carrying the typed cause. */
export async function fetchPlaylistText(url: string, options: FetchOptions = {}): Promise<string> {
  const result = await fetchPlaylist(url, options);
  if (!result.ok) throw new PlaylistLoadError(result.failure);
  return result.text;
}

/** Returns a response body as bytes (EPG documents may be gzip-compressed). */
export async function fetchBytes(url: string, what: string, options: FetchOptions = {}): Promise<Uint8Array> {
  const result = await fetchFeed(url, options);
  if (result.ok) return result.body;
  const status = result.attempt.status;
  throw new PlaylistLoadError(status === null ? result.failure : httpStatus(status), what);
}
