import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STALLED } from '../connection/engineReconnector';
import { PlaybackTelemetry } from '../telemetry/playbackTelemetry';
import { ReconnectPolicy } from '../connection/reconnectPolicy';
import type { Ticker } from '../connection/stallWatchdog';
import { defineReadOnly, fakeTimeRanges, fire, stubCanvasContext, stubMediaPlayback } from '../testSupport';
import { forgetProbes, rememberProbe } from '../probe/probeMemo';
import { NO_TRACKS, type TrackSnapshot } from './trackModels';
import type { Transport, TransportListener } from '../transport/transport';
import { createVideoElement } from '../video/videoElement';
import { StreamConcurrency } from '../connection/streamConcurrency';
import { WebPlayerEngine } from './webPlayerEngine';
import type { LoadOptions } from './PlayerEngine';
import { RunwayStore } from '../gate/runwayProgress';

class FakeTransport implements Transport {
  readonly kind = 'mpegts';
  tracks: TrackSnapshot = NO_TRACKS;
  loads: string[] = [];
  options: LoadOptions[] = [];
  stops = 0;
  listener: TransportListener | null = null;
  selected: unknown[] = [];
  receiving?: () => boolean;
  load(
    _video: HTMLVideoElement,
    url: string,
    options: LoadOptions,
    listener: TransportListener,
  ): Promise<void> {
    this.loads.push(url);
    this.options.push(options);
    this.listener = listener;
    return Promise.resolve();
  }
  stop(): void {
    this.stops += 1;
  }
  selectVideo(id: string | null): void {
    this.selected.push(['video', id]);
  }
  selectAudio(id: string): void {
    this.selected.push(['audio', id]);
  }
  selectText(id: string | null): void {
    this.selected.push(['text', id]);
  }
}

