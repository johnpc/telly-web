// Safari (WebKit) lets `play()` start sound only while a user gesture is on
// the call stack, and a tune's `play()` comes seconds later — after the buffer
// gate's runway — so it is refused with `NotAllowedError`. Chromium's sticky
// activation never refuses it. WebKit lifts the restriction FOR THE ELEMENT
// the moment `play()` is called inside any gesture, even one the gate then
// pauses again, so the element's first key press / tap unlocks every later
// tune. Measured 2026-12-01 (Playwright WebKit vs telly.jpc.io): no unlock →
// every gated `play()` refused; one keydown + `play()` → the next gated
// `play()` ran. Keys only count once the element has a source: an unlock on an
// empty element is not remembered, so an early press is left for the next one.

export const GESTURE_EVENTS = ['keydown', 'pointerdown', 'touchend'] as const;

function hasSource(video: HTMLVideoElement): boolean {
  return video.currentSrc !== '' || video.src !== '' || (video.srcObject ?? null) !== null;
}

const NOOP = (): void => undefined;

/** `play()` whose refusal or synchronous throw (jsdom) is swallowed: the gesture is spent either way. */
function playQuietly(video: HTMLVideoElement): void {
  try {
    const result: unknown = video.play();
    if (result instanceof Promise) result.catch(NOOP);
  } catch {
    // Nothing to do: the next tune's own play() reports what happens.
  }
}

/** Adds `handler` for every gesture kind (capture phase); returns the remover. */
function listenAll(target: EventTarget, handler: () => void): () => void {
  for (const type of GESTURE_EVENTS) target.addEventListener(type, handler, true);
  return () => {
    for (const type of GESTURE_EVENTS) target.removeEventListener(type, handler, true);
  };
}

/** Arms the unlock; returns the disarm (also called once the unlock has been spent). */
export function unlockPlaybackOnFirstGesture(
  video: HTMLVideoElement,
  target: EventTarget | null = typeof window === 'undefined' ? null : window,
): () => void {
  if (target === null) return NOOP;
  let disarm = NOOP;
  const onGesture = (): void => {
    if (!hasSource(video)) return;
    disarm();
    playQuietly(video);
  };
  disarm = listenAll(target, onGesture);
  return disarm;
}
