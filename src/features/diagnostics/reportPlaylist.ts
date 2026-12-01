// The playlist half of the report: what the request did and what came back.
// Every URL and every quoted body line goes through `redactUrl` /
// `redactLine` first — an M3U's first lines are exactly where an Xtream
// `username`/`password` pair lives.
import { failureDetail } from '@/features/playlist/playlistFailureCopy';
import { firstLineOf } from '@/features/playlist/playlistBodyShape';
import type { PlaylistTestResult } from './playlistTest';
import { redactLine, redactUrl } from './redactUrl';

function yesNo(value: boolean): string {
  return value ? 'yes' : 'no';
}

function requestLines(result: PlaylistTestResult): string[] {
  const { attempt } = result;
  return [
    `source URL: ${redactUrl(result.url)}`,
    `final URL: ${redactUrl(attempt.finalUrl)}`,
    `request: ${attempt.proxied ? 'proxied' : 'direct'}`,
    `proxy available for this URL: ${yesNo(attempt.proxyConfigured)}`,
    `HTTP status: ${attempt.status ?? 'no response'}`,
    `content-type: ${attempt.contentType ?? 'none'}`,
    `bytes: ${attempt.bytes}`,
    `elapsed: ${attempt.elapsedMs} ms`,
  ];
}

function bodyLines(result: PlaylistTestResult): string[] {
  const quoted = result.shape.firstLines.map((line, index) => `  ${index + 1} | ${redactLine(line)}`);
  return [
    `#EXTM3U present: ${yesNo(result.shape.hasHeader)}`,
    `EXTINF count: ${result.shape.extinfCount}`,
    `channels parsed: ${result.channels}`,
    `groups: ${result.groups}`,
    `url-tvg present: ${yesNo(result.epgUrl !== null)}`,
    `first lines (${quoted.length}):`,
    ...(quoted.length === 0 ? ['  (none)'] : quoted),
  ];
}

/** The `-- playlist --` block; a URL nobody has tested yet says so. */
export function playlistLines(result: PlaylistTestResult | null): string[] {
  if (result === null) return ['not tested yet — run "Test playlist"'];
  return [
    ...requestLines(result),
    ...bodyLines(result),
    `failure: ${result.failure === null ? 'none' : failureDetail(result.failure)}`,
  ];
}

/** The short on-screen panel the "Test playlist" row shows (one fact per row). */
export function testPanelLines(result: PlaylistTestResult): string[] {
  const { attempt } = result;
  const verdict =
    result.failure === null
      ? `Loaded ${result.channels} channels in ${result.groups} groups`
      : `Failed — ${failureDetail(result.failure)}`;
  return [
    verdict,
    `${attempt.proxied ? 'Through the CORS proxy' : 'Direct request'} · ${attempt.elapsedMs} ms · ${attempt.bytes} bytes`,
    `HTTP ${attempt.status ?? '—'} · ${attempt.contentType ?? 'no content type'}`,
    `#EXTM3U ${yesNo(result.shape.hasHeader)} · EXTINF ${result.shape.extinfCount} · url-tvg ${yesNo(result.epgUrl !== null)}`,
    `First line: ${redactLine(firstLineOf(result.shape)) || '(empty body)'}`,
  ];
}
