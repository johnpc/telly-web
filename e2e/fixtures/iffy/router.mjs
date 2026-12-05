// `/iffy/<profile>/<stream>`: the fault catalog of docs/stream-resilience.md
// (telly-iffy) served natively by the hermetic fixture server, so the
// @stream-resilience leg reproduces a misbehaving provider without a network.
//   /iffy/playlist.m3u            one channel per catalog scenario
//   /iffy/<profile>/stream.ts     progressive MPEG-TS through the profile — a LIVE PIPE:
//                                 chunked, no Content-Length, Range ignored, closed when done
//   /iffy/<profile>/index.m3u8    live HLS (sliding 3-segment window) through the profile
//   /iffy/<profile>/seg-<n>.ts    HLS segments (finite, with a length)
//   /reset                        clears fail-first counters and the HLS clocks
// Conformant when `tools/iffy-stream/conformance.py http://127.0.0.1:8090` passes.
// No TLS listener: `redirect;scheme=https` emits the Location it is asked for
// but nothing answers it here (the relay follows redirects server-side anyway).
import { parseProfile, ProfileError } from './profiles.mjs';
import { mediaPlaylist, playlistM3u, segmenter } from './hls.mjs';
import { writePaced } from './pacing.mjs';

const TS_TYPE = 'video/mp2t';
const M3U8_TYPE = 'application/vnd.apple.mpegurl';

/** Cross-connection memory: fail-first counters and HLS playlist clocks. */
function createState() {
  const failed = new Map();
  const hlsStarted = new Map();
  return {
    reset: () => {
      failed.clear();
      hlsStarted.clear();
    },
    /** True (and counts it) while fewer than `n` requests for `key` have failed. */
    shouldFail: (key, n) => {
      const seen = failed.get(key) ?? 0;
      if (seen >= n) return false;
      failed.set(key, seen + 1);
      return true;
    },
    /** Seconds since this profile's HLS playlist was first asked for. */
    hlsClock: (key, now) => {
      if (!hlsStarted.has(key)) hlsStarted.set(key, now);
      return (now - hlsStarted.get(key)) / 1000;
    },
  };
}

function sendText(res, status, text, type) {
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-cache',
  });
  res.end(text);
  return true;
}

/** `data` = the TS bytes of the source channel, `bytesPerSec` its real-time rate. */
export function createIffy(data, bytesPerSec) {
  const state = createState();
  const segments = segmenter(data);
  const baseOf = (req) => `http://${req.headers.host ?? '127.0.0.1'}`;

  function redirect(req, res, profile) {
    const hops = profile.num('redirect', 'hops');
    const rest =
      hops <= 1 ? profile.without('redirect') : profile.text().replace(`hops=${hops}`, `hops=${hops - 1}`);
    const host = (req.headers.host ?? '127.0.0.1').split(':')[0];
    const port = (req.headers.host ?? '').split(':')[1] ?? '80';
    res.writeHead(302, {
      Location: `${profile.get('redirect', 'scheme')}://${host}:${port}/iffy/${rest}/stream.ts`,
      'Content-Length': 0,
    });
    res.end();
  }

  /** Headers, then the body as the profile dictates; `dead` sends headers and nothing else, ever. */
  function streamBody(res, profile) {
    if (profile.has('eof')) return sendText(res, 200, '', TS_TYPE);
    res.writeHead(200, {
      'Content-Type': profile.has('wrong-type') ? profile.get('wrong-type', 'type') : TS_TYPE,
      'Cache-Control': 'no-cache',
      Connection: 'close',
    });
    res.flushHeaders();
    if (profile.has('dead')) return undefined;
    const offset = profile.has('unaligned') ? profile.num('unaligned', 'offset') : 0;
    const body = data.subarray(offset);
    if (!profile.paced) return res.end(body);
    writePaced(res, body, bytesPerSec, profile, offset);
  }

  function serveStream(req, res, profile) {
    if (profile.has('redirect')) return redirect(req, res, profile);
    if (!profile.has('slow-ttfb')) return streamBody(res, profile);
    const timer = setTimeout(() => streamBody(res, profile), profile.num('slow-ttfb', 'ms'));
    res.on('close', () => clearTimeout(timer));
  }

  function servePlaylist(req, res, profile) {
    let elapsed = state.hlsClock(profile.text(), Date.now());
    if (profile.has('hls-stale')) {
      const at = profile.num('hls-stale', 'at');
      const held = profile.num('hls-stale', 'for');
      elapsed = elapsed < at + held ? Math.min(elapsed, at) : elapsed - held;
    }
    sendText(
      res,
      200,
      mediaPlaylist(elapsed, `${baseOf(req)}/iffy/${profile.text()}`, segments.count),
      M3U8_TYPE,
    );
  }

  function serveSegment(res, profile, seq) {
    if (profile.has('hls-404') && seq === profile.num('hls-404', 'seq')) {
      if (state.shouldFail(`${profile.text()}/seg-${seq}`, 1))
        return sendText(res, 404, 'hls-404\n', 'text/plain');
    }
    const body = segments.segment(seq);
    res.writeHead(200, {
      'Content-Type': TS_TYPE,
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
    });
    if (!profile.paced) return res.end(body);
    writePaced(res, body, bytesPerSec, profile);
  }

  function serve(req, res, profile, name) {
    const key = `${profile.text()}/${name}`;
    if (profile.has('fail-first') && state.shouldFail(key, profile.num('fail-first', 'n'))) {
      return sendText(res, profile.num('fail-first', 'status'), 'fail-first\n', 'text/plain');
    }
    if (name === 'stream.ts') return serveStream(req, res, profile);
    if (name === 'index.m3u8') return servePlaylist(req, res, profile);
    const segment = /^seg-(\d+)\.ts$/.exec(name);
    if (segment !== null) return serveSegment(res, profile, Number(segment[1]));
    res.writeHead(404).end();
  }

  /** True when the request was for the catalog and has been answered. */
  return function handle(req, res, pathname) {
    if (pathname === '/reset') {
      state.reset();
      return sendText(res, 200, 'reset\n', 'text/plain');
    }
    if (pathname === '/iffy/playlist.m3u')
      return !!sendText(res, 200, playlistM3u(baseOf(req)), 'audio/x-mpegurl');
    const parts = pathname.split('/');
    if (parts.length !== 4 || parts[1] !== 'iffy') return false;
    try {
      serve(req, res, parseProfile(decodeURIComponent(parts[2])), parts[3]);
    } catch (error) {
      if (!(error instanceof ProfileError)) throw error;
      sendText(res, 400, `${error.message}\n`, 'text/plain');
    }
    return true;
  };
}
