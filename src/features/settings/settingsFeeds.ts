import type { ChannelRow, EpgSourceRow } from '@/core/db/types';
import {
  COPY_IDLE,
  type CopyState,
  DIAGNOSTICS_IDLE,
  type PlaylistDiagnostics,
} from '@/features/diagnostics';
import type { EpgFreshness } from '@/features/epg/epgFreshness';
import type { PlaylistLoadFailure } from '@/features/playlist/playlistLoadFailure';
import type { AutoBackupStatus } from './backup/autoBackupState';

/** What the Playlists pane needs to know about one stored playlist. */
export interface PlaylistItem {
  url: string;
  name: string;
  channelCount: number;
  epgUrl: string | null;
  /** Distinct group titles in playlist order (Manage groups pane). */
  groups: readonly string[];
}

/**
 * The health of one stored playlist, kept beside `PlaylistItem` so the list
 * rows stay about identity and the detail pane can explain a failure: the
 * last load failure (persisted on the row) and the EPG's own freshness.
 */
export interface PlaylistHealth {
  url: string;
  lastFailure: PlaylistLoadFailure | null;
  lastFailureAtMs: number;
  epg: EpgFreshness;
}

/** The open diagnostics session as the panes render it. */
export interface DiagnosticsFeed {
  state: PlaylistDiagnostics;
  copy: CopyState;
  /** The built report, line by line (empty until the report pane asks for it). */
  reportLines: readonly string[];
}

export const NO_DIAGNOSTICS: DiagnosticsFeed = {
  state: DIAGNOSTICS_IDLE,
  copy: COPY_IDLE,
  reportLines: [],
};

/** One scheduled reminder as the settings pane lists it. */
export interface ReminderListItem {
  id: number;
  title: string;
  channelName: string;
  airTime: string;
}

/** Other -> Recording: bytes used by captures and the volume's free bytes. */
export interface RecordingStorageInfo {
  usedBytes: number;
  freeBytes: number;
}

/** The live data feeds the deeper settings panes join (parameter object). */
export interface SettingsFeeds {
  playlists: readonly PlaylistItem[];
  epgSources: readonly EpgSourceRow[];
  reminders: readonly ReminderListItem[];
  /** Parental -> Blocked channels; one row per blocked channel. */
  blockedChannels: readonly ChannelRow[];
  /** General -> Automatic backup; the row's live summary line. */
  autoBackup: AutoBackupStatus;
  recording: RecordingStorageInfo;
  /** Per-playlist last-failure + EPG freshness (Playlists -> <playlist>). */
  playlistHealth: readonly PlaylistHealth[];
  diagnostics: DiagnosticsFeed;
}

export const EMPTY_FEEDS: SettingsFeeds = {
  playlists: [],
  epgSources: [],
  reminders: [],
  blockedChannels: [],
  autoBackup: { lastExportMs: null },
  recording: { usedBytes: 0, freeBytes: 0 },
  playlistHealth: [],
  diagnostics: NO_DIAGNOSTICS,
};
