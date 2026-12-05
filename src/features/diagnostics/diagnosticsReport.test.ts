import { describe, expect, it } from 'vitest';
import { httpStatus, notAPlaylist } from '@/features/playlist/playlistLoadFailure';
import { buildDiagnosticsReport, diagnosticsLines, type DiagnosticsInput } from './diagnosticsReport';
import type { PlaybackSessionSummary } from './playbackSession';
import type { PlaylistTestResult } from './playlistTest';
import { testPanelLines } from './reportPlaylist';

const SECRET_URL = 'http://provider.tv:8080/live/johnny/s3cret/1234.m3u?username=johnny&password=s3cret';

const result: PlaylistTestResult = {
  url: SECRET_URL,
  attempt: {
    proxyConfigured: true,
    proxied: true,
    status: 403,
    contentType: 'text/html',
    finalUrl: 'http://provider.tv:8080/live/johnny/s3cret/1234.m3u',
    bytes: 512,
    elapsedMs: 254,
  },
  shape: {
    hasHeader: false,
    extinfCount: 0,
    firstLines: ['<!DOCTYPE html>', 'http://provider.tv/live/johnny/s3cret/9.ts'],
  },
  channels: 0,
  groups: 0,
  epgUrl: null,
  failure: httpStatus(403),
  atMs: 1_700_000_000_000,
};

const session: PlaybackSessionSummary = {
  channelNumber: 1,
  channelName: 'News One',
  streamUrl: 'http://provider.tv/live/***/***/1.ts',
  proxied: false,
  source: 'hls-level',
  width: 1280,
  height: 720,
  bitrate: 2_100_000,
  timeToFirstFrameMs: 6_900,
  stalls: 1,
  droppedFrames: 4,
  sourceRate: null,
  lastError: 'networkError/fragLoadError',
  startedAtMs: 1_700_000_000_000,
};

const input: DiagnosticsInput = {
  nowIso: '2026-12-01T14:03:22.000Z',
  version: '0.1.0',
  commit: 'abc1234',
  userAgent: 'Mozilla/5.0 (Web0S; Linux/SmartTV)',
  origin: 'https://telly.jpc.io',
  playlist: result,
  epgStatus: 'never fetched',
  session,
  proxyConfigured: true,
};

describe('diagnosticsReport', () => {
  it('names the build, the browser and every measured fact', () => {
    const text = buildDiagnosticsReport(input);
    expect(text).toContain('app: 0.1.0 (commit abc1234)');
    expect(text).toContain('user agent: Mozilla/5.0 (Web0S; Linux/SmartTV)');
    expect(text).toContain('origin: https://telly.jpc.io');
    expect(text).toContain('time: 2026-12-01T14:03:22.000Z');
    expect(text).toContain('CORS proxy configured: yes');
    expect(text).toContain('HTTP status: 403');
    expect(text).toContain('content-type: text/html');
    expect(text).toContain('bytes: 512');
    expect(text).toContain('elapsed: 254 ms');
    expect(text).toContain('request: proxied');
    expect(text).toContain('#EXTM3U present: no');
    expect(text).toContain('EXTINF count: 0');
    expect(text).toContain('channels parsed: 0');
    expect(text).toContain('url-tvg present: no');
    expect(text).toContain('failure: HTTP_STATUS 403');
    expect(text).toContain('last status: never fetched');
    expect(text.endsWith('\n')).toBe(true);
  });

  it('redacts every credential, in the URLs and in the quoted body lines', () => {
    const text = buildDiagnosticsReport(input);
    expect(text).not.toContain('johnny');
    expect(text).not.toContain('s3cret');
    expect(text).toContain('source URL: http://provider.tv:8080/live/***/***/1234.m3u?username=***');
    expect(text).toContain('1 | <!DOCTYPE html>');
    expect(text).toContain('2 | http://provider.tv/live/***/***/9.ts');
  });

  it('carries the last playback session', () => {
    const text = buildDiagnosticsReport(input);
    expect(text).toContain('channel: 1 News One');
    expect(text).toContain('picture: 1280 × 720 (hls.js level)');
    expect(text).toContain('bitrate: 2.1 Mbps');
    expect(text).toContain('first frame: 6900 ms');
    expect(text).toContain('stalls: 1');
    expect(text).toContain('dropped frames: 4');
    expect(text).toContain('last error: networkError/fragLoadError');
    expect(text).toContain('route: Direct');
  });

  it('says plainly when there is nothing to report yet', () => {
    const lines = diagnosticsLines({ ...input, playlist: null, session: null, proxyConfigured: false });
    expect(lines).toContain('not tested yet — run "Test playlist"');
    expect(lines).toContain('no channel played in this session');
    expect(lines).toContain('CORS proxy configured: no');
  });

  it('describes a response with no body and no failure in the panel', () => {
    const green: PlaylistTestResult = {
      ...result,
      shape: { hasHeader: true, extinfCount: 31, firstLines: ['#EXTM3U'] },
      channels: 31,
      groups: 6,
      epgUrl: 'http://e',
      failure: null,
      attempt: { ...result.attempt, proxied: false, status: 200, contentType: null },
    };
    expect(testPanelLines(green)[0]).toBe('Loaded 31 channels in 6 groups');
    expect(testPanelLines(green)[1]).toContain('Direct request');
    expect(testPanelLines(green)[2]).toContain('no content type');
    expect(testPanelLines(green)[3]).toBe('#EXTM3U yes · EXTINF 31 · url-tvg yes');
    expect(testPanelLines(result)[0]).toBe('Failed — HTTP_STATUS 403');
    const empty: PlaylistTestResult = {
      ...result,
      shape: { hasHeader: false, extinfCount: 0, firstLines: [] },
      failure: notAPlaylist(null, ''),
    };
    expect(testPanelLines(empty)[4]).toBe('First line: (empty body)');
    expect(diagnosticsLines({ ...input, playlist: empty })).toContain('  (none)');
  });
});
