// The playlists the `/iffy/` catalog hands out: the channel list (one channel
// per catalog scenario, group "Iffy", so a real device can walk the whole
// catalog with CH+/CH−) and live HLS media playlists — a sliding 3-segment
// window whose newest segment is the one that became complete at `elapsed`.
// Segment URIs are ABSOLUTE: an acceptance scenario reaches a playlist through
// a rewritten request, and hls.js resolves relative URIs against the URL the
// browser believes it fetched. Mirrors `hls.py`.
import { keyframeOffsets, pcrPidOf } from '../tsRate.mjs';

export const WINDOW = 3;
export const SEGMENT_SEC = 2;

/** (channel name, profile text, stream file) — the same rows as the reference `hls.py` CHANNELS. */
export const CHANNELS = [
  ['Clean (burst)', 'clean', 'stream.ts'],
  ['Realtime pacing', 'realtime', 'stream.ts'],
  ['Realtime + 5 s preroll', 'realtime;preroll=5', 'stream.ts'],
  ['Slow ramp', 'slow-ramp', 'stream.ts'],
  ['Stall 5 s at 10 s', 'stall;at=10;for=5', 'stream.ts'],
  ['Stall 25 s at 10 s', 'stall;at=10;for=25', 'stream.ts'],
  ['Drop at 10 s', 'drop', 'stream.ts'],
  ['Reset at 10 s', 'reset', 'stream.ts'],
  ['Dead connection', 'dead', 'stream.ts'],
  ['Empty body', 'eof', 'stream.ts'],
  ['Slow TTFB 5 s', 'slow-ttfb', 'stream.ts'],
  ['503 once then OK', 'fail-first', 'stream.ts'],
  ['503 forever', 'fail-first;n=1000', 'stream.ts'],
  ['Redirect to edge', 'redirect+realtime', 'stream.ts'],
  ['Wrong content-type', 'wrong-type+realtime', 'stream.ts'],
  ['Unaligned TS', 'unaligned+realtime', 'stream.ts'],
  ['Shield provider (all three)', 'redirect+wrong-type+unaligned+realtime', 'stream.ts'],
  ['Starve 0.7x', 'starve', 'stream.ts'],
  ['HLS clean', 'clean', 'index.m3u8'],
  ['HLS segment 404', 'hls-404', 'index.m3u8'],
  ['HLS stale 15 s', 'hls-stale', 'index.m3u8'],
  ['HLS stall 25 s', 'stall;at=4;for=25', 'index.m3u8'],
];

export function playlistM3u(base) {
  const lines = ['#EXTM3U'];
  CHANNELS.forEach(([name, profile, stream], index) => {
    const n = index + 1;
    lines.push(`#EXTINF:-1 tvg-id="iffy${n}" tvg-chno="${n}" group-title="Iffy",${name}`);
    lines.push(`${base}/iffy/${profile}/${stream}`);
  });
  return `${lines.join('\n')}\n`;
}

/**
 * The TS source cut at its video keyframes (the catalog source is encoded with a SEGMENT_SEC GOP), so
 * every segment is decodable from its first byte — hls.js hands a mid-GOP slice to the decoder and
 * Chromium answers PIPELINE_ERROR_DECODE. Segments wrap around the file.
 */
export function segmenter(data) {
  const starts = keyframeOffsets(data, pcrPidOf(data));
  if (starts.length === 0) throw new Error('catalog source carries no keyframes');
  const bounds = starts[0] === 0 ? starts : [0, ...starts];
  const count = bounds.length;
  return {
    count,
    segment: (index) => {
      const i = index % count;
      return data.subarray(bounds[i], bounds[i + 1] ?? data.length);
    },
  };
}

/**
 * A live media playlist whose newest segment became complete at `elapsedSec`; segment URIs are
 * absolute. The window is full from the first request — a brand-new one-segment playlist makes
 * hls.js wait ~7 s for its three-segment live-sync depth before it appends anything (measured
 * 2026-12-04); a real provider's playlist is never that young. Segments wrap around the source
 * every `count`, and the wrap is a real timestamp jump backwards, so it is declared
 * (`#EXT-X-DISCONTINUITY`) — hls.js otherwise appends the wrapped media a minute behind the
 * playhead and the stream starves at the edge.
 */
export function mediaPlaylist(elapsedSec, segmentBase, count) {
  const newest = Math.floor(elapsedSec / SEGMENT_SEC) + WINDOW - 1;
  const first = Math.max(0, newest - WINDOW + 1);
  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${SEGMENT_SEC}`,
    `#EXT-X-MEDIA-SEQUENCE:${first}`,
    `#EXT-X-DISCONTINUITY-SEQUENCE:${Math.floor(first / count)}`,
  ];
  for (let seq = first; seq <= newest; seq += 1) {
    if (seq > first && seq % count === 0) lines.push('#EXT-X-DISCONTINUITY');
    lines.push(`#EXTINF:${SEGMENT_SEC.toFixed(1)},`, `${segmentBase}/seg-${seq}.ts`);
  }
  return `${lines.join('\n')}\n`;
}
