// The stored form of a `PlaylistLoadFailure`. The `playlists` row keeps it
// as JSON so `src/core/db` stays ignorant of the union (the database layer
// mirrors Room and this column has no Room twin), and a row written by an
// older build — or by a hand-edited profile — decodes to null rather than
// crashing the settings sheet.
import { type PlaylistLoadFailure, storedFailure } from './playlistLoadFailure';

export function encodeFailure(failure: PlaylistLoadFailure): string {
  return JSON.stringify(failure);
}

/** The typed failure a `playlists.lastFailure` column holds; null when absent or foreign. */
export function decodeFailure(raw: string | null | undefined): PlaylistLoadFailure | null {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    return storedFailure(JSON.parse(raw));
  } catch {
    return null;
  }
}
