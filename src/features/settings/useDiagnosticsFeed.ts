import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { DiagnosticsService, PlaylistDiagnostics } from '@/features/diagnostics';
import type { DiagnosticsFeed } from './settingsFeeds';
import { activePane, type SettingsUiState } from './settingsUiState';

interface Built {
  url: string;
  lines: readonly string[];
}

const NO_LINES: readonly string[] = [];

/**
 * The report lines for the open report pane, rebuilt whenever the test
 * result changes. Keyed by its playlist, so another playlist's pane never
 * shows the previous one's lines while its own build is in flight.
 */
function useReport(
  service: DiagnosticsService,
  url: string | null,
  test: PlaylistDiagnostics,
): readonly string[] {
  const [built, setBuilt] = useState<Built | null>(null);
  useEffect(() => (url === null ? undefined : build(service, url, setBuilt)), [service, url, test]);
  return built?.url === url ? built.lines : NO_LINES;
}

/** One build, cancelled by its own cleanup when the pane or the result moves on. */
function build(service: DiagnosticsService, url: string, keep: (built: Built) => void): () => void {
  let live = true;
  void service.reportLines(url).then((lines) => {
    if (live) keep({ url, lines });
  });
  return () => {
    live = false;
  };
}

/** The report's own URL while the report pane is open, else null. */
function reportUrl(state: SettingsUiState): string | null {
  const pane = activePane(state);
  return pane?.kind === 'PlaylistReport' ? pane.url : null;
}

/**
 * The diagnostics session as a settings feed: the test state and copy state
 * straight from the store, plus the report lines — built only while the
 * report pane is open (the builder reads the clock and the last playback
 * session, so it must not run on every settings render).
 */
export function useDiagnosticsFeed(service: DiagnosticsService, state: SettingsUiState): DiagnosticsFeed {
  const test = useSyncExternalStore(service.store.test.subscribe, () => service.store.test.value);
  const copy = useSyncExternalStore(service.store.copy.subscribe, () => service.store.copy.value);
  const url = reportUrl(state);
  const reportLines = useReport(service, url, test);
  return useMemo(() => ({ state: test, copy, reportLines }), [test, copy, reportLines]);
}
