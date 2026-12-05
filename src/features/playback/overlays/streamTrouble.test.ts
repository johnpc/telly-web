import { describe, expect, it } from 'vitest';
import { EMPTY_STREAM, STALLED, STREAM_ENDED, STREAM_LIMIT_MESSAGE } from '@/core/player';
import { INFO, NONE, PANEL, ZAP_INFO } from '../overlay/playbackOverlay';
import { describeFailure, offersRetry, troubleOf } from './streamTrouble';

describe('streamTrouble', () => {
  it('shows "Reconnecting n/N" while a retry is armed or its re-tune is loading, over any overlay', () => {
    expect(troubleOf({ kind: 'Reconnecting', attempt: 1, of: 4, epoch: 0 }, NONE)).toEqual({
      kind: 'Reconnecting',
      label: 'Reconnecting 1/4',
    });
    expect(troubleOf({ kind: 'Buffering', attempt: 2, of: 4 }, PANEL)).toEqual({
      kind: 'Reconnecting',
      label: 'Reconnecting 2/4',
    });
    expect(troubleOf({ kind: 'Buffering', attempt: 0, of: 4 }, NONE)).toEqual({ kind: 'None' });
    expect(troubleOf({ kind: 'Playing' }, NONE)).toEqual({ kind: 'None' });
    expect(troubleOf({ kind: 'Idle' }, NONE)).toEqual({ kind: 'None' });
  });

  it('offers Retry for a spent budget or an ended stream, over bare playback and the zap overlay only', () => {
    expect(troubleOf({ kind: 'Error', message: 'HTTP 503 from provider' }, NONE)).toEqual({
      kind: 'Failed',
      title: 'Playback failed',
      detail: 'HTTP 503 from provider',
    });
    expect(troubleOf({ kind: 'Error', message: STALLED }, ZAP_INFO)).toMatchObject({
      detail: 'The provider stopped sending data',
    });
    expect(troubleOf({ kind: 'Ended' }, NONE)).toEqual({
      kind: 'Failed',
      title: 'Stream ended',
      detail: 'The provider closed the stream',
    });
    expect(troubleOf({ kind: 'Error', message: 'x' }, INFO)).toEqual({ kind: 'None' });
    expect(troubleOf({ kind: 'Ended' }, PANEL)).toEqual({ kind: 'None' });
    expect(offersRetry({ kind: 'Error', message: 'x' }, NONE)).toBe(true);
    expect(offersRetry({ kind: 'Error', message: 'x' }, PANEL)).toBe(false);
    expect(offersRetry({ kind: 'Playing' }, NONE)).toBe(false);
  });

  it('words known causes, passes sentences through and quotes unknown library codes', () => {
    expect(describeFailure(STREAM_ENDED)).toBe('The provider closed the stream');
    expect(describeFailure(EMPTY_STREAM)).toBe('The provider sent an empty stream');
    expect(describeFailure('MEDIA_ERR_DECODE')).toBe('The stream could not be decoded');
    expect(describeFailure(STREAM_LIMIT_MESSAGE)).toBe(STREAM_LIMIT_MESSAGE);
    expect(describeFailure('HTTP 404 from provider')).toBe('HTTP 404 from provider');
    expect(describeFailure('NetworkError/Exception')).toBe('Playback error (NetworkError/Exception)');
    expect(describeFailure('MEDIA_ERR_ABORTED')).toBe('Playback error (MEDIA_ERR_ABORTED)');
  });
});
