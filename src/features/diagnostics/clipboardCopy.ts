// @stateMachine('Diagnostics clipboard')
//
// Copying the report to the clipboard, and being honest when that is
// impossible. TV browsers are exactly where this breaks: webOS and Tizen
// ship no `navigator.clipboard`, and a browser that has one still rejects
// the write without a user gesture or over plain http. So the copy is only
// ever an ACCELERATOR — the report is rendered on screen either way, and
// this state says which happened.
export type CopyState =
  | { kind: 'Idle' }
  | { kind: 'Copying' }
  | { kind: 'Copied' }
  /** No usable clipboard: the on-screen report is the fallback. */
  | { kind: 'Unavailable'; reason: string };

export const COPY_IDLE: CopyState = { kind: 'Idle' };

/** What the pane shows under the Copy row for each state. */
export function copyMessage(state: CopyState): string | null {
  switch (state.kind) {
    case 'Idle':
      return null;
    case 'Copying':
      return 'Copying…';
    case 'Copied':
      return 'Copied to the clipboard.';
    case 'Unavailable':
      return `Clipboard unavailable (${state.reason}) — read the report below.`;
  }
}

/** The slice of `navigator.clipboard` this needs. */
export interface ClipboardLike {
  writeText(text: string): Promise<void>;
}

function defaultClipboard(): ClipboardLike | null {
  return typeof navigator === 'undefined' ? null : (navigator.clipboard ?? null);
}

/** Writes `text`, resolving to the state to show (never throws). */
export async function copyToClipboard(
  text: string,
  clipboard: ClipboardLike | null = defaultClipboard(),
): Promise<CopyState> {
  if (clipboard === null) return { kind: 'Unavailable', reason: 'this browser has no clipboard API' };
  try {
    await clipboard.writeText(text);
    return { kind: 'Copied' };
  } catch (error) {
    return { kind: 'Unavailable', reason: error instanceof Error ? error.message : 'the write was refused' };
  }
}
