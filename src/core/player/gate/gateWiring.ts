// Binds one `BufferGate` to its `<video>` for one tune: the element events that
// can mean "more is buffered" and a hold-time poll, so the gate re-measures on
// every engine (see `RUNWAY_EVENTS`). Every transport attaches one per tune.
import type { LoadOptions } from '../engine/PlayerEngine';
import { BufferGate } from './bufferGate';
import { thresholdsFor } from './bufferRunway';

/** Events after which the buffered ranges may have grown. Chromium/Firefox fire `progress` on every
 *  MSE append; WebKit (Safari) fires NONE — only `durationchange` (live MSE duration moves with each
 *  append), `loadeddata`, `canplay`/`canplaythrough` — and `timeupdate` only once playing. Measured
 *  2026-12-01 on telly.jpc.io: 0 `progress` in WebKit vs 22 in Chromium over the same 15 s tune. */
export const RUNWAY_EVENTS = [
  'progress',
  'timeupdate',
  'durationchange',
  'loadeddata',
  'canplay',
  'canplaythrough',
] as const;

/** While the gate holds, it also re-measures on a clock: no event set is guaranteed on every engine. */
export const HOLD_POLL_MS = 250;

/** Wires a gate to the element's events (and a hold-time poll) for one tune; the returned function unwires it. */
export function attachBufferGate(
  video: HTMLVideoElement,
  options: LoadOptions,
  edgeIsFinal: () => boolean = () => true,
  complete: () => boolean = () => true,
): { gate: BufferGate; detach: () => void } {
  const thresholds = options.buffer ?? thresholdsFor('Small');
  const gate = new BufferGate(video, thresholds, options.runway, edgeIsFinal, complete);
  const bindings: [string, () => void][] = [
    ['play', () => gate.onPlay()],
    ['pause', () => gate.onPause()],
    ['waiting', () => gate.onWaiting()],
    ...RUNWAY_EVENTS.map((event): [string, () => void] => [event, () => gate.onProgress()]),
  ];
  for (const [event, handler] of bindings) video.addEventListener(event, handler);
  const poll = setInterval(() => {
    if (gate.holding) gate.onProgress();
  }, HOLD_POLL_MS);
  return {
    gate,
    detach: () => {
      clearInterval(poll);
      bindings.forEach(([event, handler]) => video.removeEventListener(event, handler));
      gate.release();
    },
  };
}
