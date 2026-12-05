import { describe, expect, it, vi } from 'vitest';
import { PlaybackCommands } from './overlay/playbackCommands';
import { OverlayState } from './overlay/overlayState';
import { DEFAULT_KEYMAP } from './overlay/playerKeymap';
import { type KeyContext, routeKey } from './playbackKeys';
import { NumberEntry } from './zap/numberEntry';

function context(retryOffered: boolean): KeyContext & { commands: PlaybackCommands } {
  const overlays = new OverlayState({ set: () => 0 as never, clear: () => undefined });
  const commands = new PlaybackCommands({ zap: vi.fn(() => true) }, overlays);
  return {
    commands,
    entry: new NumberEntry(() => undefined, undefined, { set: () => 0 as never, clear: () => undefined }),
    keymap: () => DEFAULT_KEYMAP,
    promptOpen: () => false,
    retryOffered: () => retryOffered,
  };
}

describe('routeKey × the Retry card', () => {
  it('lets OK fall through to the focused Retry button while the card is up; every other key stays live (C14)', () => {
    const ctx = context(true);
    expect(routeKey(ctx, 'OK')).toBe(false);
    expect(ctx.commands.overlay.kind).toBe('None');
    expect(routeKey(ctx, 'CHANNEL_UP')).toBe(true);
    expect(routeKey(ctx, 'LONG_OK')).toBe(true);
    expect(ctx.commands.overlay.kind).toBe('QuickBar');
  });

  it('without the card OK opens the info overlay as always', () => {
    const ctx = context(false);
    expect(routeKey(ctx, 'OK')).toBe(true);
    expect(ctx.commands.overlay.kind).toBe('Info');
  });
});
