// Misbehaving PLAYLIST providers (the @playlist-diagnostics leg): real IPTV
// failures a static file cannot express. `/control/break` flips the flaky
// playlist from working to 403 so a scenario can prove the stored "last load
// failure" the way a provider actually produces it: it worked when the
// playlist was added, and stopped working later. Stream-level faults live in
// `./iffy/` (the cross-client fault catalog).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

let flakyBroken = false;

/** A playlist URL shaped like an Xtream credential path, so redaction is provable. */
const CREDENTIAL_PATH = '/live/johnny/s3cret/1.m3u';

const FORBIDDEN = { status: 403, type: 'text/plain', body: () => 'Forbidden' };

function brokenTable(root) {
  const m3u = () => readFileSync(join(root, 'playlist.m3u'));
  return {
    '/broken/403.m3u': FORBIDDEN,
    '/broken/login.m3u': {
      status: 200,
      type: 'text/html',
      body: () => '<!DOCTYPE html>\n<html><body>Please log in</body></html>\n',
    },
    '/broken/empty.m3u': { status: 200, type: 'audio/x-mpegurl', body: () => '' },
    '/broken/no-channels.m3u': { status: 200, type: 'audio/x-mpegurl', body: () => '#EXTM3U\n' },
    '/flaky/playlist.m3u': {
      status: 200,
      type: 'audio/x-mpegurl',
      body: () => m3u(),
      broken: () => flakyBroken,
    },
    [CREDENTIAL_PATH]: { status: 200, type: 'audio/x-mpegurl', body: () => m3u() },
  };
}

/** Routes the misbehaving playlists under `root`; `serve` is true when it answered the request. */
export function misbehavingProviders(root) {
  const table = brokenTable(root);
  return {
    serve(pathname, res) {
      if (pathname === '/control/break') {
        flakyBroken = true;
        return !!res.writeHead(200, { 'Content-Type': 'text/plain' }).end('broken');
      }
      const fixture = table[pathname];
      if (fixture === undefined) return false;
      const answer = fixture.broken?.() ? FORBIDDEN : fixture;
      res.writeHead(answer.status, { 'Content-Type': answer.type });
      res.end(answer.body());
      return true;
    },
  };
}

/** `/nocors/<file>`: the same file with NO CORS headers — a browser-blocked provider. */
export function withoutCors(pathname, res) {
  if (!pathname.startsWith('/nocors/')) return null;
  for (const header of [
    'Access-Control-Allow-Origin',
    'Access-Control-Allow-Headers',
    'Access-Control-Expose-Headers',
  ]) {
    res.removeHeader(header);
  }
  return pathname.slice('/nocors'.length);
}
