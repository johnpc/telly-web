// What the viewer sees when a stream is in trouble — derived from the engine's
// connection state, nothing owned here (contract rows C4, C6, C8): the
// "Reconnecting 2/6" pill for as long as a retry is armed or its re-tune is
// loading, and the Retry card once the budget is spent (or the stream ended for
// good). The card sits over bare playback only — never under a panel or a sheet
// — and names the cause a viewer can act on: an HTTP status, a stall, a
// provider that closed the pipe, a one-stream line.
import { EMPTY_STREAM, type EngineState, retryOf, STALLED, STREAM_ENDED } from '@/core/player';
import type { PlaybackOverlay } from '../overlay/playbackOverlay';

export type TroubleView =
  | { kind: 'None' }
  | { kind: 'Reconnecting'; label: string }
  | { kind: 'Failed'; title: string; detail: string };

const NONE: TroubleView = { kind: 'None' };

const CAUSES: Readonly<Record<string, string>> = {
  [STALLED]: 'The provider stopped sending data',
  [STREAM_ENDED]: 'The provider closed the stream',
  [EMPTY_STREAM]: 'The provider sent an empty stream',
  MEDIA_ERR_NETWORK: 'The connection was lost',
  MEDIA_ERR_DECODE: 'The stream could not be decoded',
  MEDIA_ERR_SRC_NOT_SUPPORTED: 'This stream format is not supported',
};

/** A library code (`NetworkError/Exception`, `MEDIA_ERR_ABORTED`) rather than a sentence. */
const CODE = /^[A-Za-z_]+(\/[A-Za-z_]+)?(: .*)?$/;

/** One line a viewer can act on; known codes get words, unknown codes are quoted, sentences pass through. */
export function describeFailure(message: string): string {
  const known = CAUSES[message];
  if (known !== undefined) return known;
  return CODE.test(message) && !message.includes(' ') ? `Playback error (${message})` : message;
}

/** The card shows over bare playback and the compact zap overlay only. */
function cardAllowed(overlay: PlaybackOverlay): boolean {
  return overlay.kind === 'None' || overlay.kind === 'ZapInfo';
}

export function troubleOf(state: EngineState, overlay: PlaybackOverlay): TroubleView {
  const retry = retryOf(state);
  if (retry !== null) return { kind: 'Reconnecting', label: `Reconnecting ${retry.attempt}/${retry.of}` };
  if (!cardAllowed(overlay)) return NONE;
  if (state.kind === 'Error')
    return { kind: 'Failed', title: 'Playback failed', detail: describeFailure(state.message) };
  if (state.kind === 'Ended')
    return { kind: 'Failed', title: 'Stream ended', detail: CAUSES[STREAM_ENDED] ?? '' };
  return NONE;
}

/** OK belongs to the card's Retry button while it is up (the key router lets OK fall through to it). */
export function offersRetry(state: EngineState, overlay: PlaybackOverlay): boolean {
  return troubleOf(state, overlay).kind === 'Failed';
}
