import { describe, expect, it, vi } from 'vitest';
import type { EngineState, TrackSnapshot } from '@/core/player';
import { NO_TRACKS } from '@/core/player';
import { PlaybackSessionStore } from './playbackSession';
import { bitrateOf, firstFrameOf, resolutionOf, sourceRateOf, streamInfoRows } from './reportPlayback';
import { pictureOf, playingLevel, SessionRecorder } from './sessionRecorder';

interface FakeEngine {
  state: EngineState;
  tracks: TrackSnapshot;
  video: HTMLVideoElement | null;
  buffered: { startMs: number; endMs: number }[];
  subscribe: (listener: () => void) => () => void;
  streamDetails: () => { width: number; height: number; frameRate: number; audioChannels: number };
  notify: () => void;
}

function fakeEngine(video: HTMLVideoElement | null = null): FakeEngine {
  const listeners = new Set<() => void>();
  return {
    state: { kind: 'Buffering', attempt: 0, of: 0 },
    tracks: NO_TRACKS,
    video,
    buffered: [],
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    streamDetails: () => ({ width: 0, height: 0, frameRate: 0, audioChannels: 0 }),
    notify: () => listeners.forEach((listener) => listener()),
  };
}

const START = {
  channelNumber: 1,
  channelName: 'News One',
  streamUrl: 'http://p/live/***/***/1.ts',
  proxied: false,
};

