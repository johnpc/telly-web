import type { JSX } from 'react';
import { playbackGate } from '../gate/playbackGate';
import { PinPrompt } from '../gate/PinPromptScreen';
import type { PlaybackController } from '../playbackController';
import type { PlaybackSession } from '../tune/usePlaybackSession';
import { NumberEntryPill } from '../zap/ZapOverlayScreen';
import { MenuLayers } from './MenuLayersScreen';
import { OverlayLayer } from './OverlayLayerScreen';
import { ReconnectingPill, RetryCard } from './StreamTroubleScreen';
import { chromeAttrs, type PlaybackView, usePlaybackView } from './usePlaybackView';
import { ZapWait } from './ZapWaitScreen';

interface PillsProps {
  view: PlaybackView;
  ctl: PlaybackController;
  session: PlaybackSession;
}

/** "Reconnecting n/N" while a retry runs; the Retry card once the budget is spent (Retry re-tunes the channel). */
function Trouble({ view, session }: Pick<PillsProps, 'view' | 'session'>): JSX.Element | null {
  const { trouble } = view;
  if (trouble.kind === 'Reconnecting') return <ReconnectingPill label={trouble.label} />;
  if (trouble.kind === 'Failed') {
    return <RetryCard title={trouble.title} detail={trouble.detail} onRetry={() => session.tuner.retune()} />;
  }
  return null;
}

/** The number-entry pill, the stream-trouble pill / card and the tune-gate PIN card, over whatever overlay is up. */
function Pills({ view, ctl, session }: PillsProps): JSX.Element {
  return (
    <>
      {view.digits !== null && <NumberEntryPill digits={view.digits} />}
      <Trouble view={view} session={session} />
      {view.prompt !== null && (
        <PinPrompt
          title="Enter PIN"
          keyboard={playbackGate.gate.keyboardPin}
          onSubmit={(pin) => ctl.prompt.submit(pin)}
          onDismiss={() => ctl.prompt.dismiss()}
        />
      )}
    </>
  );
}

/** Everything over the video surface: the zap wait (lowest), the active overlay, the sheet layers and the pills. */
export function Chrome({ session, ctl }: { session: PlaybackSession; ctl: PlaybackController }): JSX.Element {
  const view = usePlaybackView(session, ctl);
  const layer = { view, ctl, session };
  return (
    <div className="absolute inset-0" {...chromeAttrs(view)}>
      <ZapWait view={view.zapWait} />
      <OverlayLayer {...layer} />
      <MenuLayers {...layer} />
      <Pills {...layer} />
    </div>
  );
}
