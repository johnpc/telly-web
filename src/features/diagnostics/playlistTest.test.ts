import { describe, expect, it, vi } from 'vitest';
import { epgStatusLine } from './reportEpg';
import { runPlaylistTest, untested } from './playlistTest';

const M3U =
  '#EXTM3U url-tvg="http://e"\n#EXTINF:-1 group-title="News",A\nhttp://s/a.ts\n' +
  '#EXTINF:-1 group-title="News",B\nhttp://s/b.ts\n#EXTINF:-1 group-title="Movies",C\nhttp://s/c.ts\n';

describe('runPlaylistTest', () => {
  it('runs the real load path and reports what it measured', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(M3U, { headers: { 'content-type': 'audio/x-mpegurl' } }),
    ) as unknown as typeof fetch;
    const result = await runPlaylistTest('http://p/list.m3u', { fetchImpl, clock: () => 42 });
    expect(result).toMatchObject({
      url: 'http://p/list.m3u',
      channels: 3,
      groups: 2,
      epgUrl: 'http://e',
      failure: null,
      atMs: 42,
    });
    expect(result.shape).toMatchObject({ hasHeader: true, extinfCount: 3 });
    expect(result.attempt).toMatchObject({ status: 200, contentType: 'audio/x-mpegurl' });
  });

  it('reports a failure with zero counts and whatever the response carried', async () => {
    const fetchImpl = vi.fn(
      async () => new Response('nope', { status: 503, headers: { 'content-type': 'text/plain' } }),
    ) as unknown as typeof fetch;
    const result = await runPlaylistTest('http://p/list.m3u', { fetchImpl });
    expect(result.failure).toEqual({ kind: 'HTTP_STATUS', status: 503 });
    expect(result).toMatchObject({ channels: 0, groups: 0, epgUrl: null });
    expect(result.attempt.contentType).toBe('text/plain');
  });

  it('ignores blank group titles when counting groups', async () => {
    const body = '#EXTM3U\n#EXTINF:-1 group-title="",A\nhttp://s/a.ts\n#EXTINF:-1,B\nhttp://s/b.ts\n';
    const fetchImpl = vi.fn(async () => new Response(body)) as unknown as typeof fetch;
    expect((await runPlaylistTest('http://p/l.m3u', { fetchImpl })).groups).toBe(0);
  });

  it('describes a URL nothing has tested yet', () => {
    const attempt = {
      proxyConfigured: false,
      proxied: false,
      status: null,
      contentType: null,
      finalUrl: null,
      bytes: 0,
      elapsedMs: 0,
    };
    expect(untested('http://p/l.m3u', attempt, 7)).toMatchObject({ channels: 0, failure: null, atMs: 7 });
  });

  it('words the EPG status from the playlist stamps', () => {
    expect(epgStatusLine({ kind: 'NeverFetched' })).toBe('never fetched');
    expect(epgStatusLine({ kind: 'Fresh', atMs: 1_700_000_000_000 })).toBe(
      'fetched 2023-11-14T22:13:20.000Z',
    );
    expect(epgStatusLine({ kind: 'Failed', failedAtMs: 1_700_000_000_000, lastSuccessMs: 0 })).toBe(
      'failed 2023-11-14T22:13:20.000Z (last success never)',
    );
  });
});
