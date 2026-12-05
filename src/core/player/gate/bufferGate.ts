// Android `PlayerTuning` on the web: a stream is only let run once enough of
// it is buffered, and after a stall it waits for the same runway before
// resuming instead of restarting on the first byte and underrunning again
// (which reads as continuous stutter). The runway follows Settings →
// Playback → Buffer size (Small 6 s, Medium 8 s, Large 12 s — see
// ./bufferRunway.ts for why there is one runway, not a short start one).
// Every transport attaches one gate per tune (mpegts.js, hls.js, native), so
// the setting means the same thing for every stream type; the gate never
// touches a library's own buffering — it only decides when the element may
// play, and a finite file buffered to its end always plays out.
// Measured 2026-11-23 on a real provider through the TLS relay: 0 rebuffers,
// 0 dropped frames over 90 s with a 6 s runway; a 2 s start runway stalled.
import { bufferedAhead, gapTarget, runwayReady, type BufferThresholds } from './bufferRunway';
import { NO_RUNWAY, RunwayStore } from './runwayProgress';
import { safePlay } from '../video/videoElement';

export {
  bufferedAhead,
  bufferedToEnd,
  gapTarget,
  thresholdsFor,
  type BufferThresholds,
} from './bufferRunway';

// @stateMachine('Buffer gate')
/**
 * Starting · Playing · Holding · UserPaused. The gate pauses the element
 * itself while it holds (`holding` tells the engine this is not a user pause)
 * and plays it once the buffered runway is there. Every check publishes the
 * runway it measured to the `RunwayStore` (the UI's "Buffering · 3 s of 6 s").
 */
export type GateState =
  { kind: 'Starting' } | { kind: 'Playing' } | { kind: 'Holding' } | { kind: 'UserPaused' };

export class BufferGate {
  private state: GateState = { kind: 'Starting' };
  /** Gate-issued `pause()` calls whose `pause` event has not arrived yet — a count, not a flag: a second `play()`
   *  (the engine's start, the surface re-parenting, the autoplay unlock) can land before the first event does,
   *  and a flag then read the second event as the viewer's pause and held the stream forever (2026-12-04). */
  private ownPauses = 0;

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly thresholds: BufferThresholds,
    private readonly runway: RunwayStore = new RunwayStore(),
    /** False while a live pipe is still streaming: its buffered end is not the media's end. */
    private readonly edgeIsFinal: () => boolean = () => true,
    /** False while more media may still arrive (a live playlist, an unfinished download): an edge release then needs EDGE_MIN_SEC ahead. */
    private readonly complete: () => boolean = () => true,
  ) {
    // Nothing of the new stream has arrived yet; the element may still report the old one's ranges.
    this.runway.set({ ahead: 0, need: thresholds.runwaySec });
    this.mark();
  }

  /** The gate's mode on the element (`data-gate`), beside the engine's `data-state`, so a wait can be read off the DOM. */
  private mark(): void {
    this.video.dataset.gate = this.state.kind;
  }

  get current(): GateState {
    return this.state;
  }

  /** True while the gate (not the user) keeps the element paused. */
  get holding(): boolean {
    return this.state.kind !== 'Playing' && this.state.kind !== 'UserPaused';
  }

  /** `play`: a user play while paused, or the engine's first start — held until the runway exists. */
  onPlay(): void {
    if (this.state.kind === 'UserPaused') this.state = { kind: 'Starting' };
    this.mark();
    this.check();
  }

  /** `pause` not issued by the gate = the user's. */
  onPause(): void {
    if (this.ownPauses > 0) this.ownPauses -= 1;
    else this.state = { kind: 'UserPaused' };
    this.mark();
  }

  /** `waiting` while playing: an underrun — hold until the runway is back. A playhead in a small
   *  hole in front of buffered media is not an underrun: step over it and keep playing. */
  onWaiting(): void {
    if (this.state.kind !== 'Playing') return;
    if (!this.stepOverGap()) this.hold({ kind: 'Holding' });
  }

  /** `progress` / `timeupdate`: enough runway lets a held element go. */
  onProgress(): void {
    this.check();
  }

  /** Detach: this gate's reading leaves the store (the next tune's gate publishes its own). */
  release(): void {
    this.runway.set(NO_RUNWAY);
  }

  private check(): void {
    const s = this.state;
    if (s.kind !== 'Starting' && s.kind !== 'Holding') return;
    this.publish();
    if (!runwayReady(this.video, this.thresholds, this.edgeIsFinal(), this.complete())) return this.hold(s);
    this.state = { kind: 'Playing' };
    this.mark();
    this.stepOverGap();
    safePlay(this.video, () => this.blocked());
  }

  /** Moves the playhead onto buffered media across a hole of at most `MAX_GAP_SEC`; true when it moved. */
  private stepOverGap(): boolean {
    const target = gapTarget(this.video);
    if (target === null) return false;
    this.video.currentTime = target;
    return true;
  }

  /** The runway is there but the browser refused `play()` without a gesture: tell the UI to ask for a key. */
  private blocked(): void {
    this.runway.set({ ...this.runway.get(), blocked: true });
  }

  private publish(): void {
    this.runway.set({ ahead: bufferedAhead(this.video), need: this.thresholds.runwaySec });
  }

  private hold(next: GateState): void {
    this.state = next;
    this.mark();
    if (!this.video.paused) {
      this.ownPauses += 1;
      this.video.pause();
    }
  }
}
