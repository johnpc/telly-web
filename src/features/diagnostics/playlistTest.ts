// "Test playlist": ONE run of exactly the path the app itself takes —
// fetch (direct, then the proxy), body check, parse — reporting what it
// measured instead of only whether it worked. This is the evidence behind
// both the result panel and the diagnostics report, and it is the same
// `fetchPlaylist` the wizard and "Update playlist" use, so a green test
// means those will work too.
import { parseM3u } from '@/features/playlist/m3uParser';
import { type FeedAttempt, type FetchOptions, fetchPlaylist } from '@/features/playlist/playlistFetcher';
import { EMPTY_SHAPE, type PlaylistShape } from '@/features/playlist/playlistBodyShape';
import type { PlaylistLoadFailure } from '@/features/playlist/playlistLoadFailure';

export interface PlaylistTestResult {
  url: string;
  attempt: FeedAttempt;
  shape: PlaylistShape;
  /** Channels the parser produced (0 for every failure). */
  channels: number;
  groups: number;
  /** The `url-tvg` the header declared, or null. */
  epgUrl: string | null;
  failure: PlaylistLoadFailure | null;
  atMs: number;
}

export interface PlaylistTestOptions extends FetchOptions {
  clock?: () => number;
}

function groupsIn(titles: readonly (string | null)[]): number {
  const named = titles.filter((title): title is string => title !== null && title.trim() !== '');
  return new Set(named).size;
}

/** Runs the real load path once and reports everything it measured. */
export async function runPlaylistTest(
  url: string,
  options: PlaylistTestOptions = {},
): Promise<PlaylistTestResult> {
  const clock = options.clock ?? Date.now;
  const result = await fetchPlaylist(url, options);
  const base = { url, attempt: result.attempt, atMs: clock() };
  if (!result.ok) {
    return { ...base, shape: result.shape, channels: 0, groups: 0, epgUrl: null, failure: result.failure };
  }
  const playlist = parseM3u(result.text);
  return {
    ...base,
    shape: result.shape,
    channels: playlist.channels.length,
    groups: groupsIn(playlist.channels.map((channel) => channel.groupTitle)),
    epgUrl: playlist.epgUrl,
    failure: null,
  };
}

/** The result shape for a URL nothing has tested yet. */
export function untested(url: string, attempt: FeedAttempt, atMs: number): PlaylistTestResult {
  return { url, attempt, shape: EMPTY_SHAPE, channels: 0, groups: 0, epgUrl: null, failure: null, atMs };
}
