// Auto-reconnect for dropped live streams (port of Android's
// `EngineReconnector`, contract rows C4–C8 and C13). While the policy's backoff
// budget lasts, a retry is posted through `schedule` (setTimeout in prod, a
// capturing list in tests) and the engine surfaces Reconnecting; a spent budget
// surfaces the hard error (the UI offers Retry).
//
// The pending retry is part of the engine's connection state: `reset()` (a
// new load, stop, release) and `onReady()` retire it, so a retry armed for one
// stream can never fire on the next one, re-prepare a stopped pipeline or
// touch a released player — and a stream that recovered by itself is never
// double-kicked. Retirement is an epoch check inside the posted closure, so
// the scheduler seam stays a plain post with no cancel handle. READY does NOT
// restore the budget at once: a channel that comes back for two seconds and
// drops again keeps spending the same budget, and only STABLE_PLAYBACK_MS of
// uninterrupted playback starts a fresh one (C13). Every arm and the spent
// budget are reported to the health log through `observer`.
import type { EngineState } from './engineState';
import { errorState, reconnecting } from './engineState';
import type { ReconnectPolicy } from './reconnectPolicy';

export type Schedule = (delayMs: number, task: () => void) => void;

/** Displayable cause once a wedged stream spends the retry budget. */
export const STALLED = 'STREAM_STALLED';

/** Playing this long without a new failure earns a fresh budget. */
export const STABLE_PLAYBACK_MS = 30_000;

export interface ReconnectObserver {
  onArmed(attempt: number, of: number, delayMs: number, cause: string): void;
  onSpent(cause: string): void;
}

const SILENT: ReconnectObserver = { onArmed: () => undefined, onSpent: () => undefined };

export class EngineReconnector {
  /** Bumped by `reset` and `onReady`; a posted retry fires only while its epoch is current. */
  private epoch = 0;
  /** The retry whose re-tune is loading right now (0 = none): what Buffering carries for the pill. */
  private inFlight = 0;
  /** Bumped by every arm / reset; the posted "stable for 30 s" check acts only while it is current. */
  private stable = 0;

  constructor(
    private readonly policy: ReconnectPolicy,
    private readonly schedule: Schedule,
    private readonly observer: ReconnectObserver = SILENT,
  ) {}

  /** The epoch the next armed retry will carry (exposed for tests/state). */
  get currentEpoch(): number {
    return this.epoch;
  }

  /** The N of "Reconnecting n/N". */
  get of(): number {
    return this.policy.budget;
  }

  /** The retry number whose re-tune is in flight, 0 for a fresh tune. */
  get loading(): number {
    return this.inFlight;
  }

  /** Fresh budget AND no pending retry — every new stream / stop / release. */
  reset(): void {
    this.policy.reset();
    this.epoch += 1;
    this.inFlight = 0;
    this.stable += 1;
  }

  /** READY: the armed retry (if any) is retired; the budget resets once playback has stayed up for STABLE_PLAYBACK_MS. */
  onReady(): void {
    this.epoch += 1;
    this.inFlight = 0;
    const token = ++this.stable;
    this.schedule(STABLE_PLAYBACK_MS, () => {
      if (token === this.stable) this.policy.reset();
    });
  }

  /** The state to surface for an error; arms `retry` when the budget allows. */
  onError(message: string, retry: () => void): EngineState {
    return this.arm(message, retry);
  }

  /**
   * A silently wedged stream (stall watchdog, no error event) recovers on the
   * same budget; the caller's `retry` must drop the wedged pipeline first.
   */
  onStall(retry: () => void): EngineState {
    return this.arm(STALLED, retry);
  }

  private arm(cause: string, retry: () => void): EngineState {
    this.stable += 1;
    const delayMs = this.policy.nextDelayMs();
    if (delayMs === null) {
      this.observer.onSpent(cause);
      return errorState(cause);
    }
    const armed = this.epoch;
    const attempt = this.policy.attempt;
    this.observer.onArmed(attempt, this.of, delayMs, cause);
    this.schedule(delayMs, () => {
      if (armed !== this.epoch) return;
      this.inFlight = attempt;
      retry();
    });
    return reconnecting(attempt, this.of, armed);
  }
}
