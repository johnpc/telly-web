import { failureMessage } from '@/features/playlist/playlistFailureCopy';
import type { PlaylistLoadFailure } from '@/features/playlist/playlistLoadFailure';
import type { SettingsController } from './settingsController';

/** Routes one manual refresh action through the controller's runner (one at a time). */
export function runRefresh(c: SettingsController, rowId: string, work: () => Promise<string>): void {
  void c.refresh.run(rowId, work);
}

/**
 * "Update playlist" (detail pane): re-fetches the one URL. A failure reports
 * its typed cause on the toast — the generic "Playlist update failed" hid
 * exactly the CORS / mixed-content / HTTP-status answers the user needs.
 */
export async function updatePlaylistMessage(c: SettingsController, url: string): Promise<string> {
  const failure = await c.deps.updatePlaylist(url);
  return failure === null ? 'Playlist updated' : failureMessage(failure);
}

/** "Update all playlists": every stored URL, folded into one line. */
export async function updateAllPlaylistsMessage(c: SettingsController): Promise<string> {
  const urls = c.feeds.playlists.map((item) => item.url);
  const failures: PlaylistLoadFailure[] = [];
  for (const url of urls) {
    const failure = await c.deps.updatePlaylist(url);
    if (failure !== null) failures.push(failure);
  }
  return allPlaylistsMessage(urls.length - failures.length, urls.length, failures[0] ?? null);
}

/** "Playlists updated" / the one failure's own line / "Updated N of M playlists". */
export function allPlaylistsMessage(
  updated: number,
  total: number,
  failure: PlaylistLoadFailure | null = null,
): string {
  if (updated === total && total > 0) return 'Playlists updated';
  if (updated > 0) return `Updated ${updated} of ${total} playlists`;
  return failure === null ? 'Playlist update failed' : failureMessage(failure);
}

/** "Update EPG": success = at least one playlist's sources refreshed. */
export async function updateEpgMessage(c: SettingsController): Promise<string> {
  return (await c.deps.updateEpgNow()) > 0 ? 'EPG updated' : 'EPG update failed';
}
