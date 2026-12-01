import { type PlaylistRepository, playlistRepository } from '@/core/db/playlistRepository';
import type { PlaylistRow } from '@/core/db/types';
import { type RefreshGate, sharedRefreshGate } from '@/core/refresh/refreshGate';
import { type ImportResult, importPlaylist } from './channelImporter';
import { encodeFailure } from './playlistFailureStore';
import { fetchPlaylistText } from './playlistFetcher';
import { failureOf, NO_CHANNELS, PlaylistLoadError, type PlaylistLoadFailure } from './playlistLoadFailure';

export interface PlaylistRefreshDeps {
  fetchText: (url: string) => Promise<string>;
  gate: RefreshGate;
  playlists: PlaylistRepository;
  clock: () => number;
}

export function defaultRefreshDeps(
  proxyBase: string,
  overrides: Partial<PlaylistRefreshDeps> = {},
): PlaylistRefreshDeps {
  return {
    fetchText: (url) => fetchPlaylistText(url, { proxyBase }),
    gate: sharedRefreshGate,
    playlists: playlistRepository,
    clock: (): number => Date.now(),
    ...overrides,
  };
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * "Update playlist": re-runs the wizard's fetch + parse + import path for an
 * already-stored URL through the shared gate (Android `PlaylistUpdater`).
 * Throws `PlaylistLoadError` carrying the typed cause on any fetch / body /
 * import failure (a playlist that imported nothing is NO_CHANNELS, not a
 * success), and a plain Error when the gate abandons the run; the stored
 * copy stays untouched either way.
 */
export async function updatePlaylist(
  sourceUrl: string,
  deps: PlaylistRefreshDeps,
  name: string | null = null,
): Promise<ImportResult> {
  const result = await deps.gate.run<ImportResult | null>('Playlist refresh', null, async () => {
    const text = await deps.fetchText(sourceUrl);
    return importPlaylist(sourceUrl, text, { name, clock: deps.clock, playlists: deps.playlists });
  });
  if (result === null) throw new Error(`Playlist refresh timed out for ${sourceUrl}`);
  if (result.channels + result.vodItems === 0) throw new PlaylistLoadError(NO_CHANNELS);
  return result;
}

/**
 * The variant background loops and the settings rows use: the typed failure
 * instead of a boolean (null = re-imported). A failure is stamped on the
 * playlist row so Settings → Playlists → <playlist> can show what went
 * wrong hours later; a success clears it with the import itself.
 */
export async function tryUpdatePlaylist(
  sourceUrl: string,
  deps: PlaylistRefreshDeps,
): Promise<PlaylistLoadFailure | null> {
  try {
    await updatePlaylist(sourceUrl, deps);
    return null;
  } catch (error) {
    const failure = failureOf(error);
    await deps.playlists.recordLoadFailure(sourceUrl, encodeFailure(failure), deps.clock());
    return failure;
  }
}

/** Per-playlist "Update interval, hours" policy over `lastUpdatedMs` (0 = None, never periodic). */
export function isPlaylistDue(
  playlist: Pick<PlaylistRow, 'lastUpdatedMs'>,
  intervalHours: number,
  nowMs: number,
): boolean {
  const intervalMs = intervalHours <= 0 ? 0 : intervalHours * HOUR_MS;
  return intervalMs > 0 && nowMs - playlist.lastUpdatedMs >= intervalMs;
}

export interface DuePolicy {
  intervalHours: (url: string) => number;
  updateOnStart: (url: string) => boolean;
  /** App launch: "Update on app start" playlists are refreshed in addition to anything due. */
  onStart: boolean;
}

/** Whether this playlist is due now: its own interval, or an app start that asks for it. */
function wantsRefresh(row: PlaylistRow, deps: PlaylistRefreshDeps, policy: DuePolicy): boolean {
  if (policy.onStart && policy.updateOnStart(row.url)) return true;
  return isPlaylistDue(row, policy.intervalHours(row.url), deps.clock());
}

/** Refreshes every due playlist (Android `PlaylistRefresher`); returns the URLs that succeeded. */
export async function refreshDuePlaylists(deps: PlaylistRefreshDeps, policy: DuePolicy): Promise<string[]> {
  const rows = await deps.playlists.all();
  const done: string[] = [];
  for (const row of rows.filter((candidate) => wantsRefresh(candidate, deps, policy))) {
    if ((await tryUpdatePlaylist(row.url, deps)) === null) done.push(row.url);
  }
  return done;
}
