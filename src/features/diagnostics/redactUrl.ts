// Redaction, applied to EVERY URL and body line a diagnostics report
// prints. A report is written to be pasted into a GitHub issue or a chat, so
// it may never carry the credentials an IPTV URL is made of: the Xtream
// shape is literally `scheme://host:port/[kind]/<username>/<password>/<id>`
// and the M3U shape is `get.php?username=…&password=…`. What survives is the
// SHAPE — scheme, host, port, how many path segments, which query keys —
// because that is what a diagnosis needs.

export const REDACTED = '***';

/** Query keys whose value is a secret wherever it appears. */
const SECRET_KEYS = /user|name|pass|pwd|token|key|auth|sig|secret|session|mac|serial/i;

/** Path segments that name a kind of feed rather than a credential. */
const PATH_KEYWORDS = new Set([
  'live',
  'movie',
  'movies',
  'series',
  'timeshift',
  'streaming',
  'stream',
  'hls',
  'play',
  'playlist',
  'iptv',
  'get.php',
  'player_api.php',
  'panel_api.php',
  'xmltv.php',
]);

function redactQuery(url: URL): void {
  for (const key of [...url.searchParams.keys()]) {
    if (SECRET_KEYS.test(key)) url.searchParams.set(key, REDACTED);
  }
}

/**
 * Every middle segment of a path with three or more segments is treated as a
 * credential unless it names a kind of feed: that is exactly the Xtream
 * `/live/<user>/<pass>/<id>` shape, and treating an unknown segment as a
 * secret is the safe direction to be wrong in.
 */
function redactPath(url: URL): void {
  const segments = url.pathname.split('/').filter((segment) => segment !== '');
  if (segments.length < 3) return;
  const kept = segments.map((segment, index) =>
    index === segments.length - 1 || PATH_KEYWORDS.has(segment.toLowerCase()) ? segment : REDACTED,
  );
  url.pathname = `/${kept.join('/')}`;
}

/** An http(s) URL, or null — `new URL('user:secret')` parses as a scheme, so the scheme is checked. */
function httpUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/**
 * The printable form of `raw`: credentials in the userinfo, the Xtream path
 * and the usual query keys replaced by `***`. Anything that is not an
 * http(s) URL is reported as `<not a URL>` rather than echoed, so a secret
 * pasted into the wrong field cannot leak through this path either.
 */
export function redactUrl(raw: string | null): string {
  if (raw === null || raw.trim() === '') return 'none';
  const url = httpUrl(raw.trim());
  if (url === null) return '<not a URL>';
  if (url.username !== '') url.username = REDACTED;
  if (url.password !== '') url.password = REDACTED;
  redactPath(url);
  redactQuery(url);
  return url.toString();
}

/** Any URL inside a playlist line (`#EXTINF` attributes, a stream URL) redacted in place. */
export function redactLine(line: string): string {
  return line.replace(/https?:\/\/[^\s"']+/gi, (match) => redactUrl(match));
}