describe('WebPlayerEngine', () => {
  let transport: FakeTransport;
  let scheduled: { delayMs: number; task: () => void }[];
  let ticks: (() => void)[];
  let lines: string[];
  let video: HTMLVideoElement;
  let engine: WebPlayerEngine;
  let changes: number;

  const ticker: Ticker = (_ms, tick) => {
    ticks.push(tick);
    return () => {
      ticks = ticks.filter((t) => t !== tick);
    };
  };

  beforeEach(() => {
    stubMediaPlayback();
    forgetProbes();
    transport = new FakeTransport();
    scheduled = [];
    ticks = [];
    lines = [];
    changes = 0;
    video = createVideoElement();
    engine = new WebPlayerEngine({
      transportFor: () => Promise.resolve(transport),
      schedule: (delayMs, task) => scheduled.push({ delayMs, task }),
      ticker,
      telemetry: new PlaybackTelemetry(
        () => 0,
        (line) => lines.push(line),
      ),
      policy: new ReconnectPolicy({ maxAttempts: 2 }),
      // A registry per test: the engines here are never released, and the app's shared one would
      // read every earlier test's stream as a sibling on host `s` (see streamSession.test.ts).
      concurrency: new StreamConcurrency(),
    });
    engine.attach(video);
    engine.subscribe(() => {
      changes += 1;
    });
  });

  const loaded = (): Promise<void> => vi.waitFor(() => expect(transport.loads.length).toBeGreaterThan(0));

  it('load → Buffering, tunes the transport, plays, and READY → Playing (data-state follows)', async () => {
    const play = vi.spyOn(video, 'play');
    engine.load('http://s/1.ts', { live: true });
    expect(engine.state.kind).toBe('Buffering');
    expect(video.dataset.state).toBe('Buffering');
    await loaded();
    expect(play).toHaveBeenCalledTimes(1);
    fire(video, 'playing');
    expect(engine.state.kind).toBe('Playing');
    expect(video.dataset.state).toBe('Playing');
    expect(lines[0]).toBe('tune s/…/1.ts');
  });

  it('skips a re-load of the stream already playing (guide ↔ fullscreen hand-over)', async () => {
    engine.load('http://s/1.ts', { live: true });
    await loaded();
    fire(video, 'playing');
    engine.load('http://s/1.ts', { live: true });
    engine.load('http://s/2.ts', { live: true });
    await vi.waitFor(() => expect(transport.loads).toEqual(['http://s/1.ts', 'http://s/2.ts']));
    expect(transport.stops).toBe(1);
  });

  it('maps element events: waiting → Buffering, ended → Ended for a finite file', async () => {
    rememberProbe('http://s/1.ts', { ok: true, contentType: 'video/mp2t', contentLength: 1_000 }, Date.now());
    engine.load('http://s/1.ts', { live: true });
    await loaded();
    fire(video, 'playing');
    fire(video, 'waiting');
    expect(engine.state).toEqual({ kind: 'Buffering', attempt: 0, of: 2 });
    fire(video, 'ended');
    expect(engine.state.kind).toBe('Ended');
    expect(scheduled.filter((s) => s.delayMs < 30_000)).toHaveLength(0);
  });

  it('a live pipe that ends is a drop: Reconnecting within the first backoff, logged (C5, C13)', async () => {
    engine.load('http://s/1.ts', { live: true });
    await loaded();
    fire(video, 'playing');
    fire(video, 'ended');
    expect(engine.state).toEqual({ kind: 'Reconnecting', attempt: 1, of: 2, epoch: 2 });
    expect(scheduled.map((s) => s.delayMs)).toEqual([30_000, 1_000]);
    expect(lines).toContain('reconnect 1/2 in 1000ms: STREAM_ENDED');
    scheduled[1]?.task();
    await vi.waitFor(() => expect(transport.loads).toEqual(['http://s/1.ts', 'http://s/1.ts']));
    // The retry's re-tune buffers under the retry's number, so the pill stays until the picture is back.
    fire(video, 'loadstart');
    expect(engine.state).toEqual({ kind: 'Buffering', attempt: 1, of: 2 });
    fire(video, 'playing');
    expect(engine.state.kind).toBe('Playing');
  });

  it('an error arms a backoff retry that re-tunes the same stream on the same budget', async () => {
    engine.load('http://s/1.ts', { live: true });
    await loaded();
    transport.listener?.onError('NetworkError/Exception');
    expect(engine.state).toEqual({ kind: 'Reconnecting', attempt: 1, of: 2, epoch: 1 });
    expect(scheduled.map((s) => s.delayMs)).toEqual([1_000]);
    expect(lines).toContain('load error: NetworkError/Exception');
    scheduled[0]?.task();
    await vi.waitFor(() => expect(transport.loads).toEqual(['http://s/1.ts', 'http://s/1.ts']));
    fire(video, 'playing');
    expect(engine.state.kind).toBe('Playing');
  });

  it('a zap during a reconnect retires the armed retry; the budget spends to Error', async () => {
    engine.load('http://s/1.ts', { live: true });
    await loaded();
    fire(video, 'error');
    engine.load('http://s/2.ts', { live: true });
    await vi.waitFor(() => expect(transport.loads).toEqual(['http://s/1.ts', 'http://s/2.ts']));
    scheduled[0]?.task();
    await Promise.resolve();
    expect(transport.loads).toHaveLength(2);

    // One failure per attempt: a second report while the retry is armed is logged, never a second arm.
    transport.listener?.onError('a');
    transport.listener?.onError('a-again');
    expect(engine.state).toMatchObject({ kind: 'Reconnecting', attempt: 1 });
    scheduled.filter((s) => s.delayMs < 30_000)[1]?.task();
    await vi.waitFor(() => expect(transport.loads).toHaveLength(3));
    transport.listener?.onError('b');
    scheduled.filter((s) => s.delayMs < 30_000)[2]?.task();
    await vi.waitFor(() => expect(transport.loads).toHaveLength(4));
    transport.listener?.onError('MEDIA_ERR_DECODE');
    expect(engine.state).toEqual({ kind: 'Error', message: 'MEDIA_ERR_DECODE' });
    transport.listener?.onError('late');
    expect(engine.state).toEqual({ kind: 'Error', message: 'MEDIA_ERR_DECODE' });
    expect(lines).toContain('load error: late');
  });

  it('a transport that cannot be built fails onto the reconnect budget', async () => {
    const broken = new WebPlayerEngine({
      transportFor: () => Promise.reject(new Error('no MSE')),
      schedule: (delayMs, task) => scheduled.push({ delayMs, task }),
      ticker: null,
      telemetry: null,
      concurrency: new StreamConcurrency(),
    });
    broken.attach(createVideoElement());
    broken.load('http://s/1.ts', { live: true });
    await vi.waitFor(() => expect(broken.state.kind).toBe('Reconnecting'));
  });

  it('stop → Idle, transport stopped, retry retired; release removes the video and the watchdog', async () => {
    const host = document.createElement('div');
    engine.moveVideoTo(host);
    engine.load('http://s/1.ts', { live: true });
    await loaded();
    transport.listener?.onError('drop');
    engine.stop();
    expect(engine.state.kind).toBe('Idle');
    expect(transport.stops).toBe(1);
    scheduled[0]?.task();
    await Promise.resolve();
    expect(transport.loads).toHaveLength(1);

    expect(ticks).toHaveLength(1);
    engine.release();
    expect(ticks).toHaveLength(0);
    expect(engine.video).toBeNull();
    expect(host.children).toHaveLength(0);
  });

  it('the watchdog recovers a silently frozen stream through the reconnect budget', async () => {
    engine.load('http://s/1.ts', { live: true });
    await loaded();
    fire(video, 'playing');
    video.currentTime = 5;
    for (let i = 0; i < 4; i += 1) ticks[0]?.();
    expect(engine.state.kind).toBe('Playing');
    ticks[0]?.();
    // READY bumped the epoch to 2; the stall arms a retry under it (the 30 s stable check was posted first).
    expect(engine.state).toEqual({ kind: 'Reconnecting', attempt: 1, of: 2, epoch: 2 });
    const retries = (): { delayMs: number; task: () => void }[] =>
      scheduled.filter((s) => s.delayMs < 30_000);

    retries()[0]?.task();
    await vi.waitFor(() => expect(transport.loads).toHaveLength(2));
    fire(video, 'waiting');
    // Buffering with nothing arriving (no bytes, no buffered growth): wedged after 4 ticks (~8 s).
    for (let i = 0; i < 4; i += 1) ticks[0]?.();
    expect(engine.state).toEqual({ kind: 'Reconnecting', attempt: 2, of: 2, epoch: 2 });
    retries()[1]?.task();
    await vi.waitFor(() => expect(transport.loads).toHaveLength(3));
    fire(video, 'waiting');
    for (let i = 0; i < 4; i += 1) ticks[0]?.();
    expect(engine.state).toEqual({ kind: 'Error', message: STALLED });
    expect(lines).toContain('reconnect budget spent: STREAM_STALLED');
  });

  it('a user pause is never a stall, and buffering while bytes arrive is the gate at work', async () => {
    transport.receiving = () => true;
    engine.load('http://s/1.ts', { live: true });
    await loaded();
    fire(video, 'playing');
    fire(video, 'waiting');
    for (let i = 0; i < 10; i += 1) ticks[0]?.();
    expect(engine.state.kind).toBe('Buffering');
    delete transport.receiving;
    engine.pause();
    for (let i = 0; i < 10; i += 1) ticks[0]?.();
    expect(engine.state.kind).toBe('Buffering');
    expect(scheduled.filter((s) => s.delayMs < 30_000)).toHaveLength(0);
  });

  it('a picture that stops mid-play is held over the element until it is back (the resume wait shows a bar, not a card)', async () => {
    const host = document.createElement('div');
    engine.moveVideoTo(host);
    const canvas = host.querySelector('canvas');
    expect(canvas).not.toBeNull();
    stubCanvasContext(canvas as HTMLCanvasElement, { drawImage: () => undefined });
    defineReadOnly(video, 'readyState', 4);
    defineReadOnly(video, 'videoWidth', 1280);
    defineReadOnly(video, 'videoHeight', 720);
    engine.load('http://s/1.ts', { live: true });
    await loaded();
    fire(video, 'playing');
    expect(engine.heldFrame.kind).toBe('Empty');
    fire(video, 'waiting');
    expect(engine.heldFrame.kind).toBe('Held');
    expect(engine.state.kind).toBe('Buffering');
    fire(video, 'playing');
    expect(engine.heldFrame.kind).toBe('Empty');
  });

  it('pause/play toggle the paused flag and notify; load resets it', async () => {
    const pause = vi.spyOn(video, 'pause');
    engine.load('http://s/1.ts', { live: true });
    await loaded();
    const before = changes;
    engine.pause();
    expect(engine.paused).toBe(true);
    expect(pause).toHaveBeenCalledTimes(1);
    expect(changes).toBe(before + 1);
    engine.play();
    expect(engine.paused).toBe(false);
    engine.pause();
    engine.load('http://s/1.ts', { live: true });
    expect(engine.paused).toBe(false);
    await vi.waitFor(() => expect(transport.loads).toHaveLength(2));
  });

  it('tracks come from the transport and picks are delegated to it', async () => {
    engine.load('http://s/1.ts', { live: true });
    await loaded();
    const snapshot: TrackSnapshot = {
      ...NO_TRACKS,
      audios: [{ id: 'audio:0', language: 'en', channels: 2 }],
    };
    const before = changes;
    transport.listener?.onTracksChanged(snapshot);
    expect(engine.tracks).toBe(snapshot);
    expect(changes).toBe(before + 1);
    engine.selectVideoTrack('level:1');
    engine.selectAudioTrack('audio:0');
    engine.selectTextTrack(null);
    expect(transport.selected).toEqual([
      ['video', 'level:1'],
      ['audio', 'audio:0'],
      ['text', null],
    ]);
    engine.stop();
    expect(engine.tracks).toEqual(NO_TRACKS);
  });

  it('stream details merge element size at READY with transport facts', async () => {
    defineReadOnly(video, 'videoWidth', 1280);
    defineReadOnly(video, 'videoHeight', 720);
    engine.load('http://s/1.ts', { live: true });
    await loaded();
    transport.listener?.onDetails({ frameRate: 25, audioChannels: 1 });
    fire(video, 'playing');
    expect(engine.streamDetails()).toEqual({ width: 1280, height: 720, frameRate: 25, audioChannels: 1 });
  });

  it('element-level controls: seek, position, duration, buffered, volume, mute, resize, audio sync', () => {
    engine.seekTo(2_500);
    expect(engine.positionMs).toBe(2_500);
    expect(engine.durationMs).toBe(0);
    defineReadOnly(video, 'buffered', fakeTimeRanges([[0, 4]]));
    expect(engine.buffered).toEqual([{ startMs: 0, endMs: 4_000 }]);
    engine.volume = 0.5;
    expect(video.volume).toBe(0.5);
    engine.volume = 7;
    expect(engine.volume).toBe(1);
    engine.muted = true;
    expect(video.muted).toBe(true);
    expect(engine.muted).toBe(true);
    engine.resizeMode = 'Zoom';
    expect(video.style.objectFit).toBe('cover');
    expect(engine.resizeMode).toBe('Zoom');
    expect(engine.audioSyncSupport).toBe('unsupported');
    engine.audioSyncMs = 200;
    expect(engine.audioSyncMs).toBe(0);
  });

  it('hands every tune its runway store and publishes the gate readings written there', async () => {
    engine.load('http://s/1.ts', { live: true });
    await loaded();
    const options = transport.options[0];
    expect(options?.buffer).toEqual({ runwaySec: 6 });
    expect(options?.runway).toBeInstanceOf(RunwayStore);
    expect(engine.runway).toEqual({ ahead: 0, need: 0 });
    const before = changes;
    options?.runway?.set({ ahead: 2.5, need: 6 });
    expect(engine.runway).toEqual({ ahead: 2.5, need: 6 });
    expect(changes).toBe(before + 1);
  });

  it('holds the last frame over the element from a zap until the next stream renders', async () => {
    const host = document.createElement('div');
    engine.moveVideoTo(host);
    const canvas = host.querySelector('canvas') as HTMLCanvasElement;
    expect(host.lastElementChild).toBe(canvas);
    const drawImage = vi.fn();
    stubCanvasContext(canvas, { drawImage });
    engine.load('http://s/1.ts', { live: true });
    await loaded();
    expect(engine.heldFrame).toEqual({ kind: 'Empty' });
    fire(video, 'playing');
    defineReadOnly(video, 'readyState', 4);
    defineReadOnly(video, 'videoWidth', 1280);
    defineReadOnly(video, 'videoHeight', 720);
    const before = changes;
    engine.load('http://s/2.ts', { live: true });
    expect(engine.heldFrame).toEqual({ kind: 'Held' });
    expect(changes).toBe(before + 2);
    expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 1280, 720);
    expect(canvas.hidden).toBe(false);
    await vi.waitFor(() => expect(transport.loads).toHaveLength(2));
    fire(video, 'playing');
    expect(engine.heldFrame).toEqual({ kind: 'Empty' });
    expect(canvas.hidden).toBe(true);
    engine.load('http://s/3.ts', { live: true });
    expect(engine.heldFrame.kind).toBe('Held');
    engine.stop();
    expect(engine.heldFrame.kind).toBe('Empty');
    engine.release();
    expect(host.children).toHaveLength(0);
  });

  it('a reconnect keeps the held picture under the pill; a spent budget drops it', async () => {
    const host = document.createElement('div');
    engine.moveVideoTo(host);
    const canvas = host.querySelector('canvas') as HTMLCanvasElement;
    stubCanvasContext(canvas, { drawImage: vi.fn() });
    engine.load('http://s/1.ts', { live: true });
    await loaded();
    fire(video, 'playing');
    defineReadOnly(video, 'readyState', 4);
    defineReadOnly(video, 'videoWidth', 1280);
    defineReadOnly(video, 'videoHeight', 720);
    transport.listener?.onError('drop');
    expect(engine.state.kind).toBe('Reconnecting');
    expect(engine.heldFrame.kind).toBe('Empty');
    const retries = (): { delayMs: number; task: () => void }[] =>
      scheduled.filter((s) => s.delayMs < 30_000);
    retries()[0]?.task();
    await vi.waitFor(() => expect(transport.loads).toHaveLength(2));
    expect(engine.heldFrame.kind).toBe('Held');
    transport.listener?.onError('again');
    expect(engine.state).toEqual({ kind: 'Reconnecting', attempt: 2, of: 2, epoch: 2 });
    expect(engine.heldFrame.kind).toBe('Held');
    retries()[1]?.task();
    await vi.waitFor(() => expect(transport.loads).toHaveLength(3));
    transport.listener?.onError('spent');
    expect(engine.state).toEqual({ kind: 'Error', message: 'spent' });
    expect(engine.heldFrame.kind).toBe('Empty');
  });

  it('a detached engine is inert and keeps its settings for the next attach', () => {
    const bare = new WebPlayerEngine({
      transportFor: () => Promise.resolve(transport),
      ticker: null,
      telemetry: null,
    });
    bare.volume = 0.25;
    bare.muted = true;
    bare.resizeMode = 'Fill';
    bare.seekTo(1_000);
    bare.play();
    bare.pause();
    bare.load('http://s/1.ts', { live: true });
    expect(bare.positionMs).toBe(0);
    expect(bare.durationMs).toBe(0);
    expect(bare.buffered).toEqual([]);
    expect(bare.audioSyncSupport).toBe('unsupported');
    const v = createVideoElement();
    bare.attach(v);
    expect(v.volume).toBe(0.25);
    expect(v.muted).toBe(true);
    expect(v.style.objectFit).toBe('fill');
    bare.release();
  });
});