describe('SessionRecorder', () => {
  it('times the first frame from the tune and records the last error', () => {
    const engine = fakeEngine();
    const store = new PlaybackSessionStore();
    let now = 1_000;
    const recorder = new SessionRecorder(engine, store, () => now);
    recorder.start(START);
    expect(store.last).toMatchObject({ channelNumber: 1, timeToFirstFrameMs: null, stalls: 0 });
    now = 7_900;
    engine.state = { kind: 'Playing' };
    engine.notify();
    expect(store.last?.timeToFirstFrameMs).toBe(6_900);
    engine.state = { kind: 'Error', message: 'mediaError/bufferStalledError' };
    engine.notify();
    expect(store.last?.lastError).toBe('mediaError/bufferStalledError');
    // The first frame is timed once; a later Playing does not restate it.
    now = 9_000;
    engine.state = { kind: 'Playing' };
    engine.notify();
    expect(store.last?.timeToFirstFrameMs).toBe(6_900);
    recorder.stop();
  });

  it('counts `waiting` events only after the first frame and reads dropped frames', () => {
    const video = document.createElement('video');
    const quality = {
      droppedVideoFrames: 0,
      totalVideoFrames: 100,
      corruptedVideoFrames: 0,
      creationTime: 0,
    };
    video.getVideoPlaybackQuality = () => quality as VideoPlaybackQuality;
    const engine = fakeEngine(video);
    const store = new PlaybackSessionStore();
    const recorder = new SessionRecorder(engine, store, () => 0);
    recorder.start(START);
    // Before the first frame a `waiting` is the initial buffering, not a stall.
    video.dispatchEvent(new Event('waiting'));
    expect(store.last?.stalls).toBe(0);
    engine.state = { kind: 'Playing' };
    engine.notify();
    video.dispatchEvent(new Event('waiting'));
    video.dispatchEvent(new Event('waiting'));
    expect(store.last?.stalls).toBe(2);
    quality.droppedVideoFrames = 7;
    engine.notify();
    expect(store.last?.droppedFrames).toBe(7);
    recorder.stop();
    video.dispatchEvent(new Event('waiting'));
    expect(store.last?.stalls).toBe(2);
  });

  it('measures the source rate from the first frame — media seconds delivered per wall second (C10)', () => {
    const engine = fakeEngine();
    const store = new PlaybackSessionStore();
    let now = 0;
    const recorder = new SessionRecorder(engine, store, () => now);
    recorder.start(START);
    engine.buffered = [{ startMs: 0, endMs: 6_000 }];
    engine.state = { kind: 'Playing' };
    engine.notify();
    expect(store.last?.sourceRate).toBeNull();
    // 20 s later the buffered end moved 14 s: a 0.7× source (the first 10 s are too short to judge).
    now = 9_000;
    engine.buffered = [{ startMs: 0, endMs: 12_300 }];
    engine.notify();
    expect(store.last?.sourceRate).toBeNull();
    now = 20_000;
    engine.buffered = [{ startMs: 0, endMs: 20_000 }];
    engine.notify();
    expect(store.last?.sourceRate).toBe(0.7);
    const session = store.last;
    if (session === null) throw new Error('no session');
    expect(sourceRateOf(session)).toBe(
      '0.70× real time — source slower than real time, playback must rebuffer',
    );
    expect(sourceRateOf({ ...session, sourceRate: 1.02 })).toBe('1.02× real time');
    expect(sourceRateOf({ ...session, sourceRate: null })).toBe('not measured yet');
    expect(streamInfoRows(session)).toContainEqual(['Source rate', sourceRateOf(session)]);
    recorder.stop();
  });

  it('starting a new session replaces the old one and detaches the previous listeners', () => {
    const engine = fakeEngine();
    const unsubscribe = vi.fn();
    engine.subscribe = () => unsubscribe;
    const store = new PlaybackSessionStore();
    const recorder = new SessionRecorder(engine, store, () => 0);
    recorder.start(START);
    recorder.start({ ...START, channelNumber: 7, channelName: 'Sports' });
    expect(unsubscribe).toHaveBeenCalled();
    expect(store.last?.channelNumber).toBe(7);
  });

  it('samples nothing before a session starts', () => {
    const store = new PlaybackSessionStore();
    new SessionRecorder(fakeEngine(), store, () => 0).sample();
    expect(store.last).toBeNull();
  });

  it('prefers the hls level for the picture and falls back to the element', () => {
    const engine = fakeEngine();
    expect(playingLevel(engine)).toBeNull();
    expect(pictureOf(engine)).toEqual({ source: 'unknown', width: 0, height: 0, bitrate: 0 });
    engine.streamDetails = () => ({ width: 1280, height: 720, frameRate: 25, audioChannels: 2 });
    expect(pictureOf(engine)).toMatchObject({ source: 'video-element', width: 1280, bitrate: 0 });
    engine.tracks = {
      ...NO_TRACKS,
      videos: [
        { id: 'level:0', width: 640, height: 360, bitrate: 800_000 },
        { id: 'level:1', width: 1280, height: 720, bitrate: 2_100_000 },
      ],
    };
    // Auto level: the level whose picture matches what the element reports.
    expect(pictureOf(engine)).toMatchObject({ source: 'hls-level', width: 1280, bitrate: 2_100_000 });
    engine.tracks = { ...engine.tracks, videoOverrideId: 'level:0' };
    expect(pictureOf(engine)).toMatchObject({ width: 640, bitrate: 800_000 });
    // A single level is the playing one whatever the element says.
    engine.tracks = { ...NO_TRACKS, videos: [{ id: 'level:9', width: 1920, height: 1080, bitrate: 0 }] };
    expect(pictureOf(engine)).toMatchObject({ source: 'hls-level', width: 1920 });
  });

  it('words every row for the overlay and the report alike', () => {
    const store = new PlaybackSessionStore();
    const recorder = new SessionRecorder(fakeEngine(), store, () => 0);
    recorder.start(START);
    const session = store.last;
    if (session === null) throw new Error('no session');
    expect(resolutionOf(session)).toBe('unknown');
    expect(bitrateOf(session)).toBe('not declared');
    expect(firstFrameOf(session)).toBe('no frame yet');
    expect(streamInfoRows(session)[0]).toEqual(['Channel', '1 News One']);
    expect(streamInfoRows({ ...session, bitrate: 2_148_000 })[4]).toEqual(['Bitrate', '2.1 Mbps']);
    expect(streamInfoRows({ ...session, width: 1280, height: 720 })[3]?.[1]).toContain('1280 × 720');
  });
});
