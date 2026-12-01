import { displayName } from '@/core/db/types';
import type { RecordedChannel } from '@/features/diagnostics';
import type { TunedStream } from './tunedStream';

/**
 * The tuned stream as the diagnostics recorder wants it: the channel's
 * number and display name plus the URL actually being played (a catch-up
 * archive plays its own URL, and an External hand-off plays nothing here).
 */
export function recordedChannelOf(playing: TunedStream | null): RecordedChannel | null {
  if (playing === null || playing.kind === 'External') return null;
  const streamUrl = playing.kind === 'Archive' ? playing.url : playing.channel.streamUrl;
  return { number: playing.channel.number, name: displayName(playing.channel), streamUrl };
}
