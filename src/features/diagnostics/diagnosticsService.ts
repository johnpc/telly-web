// What the two settings rows call. The service owns NO state of its own: it
// drives the `Playlist diagnostics` store, builds the report through the
// pure builder, and hands the clipboard whatever that produced. Everything
// it reads from the outside world (clock, user agent, origin, the playlist's
// EPG stamps, the last playback session) arrives as `DiagnosticsEnv`, so the
// whole thing is testable without a browser.
import { buildDiagnosticsReport, type DiagnosticsInput, diagnosticsLines } from './diagnosticsReport';
import { type ClipboardLike, copyToClipboard } from './clipboardCopy';
import { type DiagnosticsStore, resultFor } from './diagnosticsState';
import type { AppBuild } from './appBuild';
import type { PlaybackSessionSummary } from './playbackSession';
import type { PlaylistTestResult } from './playlistTest';

export interface DiagnosticsEnv {
  store: DiagnosticsStore;
  /** The real load path (`runPlaylistTest` in production). */
  test: (url: string) => Promise<PlaylistTestResult>;
  now: () => number;
  build: AppBuild;
  userAgent: string;
  origin: string;
  proxyConfigured: () => boolean;
  /** One line about this playlist's EPG (`epgStatusLine`). */
  epgStatus: (url: string) => Promise<string>;
  session: () => PlaybackSessionSummary | null;
  clipboard?: ClipboardLike | null;
}

/** The surface the settings controller holds (one per app, one per test). */
export interface DiagnosticsService {
  store: DiagnosticsStore;
  /** Runs the test for `url` and leaves the result in the store. */
  runTest(url: string): Promise<PlaylistTestResult>;
  /** Builds the report (testing first when needed) and copies it; the lines stay on screen. */
  copyReport(url: string): Promise<void>;
  /** The report lines for `url` from what the store already knows. */
  reportLines(url: string): Promise<string[]>;
}

async function reportFor(
  env: DiagnosticsEnv,
  url: string,
  result: PlaylistTestResult | null,
): Promise<DiagnosticsInput> {
  return {
    nowIso: new Date(env.now()).toISOString(),
    version: env.build.version,
    commit: env.build.commit,
    userAgent: env.userAgent,
    origin: env.origin,
    playlist: result,
    epgStatus: await env.epgStatus(url),
    session: env.session(),
    proxyConfigured: env.proxyConfigured(),
  };
}

/** Idle/Tested → Testing → Tested, with the result left in the store. */
async function runTest(env: DiagnosticsEnv, url: string): Promise<PlaylistTestResult> {
  env.store.test.set({ kind: 'Testing', url });
  const result = await env.test(url);
  env.store.test.set({ kind: 'Tested', url, result });
  return result;
}

/** The report is never built from guesses: an untested playlist is tested first. */
async function tested(env: DiagnosticsEnv, url: string): Promise<PlaylistTestResult> {
  return resultFor(env.store.test.value, url) ?? (await runTest(env, url));
}

async function copyReport(env: DiagnosticsEnv, url: string): Promise<void> {
  env.store.copy.set({ kind: 'Copying' });
  const text = buildDiagnosticsReport(await reportFor(env, url, await tested(env, url)));
  env.store.copy.set(await copyToClipboard(text, env.clipboard));
}

async function reportLines(env: DiagnosticsEnv, url: string): Promise<string[]> {
  return diagnosticsLines(await reportFor(env, url, resultFor(env.store.test.value, url)));
}

export function createDiagnosticsService(env: DiagnosticsEnv): DiagnosticsService {
  return {
    store: env.store,
    runTest: (url) => runTest(env, url),
    reportLines: (url) => reportLines(env, url),
    copyReport: (url) => copyReport(env, url),
  };
}
