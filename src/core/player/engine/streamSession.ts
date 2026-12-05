// One tuned stream's lifecycle inside the engine (the half of Android's
// `Media3PlayerEngine` that talks to the reconnector): begin → tune through
// the transport → READY retires any armed retry; an error, a watchdog stall or
// a live pipe that ends arms a retry that re-tunes the SAME url on the SAME
// budget; `end` retires everything. Every connection-state write goes through
// the one store. The session also holds the engine's seat in the `Provider
// stream limit` registry (`StreamSlot`): an end that proves the one-stream
// line surfaces `STREAM_LIMITED` instead of a retry, and a tune that would be
// the second stream on a Limited host is refused before it connects. The zap
// frame hold is captured here, right before a (re)tune takes the element's
// picture away and when a playing picture stops for an underrun.
import type { LoadOptions } from './PlayerEngine';
import { ActiveStream } from '../connection/activeStream';
import { buffering, ENDED, PLAYING } from '../connection/engineState';
import { STREAM_LIMITED } from '../connection/streamConcurrency';
import { StreamSlot } from '../connection/streamSlot';
import { streamLabel } from '../telemetry/playbackTelemetry';
import { type SessionDeps, STREAM_ENDED } from './sessionDeps';
import { messageOf, type TransportListener } from '../transport/transport';

export { type SessionDeps, STREAM_ENDED } from './sessionDeps';

export class StreamSession {
  private readonly active = new ActiveStream();
  private last: { url: string; options: LoadOptions } | null = null;

  constructor(
    private readonly deps: SessionDeps,
    private readonly slot = new StreamSlot(deps.concurrency),
  ) {}

  /**
   * A new stream: fresh budget, fresh formats, Buffering, tune. A re-load of
   * the stream already playing is skipped (guide <-> fullscreen hand-over).
   */
  begin(url: string, options: LoadOptions, paused: boolean): void {
    if (this.active.isCurrent(url, this.deps.store.get(), paused)) return;
    this.active.onLoad(url);
    this.last = { url, options };
    this.deps.reconnector.reset();
    this.deps.feed.reset();
    this.deps.telemetry?.onLoad(streamLabel(url));
    this.slot.close('Closed');
    if (this.slot.refuses(url, options)) return this.refuse();
    this.deps.store.set(this.waiting());
    void this.tune(url, options);
  }

  /** Stop / release: drops the transport and retires any armed retry. */
  end(): void {
    this.deps.tuner.cancel();
    this.active.onStop();
    this.last = null;
    this.deps.reconnector.reset();
    this.slot.close('Closed');
  }

  /** READY: a retry armed meanwhile is retired; the budget renews after 30 s of stable play. */
  onReady(): void {
    this.deps.reconnector.onReady();
    this.deps.feed.onReady();
    this.deps.store.set(PLAYING);
  }

  /** loadstart / waiting / seeking: a playing picture that stops is held (the resume wait shows a bar, not a card). */
  onBuffering(): void {
    const video = this.deps.videoOf();
    if (video !== null && this.deps.store.get().kind === 'Playing') this.deps.frames?.capture(video);
    this.deps.store.set(this.waiting());
  }

  /** The element reached the end of its media: a slate on a one-stream line, a dropped live pipe (reconnect), or a file's own end. */
  onEnded(): void {
    const live = this.slot.live;
    if (this.slot.close('Ended')) return this.deps.store.set(STREAM_LIMITED);
    if (live && this.last !== null) return this.fail(STREAM_ENDED);
    this.deps.store.set(ENDED);
  }

  /** One failure per attempt: a library and the element often report the same fault twice (an empty
   *  body is EMPTY_STREAM and then MEDIA_ERR_SRC_NOT_SUPPORTED), so a retry that is armed and waiting,
   *  or a spent budget, is never kicked again; once the retry has fired its own failure counts. */
  fail(message: string): void {
    if (this.last === null) return;
    this.deps.telemetry?.onLoadError(message);
    const { kind } = this.deps.store.get();
    const armed = kind === 'Reconnecting' && this.deps.reconnector.loading === 0;
    if (armed || kind === 'Error') return;
    if (this.slot.close('Error')) return this.deps.store.set(STREAM_LIMITED);
    this.deps.store.set(this.deps.reconnector.onError(message, () => this.retry()));
  }

  onStall(): void {
    if (this.last !== null) this.deps.store.set(this.deps.reconnector.onStall(() => this.retry()));
  }

  /** Buffering, labelled with the retry whose re-tune is loading (0 = a fresh tune). */
  private waiting(): ReturnType<typeof buffering> {
    return buffering(this.deps.reconnector.loading, this.deps.reconnector.of);
  }

  /** The provider is known to carry one stream and another is open: no connection, the honest state. */
  private refuse(): void {
    this.deps.tuner.cancel();
    this.deps.store.set(STREAM_LIMITED);
  }

  private async tune(url: string, options: LoadOptions): Promise<void> {
    const video = this.deps.videoOf();
    if (video === null) return;
    this.deps.frames?.capture(video);
    try {
      if (await this.deps.tuner.tune(video, url, options, this.listener())) {
        this.slot.open(url, options);
        this.deps.onTuned(video);
      }
    } catch (error) {
      this.fail(messageOf(error));
    }
  }

  /** A re-prepare of the current stream on the reconnect budget (never resets it). */
  private retry(): void {
    if (this.last !== null) void this.tune(this.last.url, this.last.options);
  }

  private listener(): TransportListener {
    return {
      onTracksChanged: (snapshot) => this.deps.onTracks(snapshot),
      onDetails: (details) => this.deps.feed.merge(details),
      onError: (message) => this.fail(message),
    };
  }
}
