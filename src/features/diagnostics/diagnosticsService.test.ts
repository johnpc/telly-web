import { describe, expect, it, vi } from 'vitest';
import { httpStatus } from '@/features/playlist/playlistLoadFailure';
import { appBuild } from './appBuild';
import { copyMessage } from './clipboardCopy';
import { createDiagnosticsService, type DiagnosticsEnv } from './diagnosticsService';
import { DiagnosticsStore, isTesting, resultFor } from './diagnosticsState';
import { PlaybackSessionStore, emptySession } from './playbackSession';
import type { PlaylistTestResult } from './playlistTest';

const URL_A = 'http://p/a.m3u';

function resultFor403(url: string): PlaylistTestResult {
  return {
    url,
    attempt: {
      proxyConfigured: false,
      proxied: false,
      status: 403,
      contentType: null,
      finalUrl: url,
      bytes: 0,
      elapsedMs: 3,
    },
    shape: { hasHeader: false, extinfCount: 0, firstLines: [] },
    channels: 0,
    groups: 0,
    epgUrl: null,
    failure: httpStatus(403),
    atMs: 5,
  };
}

function env(overrides: Partial<DiagnosticsEnv> = {}): DiagnosticsEnv {
  return {
    store: new DiagnosticsStore(),
    test: (url) => Promise.resolve(resultFor403(url)),
    now: () => 1_700_000_000_000,
    build: { version: '0.1.0', commit: 'abc1234' },
    userAgent: 'vitest',
    origin: 'http://127.0.0.1',
    proxyConfigured: () => false,
    epgStatus: () => Promise.resolve('never fetched'),
    session: () => null,
    clipboard: { writeText: () => Promise.resolve() },
    ...overrides,
  };
}

describe('diagnosticsService', () => {
  it('walks Idle → Testing → Tested and keeps the result per playlist', async () => {
    const deps = env();
    const service = createDiagnosticsService(deps);
    expect(deps.store.test.value.kind).toBe('Idle');
    const pending = service.runTest(URL_A);
    expect(isTesting(deps.store.test.value, URL_A)).toBe(true);
    await pending;
    expect(resultFor(deps.store.test.value, URL_A)?.failure).toEqual(httpStatus(403));
    expect(resultFor(deps.store.test.value, 'http://other')).toBeNull();
  });

  it('copies the report, reporting what the clipboard did', async () => {
    const writeText = vi.fn((text: string) => Promise.resolve(text).then(() => undefined));
    const deps = env({ clipboard: { writeText } });
    await createDiagnosticsService(deps).copyReport(URL_A);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0]?.[0]).toContain('HTTP status: 403');
    expect(deps.store.copy.value).toEqual({ kind: 'Copied' });
    expect(copyMessage(deps.store.copy.value)).toBe('Copied to the clipboard.');
  });

  it('tests the playlist first when the report is asked for before any test', async () => {
    const test = vi.fn((url: string) => Promise.resolve(resultFor403(url)));
    const deps = env({ test });
    const service = createDiagnosticsService(deps);
    await service.copyReport(URL_A);
    expect(test).toHaveBeenCalledTimes(1);
    // A second copy reuses the result already in the store.
    await service.copyReport(URL_A);
    expect(test).toHaveBeenCalledTimes(1);
  });

  it('falls back to the on-screen report when the clipboard refuses', async () => {
    const deps = env({ clipboard: { writeText: () => Promise.reject(new Error('not allowed')) } });
    await createDiagnosticsService(deps).copyReport(URL_A);
    expect(deps.store.copy.value).toEqual({ kind: 'Unavailable', reason: 'not allowed' });
    expect(copyMessage(deps.store.copy.value)).toContain('read the report below');
  });

  it('reports the last playback session and the running build', async () => {
    const sessions = new PlaybackSessionStore();
    sessions.set(emptySession(7, 'Sports', 'http://p/live/***/***/7.ts', true, 0));
    const service = createDiagnosticsService(env({ session: () => sessions.last }));
    const lines = await service.reportLines(URL_A);
    expect(lines).toContain('channel: 7 Sports');
    expect(lines).toContain('route: Through the CORS proxy');
    expect(lines).toContain('not tested yet — run "Test playlist"');
    expect(appBuild({}).commit).toBe('dev');
    expect(appBuild({ VITE_APP_VERSION: 'deadbeef' }).commit).toBe('deadbeef');
    expect(typeof appBuild().version).toBe('string');
  });
});
