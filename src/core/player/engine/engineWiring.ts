// Binds one `<video>` to the engine's observers: media events → connection
// state, telemetry analytics, the frame feed and the stall watchdog. Returns
// the single unwire function `release()` calls, so nothing outlives the
// element (multiview pane engines must not leak tickers).
import type { EngineState } from '../connection/engineState';
import { StallDetector } from '../connection/stallDetector';
import { StallWatchdog, sampleOf, type Ticker } from '../connection/stallWatchdog';
import type { TelemetryAnalytics } from '../telemetry/telemetryAnalytics';
import { bindVideoEvents, type VideoEventHandlers } from '../video/videoEvents';
import type { VideoFeed } from '../telemetry/videoFeed';

export interface Wiring extends VideoEventHandlers {
  stateOf: () => EngineState;
  /** The viewer's own pause (the gate's hold is not one). */
  userPaused: () => boolean;
  /** The current transport saw bytes since the last tick (false when it cannot tell). */
  receiving: () => boolean;
  onStall: () => void;
  analytics: TelemetryAnalytics | null;
  feed: VideoFeed;
  /** null = no watchdog (tests opt in). */
  ticker: Ticker | null;
}

export function wireVideo(video: HTMLVideoElement, wiring: Wiring): () => void {
  const unbind = bindVideoEvents(video, wiring);
  wiring.analytics?.bind(video);
  wiring.feed.attach(video);
  const watchdog = wiring.ticker === null ? null : startWatchdog(video, wiring, wiring.ticker);
  return () => {
    watchdog?.stop();
    unbind();
    wiring.analytics?.unbind();
    wiring.feed.detach();
  };
}

function startWatchdog(video: HTMLVideoElement, wiring: Wiring, ticker: Ticker): StallWatchdog {
  const watchdog = new StallWatchdog(
    new StallDetector(),
    ticker,
    () =>
      sampleOf(video, wiring.stateOf(), { userPaused: wiring.userPaused(), receiving: wiring.receiving() }),
    wiring.onStall,
    () => wiring.analytics?.sample(),
  );
  watchdog.start();
  return watchdog;
}
