// The measurements behind the buffer gate: how much media is buffered past
// the playhead, whether a finite file is already buffered to its end, and the
// runway each Settings → Playback → Buffer size asks for.
//
// ONE runway, built before the first frame and again after an underrun.
// Android's `PlayerTuning` has a shorter start runway, and so did this gate
// until 2026-11-23: measured on a real provider through the TLS relay, a
// cold line sends a ~2 s pre-roll burst and then trickles at ~1× realtime,
// so a short start runway reads as "bursting", plays, and stalls for the long
// runway two seconds later; a 1× pipe cannot build runway while playing, and a
// pipe that truly bursts fills the long runway in under two seconds anyway.

export interface BufferThresholds {
  /** Seconds buffered ahead before the first frame plays and before playback resumes after a stall. */
  runwaySec: number;
}

const THRESHOLDS: Readonly<Record<string, BufferThresholds>> = {
  Small: { runwaySec: 6 },
  Medium: { runwaySec: 8 },
  Large: { runwaySec: 12 },
};

export function thresholdsFor(bufferSize: string): BufferThresholds {
  return THRESHOLDS[bufferSize] ?? THRESHOLDS['Small'] ?? { runwaySec: 6 };
}

/** The widest hole in front of the playhead the gate steps over (a TS stream's first PTS, a discontinuity). */
export const MAX_GAP_SEC = 1;

/**
 * Where the playhead should be to play what is buffered: null when a range already holds it,
 * else the start of the range that begins within `MAX_GAP_SEC` ahead of it. A live MPEG-TS
 * buffer starts a few hundredths after 0, and a playhead parked in that hole fires `waiting`
 * on every `play()` — measured 2026-12-01, ~2,800 hold/release cycles before Chromium stepped
 * over it by itself; a far range (an old VOD buffer past a seek) is never jumped to.
 */
export function gapTarget(video: HTMLVideoElement): number | null {
  const { buffered, currentTime } = video;
  if (isCovered(buffered, currentTime)) return null;
  const next = nextStart(buffered, currentTime);
  return next !== null && next - currentTime <= MAX_GAP_SEC ? next : null;
}

/** True when a buffered range holds `t` (a float epsilon, not the gate's 0.25 s tolerance). */
function isCovered(buffered: TimeRanges, t: number): boolean {
  for (let i = 0; i < buffered.length; i += 1) {
    if (buffered.start(i) <= t + 0.001 && buffered.end(i) > t) return true;
  }
  return false;
}

/** Start of the first buffered range beginning after `t`; null when none does. */
function nextStart(buffered: TimeRanges, t: number): number | null {
  for (let i = 0; i < buffered.length; i += 1) {
    if (buffered.start(i) > t) return buffered.start(i);
  }
  return null;
}

/** Seconds of media buffered beyond the playhead (or beyond the small gap it is about to step over). */
export function bufferedAhead(video: HTMLVideoElement): number {
  const { buffered } = video;
  const from = gapTarget(video) ?? video.currentTime;
  for (let i = buffered.length - 1; i >= 0; i -= 1) {
    if (buffered.start(i) <= from + 0.25) return Math.max(0, buffered.end(i) - from);
  }
  return 0;
}

/** A finite file whose buffer reaches its end has all the runway there is (the archive must be allowed to finish). */
export function bufferedToEnd(video: HTMLVideoElement): boolean {
  const { duration, buffered } = video;
  if (!Number.isFinite(duration) || buffered.length === 0) return false;
  return buffered.end(buffered.length - 1) >= duration - 0.3;
}

/**
 * The least a release at a STILL-GROWING edge needs ahead of the playhead. A live HLS playlist
 * buffered to its edge with NOTHING ahead would play, hit `waiting` at once, hold, be released by
 * the next `progress` and so on four times a second until the next segment lands (seen 2026-12-04
 * on the catalog's live HLS); a quarter second ahead is a real frame to show. It never applies once
 * the media is complete: a finished file's last few hundredths must play so `ended` can fire — a
 * catch-up archive fast-forwarded to its end sat paused there forever (CI, 2026-12-05).
 */
export const EDGE_MIN_SEC = 0.25;

/**
 * True once the element may (re)start: the runway is there, or the file has no more to give.
 * `edgeIsFinal` false = a live MPEG-TS pipe still streaming: WebKit grows its MSE `duration`
 * with every append, so "buffered to its end" would hold on the first bytes (measured
 * 2026-12-01: Safari released the gate at 1.2 s of a 6 s runway; Chromium keeps it Infinity).
 * Once the pipe has finished (a provider's short "too many connections" slate) the end is real.
 */
export function runwayReady(
  video: HTMLVideoElement,
  thresholds: BufferThresholds,
  edgeIsFinal = true,
  /** Nothing more will ever arrive (the download finished, the playlist has its ENDLIST). */
  complete = true,
): boolean {
  const ahead = bufferedAhead(video);
  if (ahead >= thresholds.runwaySec) return true;
  return edgeIsFinal && (complete || ahead >= EDGE_MIN_SEC) && bufferedToEnd(video);
}
