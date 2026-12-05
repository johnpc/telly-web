import type { JSX } from 'react';
import { Focusable } from '@/core/focus/Focusable';
import { FocusScope } from '@/core/focus/FocusScope';

/** "Reconnecting 2/6" over the kept last frame while the engine retries a dropped or stalled stream. */
export function ReconnectingPill({ label }: { label: string }): JSX.Element {
  return (
    <div
      className="absolute top-[3rem] left-[3rem] rounded-[0.75rem] bg-telly-badge-fill px-[1.75rem] py-[1rem] text-[1.875rem] text-white"
      data-testid="reconnecting"
      aria-live="polite"
    >
      {label}
    </div>
  );
}

interface RetryCardProps {
  title: string;
  detail: string;
  onRetry: () => void;
}

/**
 * The budget is spent (or the stream ended): a centred card naming the cause
 * with ONE focused action, Retry. BACK still opens the TV guide and CH+/CH−
 * still zap — the card never traps the remote (contract C14).
 */
export function RetryCard({ title, detail, onRetry }: RetryCardProps): JSX.Element {
  return (
    <FocusScope id="stream-trouble" autoFocus="first">
      <div className="absolute inset-0 flex items-center justify-center" data-testid="stream-trouble">
        <div className="flex flex-col items-center gap-[1.5rem] rounded-[1rem] bg-telly-overlay-card px-[4rem] py-[3rem]">
          <h2 className="text-[2.25rem] text-telly-text">{title}</h2>
          <p
            className="max-w-[60rem] text-center text-[1.75rem] text-telly-error"
            data-testid="stream-trouble-detail"
          >
            {detail}
          </p>
          <Focusable
            focusId="stream-retry"
            as="button"
            data-testid="stream-retry"
            onClick={onRetry}
            className="rounded-[0.75rem] bg-telly-button-resting px-[3rem] py-[1rem] text-[1.875rem] text-telly-text"
            focusedClassName="bg-telly-settings-focus-fill focused:text-telly-focus-text"
          >
            Retry
          </Focusable>
          <p className="text-[1.375rem] text-telly-text-muted">
            BACK opens the TV guide · CH+ / CH− changes channel
          </p>
        </div>
      </div>
    </FocusScope>
  );
}
