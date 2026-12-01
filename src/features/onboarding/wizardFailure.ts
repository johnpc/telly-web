// What the wizard can show under its URL / EPG field: every typed playlist
// load failure (the URL step's whole point — the user has to know whether
// the provider said 403, sent no CORS headers or answered a login page),
// plus the one failure that is not a load at all: the browser refusing to
// write the imported playlist to IndexedDB.
import { failureMessage } from '@/features/playlist/playlistFailureCopy';
import type { PlaylistLoadFailure } from '@/features/playlist/playlistLoadFailure';

export const SAVE_FAILED = { kind: 'SAVE_FAILED' } as const;

export type WizardFailure = PlaylistLoadFailure | typeof SAVE_FAILED;

/** The one line under the field (Android `WizardError` string resources). */
export function wizardErrorText(failure: WizardFailure): string {
  if (failure.kind === 'SAVE_FAILED') return 'Could not save the playlist. Try again.';
  return failureMessage(failure);
}
