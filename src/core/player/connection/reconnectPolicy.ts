// @stateMachine('Reconnect budget')
//
// Live-stream auto-reconnect budget (Android's `ReconnectPolicy`, retuned to
// the cross-client stream-resilience contract, row C13): on each failure the
// engine asks for `nextDelayMs()` — 1 s, 2 s, 4 s, 8 s: doubling and capped at
// `maxDelayMs` — and re-tunes the stream after it. Four attempts, like the
// Android slice: a dead connection costs ~8 s of silence per attempt, so the
// Retry card lands inside C6's 60 s and a provider stuck on 503 inside C8's
// 30 s; a fifth attempt would break both. Once
// `maxAttempts` retries are spent the budget returns null and the engine
// surfaces a hard error with a Retry action. `reset()` restores the budget
// after 30 s of stable playback (the reconnector decides when) or for a new
// stream. Pure logic: no clock, the engine owns the scheduling.

export interface ReconnectPolicyOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

export const DEFAULT_MAX_ATTEMPTS = 4;
export const DEFAULT_BASE_DELAY_MS = 1_000;
/** Contract C13: 1, 2, 4, 8 — a dropped channel is retried every 8 s at most, not every 30. */
export const DEFAULT_MAX_DELAY_MS = 8_000;

export class ReconnectPolicy {
  private readonly maxAttempts: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private spent = 0;

  constructor(options: ReconnectPolicyOptions = {}) {
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
    this.maxDelayMs = options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
  }

  /** Retries spent so far in this budget (0..maxAttempts). */
  get attempt(): number {
    return this.spent;
  }

  /** The whole budget: the N of "Reconnecting n/N". */
  get budget(): number {
    return this.maxAttempts;
  }

  /** Next backoff delay in ms, or null once the retry budget is spent. */
  nextDelayMs(): number | null {
    if (this.spent >= this.maxAttempts) return null;
    const delay = Math.min(this.baseDelayMs * 2 ** this.spent, this.maxDelayMs);
    this.spent += 1;
    return delay;
  }

  /** Clears the spent attempts after a successful (re)connect. */
  reset(): void {
    this.spent = 0;
  }
}
