// @stateMachine('Engine connection')
//
// Playback status exposed to the UI — the port of Android's `PlayerState`.
// ONE discriminated union, written in ONE place (`EngineStateStore.set`);
// readers (hook, `data-state`, ActiveStream, StallDetector) derive from it.
// Buffering carries which retry (if any) is loading — 0 for a fresh tune, n
// while retry n of `of` re-tunes — so the "Reconnecting n/N" pill stays up
// from the backoff through the retry's runway until the picture is back.
// Reconnecting is the backoff wait itself: the retry's attempt number and the
// epoch it was armed under, so a zap during a reconnect can never re-tune the
// next channel (see `engineReconnector.ts`).

export type EngineState =
  | { kind: 'Idle' }
  | { kind: 'Buffering'; attempt: number; of: number }
  | { kind: 'Playing' }
  | { kind: 'Reconnecting'; attempt: number; of: number; epoch: number }
  | { kind: 'Ended' }
  | { kind: 'Error'; message: string };

export type EngineStateKind = EngineState['kind'];

/** The retry a viewer is waiting on: armed (Reconnecting) or loading (Buffering past attempt 0). */
export interface RetryProgress {
  attempt: number;
  of: number;
}

export const IDLE: EngineState = { kind: 'Idle' };
/** A fresh tune's wait (no retry in flight). */
export const BUFFERING: EngineState = { kind: 'Buffering', attempt: 0, of: 0 };
export const PLAYING: EngineState = { kind: 'Playing' };
export const ENDED: EngineState = { kind: 'Ended' };

export function errorState(message: string): EngineState {
  return { kind: 'Error', message };
}

export function buffering(attempt: number, of: number): EngineState {
  return { kind: 'Buffering', attempt, of };
}

export function reconnecting(attempt: number, of: number, epoch: number): EngineState {
  return { kind: 'Reconnecting', attempt, of, epoch };
}

/** The retry in progress (armed or loading), or null while nothing is being retried. */
export function retryOf(state: EngineState): RetryProgress | null {
  if (state.kind === 'Reconnecting') return { attempt: state.attempt, of: state.of };
  if (state.kind === 'Buffering' && state.attempt > 0) return { attempt: state.attempt, of: state.of };
  return null;
}

/** True while a stream is tuned and expected to produce pictures. */
export function isStreaming(state: EngineState): boolean {
  return state.kind === 'Buffering' || state.kind === 'Playing' || state.kind === 'Reconnecting';
}

/** The payload beside `kind`, as one comparable string. */
function payloadOf(state: EngineState): string {
  switch (state.kind) {
    case 'Error':
      return state.message;
    case 'Buffering':
      return `${state.attempt}/${state.of}`;
    case 'Reconnecting':
      return `${state.attempt}/${state.of}@${state.epoch}`;
    default:
      return '';
  }
}

/** Structural equality so repeated identical writes never re-render. */
export function sameState(a: EngineState, b: EngineState): boolean {
  return a.kind === b.kind && payloadOf(a) === payloadOf(b);
}

/**
 * The single owner of the engine's connection state: a tiny external store
 * (`useSyncExternalStore`-shaped) whose snapshot object is stable until the
 * next distinct write.
 */
export class EngineStateStore {
  private current: EngineState = IDLE;
  private readonly listeners = new Set<() => void>();

  get(): EngineState {
    return this.current;
  }

  set(next: EngineState): void {
    if (sameState(this.current, next)) return;
    this.current = next;
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
