// The shape of a `playlists` row an import writes: the name policy (an
// explicit name wins, else the stored one, else the URL's last segment), the
// stamps that survive a re-import (the EPG's) and the ones it resets (the
// last load failure — a successful import is the answer to it).
import type { PlaylistRow } from './types';

/** A human-readable default playlist name: the URL's last path segment. */
export function defaultPlaylistName(sourceUrl: string): string {
  const path = sourceUrl.split('?')[0]?.replace(/\/+$/, '') ?? '';
  const last = path.slice(path.lastIndexOf('/') + 1);
  return last.trim() === '' ? sourceUrl : last;
}

/** The upserted row: a null `name` keeps the existing name or derives a default; EPG stamps survive. */
export function playlistRowFor(
  existing: PlaylistRow | null,
  sourceUrl: string,
  epgUrl: string | null,
  name: string | null,
  nowMs: number,
): Omit<PlaylistRow, 'id'> {
  return {
    name: name ?? existing?.name ?? defaultPlaylistName(sourceUrl),
    url: sourceUrl,
    epgUrl,
    lastUpdatedMs: nowMs,
    epgLastUpdatedMs: existing?.epgLastUpdatedMs ?? 0,
    epgFailedAtMs: existing?.epgFailedAtMs ?? 0,
    // A successful import is the answer to whatever failed last time.
    lastFailure: null,
    lastFailureAtMs: 0,
  };
}
