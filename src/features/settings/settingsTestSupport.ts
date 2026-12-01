import { ChannelRepository } from '@/core/db/channelRepository';
import { EpgSourceRepository } from '@/core/db/epgSourceRepository';
import { PlaylistRepository } from '@/core/db/playlistRepository';
import { RecordingRepository } from '@/core/db/recordingRepository';
import { ReminderRepository } from '@/core/db/reminderRepository';
import type { TellyDb } from '@/core/db/tellyDb';
import { VodRepository } from '@/core/db/vodRepository';
import { MemoryKeyValueStore } from '@/core/kv/memoryKeyValueStore';
import { ParentalControls } from '@/core/settings/parentalControls';
import { SettingsRepository } from '@/core/settings/settingsRepository';
import {
  createDiagnosticsService,
  DiagnosticsStore,
  type DiagnosticsService,
  type PlaylistTestResult,
} from '@/features/diagnostics';
import { SettingsBackupManager } from './backup/settingsBackup';
import { type SettingsCallbacks, type SettingsDeps, noopCallbacks } from './settingsDeps';

/** A settings graph over an isolated database + in-memory settings (unit-test wiring). */
export function fakeDeps(db: TellyDb, overrides: Partial<SettingsDeps> = {}): SettingsDeps {
  const settings = new SettingsRepository(new MemoryKeyValueStore());
  const playlists = new PlaylistRepository(db);
  const callbacks: SettingsCallbacks = { ...noopCallbacks };
  return {
    settings,
    parental: new ParentalControls(settings),
    playlists,
    epgSources: new EpgSourceRepository(db),
    reminders: new ReminderRepository(db),
    channels: new ChannelRepository(db),
    vod: new VodRepository(db),
    recordings: new RecordingRepository(db),
    backup: new SettingsBackupManager(settings, playlists, () => 1_000),
    updatePlaylist: async () => null,
    updateEpgNow: async () => 1,
    changePlaylistUrl: async () => true,
    clearSearchHistory: (): void => undefined,
    diagnostics: fakeDiagnostics(),
    versionName: '1.2.3',
    callbacks,
    ...overrides,
  };
}

/** A diagnostics service over an isolated store whose test always "loads" a 1-channel playlist. */
export function fakeDiagnostics(
  test: (url: string) => Promise<PlaylistTestResult> = (url) => Promise.resolve(fakeTestResult(url)),
): DiagnosticsService {
  return createDiagnosticsService({
    store: new DiagnosticsStore(),
    test,
    now: () => 1_000,
    build: { version: '1.2.3', commit: 'abc1234' },
    userAgent: 'vitest',
    origin: 'http://127.0.0.1',
    proxyConfigured: () => false,
    epgStatus: () => Promise.resolve('never fetched'),
    session: () => null,
    clipboard: { writeText: () => Promise.resolve() },
  });
}

/** A green test result for `url` (one channel, one group, direct request). */
export function fakeTestResult(url: string): PlaylistTestResult {
  return {
    url,
    attempt: {
      proxyConfigured: false,
      proxied: false,
      status: 200,
      contentType: 'audio/x-mpegurl',
      finalUrl: url,
      bytes: 64,
      elapsedMs: 12,
    },
    shape: { hasHeader: true, extinfCount: 1, firstLines: ['#EXTM3U', '#EXTINF:-1,A', 'http://s/a.ts'] },
    channels: 1,
    groups: 1,
    epgUrl: 'http://e',
    failure: null,
    atMs: 1_000,
  };
}

/** Resolves once every queued microtask has run (async controller actions). */
export function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
