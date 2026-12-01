import type { JSX } from 'react';
import { Focusable } from '@/core/focus/Focusable';
import { FocusScope } from '@/core/focus/FocusScope';
import type { PlaybackSessionSummary } from './playbackSession';
import { streamInfoRows } from './reportPlayback';

export const STREAM_INFO_TESTID = 'stream-info';

/** One label/value line; focusable so the remote can walk (and so scroll) the whole list. */
function InfoRow({ label, value, index }: { label: string; value: string; index: number }): JSX.Element {
  return (
    <Focusable
      focusId={`stream-info-${index}`}
      role="listitem"
      data-stream-info-label={label}
      className="flex items-baseline gap-6 rounded px-6 py-3 text-telly-text"
      focusedClassName="bg-telly-settings-focus-fill focused:text-telly-focus-text"
    >
      {() => (
        <>
          <span className="w-[14rem] shrink-0 text-[1.5rem] text-telly-text-guidance-muted">{label}</span>
          <span className="min-w-0 flex-1 break-all text-[1.75rem]">{value}</span>
        </>
      )}
    </Focusable>
  );
}

/**
 * "Stream info": what the player is actually doing with the current channel
 * — the redacted URL, direct or proxied, the picture and its source
 * (hls.js level or the `<video>` element), time to first frame, stalls,
 * dropped frames and the last error. The same facts the diagnostics report
 * carries, so a viewer can read out what a maintainer will later read in a
 * paste. BACK closes it (the pushed-overlay rule).
 */
export function StreamInfoScreen({ session }: { session: PlaybackSessionSummary | null }): JSX.Element {
  return (
    <FocusScope id="stream-info" trap autoFocus="first">
      <div
        className="absolute inset-0 flex flex-col bg-black/85 px-[6%] py-[4%]"
        data-testid={STREAM_INFO_TESTID}
      >
        <h1 className="pb-6 text-[2.25rem] text-telly-text">Stream info</h1>
        {session === null ? (
          <p className="text-[1.75rem] text-telly-text-muted">Nothing is playing yet.</p>
        ) : (
          <ul className="m-0 list-none overflow-y-auto p-0" role="list">
            {streamInfoRows(session).map(([label, value], index) => (
              <li key={label}>
                <InfoRow label={label} value={value} index={index} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </FocusScope>
  );
}
