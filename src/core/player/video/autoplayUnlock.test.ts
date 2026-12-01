import { describe, expect, it, vi } from 'vitest';
import { GESTURE_EVENTS, unlockPlaybackOnFirstGesture } from './autoplayUnlock';

function videoWithSource(): HTMLVideoElement {
  const video = document.createElement('video');
  Object.defineProperty(video, 'currentSrc', { configurable: true, get: () => 'blob:x' });
  return video;
}

describe('autoplayUnlock', () => {
  it('calls play() on the element inside the first gesture and then disarms', () => {
    const target = new EventTarget();
    const video = videoWithSource();
    const play = vi.spyOn(video, 'play').mockRejectedValue(new DOMException('aborted', 'AbortError'));
    unlockPlaybackOnFirstGesture(video, target);
    target.dispatchEvent(new Event('keydown'));
    expect(play).toHaveBeenCalledTimes(1);
    target.dispatchEvent(new Event('pointerdown'));
    target.dispatchEvent(new Event('touchend'));
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('leaves an early gesture (no source yet) for the next one', () => {
    const target = new EventTarget();
    const video = document.createElement('video');
    const play = vi.spyOn(video, 'play').mockResolvedValue(undefined);
    unlockPlaybackOnFirstGesture(video, target);
    target.dispatchEvent(new Event('keydown'));
    expect(play).not.toHaveBeenCalled();
    Object.defineProperty(video, 'currentSrc', { configurable: true, get: () => 'blob:x' });
    target.dispatchEvent(new Event('touchend'));
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('listens for every gesture kind and the disarm removes them all', () => {
    const target = new EventTarget();
    const video = videoWithSource();
    const play = vi.spyOn(video, 'play').mockResolvedValue(undefined);
    const disarm = unlockPlaybackOnFirstGesture(video, target);
    disarm();
    for (const type of GESTURE_EVENTS) target.dispatchEvent(new Event(type));
    expect(play).not.toHaveBeenCalled();
    expect(unlockPlaybackOnFirstGesture(video, null)).toBeTypeOf('function');
  });

  it('a synchronous play() throw still spends the gesture', () => {
    const target = new EventTarget();
    const video = videoWithSource();
    const play = vi.spyOn(video, 'play').mockImplementation(() => {
      throw new Error('ancient engine');
    });
    unlockPlaybackOnFirstGesture(video, target);
    target.dispatchEvent(new Event('keydown'));
    target.dispatchEvent(new Event('keydown'));
    expect(play).toHaveBeenCalledTimes(1);
  });
});
