// What an MPEG-TS fixture is clocked at: the muxer's PCR span gives the file's
// real duration, so `size ÷ span` is the byte rate a 1× provider pipe delivers
// it at. Shared by the throttled fixture server and the `/iffy/` fault catalog.
export const TS_PACKET = 188;

/** The PID carrying the stream's PCR (ffmpeg clocks a programme off its video), or -1. */
export function pcrPidOf(buf) {
  for (let i = 0; i + TS_PACKET <= buf.length; i += TS_PACKET) {
    if (buf[i] !== 0x47) break;
    const hasAdaptation = (buf[i + 3] & 0x20) !== 0;
    if (hasAdaptation && buf[i + 4] > 0 && (buf[i + 5] & 0x10) !== 0)
      return ((buf[i + 1] & 0x1f) << 8) | buf[i + 2];
  }
  return -1;
}

/** Byte offsets of the packets that start a keyframe on `pid` (payload-unit start + random-access indicator). */
export function keyframeOffsets(buf, pid) {
  const offsets = [];
  for (let i = 0; i + TS_PACKET <= buf.length; i += TS_PACKET) {
    if (buf[i] !== 0x47) break;
    const thisPid = ((buf[i + 1] & 0x1f) << 8) | buf[i + 2];
    const start = (buf[i + 1] & 0x40) !== 0;
    const hasAdaptation = (buf[i + 3] & 0x20) !== 0;
    const rai = hasAdaptation && buf[i + 4] > 0 && (buf[i + 5] & 0x40) !== 0;
    if (thisPid === pid && start && rai) offsets.push(i);
  }
  return offsets;
}

/** Seconds between the first and last PCR of the stream's PCR PID (what the muxer clocked the file at). */
export function pcrSpanSec(buf) {
  let pid = -1;
  let first = -1;
  let last = -1;
  for (let i = 0; i + TS_PACKET <= buf.length; i += TS_PACKET) {
    if (buf[i] !== 0x47) break;
    const hasAdaptation = (buf[i + 3] & 0x20) !== 0;
    if (!hasAdaptation || buf[i + 4] === 0 || (buf[i + 5] & 0x10) === 0) continue;
    const thisPid = ((buf[i + 1] & 0x1f) << 8) | buf[i + 2];
    // 33-bit PCR base: multiply, never shift, past bit 31.
    const base =
      buf[i + 6] * 2 ** 25 + buf[i + 7] * 2 ** 17 + buf[i + 8] * 2 ** 9 + buf[i + 9] * 2 + (buf[i + 10] >> 7);
    if (pid < 0) {
      pid = thisPid;
      first = base;
    }
    if (thisPid === pid) last = base;
  }
  return pid < 0 ? null : (last - first) / 90_000;
}

/** Bytes per second of a `.ts` buffer at real-time rate; throws when the file carries no PCR. */
export function bytesPerSecondOf(buf, name = 'stream') {
  const span = pcrSpanSec(buf);
  if (span === null || span <= 0) throw new Error(`${name}: no PCR; cannot pace at real-time rate`);
  return buf.length / span;
}

/** Largest offset ≤ `n` that ends on a TS packet boundary of the file (`fileStart` is the slice's offset). */
export const alignDown = (n, fileStart = 0) => n - ((fileStart + n) % TS_PACKET);
