// The playback half of the report and the Stream-info overlay's rows — one
// wording for both, so what a viewer reads on the TV is exactly what lands
// in the pasted report.
import type { PlaybackSessionSummary } from './playbackSession';

const SOURCE_LABEL: Readonly<Record<PlaybackSessionSummary['source'], string>> = {
  'hls-level': 'hls.js level',
  'video-element': 'video element',
  unknown: 'unknown',
};

/** "1280 × 720" / "unknown". */
export function resolutionOf(session: PlaybackSessionSummary): string {
  return session.width > 0 && session.height > 0 ? `${session.width} × ${session.height}` : 'unknown';
}

/** "2.1 Mbps" / "not declared" (raw MPEG-TS declares no bitrate). */
export function bitrateOf(session: PlaybackSessionSummary): string {
  if (session.bitrate <= 0) return 'not declared';
  return `${Math.round(session.bitrate / 100_000) / 10} Mbps`;
}

export function firstFrameOf(session: PlaybackSessionSummary): string {
  return session.timeToFirstFrameMs === null ? 'no frame yet' : `${session.timeToFirstFrameMs} ms`;
}

/** The labelled rows the Stream-info overlay renders (and the report repeats). */
export function streamInfoRows(session: PlaybackSessionSummary): [string, string][] {
  return [
    ['Channel', `${session.channelNumber} ${session.channelName}`],
    ['Stream', session.streamUrl],
    ['Route', session.proxied ? 'Through the CORS proxy' : 'Direct'],
    ['Picture', `${resolutionOf(session)} (${SOURCE_LABEL[session.source]})`],
    ['Bitrate', bitrateOf(session)],
    ['First frame', firstFrameOf(session)],
    ['Stalls', String(session.stalls)],
    ['Dropped frames', String(session.droppedFrames)],
    ['Last error', session.lastError ?? 'none'],
  ];
}

/** The `-- playback --` block. */
export function playbackLines(session: PlaybackSessionSummary | null): string[] {
  if (session === null) return ['no channel played in this session'];
  return streamInfoRows(session).map(([label, value]) => `${label.toLowerCase()}: ${value}`);
}
