// The production `DiagnosticsService`: the real load path, the real clock,
// this browser's user agent and origin, the playlist row's EPG stamps and
// the last recorded playback session. The stream URL in the report is
// redacted here — the recorder is handed a redacted URL in the first place,
// so no raw credential ever reaches the store either.
import { playlistRepository, type PlaylistRepository } from '@/core/db/playlistRepository';
import type { SettingsRepository } from '@/core/settings/settingsRepository';
import { TellySettings } from '@/core/settings/tellySettings';
import { epgFreshnessOf } from '@/features/epg/epgFreshness';
import { appBuild } from './appBuild';
import { createDiagnosticsService, type DiagnosticsEnv, type DiagnosticsService } from './diagnosticsService';
import { diagnosticsStore } from './diagnosticsState';
import { playbackSessions } from './playbackSession';
import { runPlaylistTest } from './playlistTest';
import { epgStatusLine } from './reportEpg';

/** The EPG line for the stored playlist at `url` ("unknown playlist" when it is gone). */
export async function playlistEpgStatus(url: string, playlists: PlaylistRepository): Promise<string> {
  const row = await playlists.byUrl(url);
  return row === null ? 'unknown playlist' : epgStatusLine(epgFreshnessOf(row));
}

export function diagnosticsEnv(settings: SettingsRepository): DiagnosticsEnv {
  const proxyBase = (): string => settings.get(TellySettings.CORS_PROXY);
  return {
    store: diagnosticsStore,
    test: (url) => runPlaylistTest(url, { proxyBase: proxyBase() }),
    now: () => Date.now(),
    build: appBuild(),
    userAgent: navigator.userAgent,
    origin: window.location.origin,
    proxyConfigured: () => proxyBase().trim() !== '',
    epgStatus: (url) => playlistEpgStatus(url, playlistRepository),
    session: () => playbackSessions.last,
  };
}

export function createDefaultDiagnostics(settings: SettingsRepository): DiagnosticsService {
  return createDiagnosticsService(diagnosticsEnv(settings));
}
