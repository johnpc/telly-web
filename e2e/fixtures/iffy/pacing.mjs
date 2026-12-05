// Clocked delivery for the `/iffy/` catalog: how many media seconds the
// provider should have sent `elapsed` wall seconds into a response, and the
// 100 ms tick loop that writes exactly that (188-byte aligned) to a live pipe.
// `realtime`/`starve` set the rate, `slow-ramp` slows the first second, `stall`
// freezes the clock on the SAME connection, `drop` ends the response cleanly
// and `reset` aborts the socket (RST). Mirrors `server.py:pace`.
import { alignDown } from '../tsRate.mjs';

export const TICK_MS = 100;

/** The pacing clock after the stall has been taken out: frozen during it, continuing from `at` after it. */
export function stallAdjusted(profile, elapsed) {
  if (!profile.has('stall')) return elapsed;
  const at = profile.num('stall', 'at');
  const held = profile.num('stall', 'for');
  if (elapsed < at) return elapsed;
  return elapsed < at + held ? at : elapsed - held;
}

/** Media seconds due at `elapsed` wall seconds (the pre-roll burst is on top of this). */
export function mediaSecondsDue(profile, elapsed) {
  const clock = stallAdjusted(profile, elapsed);
  if (!profile.has('slow-ramp')) return clock * profile.rate;
  const ramp = profile.num('slow-ramp', 'ramp');
  const fraction = profile.num('slow-ramp', 'fraction');
  return profile.rate * (Math.min(clock, ramp) * fraction + Math.max(0, clock - ramp));
}

/** 'drop' | 'reset' once the profile's cut moment has passed on the pacing clock, else null. */
export function cutAt(profile, elapsed) {
  const clock = stallAdjusted(profile, elapsed);
  for (const cut of ['drop', 'reset']) {
    if (profile.has(cut) && clock >= profile.num(cut, 'at')) return cut;
  }
  return null;
}

/**
 * Writes `body` to `res` at the profile's clocked rate after an instant pre-roll; stops when the
 * client goes. `alignFrom` is the body's offset into the TS file so chunk ends stay on packet edges.
 */
export function writePaced(res, body, bytesPerSec, profile, alignFrom = 0) {
  const preroll = Math.round(bytesPerSec * profile.prerollSec);
  const t0 = Date.now();
  let sent = 0;
  let timer = null;
  res.on('close', () => clearTimeout(timer));
  res.on('error', () => clearTimeout(timer));
  const tick = () => {
    if (res.destroyed) return;
    const elapsed = (Date.now() - t0) / 1000;
    const cut = cutAt(profile, elapsed);
    if (cut === 'drop') return res.end();
    if (cut === 'reset') return res.socket?.resetAndDestroy();
    const due = Math.min(body.length, preroll + Math.floor(bytesPerSec * mediaSecondsDue(profile, elapsed)));
    const upto = due === body.length ? due : alignDown(due, alignFrom);
    if (upto > sent) {
      res.write(body.subarray(sent, upto));
      sent = upto;
    }
    if (sent >= body.length) return res.end();
    timer = setTimeout(tick, TICK_MS);
  };
  tick();
}
