import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { PlayerEngine } from '@/core/player';
import { resolveStreamUrl } from '@/core/net/streamUrl';
import { useSettingValue } from '@/core/settings/useSetting';
import { useSettingsRepository } from '@/core/settings/settingsContext';
import { TellySettings } from '@/core/settings/tellySettings';
import { type PlaybackSessionStore, type PlaybackSessionSummary, playbackSessions } from './playbackSession';
import { redactUrl } from './redactUrl';
import { SessionRecorder, type SessionStart } from './sessionRecorder';

/** What the player knows about the channel it just tuned (raw URL; redacted in here). */
export interface RecordedChannel {
  number: number;
  name: string;
  streamUrl: string;
}

/** The recorder's payload: the redacted URL and whether the proxy carries it. */
function startOf(channel: RecordedChannel, proxyBase: string): SessionStart {
  const raw = channel.streamUrl;
  return {
    channelNumber: channel.number,
    channelName: channel.name,
    streamUrl: redactUrl(raw),
    proxied: resolveStreamUrl(raw, proxyBase) !== raw,
  };
}

/**
 * Records every channel play of the fullscreen player into the shared store
 * (one session per tuned stream). The URL is redacted before it is stored,
 * so the value the Stream-info overlay shows is the value the diagnostics
 * report prints — a provider credential never enters the store.
 */
export function useSessionRecorder(
  engine: PlayerEngine | null,
  channel: RecordedChannel | null,
  store: PlaybackSessionStore = playbackSessions,
): void {
  const proxyBase = useSettingValue(useSettingsRepository(), TellySettings.CORS_PROXY);
  const recorder = useRecorder(engine, store);
  const start = channel === null ? null : startOf(channel, proxyBase);
  // One session per tuned stream: the raw URL is the session's identity, and
  // the `start` payload is rebuilt from it on every render.
  const raw = channel?.streamUrl ?? null;
  useEffect(
    () => (recorder === null || start === null ? undefined : record(recorder, start)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recorder, raw, proxyBase],
  );
}

/** One recorded session, retired by its own cleanup. */
function record(recorder: SessionRecorder, start: SessionStart): () => void {
  recorder.start(start);
  return () => recorder.stop();
}

/** The recorder observing `engine`; null before the engine lease resolves. */
function useRecorder(engine: PlayerEngine | null, store: PlaybackSessionStore): SessionRecorder | null {
  return useMemo(() => (engine === null ? null : new SessionRecorder(engine, store)), [engine, store]);
}

/** The last recorded session as React state (the Stream-info overlay's source). */
export function usePlaybackSessionSummary(
  store: PlaybackSessionStore = playbackSessions,
): PlaybackSessionSummary | null {
  return useSyncExternalStore(
    store.subscribe,
    () => store.last,
    () => null,
  );
}
