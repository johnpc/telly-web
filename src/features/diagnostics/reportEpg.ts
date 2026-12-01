// The EPG line of the report: the playlist's own two stamps as the `EPG
// freshness` machine reads them, so "the guide is empty" and "the playlist
// is stale" can be told apart from one paste.
import type { EpgFreshness } from '@/features/epg/epgFreshness';

function iso(ms: number): string {
  return ms <= 0 ? 'never' : new Date(ms).toISOString();
}

/** One line for the playlist's EPG state. */
export function epgStatusLine(freshness: EpgFreshness): string {
  switch (freshness.kind) {
    case 'NeverFetched':
      return 'never fetched';
    case 'Fresh':
      return `fetched ${iso(freshness.atMs)}`;
    case 'Failed':
      return `failed ${iso(freshness.failedAtMs)} (last success ${iso(freshness.lastSuccessMs)})`;
  }
}
