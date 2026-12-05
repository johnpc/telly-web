// The per-key facts `routeKey` consults, assembled once per controller: the
// command executor, the number entry, the live keymap, the PIN card (owns every
// key), the Retry card (owns OK only) and catch-up's pre-route.
import type { SimpleRemoteKey } from '@/core/input/remoteKeys';
import type { CatchupPlayback } from '@/features/catchup';
import type { OverlayState } from './overlay/overlayState';
import type { PlaybackCommands } from './overlay/playbackCommands';
import type { PlaybackOverlay } from './overlay/playbackOverlay';
import type { PlayerKeymap } from './overlay/playerKeymap';
import { offersRetry } from './overlays/streamTrouble';
import type { ControllerDeps } from './playbackController';
import type { KeyContext } from './playbackKeys';
import type { NumberEntry } from './zap/numberEntry';

export function buildKeyContext(
  deps: Pick<ControllerDeps, 'gate' | 'engine'>,
  commands: PlaybackCommands,
  entry: NumberEntry,
  overlays: OverlayState,
  catchup: CatchupPlayback,
  keymap: () => PlayerKeymap,
): KeyContext {
  return {
    commands,
    entry,
    keymap,
    promptOpen: () => deps.gate.prompt !== null,
    retryOffered: () => offersRetry(deps.engine.state, overlays.value),
    preempt: (overlay: PlaybackOverlay, key: SimpleRemoteKey) => catchup.onKey(overlay, key),
  };
}
