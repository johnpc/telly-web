// Construction-time seams of `WebPlayerEngine`: the transport factory plus
// the deferred-work and observation hooks tests replace (Android's
// `EngineSchedulers`). Prod defaults: setTimeout retries, a setInterval
// watchdog, console telemetry under the `telly-play` tag.
import { type BufferThresholds, thresholdsFor } from '../gate/bufferGate';
import { EngineReconnector, type ReconnectObserver, type Schedule } from '../connection/engineReconnector';
import { PlaybackTelemetry, consoleTelemetryLog } from '../telemetry/playbackTelemetry';
import type { Ticker } from '../connection/stallWatchdog';
import { intervalTicker } from '../connection/stallWatchdog';
import { ReconnectPolicy } from '../connection/reconnectPolicy';
import type { StreamConcurrency } from '../connection/streamConcurrency';
import type { TransportFactory } from '../transport/streamTuner';

export interface EngineDeps {
  transportFor: TransportFactory;
  /** Reconnect retry scheduler; default setTimeout. */
  schedule?: Schedule;
  /** Stall watchdog ticker; null disables the watchdog (tests opt in). */
  ticker?: Ticker | null;
  /** Health log sink; null silences telemetry. */
  telemetry?: PlaybackTelemetry | null;
  policy?: ReconnectPolicy;
  /** Settings → Playback → Buffer size, read live per tune; default Small. */
  bufferThresholds?: () => BufferThresholds;
  /** The `Provider stream limit` registry; default the app's one instance. */
  concurrency?: StreamConcurrency;
}

export const setTimeoutSchedule: Schedule = (ms, task) => {
  setTimeout(task, ms);
};

export function telemetryOf(deps: EngineDeps): PlaybackTelemetry | null {
  if (deps.telemetry !== undefined) return deps.telemetry;
  return new PlaybackTelemetry(() => Date.now(), consoleTelemetryLog);
}

/** Every reconnect attempt and the spent budget land in the health log (contract C13). */
export function reconnectLog(telemetry: PlaybackTelemetry | null): ReconnectObserver {
  return {
    onArmed: (attempt, of, delayMs, cause) => telemetry?.onReconnect(attempt, of, delayMs, cause),
    onSpent: (cause) => telemetry?.onReconnectSpent(cause),
  };
}

/** The engine's reconnect budget: the injected policy (tests) or the default, retries through `schedule`, every attempt logged. */
export function reconnectorOf(deps: EngineDeps, telemetry: PlaybackTelemetry | null): EngineReconnector {
  return new EngineReconnector(
    deps.policy ?? new ReconnectPolicy(),
    scheduleOf(deps),
    reconnectLog(telemetry),
  );
}

export function tickerOf(deps: EngineDeps): Ticker | null {
  return deps.ticker === undefined ? intervalTicker : deps.ticker;
}

export function scheduleOf(deps: EngineDeps): Schedule {
  return deps.schedule ?? setTimeoutSchedule;
}

/** The runway for the tune starting now (the setting is read live; Small when nothing is wired). */
export function thresholdsOf(deps: EngineDeps): BufferThresholds {
  return deps.bufferThresholds?.() ?? thresholdsFor('Small');
}
