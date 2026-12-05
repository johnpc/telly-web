import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ChannelRow } from '@/core/db/types';
import { MemoryKeyValueStore } from '@/core/kv/memoryKeyValueStore';
import { NO_TRACKS, SharedPlayerEngine, type PlayerEngine } from '@/core/player';
import { createPlaybackDeps } from './playbackDeps';
import { usePlaybackSession } from './usePlaybackSession';

const channel = { id: 1, name: 'A', streamUrl: 'http://x/a.ts', tvgId: 'a' } as ChannelRow;

function Probe({ deps }: { deps: ReturnType<typeof createPlaybackDeps> }) {
  const session = usePlaybackSession(deps);
  if (session === null) return <div>loading</div>;
  return (
    <button onClick={() => session.tuner.start()}>
      {session.channels.length} channels · {session.playing?.kind ?? 'none'}
    </button>
  );
}

describe('usePlaybackSession', () => {
  it('leases the engine, feeds the channel list and reflects the tuned stream', async () => {
    // The diagnostics recorder observes every session through this hook, so the
    // fake engine carries the observation surface too (subscribe / details / tracks).
    const engine = {
      load: vi.fn(),
      stop: vi.fn(),
      release: vi.fn(),
      subscribe: () => () => undefined,
      state: { kind: 'Buffering', attempt: 0, of: 0 },
      tracks: NO_TRACKS,
      video: null,
      buffered: [],
      streamDetails: () => ({ width: 0, height: 0, frameRate: 0, audioChannels: 0 }),
    } as unknown as PlayerEngine & {
      release(): void;
    };
    const shared = new SharedPlayerEngine(() => engine);
    const deps = createPlaybackDeps({
      shared: shared as never,
      store: new MemoryKeyValueStore(),
      recordWatch: async () => undefined,
    });
    deps.channels = async () => [channel];
    render(<Probe deps={deps} />);
    expect(await screen.findByText('1 channels · none')).toBeInTheDocument();
    expect(shared.leaseCount).toBe(1);
    // The list arrives from an async query outside `act`, so the effect that hands it to the
    // tuner may still be pending when the text shows; flush it, or the click tunes nothing
    // (failed ~1 run in 12 before this).
    await act(async () => undefined);
    await act(async () => screen.getByRole('button').click());
    expect(await screen.findByText('1 channels · Live')).toBeInTheDocument();
    expect(engine.load).toHaveBeenCalledWith('http://x/a.ts', { live: true });
  });
});
