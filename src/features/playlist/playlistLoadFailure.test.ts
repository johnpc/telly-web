import { describe, expect, it } from 'vitest';
import { shapeOf, bodyFailure, firstLineOf } from './playlistBodyShape';
import { isMixedContent, isNetworkError, networkFailure } from './feedFailureRules';
import { decodeFailure, encodeFailure } from './playlistFailureStore';
import { failureDetail, failureMessage } from './playlistFailureCopy';
import {
  CORS_BLOCKED,
  failureOf,
  httpStatus,
  INVALID_URL,
  notAPlaylist,
  PlaylistLoadError,
  storedFailure,
  timedOut,
  UNREACHABLE,
} from './playlistLoadFailure';

describe('playlistLoadFailure', () => {
  it('gives every kind one actionable line', () => {
    expect(failureMessage(INVALID_URL)).toBe('Enter a valid http(s) URL');
    expect(failureMessage(httpStatus(403))).toBe('HTTP 403 from provider');
    expect(failureMessage(CORS_BLOCKED)).toContain('Set a CORS proxy in Settings → General.');
    expect(failureMessage({ kind: 'MIXED_CONTENT' })).toContain(
      'this page is https and the playlist is http',
    );
    expect(failureMessage(UNREACHABLE)).toContain('did not answer');
    expect(failureMessage(timedOut(20_400, 1_024))).toBe(
      "Couldn't load: timed out after 20.4 s with 1024 bytes.",
    );
    expect(failureMessage({ kind: 'EMPTY_BODY' })).toContain('empty playlist');
    expect(failureMessage(notAPlaylist('text/html', '<html>'))).toContain('answered text/html');
    expect(failureMessage(notAPlaylist(null, ''))).toContain('no content type');
    expect(failureMessage({ kind: 'NO_CHANNELS' })).toContain('no channels');
  });

  it('spells the typed detail the report prints', () => {
    expect(failureDetail(httpStatus(500))).toBe('HTTP_STATUS 500');
    expect(failureDetail(timedOut(1_000, 7))).toBe('TIMED_OUT after 1000 ms, 7 bytes');
    expect(failureDetail(notAPlaylist('text/html', '<html>'))).toBe(
      'NOT_A_PLAYLIST content-type=text/html first-line=<html>',
    );
    expect(failureDetail(CORS_BLOCKED)).toBe('CORS_BLOCKED');
  });

  it('recovers the typed cause from a thrown error only when it carries one', () => {
    expect(failureOf(new PlaylistLoadError(httpStatus(404)))).toEqual(httpStatus(404));
    expect(failureOf(new Error('boom'))).toEqual(UNREACHABLE);
    expect(new PlaylistLoadError(httpStatus(404), 'EPG').message).toBe(
      'HTTP 404 from provider while downloading EPG',
    );
  });

  it('round-trips through the stored column and refuses foreign shapes', () => {
    expect(decodeFailure(encodeFailure(httpStatus(403)))).toEqual(httpStatus(403));
    expect(decodeFailure(null)).toBeNull();
    expect(decodeFailure('')).toBeNull();
    expect(decodeFailure('not json')).toBeNull();
    expect(decodeFailure('42')).toBeNull();
    expect(storedFailure({ nope: 1 })).toBeNull();
    expect(storedFailure(null)).toBeNull();
  });

  it('reasons out which network failure a bare TypeError was', () => {
    const base = { url: 'http://p/l.m3u', pageProtocol: 'https:', proxyConfigured: false, triedProxy: false };
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError(new Error('NetworkError when attempting to fetch'))).toBe(true);
    expect(isNetworkError(new Error('something else'))).toBe(false);
    expect(isMixedContent(base)).toBe(true);
    expect(isMixedContent({ ...base, url: 'https://p/l.m3u' })).toBe(false);
    expect(networkFailure(new TypeError('x'), base)).toEqual({ kind: 'MIXED_CONTENT' });
    expect(networkFailure(new TypeError('x'), { ...base, url: 'https://p/l.m3u' })).toEqual(CORS_BLOCKED);
    expect(networkFailure(new RangeError('x'), base)).toEqual(UNREACHABLE);
    // A proxy exists but has not been tried yet: nothing is proven about CORS.
    expect(networkFailure(new TypeError('x'), { ...base, proxyConfigured: true })).toEqual(UNREACHABLE);
    expect(networkFailure(new TypeError('x'), { ...base, proxyConfigured: true, triedProxy: true })).toEqual(
      CORS_BLOCKED,
    );
  });

  it('reads the body shape the way the report quotes it', () => {
    const shape = shapeOf('\n#EXTM3U url-tvg="http://e"\n#EXTINF:-1,A\nhttp://s/a.ts\n#EXTINF:-1,B\n');
    expect(shape).toMatchObject({ hasHeader: true, extinfCount: 2 });
    expect(shape.firstLines).toEqual(['#EXTM3U url-tvg="http://e"', '#EXTINF:-1,A', 'http://s/a.ts']);
    expect(firstLineOf(shape)).toBe('#EXTM3U url-tvg="http://e"');
    expect(bodyFailure('#EXTM3U\n', shapeOf('#EXTM3U\n'), null)).toBeNull();
    expect(bodyFailure('  \n', shapeOf('  \n'), null)).toEqual({ kind: 'EMPTY_BODY' });
    const html = '<!DOCTYPE html>\n<html></html>';
    expect(bodyFailure(html, shapeOf(html), 'text/html')).toEqual(
      notAPlaylist('text/html', '<!DOCTYPE html>'),
    );
    // An M3U without the header but with entries is still a playlist.
    const headerless = '#EXTINF:-1,A\nhttp://s/a.ts\n';
    expect(bodyFailure(headerless, shapeOf(headerless), null)).toBeNull();
    expect(firstLineOf(shapeOf(''))).toBe('');
  });
});
