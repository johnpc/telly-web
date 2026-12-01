import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TellyDb } from '@/core/db/tellyDb';
import { httpStatus } from '@/features/playlist/playlistLoadFailure';
import { freshDb } from '@/test/dbFixtures';
import {
  playlistDiagnosticsRows,
  playlistReportRows,
  playlistTestRows,
  stampLabel,
} from './rows/diagnosticsRows';
import { RowIds } from './rowIds';
import { SettingsController } from './settingsController';
import { EMPTY_FEEDS } from './settingsFeeds';
import { diagnosticsUrl, runDiagnosticsAction } from './settingsDiagnosticsActions';
import { fakeDeps, fakeDiagnostics, fakeTestResult, flush } from './settingsTestSupport';

const URL_A = 'http://p/a.m3u';

describe('settings diagnostics actions', () => {
  let db: TellyDb;
  let c: SettingsController;
  beforeEach(() => {
    db = freshDb();
    c = new SettingsController(fakeDeps(db));
  });

  it('"Test playlist" pushes its pane and runs the real load path at once', async () => {
    c.push({ kind: 'PlaylistDetail', url: URL_A });
    c.activate(RowIds.PLAYLIST_TEST);
    expect(c.state.panes.at(-1)).toEqual({ kind: 'PlaylistTest', url: URL_A });
    expect(c.deps.diagnostics.store.test.value).toEqual({ kind: 'Testing', url: URL_A });
    await flush();
    expect(c.deps.diagnostics.store.test.value.kind).toBe('Tested');
  });

  it('"Copy diagnostics report" pushes the report pane and copies', async () => {
    c.push({ kind: 'PlaylistDetail', url: URL_A });
    c.activate(RowIds.PLAYLIST_DIAGNOSTICS);
    expect(c.state.panes.at(-1)).toEqual({ kind: 'PlaylistReport', url: URL_A });
    await flush();
    expect(c.deps.diagnostics.store.copy.value).toEqual({ kind: 'Copied' });
  });

  it('runs again and re-copies from inside the panes', async () => {
    const test = vi.fn((url: string) => Promise.resolve(fakeTestResult(url)));
    const deps = fakeDeps(db, { diagnostics: fakeDiagnostics(test) });
    const d = new SettingsController(deps);
    d.push({ kind: 'PlaylistTest', url: URL_A });
    expect(diagnosticsUrl(d)).toBe(URL_A);
    d.activate(RowIds.DIAGNOSTICS_RUN);
    await flush();
    expect(test).toHaveBeenCalledTimes(1);
    d.push({ kind: 'PlaylistReport', url: URL_A });
    d.activate(RowIds.DIAGNOSTICS_COPY);
    await flush();
    expect(deps.diagnostics.store.copy.value.kind).toBe('Copied');
  });

  it('a report line row is inert, and nothing happens outside a playlist pane', () => {
    expect(diagnosticsUrl(c)).toBeNull();
    expect(runDiagnosticsAction(c, RowIds.PLAYLIST_TEST)).toBe(false);
    c.push({ kind: 'PlaylistReport', url: URL_A });
    expect(runDiagnosticsAction(c, `${RowIds.DIAGNOSTICS_LINE_PREFIX}3`)).toBe(true);
    expect(runDiagnosticsAction(c, 'something.else')).toBe(false);
  });

  it('renders the stored failure, the result panel and the report rows', async () => {
    const health = {
      url: URL_A,
      lastFailure: httpStatus(403),
      lastFailureAtMs: 1_700_000_000_000,
      epg: { kind: 'NeverFetched' } as const,
    };
    const rows = playlistDiagnosticsRows(health);
    expect(rows.map((row) => row.id)).toContain(RowIds.PLAYLIST_TEST);
    expect(JSON.stringify(rows)).toContain('HTTP 403 from provider');
    expect(playlistDiagnosticsRows(undefined)).toHaveLength(3);
    expect(playlistDiagnosticsRows({ ...health, lastFailure: null })).toHaveLength(3);
    expect(stampLabel(0)).toBe('unknown time');
    expect(stampLabel(1_700_000_000_000)).toMatch(/2023/);

    const idle = playlistTestRows(URL_A, EMPTY_FEEDS.diagnostics);
    expect(JSON.stringify(idle)).toContain('Not tested yet');
    const testing = playlistTestRows(URL_A, {
      ...EMPTY_FEEDS.diagnostics,
      state: { kind: 'Testing', url: URL_A },
    });
    expect(JSON.stringify(testing)).toContain('Testing the playlist…');
    const tested = playlistTestRows(URL_A, {
      ...EMPTY_FEEDS.diagnostics,
      state: { kind: 'Tested', url: URL_A, result: fakeTestResult(URL_A) },
    });
    expect(JSON.stringify(tested)).toContain('Loaded 1 channels in 1 groups');

    const building = playlistReportRows(EMPTY_FEEDS.diagnostics, null);
    expect(JSON.stringify(building)).toContain('Building the report…');
    const built = playlistReportRows(
      { ...EMPTY_FEEDS.diagnostics, reportLines: ['telly-web diagnostics report', ''] },
      'Copied to the clipboard.',
    );
    // Every report line is focusable so the D-pad can scroll the whole report.
    expect(built.filter((row) => row.id.startsWith(RowIds.DIAGNOSTICS_LINE_PREFIX))).toHaveLength(2);
    expect(JSON.stringify(built)).toContain('Copied to the clipboard.');
    await flush();
  });
});
